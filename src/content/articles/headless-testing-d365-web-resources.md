---
title: "Testing D365 web resources and PCF bundles in Node: jsdom, a tight Xrm stub, and two realm traps"
description: "Running Dataverse HTML web resources and compiled PCF bundles headlessly in jsdom with a minimal Xrm stub: how each hosting path really gets Xrm, why strict-mode eval breaks multi-script pages, why instanceof Date lies across realms, and where local browser overrides take over."
pubDate: 2026-10-08
updatedDate: 2026-12-21
category: Deep Dive
tags: [dynamics-365, testing, pcf, web-resources, javascript]
featured: false
code: ART-03
draft: false
---

```text
edit → build → upload → publish customisations → hard refresh → reopen record
     → find the column logical name was mistyped
```

That's the front-end loop in Dynamics 365. Minutes per iteration, to find a mistyped logical name. It's worse when the checks need to run in CI, or from a coding agent that can't sign into an interactive browser session.

I run these checks in Node instead: `jsdom`, a small stand-in `Xrm`, and, when I want real data, a bearer token against a dev org. The loop goes from minutes to seconds, and most regressions are caught before anything touches a browser.

## HTML web resources against live dev data

The harness:

1. Load the HTML file and its scripts into `jsdom`.
2. Attach a minimal `Xrm` stub. Its `WebApi` methods either return local fixtures or forward to a dev org with a bearer token from an existing CLI sign-in.
3. Wait for render, then assert on the DOM: cards, rows, warning banners, empty states, click handlers.
4. Delete any clearly tagged test records the check created.

```js
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

function createXrmStub({ orgUrl, token }) {
  const apiBase = `${orgUrl.replace(/\/$/, '')}/api/data/v9.2`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'OData-MaxVersion': '4.0',
    'OData-Version': '4.0',
    Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"',
  };

  return {
    Utility: {
      getGlobalContext: () => ({
        userSettings: { userId: '{00000000-0000-0000-0000-000000000000}', firstDayOfWeek: 1 },
        getClientUrl: () => orgUrl,
      }),
    },
    WebApi: {
      async retrieveMultipleRecords(entityLogicalName, options = '') {
        // Callers may omit the leading '?'; map logical names to entity set names in your helper
        const query = options ? (options.startsWith('?') ? options : `?${options}`) : '';
        const res = await fetch(`${apiBase}/${entityLogicalName}s${query}`, { headers });
        if (!res.ok) throw new Error(`Web API ${res.status}: ${await res.text()}`);
        return res.json();
      },
    },
  };
}

const dom = new JSDOM(fs.readFileSync('webresources/dashboard.html', 'utf8'), {
  runScripts: 'dangerously',
  url: 'https://localhost/',
});

dom.window.Xrm = createXrmStub({ orgUrl: process.env.ORG_URL, token: process.env.DV_TOKEN });
```

It's wired up as `npm run check:page`, so everyone on the team, and a CI step against dev, runs the same check before pushing.

### Keep the stub tight

