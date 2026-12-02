---
title: "Testing Dynamics 365 web resources and PCF controls without deploying"
description: "How to verify Dataverse HTML web resources and PCF bundles headlessly in Node with jsdom and a stubbed Xrm, the eval and cross-realm bugs to watch out for, and where local browser overrides take over."
pubDate: 2026-10-08
category: Deep Dive
tags: [dynamics-365, testing, pcf, web-resources, javascript]
featured: false
code: ART-02
draft: false
---

One of the slowest feedback loops in Dynamics 365 development is testing front-end changes. Edit a form script, HTML web resource or PCF control, build it, upload it, publish customisations, hard-refresh the browser, click back to the right record, and then find out you mistyped a column name.

It gets even harder when you want repeatable checks in a terminal, in CI, or from a coding agent that can't sign into an interactive browser session.

To tighten that loop, I run headless checks in Node using `jsdom`, a small stand-in `Xrm`, and (when I want real data) a bearer token against a dev environment. It runs in seconds instead of minutes, and catches most regressions before anything touches a browser.

## HTML web resources against live dev data

For an HTML web resource page, the setup is straightforward:

1. Load the HTML file and its scripts into `jsdom`.
2. Attach a minimal stand-in `Xrm` whose `WebApi` methods forward requests to a dev org using a bearer token from an existing CLI sign-in.
3. Wait for the page to render, then assert on the actual DOM: cards, rows, warning banners, empty states, and click handlers.
4. Delete any clearly labelled test records created during the check.

The key is wiring it as a normal `npm run check:page` script in the repo so anyone can run the exact same check before pushing.

### Don't make the stand-in `Xrm` too generous

The easiest trap when writing a mock `Xrm` is putting every helper you can think of onto `window.Xrm` and calling it a day. That hides real hosting bugs.

Inside Dynamics 365, an HTML web resource reaches `Xrm` differently depending on where it's hosted:

- **Embedded on a model-driven form:** the form script passes the context in via `control.getContentWindow()` (or the web resource reaches `parent.Xrm`).
- **Opened stand-alone (for example from the site map):** it loads `ClientGlobalContext.js.aspx` and calls `GetGlobalContext()`.

Crucially, an HTML web resource **cannot see globals defined by form scripts**. If your test harness dumps everything onto one shared `window`, tests pass locally and break the moment the page opens inside Dynamics. Mirror the real hosting path you actually deploy to, and keep the stand-in small (only the specific `Xrm.WebApi` calls and user settings, such as first day of week, that the page genuinely uses).

## Headless checks for PCF controls

PCF controls are even cleaner to test headlessly once built. Load the compiled bundle into `jsdom` with a mock `ComponentFramework.Context` and `notifyOutputChanged` callback. Outside a Dynamics host, the bundle exposes its control constructor on the global namespace, so you can instantiate it, call `init`, call `updateView`, trigger user interactions and inspect both the rendered DOM and the outgoing Web API calls.

This is especially useful for edge cases that are painful to set up by hand in a browser, such as **optimistic concurrency**:

- Simulate a record whose server state changed after the control loaded, trigger a save, and assert that the control refuses the write and shows a clear message.
- Repeat with unchanged server state and assert that the save goes through cleanly.

That kind of check takes under a second in Node and would take five minutes of two-tab juggling in a browser.

## Two pitfalls that bit me

Both of these look obvious once you've hit them once, and both waste an hour if you haven't.

### 1. Don't load scripts with strict-mode `eval`

My first harness read each `.js` file from disk and ran it with `eval` inside a strict-mode helper. Things immediately broke in confusing ways because strict-mode `eval` keeps top-level `let`, `const` and `function` declarations private to that `eval` call.

In a real browser page, separate `<script>` tags share the window's global scope. Loading scripts by injecting real `<script>` elements into the `jsdom` document (instead of `eval`) matches how the browser actually executes them.

### 2. Cross-realm `instanceof` and equality failures

Objects, arrays and `Date` instances created inside `jsdom` (or a Node `vm` context) come from a different JavaScript realm than your test runner. In Node assertions, that means:

- `value instanceof Date` returns `false` even when `value` is a valid `Date` from `jsdom`.
- Deep-equality checks in some assertion libraries fail on plain objects or arrays across realms.

The fix belongs in the test harness, not in production code: write a tiny helper that copies values back into the test realm (or check `Object.prototype.toString.call(v) === '[object Date]'` where needed).

It's worth knowing this isn't only a `jsdom` quirk. The exact same `instanceof Date` failure can happen inside a **real Dynamics 365 form** when a value crosses between the main form frame and an embedded web resource iframe.

## What headless testing does *not* prove

A `jsdom` harness checks your logic, DOM rendering, event wiring and Web API payloads, and it catches broken assumptions quickly. What it **doesn't** prove is that Dynamics 365 actually passes the context, user settings or form events in the shape your stand-in assumed.

Always treat that seam as unverified until it has run in the real host at least once.

When you want to test against the real Dynamics UI *without* waiting on a full deploy and publish, two browser-side shortcuts bridge the gap cleanly:

- **Chrome DevTools Local Overrides** for HTML and JavaScript web resources: intercept the live script response and serve your local file straight into the open Dynamics form.
- **Fiddler AutoResponder or Requestly** for PCF controls: redirect the hosted `bundle.js` request to your local build output while keeping the real Dynamics session, security roles and form context intact.

Between `jsdom` for fast automated checks and local overrides for live-host verification, you rarely need to deploy just to see whether a change works.
