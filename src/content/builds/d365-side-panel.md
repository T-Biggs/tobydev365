---
title: "D365 Side Panel"
tagline: "A zero-build Manifest V3 Chrome side-panel extension for day-to-day Dynamics 365 work: form helpers, record inspection, FetchXML / Web API queries and guarded updates."
summary: "Plain JavaScript Chrome side-panel toolkit for Dynamics 365 developers — runs inside the active page session with no separate auth, combining form diagnostics, query building, metadata browsing and production write guards."
status: Active
year: "2026"
stack: ["Chrome MV3", "JavaScript", "Dataverse Web API", "FetchXML", "Xrm"]
highlight: "Zero build step · no stored tokens · production write guard built in"
featured: true
order: 2
code: BLD-02
---

## Why I built it

Day-to-day Dynamics 365 work usually means keeping half a dozen browser extensions installed: one to show logical names and unlock fields, another to inspect record values, another to run FetchXML or Web API queries, and another to browse metadata or debug ribbons. Each one has its own UI, its own quirks, and its own pop-up window that disappears the moment you click back on the form.

I wanted one Chrome side-panel extension that stays open alongside the Dynamics tab, needs zero build tooling to edit, stores no credentials, and won't let me accidentally update a production record without noticing.

## How it's put together

The entire extension is plain JavaScript with ES modules and **Manifest V3** — no bundler, no transpiler, load unpacked straight from disk.

It splits cleanly into two halves:

- **The side panel UI**, organised into ES modules for each tab.
- **Page-side scripts** (`core`, `form`, `data`) injected into the active Dynamics tab with `chrome.scripting.executeScript({ world: 'MAIN' })`.

Running in Chrome's `MAIN` world solves two problems at once:

1. **It can reach `Xrm`.** Content scripts in the isolated world can't see the Dynamics client API.
2. **Zero auth code.** Every Dataverse Web API `fetch` executes inside the page itself, reusing the signed-in user's existing session cookies. The extension never asks for, handles or stores a token.

A small version stamp lives on the injected bridge object. Whenever the panel sees a mismatch (for example after reloading the extension during development), it re-injects automatically.

## What it does

Four tabs cover most of what I reach for during a week:

- **Form:** toggle logical names, unlock read-only fields, reveal hidden fields/sections, highlight dirty fields, copy record/table IDs, clone or fill test data, jump to the form editor, open records by GUID, and launch Microsoft's documented URL debug flags (`DisableFormHandlers`, `DisableFormLibraries`, `ribbondebug=true`, `monitor=true`, `navbar=off`).
- **Record:** inspect raw values, formatted values, columns, choices, audit history and table processes for the open record, plus a Web API viewer content script.
- **Query & Build:** run FetchXML and Dataverse Web API `GET` queries with full paging, saved views, query history, CSV download, impersonation (`run-as`), and a builder that turns a query into ready-to-paste Web API, FetchXML, `Xrm.WebApi`, `fetch`, C#, Power Automate, REST Client or Postman snippets.
- **Environment:** org details, version, current user, direct security roles, teams, solutions, metadata browser, solution layers and quick links to the maker and admin portals (driven by `bapEnvironmentId` from the global context).

## Safety guards

Because the same browser profile often has dev, test and production tabs open side by side, writes are guarded by default:

- **Queries are `GET`-only.** You can't accidentally run a destructive verb from the query runner.
- **Per-host environment tags** live in `chrome.storage.local`.
- **Guarded single and bulk updates:** on a tagged dev or test org, you confirm by typing `UPDATE`. On production — or any untagged org, even if the hostname looks like dev — you have to type the host's first label before anything saves.
- **Updates never create.** Every update sends `PATCH` with `If-Match: *`, so a mistyped GUID fails instead of quietly creating a stray row.

## Gotchas learned building it

A few Chrome MV3 and Dataverse Web API details that took real digging:

- **Side-panel clicks don't grant `activeTab`.** Unlike clicking a toolbar action icon, clicking buttons inside an open side panel doesn't satisfy Chrome's `activeTab` permission. The extension declares `tabs` plus explicit Dynamics host permissions (`*.dynamics.com`, `*.dynamics.us`) instead.
- **`Xrm.Page` is deprecated for form scripts, but unavoidable for external tools.** Form scripts receive `executionContext`, whereas an outside browser tool inspecting an already-open form has no event callback to hook into — `Xrm.Page` is still the only handle available.
- **FetchXML paging cookies need double URL-decoding.** Take the `pagingcookie` attribute out of `@Microsoft.Dynamics.CRM.fetchxmlpagingcookie`, decode it twice, and pass it back as `paging-cookie` — and skip paging altogether when `top` is set.
- **Clearing lookups uses `$ref`, not `null`.** Setting a lookup uses `navProperty@odata.bind` (using the navigation property name from `ManyToOneRelationships`), while clearing one sends `DELETE .../<navProperty>/$ref`.
- **Bypassing custom logic doesn't stop cloud flows.** Sending `MSCRM.BypassBusinessLogicExecution: CustomSync,CustomAsync` skips custom plug-ins (provided the user holds `prvBypassCustomBusinessLogic`), but Power Automate flows still trigger.
- **`RetrieveRecordChangeHistory` omits who and when.** For a useful audit timeline, reading the `audits` table and parsing its `changedata` JSON gives the full picture.
- **Testing without a live org.** The extension has a `jsdom` test suite with a routed fake `fetch` and a stubbed `chrome.scripting.executeScript` that evaluates the injected function inside the jsdom window — fast enough to run on every edit without touching a Dataverse environment.