The easy mistake is hanging every helper you can think of on `window.Xrm`. You get green tests that break the moment the page opens inside Dynamics, because an HTML web resource doesn't get `Xrm` the way a form script does. Learn is explicit: [the `Xrm` object isn't available in HTML web resources](https://learn.microsoft.com/power-apps/developer/model-driven-apps/clientapi/reference/getglobalcontext-clientglobalcontext.js.aspx). `parent.Xrm` works in a form container, but not when the page is loaded from the site map.

| Hosting path | How the page gets context | What the stub should mirror |
|---|---|---|
| Embedded on a model-driven form | The form script passes context via `control.getContentWindow()`, or the iframe reads `parent.Xrm` | `Xrm` on a parent frame, or passed through an init callback. Not bare `window.Xrm`. |
| Stand-alone (e.g. from the site map) | References `ClientGlobalContext.js.aspx` and calls `GetGlobalContext()` | `GetGlobalContext()` only, with no form-level `Xrm.Page` helpers |

An embedded HTML web resource also **can't see globals defined by form scripts**. If the stub exposes only the `Xrm.WebApi` calls and user settings (like first day of week) that the page actually uses, accidental coupling fails the test straight away.

## PCF bundles

Compiled PCF bundles are easier still. Outside a Dynamics host, the bundle exposes its control constructor on the global namespace. Load the built bundle into `jsdom` with a mock `ComponentFramework.Context` and a `notifyOutputChanged` callback, then call `init`, call `updateView`, click things, and inspect both the DOM and the outgoing Web API calls.

Where this pays off is the edge cases that are painful by hand, like **optimistic concurrency**: two users editing the same record must not silently overwrite each other.

```js
// 1. Seed initial state and render the control
const container = dom.window.document.createElement('div');
const control = new dom.window.MyNamespace.MyControl();
control.init(mockContext, () => {}, {}, container);
control.updateView(mockContext);

// 2. Another user updates the record on the server after initial load
mockWebApi.setServerVersion('<later modifiedon>');

// 3. Save in the UI; the control must refuse to overwrite
container.querySelector('[data-action="save"]').click();
await flushPromises();

assert.equal(mockWebApi.updateCalls.length, 0);
assert.match(container.textContent, /changed since you loaded/i);
```

Then the same again with the server state unchanged, asserting the `PATCH` goes through. By hand that's five minutes of juggling two browser tabs. In Node it runs in under a second.

## Two traps

### 1. Strict-mode `eval` hides top-level declarations

My first loader read each `.js` file and passed it to `eval` inside a strict-mode helper. Multi-script web resources broke. Strict-mode `eval` keeps top-level `let`, `const` and `function` declarations private to that one `eval` call, so script B can't see what script A declared.

In a real page, separate `<script>` tags share the window's global scope. So inject real `<script>` elements into the `jsdom` document:

```js
function loadScript(dom, filePath) {
  const script = dom.window.document.createElement('script');
  script.textContent = fs.readFileSync(filePath, 'utf8');
  dom.window.document.body.appendChild(script);
}
```

That matches browser execution, and it surfaces script-ordering bugs between files immediately.

### 2. Cross-realm `instanceof` and deep equality

Objects, arrays and `Date`s created inside `jsdom` (or a Node `vm` context) belong to a different **realm**, with its own global prototypes, from the test runner's:

```js
value instanceof Date   // false, for a valid Date created inside jsdom
```

Deep-equality assertions in some test runners also fail on plain objects or arrays that cross realms. I handle that in the harness, not by bending production code:

```js
const plain = (value) => JSON.parse(JSON.stringify(value));
```

Where production code genuinely needs to recognise a `Date` across frames, `Object.prototype.toString.call(v) === '[object Date]'` works everywhere. And this isn't only a `jsdom` quirk: the same `instanceof Date` bug happens on a **real Dynamics 365 form** when values pass between the main form frame and an embedded web resource iframe.

## What this doesn't prove

`jsdom` checks logic, DOM rendering, event wiring and Web API payloads. It doesn't prove that Dynamics passes form context, user settings, CSS layout or security-role-filtered data in the shape the stub assumed. That seam needs checking in the real host at least once.

To do that without a full upload-and-publish cycle:

| Artefact | Tool | How |
|---|---|---|
| HTML / JS web resources | Chrome DevTools Local Overrides | Serve your local file in place of the live script response, in the open Dynamics form |
| PCF controls | Fiddler AutoResponder or Requestly | Redirect the hosted `bundle.js` request to your local build output, keeping the real session, security roles and form context |

## If you're setting this up

1. **Load scripts as `<script>` elements, never through `eval`.**
2. **Stub only what the page uses,** and put `Xrm` where the real host puts it: a parent frame for embedded pages, `GetGlobalContext()` for stand-alone ones.
3. **Normalise values with `JSON.parse(JSON.stringify(...))`** before deep-equal assertions. Use `Object.prototype.toString` for cross-frame `Date` checks in production code.
4. **Test concurrency both ways** (server changed, server unchanged) against a mock Web API.
5. **Verify the host seam once with local overrides** before you deploy anything half-finished.
