---
title: "D365 Side Panel"
tagline: "A zero-build Chrome Manifest V3 diagnostics workbench for Dynamics 365 with built-in production write guards."
summary: "A persistent Chrome side-panel utility running directly beside live Dynamics 365 tabs—unifying form inspection, record audit diagnostics, read-only FetchXML / Web API querying, and hostname-gated production write protection without storing credentials."
status: Active
year: "2026"
stack: ["Chrome MV3", "JavaScript", "Dataverse Web API", "FetchXML", "Xrm"]
highlight: "Zero build step · persistent Chrome side panel · hostname-gated write guard"
featured: true
order: 2
code: BLD-02
---

## The operational gap

Diagnosing issues inside live Dynamics 365 sessions routinely requires juggling half a dozen single-purpose browser extensions: one to reveal logical names and unlock read-only fields, another to inspect raw field values, another to execute FetchXML or Web API queries, and another to inspect solution layers or environment metadata. Most live in ephemeral toolbar pop-ups that close the moment focus returns to the form, carry opaque third-party permission scopes, and offer minimal protection against accidentally mutating a production record when multiple environments sit open side by side.

**D365 Side Panel** consolidates daily diagnostics into a single persistent Chrome side-panel workbench with zero build toolchain, zero stored tokens, and explicit blast-radius controls for write operations.

## Security and runtime architecture

The extension is authored in plain ES-module JavaScript under **Chrome Manifest V3**, loaded directly from source without bundlers or transpilation—making every line immediately auditable.

Rather than requesting separate OAuth tokens or persisting credentials inside extension storage, the side panel injects targeted page-side helper scripts into the active Dynamics 365 tab's **main world**. Those scripts interact directly with the form's `Xrm` client API and issue same-origin `fetch` calls under the signed-in user's existing authenticated browser session. The extension inherits the user's exact Dataverse security roles and never touches or stores secrets.

## Functional modules

Four focused tabs cover core day-to-day triage and inspection workflows:

- **Form:** Toggle schema/logical names, unlock read-only attributes, expose hidden fields and sections, highlight dirty fields, copy record and entity GUIDs, deep-link into the form designer, open arbitrary records by GUID, and launch Microsoft's documented URL debug flags.
- **Record:** Inspect raw versus formatted field values, attribute metadata, option-set definitions, audit timelines, and associated business processes for the open record.
- **Query:** Execute strictly read-only FetchXML and Dataverse Web API `GET` queries with automated paging, saved views, execution history, CSV export, and code-snippet formatting.
- **Environment:** Surface org metadata, platform version, current user context, assigned security roles and teams, installed solutions, metadata browser, solution-layer inspection, and direct links to maker and admin portals.

### Supported Dynamics 365 URL debug flags

One-click access to Microsoft's official Unified Interface diagnostic flags accelerates root-cause isolation on complex forms without hunting for exact parameter syntax:

| URL parameter | Isolation effect |
|---|---|
| `&flags=DisableFormHandlers=true` | Bypasses custom JavaScript form handlers on load |
| `&flags=DisableFormHandlers=businessrule` | Suppresses client-side business rules on the form |
| `&flags=DisableFormLibraries=true` | Prevents custom form web-resource libraries from loading |
| `&flags=DisableWebResourceControls=true` | Suppresses embedded HTML web-resource controls |
| `&flags=DisableFormCommandbar=true` | Disables custom command bar rules and actions |
| `&flags=DisableBusinessProcessFlow=true` | Hides the Business Process Flow (BPF) during form triage |
| `&ribbondebug=true` | Activates Command Checker on the command bar |
| `&monitor=true` | Attaches live Power Apps Monitor telemetry to the session |
| `&navbar=off` | Hides the top application navigation chrome |

## Built-in blast-radius controls

Because dev, test, and production tabs frequently coexist in the same browser profile, every mutation path enforces structural guardrails:

- **Strict `GET`-only query runner:** Destructive HTTP verbs are disallowed in the query module by construction.
- **Environment-aware write confirmation:** Explicitly tagged dev/test orgs require typing `UPDATE` before committing a patch; production or any untagged org defaults to high-friction protection, requiring the operator to type a segment of the target hostname before any write executes.
- **Anti-upsert `PATCH` protection:** Every record update sends `If-Match: *`, ensuring a mistyped GUID fails safely with HTTP `404` rather than silently upserting an unintended new record.

## Platform and Chrome MV3 technical nuances

Building an external browser workbench against Unified Interface and Chrome Manifest V3 surfaces several non-obvious platform constraints:

- **Side-panel interactions do not grant `activeTab`.** Unlike clicking a browser action toolbar icon, interacting inside an open side panel does not trigger Chrome's transient `activeTab` grant. The manifest must declare explicit Dynamics host permissions (`*.dynamics.com`) instead.
- **`Xrm.Page` remains necessary for external DOM inspectors.** Although deprecated for authored form scripts (which receive `executionContext` via event handlers), external browser tools inspecting an already-rendered Unified Interface form have no event callback to hook into and still rely on the global `Xrm.Page` surface.
- **FetchXML paging cookies are double URL-encoded.** When paging large FetchXML result sets through the Web API, the returned `@Microsoft.Dynamics.CRM.fetchxmlpagingcookie` attribute must be URL-decoded twice and XML-escaped before injecting it into the next page's `<fetch>` header.
- **Disassociating lookups requires `DELETE $ref`, not `null`.** Binding a lookup uses `<navProperty>@odata.bind`, whereas clearing a lookup requires an explicit `DELETE` against the navigation property's `$ref` endpoint:

```http
# Update scalar field and bind lookup (returns 404 if target GUID does not exist)
PATCH /api/data/v9.2/accounts(<guid>)
If-Match: *
Content-Type: application/json

{
  "name": "Updated Account Name",
  "primarycontactid@odata.bind": "/contacts(<contact-guid>)"
}

# Clear an existing lookup reference
DELETE /api/data/v9.2/accounts(<guid>)/primarycontactid/$ref
```

- **Plug-in bypass headers do not halt cloud flows.** Passing `MSCRM.BypassBusinessLogicExecution` suppresses custom synchronous/asynchronous plug-ins (given the `prvBypassCustomBusinessLogic` privilege), but Power Automate Dataverse triggers still fire normally.
- **`RetrieveRecordChangeHistory` omits full actor/timestamp metadata.** Querying the `audits` entity directly yields the complete attribution timeline needed for incident investigation.
