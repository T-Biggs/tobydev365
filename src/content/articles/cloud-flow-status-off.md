---
title: "When a cloud flow says it's off, but it isn't"
description: "A short note on a dead end: a production cloud flow listed as Off while it was running, a status dashboard that reported the same wrong answer, and why run history is a better signal than status."
pubDate: 2026-10-22
category: Field Note
tags: [power-automate, dataverse, monitoring, cloud-flows]
featured: false
code: ART-04
draft: false
---

This one doesn't have a tidy ending, but it's a trap worth knowing about.

## What I saw

A customer asked why one of their production cloud flows was turned off. In the cloud flows list it showed as **Off**. Open the flow itself, and it showed as **On**. Same flow, same environment, two different answers, depending on which screen you looked at.

That's an awkward conversation to have. Nobody wants to tell a customer "it depends where you look" when they ask whether their automation is running.

## The plan: just read it from Dataverse

Solution-aware cloud flows are stored in Dataverse as rows in the `workflow` table, with `category` set to `5` (modern flow) and `type` set to `1` (definition). Their state is the usual `statecode`:

| `statecode` | Meaning |
|---|---|
| 0 | Draft (off) |
| 1 | Activated (on) |
| 2 | Suspended |

Querying every solution-aware cloud flow through the Dataverse Web API (OData v4) takes one `GET`:

```http
GET /api/data/v9.2/workflows?$select=workflowid,name,statecode,statuscode,modifiedon&$filter=category eq 5 and type eq 1&$orderby=name asc
Prefer: odata.include-annotations="OData.Community.Display.V1.FormattedValue"
```

So my plan was simple: build a small HTML web resource inside the app that runs that query, reads every flow's `statecode` straight from Dataverse, and shows the true status of each one in a single list. No Power Automate portal needed, and no confusion between screens.

## Why it didn't work

The dashboard worked perfectly, and it was wrong in exactly the same way. It reported the flow as **Off**, because that's what Dataverse said.

So the list wasn't misreading anything. It was showing the stored state faithfully, and the stored state disagreed with what the flow itself was doing. Reading the same field more directly doesn't help when the field is the problem.

That's the lesson I'd pass on: **a status column only tells you what the platform has recorded, not what's actually happening.** If the two drift apart, every tool built on that column inherits the same answer, including the one you built to get around it.

I've raised it with Microsoft support, and the ticket is still open.

## A better signal: is it actually running?

The question the customer actually cares about isn't "what does the status say?" It's "is this flow doing its job?" For that, run history is a far better answer than status.

Solution-aware cloud flows can record their runs in Dataverse, in the **FlowRun** (`flowrun`) table. Each row holds the start and end time, the duration, the status (**Success**, **Failed** or **Cancelled**), the trigger type, any error code and message, and the lookup to the flow it belongs to (`_workflowid_value`). That's enough to answer:

- When did this flow last run?
- Did it succeed?
- Is it failing repeatedly, and with what error?

Fetching the recent runs for one flow looks like this:

```http
GET /api/data/v9.2/flowruns?$select=flowrunid,status,starttime,endtime,duration,triggertype,errorcode,errormessage&$filter=_workflowid_value eq <workflow-guid>&$orderby=starttime desc&$top=20
```

Or, to find every recent failure across the whole environment in one query:

```http
GET /api/data/v9.2/flowruns?$select=_workflowid_value,status,starttime,errorcode,errormessage&$filter=status eq 'Failed' and starttime ge 2026-10-21T00:00:00Z&$orderby=starttime desc
```

A flow that ran successfully ten minutes ago is on, whatever its status column says. A flow that's "on" but hasn't run in a week, when it normally runs hourly, is a problem, whatever its status says.

That's the next version of the dashboard: last run, last result and recent failures per flow, with `statecode` shown alongside rather than trusted on its own.

### Things to know about FlowRun before relying on it

Run history in Dataverse comes with a few conditions, all from Microsoft's documentation:

- **Solution flows only.** Flows outside a solution don't write their runs to Dataverse.
- **Kept for 28 days by default.** Retention is set per environment (via the environment's `FlowRun` time-to-live setting) and can be shortened or turned off altogether. If ingestion is off, the table is simply empty.
- **The flow owner needs read access to FlowRun.** If the primary owner can't read the table, their runs aren't stored — easy to miss when flows are owned by a locked-down service account or application user.
- **It isn't lossless.** The feed into Dataverse isn't transactional, so a few runs can go missing under load. A separate **FlowEvent** (`flowevent`) table signals some known gaps, but not all of them. The run history in the flow's own details page is the complete record.
- **Reading it counts against request limits**, even though writing it doesn't. Poll it on a sensible schedule with `$select` and a date filter rather than scanning the whole table.
- **Don't trigger a flow on FlowRun.** Every flow run writes a row, so a flow triggered by new `flowrun` rows will loop forever.

So it's a much better signal than status, but not a perfect one. For anything business-critical, I combine it with an explicit **heartbeat** from the flow itself:

1. Wrap the flow's main body in a `Scope` block, with a parallel failure branch (`Configure run after` set to *has failed* or *has timed out*) that logs the error and sends an alert.
2. On scheduled flows, update a single "last succeeded" timestamp row (or log entry) at the end of a clean run, and alert if that timestamp goes stale past the expected cadence.

That way you're alerted on silent stops *and* failures, without betting everything on a single platform status column.

## Takeaways

- **Two screens disagreeing can be real.** The flows list and the flow details page don't always agree on whether a flow is on.
- **Don't build monitoring on a single status field.** If that field is wrong, the monitoring is wrong in exactly the same way.
- **Watch behaviour, not state.** "When did it last run successfully?" is a more useful question than "is it switched on?"
- **Know your run history's limits** before you promise a customer it's complete.

I'll update this if Microsoft's answer turns up anything more specific.
