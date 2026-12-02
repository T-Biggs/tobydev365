---
title: "Seven things I check first in a Power Pages security review"
description: "How I run a read-only Power Pages security audit from a downloaded portal snapshot, the seven misconfigurations that show up most often, and why a short ranked fix list beats a wall of findings."
pubDate: 2026-11-18
category: Deep Dive
tags: [power-pages, security, dataverse, web-api]
featured: true
code: ART-05
draft: false
---

Most Power Pages security issues aren't exotic platform bugs. They're configuration mistakes layered up over months of quick fixes, copied templates and settings nobody dared delete once the portal went live.

When I'm asked to review an existing portal, I start strictly read-only. Download the site metadata with `pac pages download`, open the folder locally, and read the YAML, Liquid, JavaScript and site settings as code. Everything is searchable, nothing touches production, and you see what's actually deployed rather than what someone remembers configuring.

```bash
pac pages download --path ./portal-snapshot --webSiteId <website-guid> --modelVersion 2
```

Once it's on disk, a few quick greps surface most of the high-risk settings in seconds before you even start reading templates:

```bash
# Secrets, Web API settings, OIDC flags and framing/CORS headers
grep -rniE "ClientSecret|WebhookSecret|Webapi/|ValidateIssuer|ValidateAudience|frame-ancestors|Allow-Origin" ./portal-snapshot/sitesetting.yml

# Liquid queries pulling directly from query strings
grep -rniE "request\.params|\|\s*liquid" ./portal-snapshot/web-templates/ ./portal-snapshot/web-pages/
```

These are the seven things I check first.

## 1. Plain-text secrets sitting in site settings

Site settings live in Dataverse as regular table rows (`mspp_sitesetting` / `adx_sitesetting`), and they get pulled straight into source control when you download a site. It's surprisingly common to find live secrets stored in them in plain text:

- OpenID Connect client secrets (`Authentication/OpenIdConnect/*/ClientSecret`)
- Payment webhook signing secrets
- API keys tucked into custom JSON site settings

The trap that catches people out is assuming a Key Vault flag protects everything automatically. You can have a "use Key Vault" setting switched on and still have old plain-text secrets sitting right next to it in other rows. Anyone with read access to site settings in Dataverse, or anyone who gets a copy of the downloaded portal source, can read them.

**What to do:** move every secret to Azure Key Vault references or environment variables, delete the plain-text values, and rotate any secret that has already been committed or shared in a portal export.

## 2. Global table permissions layered over Contact-scoped ones

Table permissions control which Dataverse records a portal user can reach, and the scopes (`Global`, `Account`, `Contact`, `Parent`, `Self`) are additive. A portal grants the **union** of every active permission attached to a user's web roles.

A classic mistake looks like this when you lay every permission for the same table side by side:

| Permission | Table | Scope | Rights | Web roles | Risk |
|---|---|---|---|---|---|
| My Registrations | `example_registration` | Contact | Read, Write, Create | Authenticated Users | Intended: own rows only |
| All Registrations (legacy) | `example_registration` | **Global** | Read | **Authenticated Users** | Quietly exposes every user's rows |

The Contact-scoped rule looks safe in isolation, but the Global rule sitting beside it lets any signed-in user read everyone else's rows through lists, Liquid queries or the Web API.

When I audit permissions, I build one flat table of every active permission across the site: **table, scope, rights, web roles**. Looking at every row for the same table side by side makes overlaps obvious in minutes. Check for orphaned permissions with no web roles too, and confirm which web roles are auto-assigned (`Authenticated Users`, `Anonymous Users`) versus manually granted.

## 3. Portal Web API settings and stale column lists

The Power Pages Web API is controlled by site settings (`Webapi/<table-name>/enabled` and `Webapi/<table-name>/fields`). Two patterns cause trouble:

- **Wildcards (`*`) in `fields`.** Putting `*` exposes every column on the table, including internal flags, pricing columns or notes you never meant to send to the browser. Microsoft has deprecated `*` on anonymous system tables (returning error `90040122`), but custom tables and authenticated endpoints still need explicit column lists.
- **Leftover settings after turning an endpoint off.** Even when `enabled` is `false`, check whether sensitive column names are still listed in `fields` — if someone flips `enabled` back to `true` during troubleshooting, those columns go live immediately.

Compare what you want in `sitesetting.yml`:

```yaml
# Avoid: exposes every column on the table
Webapi/example_registration/enabled: "true"
Webapi/example_registration/fields: "*"

# Better: explicit allow-list of the exact columns the UI reads
Webapi/example_registration/enabled: "true"
Webapi/example_registration/fields: "example_registrationid,example_status,createdon"
```

