---
title: "Recent work: autumn 2026"
description: "A closer look at what's been on my desk lately: a Sage 200 to Dynamics 365 sync, an AI agent delivery loop, a Power Pages security review, product licensing, monitoring and a few personal tools."
pubDate: 2026-11-30
category: Field Note
tags: [dynamics-365, power-pages, integration, ai-agents, tooling]
featured: false
code: ART-01
relatedBuild: atlas
draft: false
---

It's been a full couple of months, so here's a round-up of what I've been working on — with a bit more of the detail than I'd normally put in an overview. A few of these will still get proper write-ups of their own later.

## Syncing Sage 200 into Dynamics 365

The largest project this autumn has been syncing **on-premises Sage 200** into **Dynamics 365 in the cloud**, using a **third-party integration platform** to do the heavy lifting in between.

### The shape of it

Nothing about this is a native Microsoft integration. Sage 200 runs on a SQL Server inside the customer's own network, Dynamics 365 runs online, and the bridge between them is a commercial integration platform installed on a server on-site. That platform is the only piece that talks to both sides.

Data moves in two hops:

1. **Sage → staging.** Stored procedures read Sage through read-only, no-lock views and write into a staging database on the same on-premises SQL Server. The customer has several Sage companies, and each one is extracted the same way.
2. **Staging → Dynamics 365.** An integration task loops over the rows waiting to go, pushes each one to Dynamics 365 through the platform's CRM connector, and marks it as processed or failed back in staging.

I went through staging rather than straight from Sage to the cloud for a few reasons:

- **It stores the Dynamics 365 record IDs.** Once a row has been created, every later update goes straight to the right record without a search.
- **It's restartable per row.** If the connection drops halfway through, the next run carries on from where it stopped rather than starting again.
- **Errors stay on-site.** Failures are logged in staging with the reason, and a set of monitoring views shows what's pending, stuck or failed — all queryable with plain SQL, without needing to open the integration platform at all.
- **It matched how the customer already worked.** Their existing integrations used the same pattern, so it was familiar to the people who'd be supporting it.

### The constraint

Sage is the system of record, and the one rule I set at the start was that **nothing ever writes to it**. That ruled out database triggers and change tracking straight away — both would have given near-instant updates, but both mean changing Sage's databases, which brings upgrade and support risk I didn't want to own.

### How the sync works

The first version ran the whole chain once an hour. The extract itself only took seconds; the hour was purely the schedule. So I replaced it with a cheap "anything changed?" check at the start of every run:

- Every five minutes, a single query looks at the newest last-modified timestamp across six tables: customer accounts, orders and order lines, invoices and invoice lines, and the customer ledger (so payments count as a change too).
- If nothing has moved, the task ends in about a second.
- If something has, the extract runs from a stored **watermark minus a ten-minute overlap**, and the CRM side pushes only those rows.
- An application lock means a second run that starts while one is still going simply reports "busy" and stops.
- A **full extract** still runs nightly as a safety net.

That safety net turned out to matter more than I expected. Overdue balances change when a due date passes, even though nobody has edited the record — so no timestamp moves. On one night, six accounts changed with no edits at all. Only the full extract catches that.

### Building the tasks in code

The integration platform has a drag-and-drop designer, and I didn't want to build fifty near-identical tasks by hand in it. Instead I generate them from code:

- Export a real, working task and use it as a template.
- Change only the parts I actually author — names, SQL, scripts, field mappings, file paths — and write everything else back untouched. That avoids having to decode every built-in step's binary settings.
- Before making any edit, prove the generator can rebuild the original **byte for byte**. If it can't, I don't trust its edits either.

The step scripts live as plain files in Git, so a mapping change is a reviewable diff rather than a hunt through dialog boxes.

## Running AI agents on real work items

I've also been testing a loop where an agent takes a plain-language work item, refines it into a user story with acceptance criteria, builds the change in a dev environment, reviews it and opens a draft PR. It runs against throwaway test backlogs — asset maintenance, equipment loans, visitor management — with mistakes deliberately planted for the reviewer to find.

### Where the money went

The early runs worked, but at **$3.65 per work item** they were too expensive to use routinely. Logging every run and breaking it down step by step made the reasons fairly clear:

- Every single call started with about 58k tokens of context — user-level plugins and skills, plus a 23 KB instructions file — before the agent had done anything.
- Two of the steps had no model set, so they quietly ran on the largest, most expensive one.
- Around 40 of the 56 calls in a typical build were mechanical: looking up help text, retrying formulas, exporting form XML, editing it and putting it back.

### What brought it down

| Step | Start | Round 1 | Round 2 |
|---|---|---|---|
| Refine | $0.15 | $0.16 | $0.008 |
| Build to approval | $0.66 | $0.16 | $0.08 |
| Build after approval | $2.29 | $0.50 | $0.28 |
| Review | $0.55 | $0.15 | $0.015 |
| **Total** | **$3.65** | **$0.97** | **$0.38** |

The changes that made the biggest difference:

