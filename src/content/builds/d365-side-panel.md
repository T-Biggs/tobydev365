---
title: "D365 Side Panel"
tagline: "A small plain-JavaScript Chrome side-panel extension I built for everyday Dynamics 365 debugging, queries and guarded updates."
summary: "A zero-build Manifest V3 Chrome side-panel toolkit that stays open beside a Dynamics 365 tab — combining form helpers, record inspection, read-only FetchXML / Web API queries and a production write guard."
status: Active
year: "2026"
stack: ["Chrome MV3", "JavaScript", "Dataverse Web API", "FetchXML", "Xrm"]
highlight: "Zero build step · stays open in the Chrome side panel · production write guard"
featured: true
order: 2
code: BLD-02
---

## Why I built it

Working in Dynamics 365 day to day usually means juggling half a dozen browser extensions: one to show logical names and unlock fields, another to inspect record values, another to run FetchXML or Web API queries, and another to check environment metadata. Most of them live in pop-up windows that disappear the moment you click back onto the form.

I built a small Chrome side-panel extension mostly to learn Manifest V3 and keep the handful of helpers I actually use in one place — with zero build tooling to edit, no stored tokens, and a safeguard so I can't accidentally edit a production record by mistake.

## How it works at a high level

The extension is plain JavaScript with ES modules and **Manifest V3**, loaded unpacked straight from disk with no bundler.

Rather than authenticating separately, the side panel injects small page-side helper scripts into the active Dynamics tab's main world so it can reach the form's client API (`Xrm`) and run `fetch` calls using the signed-in user's existing browser session. That keeps the extension simple and means it never handles or stores credentials.

## What it covers

Four tabs handle most of what I reach for during a week:

- **Form:** toggle logical names, unlock read-only fields, reveal hidden fields/sections, highlight unsaved changes, copy record/table IDs, jump to the form editor, open records by GUID, and launch Microsoft's URL debug flags.
- **Record:** inspect raw and formatted field values, columns, choices, audit history and processes for the open record.
- **Query:** run read-only FetchXML and Dataverse Web API `GET` queries with paging, saved views, history, CSV export and snippet formatting.
- **Environment:** org details, version, current user, roles, teams, solutions, metadata browser, solution layers and quick links to the maker and admin portals.

### Useful Dynamics 365 URL debug flags

Having Microsoft's documented debug flags one click away saves constantly hunting for exact spelling when isolating a form issue:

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

Because dev, test and production tabs often sit side by side in the same browser window, writes are guarded by default:

- **Queries are `GET`-only.** You can't accidentally send a destructive request from the query runner.
- **Explicit write confirmation:** tagged dev/test orgs require typing `UPDATE`; production or any untagged org requires typing part of the hostname before anything saves.
- **Updates never create stray rows.** Every update sends `PATCH` with `If-Match: *`, so a mistyped GUID returns `404` instead of quietly creating a new record.

## A few gotchas I learned along the way

- **Side-panel clicks don't grant `activeTab`.** Unlike clicking a toolbar icon, interacting with an open Chrome side panel doesn't satisfy `activeTab`, so the extension has to declare explicit Dynamics host permissions instead.
- **`Xrm.Page` is deprecated for form scripts, but still needed by outside browser tools.** Form scripts receive `executionContext`, whereas an external extension inspecting an already-open form has no event callback to hook into.
- **FetchXML paging cookies are double URL-encoded.** When paging through FetchXML results via the Web API, the `pagingcookie` attribute needs decoding twice and XML-escaping before passing it back on the next page.
- **Clearing lookups uses `$ref`, not `null`.** Binding a lookup uses `navProperty@odata.bind`, while clearing one sends a `DELETE` to `.../<navProperty>/$ref`:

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

- **Bypassing custom plug-ins doesn't stop cloud flows.** Sending `MSCRM.BypassBusinessLogicExecution` skips custom plug-ins (with the right privilege), but Power Automate flows still trigger.
- **`RetrieveRecordChangeHistory` leaves out who and when.** Querying the `audits` table directly gives the fuller timeline.
