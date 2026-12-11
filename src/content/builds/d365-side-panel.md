---
title: "D365 Side Panel"
tagline: "A zero-build Chrome side-panel extension for everyday Dynamics 365 debugging, read-only queries, and guarded record updates."
summary: "A plain-JavaScript Manifest V3 Chrome side-panel toolkit that stays open beside a Dynamics 365 tab — combining form helpers, record inspection, GET-only FetchXML / Web API queries, and a production write guard with zero stored tokens."
status: Active
year: "2026"
stack: ["Chrome MV3", "JavaScript", "Dataverse Web API", "FetchXML", "Xrm"]
highlight: "Zero build step · stays open in the Chrome side panel · production write guard"
featured: true
order: 2
code: BLD-02
---

## Why I built it

Day-to-day Dynamics 365 support and development usually means juggling half a dozen browser extensions: one to show logical names and unlock read-only fields, another to inspect record values, another to run FetchXML or Web API queries, and another to check solutions or security roles. Most live in pop-ups that close the second you click back onto the form, and very few warn you properly before editing a live production record.

**D365 Side Panel** keeps the tools I actually use every week in one persistent Chrome side panel — plain JavaScript with no build step, no stored credentials, and built-in write protection for production orgs.

## How it works

The extension uses plain ES-module JavaScript and **Chrome Manifest V3**, loaded directly from disk with no bundler.

Instead of handling separate logins or storing tokens, the side panel injects small page-side helper scripts into the active Dynamics 365 tab's main world so it can reach `Xrm` and run same-origin `fetch` calls using the signed-in user's existing browser session. That keeps permissions aligned with your actual Dynamics security roles and means the extension never handles secrets.

## What it covers

Four tabs handle most day-to-day consulting and dev triage:

- **Form:** Toggle logical names, unlock read-only fields, show hidden fields and sections, highlight unsaved changes, copy record/table GUIDs, jump straight to the form editor, open records by GUID, and launch Microsoft's URL debug flags.
- **Record:** Inspect raw and formatted field values, columns, choices, audit history, and active processes for the open record.
- **Query:** Run strictly read-only FetchXML and Dataverse Web API `GET` queries with paging, saved views, history, CSV export, and snippet formatting.
- **Environment:** Org details, version, current user, security roles, teams, solutions, metadata browser, solution layers, and quick links to the maker and admin portals.

### Useful Dynamics 365 URL debug flags

Having Microsoft's documented URL debug flags one click away saves hunting for exact spelling while isolating a form or ribbon issue on a call:

| URL parameter | What it does |
|---|---|
| `&flags=DisableFormHandlers=true` | Skips custom form script handlers on load |
| `&flags=DisableFormHandlers=businessrule` | Disables client-side business rules on the form |
| `&flags=DisableFormLibraries=true` | Stops custom form libraries from loading |
| `&flags=DisableWebResourceControls=true` | Suppresses embedded web resource controls |
| `&flags=DisableFormCommandbar=true` | Disables custom command bar logic |
| `&flags=DisableBusinessProcessFlow=true` | Hides the Business Process Flow (BPF) while isolating form issues |
| `&ribbondebug=true` | Opens Command Checker on the command bar |
| `&monitor=true` | Enables live Monitor telemetry on the session |
| `&navbar=off` | Hides the top navigation bar |

## Safety guards

Because dev, test, and production tabs regularly sit side by side in the same browser window, writes are guarded by default:

- **Queries are `GET`-only.** You can't accidentally run a destructive request from the query tab.
- **Explicit write confirmation:** Tagged dev/test orgs require typing `UPDATE`; production or any untagged org requires typing part of the target hostname before anything saves.
- **Updates never create stray rows.** Every update sends `PATCH` with `If-Match: *`, so a mistyped GUID returns `404` instead of quietly creating a new record.

## Gotchas learned along the way

- **Side-panel clicks don't grant `activeTab`.** Unlike clicking a toolbar icon, interacting inside an open Chrome side panel doesn't satisfy `activeTab`, so the extension has to declare explicit Dynamics host permissions (`*.dynamics.com`).
- **`Xrm.Page` is deprecated for form scripts, but external tools still need it.** Form scripts receive `executionContext` from events, whereas an outside extension inspecting an already-open form has no event callback to hook into.
- **FetchXML paging cookies are double URL-encoded.** When paging FetchXML via the Web API, `@Microsoft.Dynamics.CRM.fetchxmlpagingcookie` has to be URL-decoded twice and XML-escaped before passing it back on the next page.
- **Clearing lookups uses `DELETE $ref`, not `null`.** Binding a lookup uses `<navProperty>@odata.bind`, while clearing one sends a `DELETE` to `.../<navProperty>/$ref`:

```http
# Update a field and bind a lookup (fails with 404 if the row doesn't exist)
PATCH /api/data/v9.2/accounts(<guid>)
If-Match: *
Content-Type: application/json

{
  "name": "Updated Account Name",
  "primarycontactid@odata.bind": "/contacts(<contact-guid>)"
}

# Clear a lookup
DELETE /api/data/v9.2/accounts(<guid>)/primarycontactid/$ref
```

- **Bypassing custom plug-ins doesn't stop cloud flows.** Sending `MSCRM.BypassBusinessLogicExecution` skips custom plug-ins (given `prvBypassCustomBusinessLogic`), but Power Automate flows still trigger.
- **`RetrieveRecordChangeHistory` leaves out who and when.** Querying the `audits` table directly gives the full timeline needed for support investigations.