- **Stripping headless runs back to what they need.** Excluding personal plugins and unused tools cut about 40% from every step; trimming tool definitions alone took a call from 36k to 15k tokens.
- **Right-sizing models.** Refine and review moved to the smallest model — around ten times cheaper, and it still found 28 of the 30 planted bugs. A mid-size model became the default for building.
- **Moving deterministic work into the CLI.** Anything that doesn't need judgement — checking a change file, applying it, finishing up — became a single command instead of a dozen agent calls.
- **One approval gate per item** instead of stopping and resuming several times.

On the later test backlogs, items averaged around **four minutes and five cents each**, with roughly 17 items an hour when several run side by side.

### What I learned

The most useful lesson was that **most wasted agent calls come from tool output that leaves a gap** — a step that silently skips something, a hint without a file path, a dry-run warning that's actually expected. Fixing the tool's output helped far more than rewording the prompt.

The second was that **losing an item costs more than any slow step**. Several runs stopped because a sync picked up a tiny unrelated difference and the agent paused to ask about it. Now each run commits only its own item's files and sets everything else aside.

Every run also happens in an OS-level sandbox, with network access limited to the environments I've pinned for it.

## Power Pages security review

I carried out a read-only security review of a Power Pages site, working through web roles, every table permission, Web API settings, response headers, authentication settings and site settings.

The deliverable was a short, ranked fix list rather than a huge audit dump, so the highest-risk issues could be closed first. Without going into that site's specifics, these are the things I'd now check on any portal:

- **Secrets in site settings.** Client secrets and webhook keys stored as plain-text site settings are readable by anyone with read access to that table — even when a "use Key Vault" setting is switched on.
- **Global-scope read permissions** on tables that hold personal data. If a contact-scoped permission already covers "my own records", a global one on top can expose everyone else's through lists or Liquid.
- **CORS and framing headers.** A wildcard origin combined with credentials, or `frame-ancestors *` in the CSP, quietly overrides the protection you think you've got from `X-Frame-Options`.
- **Token validation.** OpenID Connect settings with issuer or audience validation turned off.
- **Rules that only exist in JavaScript.** Anything enforced only on the client can be skipped; pricing and eligibility rules belong on the server.
- **Query strings in FetchXML.** Values from the URL concatenated into a query without escaping.
- **Leftovers.** Duplicate pages without page rules, dead templates and duplicated settings all widen the surface for no benefit.

## Customer portal and product licensing

On the build side, I've been working on a Power Pages portal for support requests and licence management, alongside a licensing core that Dataverse products install first.

The licence check runs in a fixed order:

1. **A signed licence key** for this tenant that covers the product. Keys are signed tokens carrying the licence number, tenant ID, products, seat counts and expiry; only the public half of the signing key ships inside the plug-in. Expired keys get a **14-day grace period**.
2. **A Marketplace seat** — the user holds one of the product's plans.
3. Otherwise, **read-only**. Saves are blocked with a clear message, but viewing, exporting and deleting still work, and no data is ever removed.

An admin page shows licence status and flags keys that end within 30 days. Behind it are 16 unit tests for the rules and 14 live checks covering valid, tampered, wrong-tenant, expired, grace-period and uncovered-product cases.

## Health checks and run logging

I put together a read-only health-check site that watches environments nightly and flags drift. Alongside it, every tool and agent run now sends a single JSON line to a small ingest API on a Mac mini. The lines go into Postgres and feed five Grafana dashboards: runs, applies, environments, and drill-downs for a single run or a single work item.

It's all self-hosted. The ports are bound to localhost and published over my private network only, and the database is backed up nightly with two weeks kept. Having a clear history of what ran, what changed and what broke has already paid for itself more than once.

## Smaller tools

### A Chrome side-panel extension

I wanted one extension for day-to-day D365 work instead of half a dozen. It's Manifest V3 and plain JavaScript with no build step, and has four tabs:

- **Form** — logical names, unlock fields, show hidden ones, highlight changes, copy IDs.
- **Record** — values, columns and choices for the open record.
- **Query** — FetchXML and Web API GET requests, with paging and CSV export.
- **Environment** — org, version, user, roles, teams and solutions.

It runs its code inside the page itself, so it can see the form's client API and reuse the signed-in user's session — there's no authentication code in the extension at all. Queries are GET-only on purpose, and the few write actions are guarded: on anything that looks like production, you type part of the host name before it'll save. More detail in the [D365 Side Panel build note](/builds/d365-side-panel).

### A desktop UI for my CLI

This one builds its forms dynamically from the CLI's own list of commands and runs the installed CLI as a child process, so all of its existing safety checks still apply. Dry run is ticked by default. It works on macOS and Windows, though I've put it on hold — more on why in the [Atlas build note](/builds/atlas).

---

That's most of it for autumn. Several of these now have their own deep dives: [Syncing on-premises Sage 200 into Dynamics 365 without ever writing to Sage](/articles/sage-200-to-dynamics-365), [Cutting AI agent runs from $3.65 to $0.38 per work item](/articles/agent-run-costs), and [Seven things I check first in a Power Pages security review](/articles/power-pages-security-checklist).