List every `Webapi/*` site setting alongside the table permissions for that table. An endpoint is only as tight as the looser of the two.

## 4. CORS and framing headers that cancel out your defences

Portal response headers are also configured via site settings, and two combinations quietly undo protections people think they have:

- **Wildcard CORS with credentials.** Setting `Access-Control-Allow-Origin` to `*` alongside `Allow-Credentials: true` and wildcard allowed headers is far too broad. Restrict origins to the exact host names that actually need to call the portal.
- **`frame-ancestors *` in CSP overriding `X-Frame-Options`.** Many sites set `X-Frame-Options: SAMEORIGIN` to block clickjacking, and also have a loose `Content-Security-Policy` with `frame-ancestors *`. In modern browsers, CSP `frame-ancestors` takes precedence over `X-Frame-Options`, so any site on the internet can still embed the portal in an iframe.

```text
# Loose (overrides X-Frame-Options: SAMEORIGIN)
Content-Security-Policy: frame-ancestors *; connect-src *; form-action *;

# Tightened to the exact hosts that legitimately embed or receive requests
Content-Security-Policy: frame-ancestors 'self' https://www.example.com; connect-src 'self' https://api.example.com; form-action 'self';
```

Verify the actual headers returned by the live portal with `curl -sI https://<portal-host>/` rather than assuming the site settings took effect (caching and duplicate setting rows can both mask changes).

## 5. OpenID Connect validation flags and brute-force limits

If the portal uses an external OpenID Connect identity provider, inspect every `Authentication/OpenIdConnect/*` setting:

- Check that **`ValidateIssuer`** and **`ValidateAudience`** aren't turned off. Disabling them is a common debugging shortcut during initial setup that accidentally survives into production.
- Check whether open registration, local login and invitations match what the site actually intends to allow.
- Check lockout settings such as invalid-attempt thresholds (`MaxInvalidAttemptsFromIPAddress`, and watch out for typos in the setting name — a misspelt site setting is silently ignored by the portal).

## 6. Client-side-only rules and unescaped Liquid / FetchXML

Whenever a portal handles bookings, pricing, eligibility or approvals, inspect the custom JavaScript and Liquid templates carefully:

- **Business rules that only live in JavaScript.** Hiding a button, forcing an "invoice only" path or checking rate eligibility in browser JS is a UX convenience, not a security control. Anyone can edit the request in DevTools; enforce those rules on the server (plug-ins, Azure Functions or server-side validation).
- **Query string values interpolated straight into FetchXML.** Watch for Liquid templates that pull `request.params['...']` and drop it straight into a `{% fetchxml %}` filter without escaping XML characters:

```liquid
{# Fragile: raw query parameter dropped straight into FetchXML #}
<condition attribute="example_code" operator="eq" value="{{ request.params['code'] }}" />

{# Safer: escape XML characters (and validate expected format first) #}
{% assign safe_code = request.params['code'] | default: '' | strip | xml_escape %}
<condition attribute="example_code" operator="eq" value="{{ safe_code }}" />
```

- **Unescaped output and `| liquid`.** Rendering user-supplied values or search strings with raw concatenation or the `| liquid` filter opens up XSS or template-injection paths, even on pages you forgot were still reachable. Use `| escape` when outputting untrusted text into HTML.

## 7. Leftover pages, duplicate settings and dead templates

Older Power Pages sites almost always carry baggage from starter templates and past redesigns:

- **Duplicate pages** (for example `/events-1` alongside `/events`) that weren't given the same web page access control rules as the main page.
- **Dead starter pages and templates** that are still published and reachable by direct URL, often carrying older JavaScript or Liquid.
- **Duplicated site settings** where the same setting name appears two or three times with different values, making it unclear which one wins after a cache clear.

Retiring dead pages and deduplicating settings shrinks the attack surface and makes future changes much less surprising.

## How I structure the fix plan

A 40-page audit dump usually sits in someone's inbox because nobody knows where to start without breaking production. Instead, I group findings into small, ordered phases:

1. **Quick wins in one upload:** remove unused Global permissions, tighten Web API field lists, clean up duplicate settings.
2. **Secrets and rotation:** move plain-text secrets into Key Vault and rotate anything exposed.
3. **Headers and auth tightening:** narrow CORS/CSP and re-enable OIDC issuer/audience validation, tested first against a staging or test copy.
4. **Server-side rules and housekeeping:** move browser-only validation to the server and retire dead pages.

Each phase gets its own smoke test and a rollback note. Most of the risk usually disappears in the first two phases, without turning the whole project into a rewrite.
