---
title: "When a cloud flow says it's off, but it's still running"
description: "A real-world support trap: a production cloud flow listed as Off while actively running, why reading workflow.statecode directly hits the same bug, and why run history and heartbeats are far better signals."
pubDate: 2026-10-22
category: Field Note
tags: [power-automate, dataverse, monitoring, cloud-flows]
featured: false
code: ART-04
draft: false
---

This one doesn't have a neat fix from Microsoft yet, but it's a support trap worth knowing before you build any flow monitoring around Dataverse status fields.

## What happened

A customer raised a support ticket asking why one of their production cloud flows had been turned off. Looking at the cloud flows list in the solution, it clearly showed **Off**. Open the flow itself, and the details page showed **On** — and it was still running normally. Same flow, same environment, two contradictory answers depending on which screen you opened.

From a support and customer-confidence perspective, that's an awkward conversation. Nobody wants to tell a client *"it depends which screen you look at"* when they're checking whether business-critical automation is active.

## The obvious fix: read the status straight from Dataverse

Solution-aware cloud flows live in Dataverse as rows in the `workflow` table, with `category = 5` (modern flow) and `type = 1` (definition). Their active state is stored in `statecode`:

| `statecode` | Meaning |
|---|---|
| `0` | Draft (Off) |
| `1` | Activated (On) |
| `2` | Suspended |

Querying every solution-aware cloud flow through the Dataverse Web API (OData v4) takes a single `GET`:

```http
GET /api/data/v9.2/workflows?$select=workflowid,name,statecode,statuscode,modifiedon&$filter=category eq 5 and type eq 1&$orderby=name asc
Prefer: odata.include-annotations="OData.Community.Display.V1.FormattedValue"
```

So the plan looked straightforward: put a clean HTML web resource inside the Dynamics app that queries `workflows` directly, reads every flow's `statecode`, and gives the customer one reliable status screen without jumping into the Power Automate portal.

## Why it didn't work

The dashboard worked as designed — and reported the exact same wrong answer. It showed the live flow as **Off**, because that's what Dataverse had stored in `statecode`.

The flows list wasn't misrendering anything; the stored state in Dataverse had drifted out of sync with what the flow runtime was actually doing. Reading the same field more directly doesn't help when the field itself is out of date. (We raised it with Microsoft Support.)

The takeaway is simple: **a status column only tells you what the platform recorded, not what's actually happening.** If those two drift apart, every dashboard built on that column inherits the exact same blind spot.

## A better signal: is it actually running?

When a customer asks *"is this flow on?"*, what they actually care about is *"is it doing its job?"* Run history answers that question far better than `statecode`.

Solution-aware cloud flows can log their runs into Dataverse in the **FlowRun** (`flowrun`) table. Each row stores start and end times, duration, result (`Success`, `Failed`, or `Cancelled`), trigger type, error code and message, and the lookup to the flow (`_workflowid_value`).

Fetching recent runs for one flow:

```http
GET /api/data/v9.2/flowruns?$select=flowrunid,status,starttime,endtime,duration,triggertype,errorcode,errormessage&$filter=_workflowid_value eq <workflow-guid>&$orderby=starttime desc&$top=20
```

Finding every recent failure across the whole environment in one query:

```http
GET /api/data/v9.2/flowruns?$select=_workflowid_value,status,starttime,errorcode,errormessage&$filter=status eq 'Failed' and starttime ge 2026-10-21T00:00:00Z&$orderby=starttime desc
```

A flow that completed cleanly ten minutes ago is working, whatever its `statecode` says. A flow showing "On" that hasn't fired in a week when it normally runs hourly is broken, whatever its `statecode` says. Showing last run time, last result, and recent failures — with `statecode` alongside as secondary context — gives users and support teams a much more honest view.

### Things to check before relying on `FlowRun`

Before promising a customer that `FlowRun` covers all their monitoring, watch out for six documented platform limits:

- **Solution flows only:** Flows created outside a solution don't write rows to `flowrun`.
- **28-day retention by default:** Retention is controlled per environment (`FlowRun` TTL) and can be shortened or turned off completely. If ingestion is off, the table simply comes back empty.
- **The flow owner needs Read access to `FlowRun`:** If the primary owner can't read the table, runs aren't recorded — very easy to miss when flows are owned by a tightly locked-down service account or application user.
- **It isn't 100% lossless:** The feed into Dataverse isn't transactional, so runs can occasionally go missing under load. The companion **FlowEvent** (`flowevent`) table flags some gaps, but the flow's own run history screen remains the complete log.
- **Reading it counts against API request limits:** Writing runs doesn't count against entitlements, but querying `flowrun` does. Poll on a sensible schedule with `$select` and a date filter rather than scanning the whole table.
- **Never trigger a flow on `FlowRun`:** Every flow run creates a row, so triggering a flow on `flowrun` creation puts the environment straight into an infinite loop.

## Adding an explicit heartbeat for critical flows

Because `FlowRun` isn't guaranteed lossless, business-critical scheduled flows are worth pairing with an explicit self-check:

1. Wrap the main flow logic in a `Scope` block, with a parallel failure branch (`Configure run after` set to *has failed* or *has timed out*) that logs the error and alerts support.
2. On scheduled flows, stamp a single "last succeeded" timestamp row at the end of a clean run, and alert if that timestamp goes stale past the expected schedule.

That catches both active failures and silent stalls without staking everything on a single platform status column.

## Takeaways

- **Two screens disagreeing in Power Platform can be real.** The flows list and the flow details page don't always agree on whether a flow is on.
- **Don't build monitoring on `statecode` alone.** If the stored state drifts, your custom status screen will be wrong in exactly the same way.
- **Check behaviour, not state.** *"When did it last succeed?"* is a much better operational question than *"is the switch on?"*
- **Check `FlowRun` permissions and retention** before assuming an empty query means zero failures.
