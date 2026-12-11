---
title: "Testing Dynamics 365 web resources and PCF controls without deploying"
description: "How to test Dataverse HTML web resources and PCF bundles headlessly in Node with jsdom and a minimal Xrm stub, the eval and cross-realm gotchas to watch for, and where local browser overrides take over."
pubDate: 2026-10-08
category: Deep Dive
tags: [dynamics-365, testing, pcf, web-resources, javascript]
featured: false
code: ART-03
draft: false
---

One of the slowest feedback loops in Dynamics 365 delivery is testing front-end changes. Edit a form script, HTML web resource, or Power Apps Component Framework (PCF) control, build it, upload it, publish customisations, hard-refresh the browser, click back to the test record — and then find out you mistyped a column logical name.

It gets even harder when you want repeatable checks in CI or from a coding agent that can't sign into an interactive browser session.

Running headless checks in Node with `jsdom`, a small stand-in `Xrm`, and (when you want real data) a bearer token against a dev org cuts that loop from minutes down to seconds — and catches most regressions before anything touches a browser.

## Testing HTML web resources against live dev data

For an HTML web resource page, the harness is straightforward:

1. Load the HTML file and its scripts into `jsdom`.
2. Attach a minimal `Xrm` stub whose `WebApi` methods either return local fixtures or forward calls to a dev org using a bearer token from an existing CLI sign-in.
3. Wait for the page to render, then assert on the actual DOM — cards, rows, warning banners, empty states, and click handlers.
4. Clean up any clearly tagged test records created during the check.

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

Wire it up as a standard `npm run check:page` script in the repo so anyone on the team (or a CI step against dev) runs the exact same check before pushing.

### Don't make the `Xrm` stub too generous

The easiest mistake when writing a mock `Xrm` is putting every helper you can think of onto `window.Xrm`. That gives you green local tests that break the moment the page opens inside Dynamics 365.

Inside Dynamics, an HTML web resource reaches `Xrm` differently depending on where it's hosted:

| Hosting path | How the page gets context | What your stub should mirror |
|---|---|---|
| Embedded on a model-driven form | Form script passes context via `control.getContentWindow()`, or iframe reads `parent.Xrm` | Put `Xrm` on a parent frame or pass it through an init callback — not bare `window.Xrm` |
| Stand-alone (e.g. from the site map) | Loads `ClientGlobalContext.js.aspx` and calls `GetGlobalContext()` | Expose `GetGlobalContext()` only, without form-level `Xrm.Page` helpers |

Crucially, an embedded HTML web resource **cannot see globals defined by form scripts**. Keeping the stand-in tight — exposing only the exact `Xrm.WebApi` calls and user settings (like first day of week) the page actually uses — catches accidental coupling immediately.

## Headless checks for PCF controls

Compiled PCF bundles are even cleaner to test headlessly. Load the built bundle into `jsdom` with a mock `ComponentFramework.Context` and `notifyOutputChanged` callback. Outside a Dynamics host, the bundle exposes its control constructor on the global namespace, so you can instantiate it, call `init`, call `updateView`, trigger user clicks, and inspect both the rendered DOM and outgoing Web API calls.

This shines on edge cases that are painful to test manually in two browser tabs — like **optimistic concurrency** (making sure two users editing the same record don't silently overwrite each other):

```js
// 1. Seed initial state and render the control
const container = dom.window.document.createElement('div');
const control = new dom.window.MyNamespace.MyControl();
control.init(mockContext, () => {}, {}, container);
control.updateView(mockContext);

// 2. Simulate another user updating the record on the server after initial load
mockWebApi.setServerVersion('2026-10-08T09:15:00Z');

// 3. Trigger save in the UI and assert the control refuses to overwrite
container.querySelector('[data-action="save"]').click();
await flushPromises();

assert.equal(mockWebApi.updateCalls.length, 0);
assert.match(container.textContent, /changed since you loaded/i);
```

Repeat with unchanged server state and verify the `PATCH` succeeds. A scenario that takes five minutes of two-tab juggling in Dynamics runs in under a second in Node.

## Two pitfalls to watch out for

Both look obvious in hindsight and both cost time if you haven't met them before.

### 1. Don't load scripts with strict-mode `eval`

Reading `.js` files from disk and running them through `eval` inside a strict-mode helper breaks multi-script web resources because strict-mode `eval` keeps top-level `let`, `const`, and `function` declarations private to that single `eval` call.

In a real browser page, separate `<script>` tags share the window's global scope. Inject real `<script>` elements into the `jsdom` document instead:

```js
function loadScript(dom, filePath) {
  const script = dom.window.document.createElement('script');
  script.textContent = fs.readFileSync(filePath, 'utf8');
  dom.window.document.body.appendChild(script);
}
```

That mirrors real browser execution and immediately exposes script-ordering bugs between files.

### 2. Cross-realm `instanceof` and deep-equality failures

Objects, arrays, and `Date` instances created inside `jsdom` (or a Node `vm` context) live in a different JavaScript **realm** (its own global prototypes) than your test runner:

- `value instanceof Date` returns `false` even for a valid `Date` created inside `jsdom`.
- Deep-equality assertions in some test runners fail on plain objects or arrays crossing realms.

Handle that inside the test harness rather than bending production code:

```js
const plain = (value) => JSON.parse(JSON.stringify(value));
```

Where production code genuinely needs to check a `Date` across frame boundaries, `Object.prototype.toString.call(v) === '[object Date]'` works everywhere — and that's not just a `jsdom` quirk. The exact same `instanceof Date` bug happens inside a **real Dynamics 365 form** when values cross between the main form frame and an embedded web resource iframe.

## What headless testing does *not* prove

A `jsdom` harness checks your logic, DOM rendering, event wiring, and Web API payloads fast. What it **doesn't** prove is that Dynamics 365 actually passes form context, user settings, CSS layout, or security-role-filtered data in the exact shape your stub assumed.

Always verify that seam in the real Dynamics host at least once. To do that without waiting on a full upload-and-publish cycle during development, two browser-side tools bridge the gap cleanly:

- **Chrome DevTools Local Overrides** for HTML and JavaScript web resources: intercept the live script response and serve your local file straight into the open Dynamics form.
- **Fiddler AutoResponder or Requestly** for PCF controls: redirect the hosted `bundle.js` request to your local build output while keeping the real Dynamics session, security roles, and form context intact.

Between `jsdom` for fast automated checks and local overrides for live-host verification, you rarely need to deploy half-finished code just to see if a change works.
