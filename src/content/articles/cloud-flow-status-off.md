---
title: "Cloud flow shows Off, still runs: why workflow.statecode can't be trusted for monitoring"
description: "The flows list said Off, the details page said On, and the flow was running. A dashboard reading workflow.statecode straight from Dataverse inherited the same wrong answer. Why run history in the FlowRun table is the better signal, and its documented limits."
pubDate: 2026-10-22
updatedDate: 2026-12-21
category: Field Note
tags: [power-automate, dataverse, monitoring, cloud-flows]
featured: false
code: ART-04
draft: false
---

```text
Solution → Cloud flows list:  Off
Flow details page:            On
Run history:                  running normally
```

Same flow, same environment, two answers depending on which screen you open. It came in as a support ticket asking why a production flow had been turned off. It hadn't been. There's no fix from Microsoft for this yet, but it's worth knowing before you build any monitoring on a Dataverse status column.

## Where the state lives

Solution-aware cloud flows are rows in the `workflow` table with `category = 5` (modern flow) and `type = 1` (definition). The on/off state is `statecode`:

| `statecode` | Meaning |
|---|---|
| `0` | Draft (Off) |
| `1` | Activated (On) |
| `2` | Suspended |

Every solution-aware flow's state is one `GET`:

```http
GET /api/data/v9.2/workflows?$select=workflowid,name,statecode,statuscode,modifiedon
    &$filter=category eq 5 and type eq 1&$orderby=name asc
Prefer: odata.include-annotations="OData.Community.Display.V1.FormattedValue"
```

My plan was to put an HTML web resource in the app that runs that query and gives support one status screen, without sending anyone to the Power Automate portal.

## Why that didn't help

The dashboard worked and reported the same wrong answer: **Off**, because that's what Dataverse had in `statecode`.

So the flows list wasn't misrendering anything. The stored state had drifted from what the flow runtime was actually doing. Reading the field more directly doesn't help when the field is out of date. That's observed, not documented, and I've raised it with Microsoft Support.

The point: a status column tells you what the platform recorded, not what's happening. Every dashboard built on it inherits the same blind spot.

## Check behaviour, not state

"Is this flow on?" usually means "is it doing its job?". Run history answers that.

Solution-aware flows can write their runs to the `flowrun` table: start and end times, duration, `status` (`Success`, `Failed`, `Cancelled`), trigger type, error code and message, and the lookup to the flow (`_workflowid_value`). Microsoft documents it in [Manage cloud flow run history in Dataverse](https://learn.microsoft.com/power-automate/dataverse/cloud-flow-run-metadata); it's stored in an elastic table.

Recent runs for one flow:

```http
GET /api/data/v9.2/flowruns?$select=flowrunid,status,starttime,endtime,duration,triggertype,errorcode,errormessage
    &$filter=_workflowid_value eq <workflow-guid>&$orderby=starttime desc&$top=20
```

Recent failures across the environment:

```http
GET /api/data/v9.2/flowruns?$select=_workflowid_value,status,starttime,errorcode,errormessage
    &$filter=status eq 'Failed' and starttime ge <since-utc>&$orderby=starttime desc
```

A flow that succeeded ten minutes ago is working, whatever `statecode` says. A flow showing On that hasn't fired in a week when it normally runs hourly is broken, whatever `statecode` says. So the screen I'd build shows last run, last result and recent failures, with `statecode` as secondary context.

## FlowRun's documented limits

All from the [Learn page above](https://learn.microsoft.com/power-automate/dataverse/cloud-flow-run-metadata#known-limitations):

| Limit | What it means for monitoring |
|---|---|
| Solution flows only | Flows created outside a solution write nothing |
| 28-day default retention | Set by `Organization.FlowRunTimeToLiveInSeconds` (default 2,419,200). Setting it to `0` stops ingestion, and the table just comes back empty |
| Owner needs Read on `flowrun` | If the flow's primary owner can't read the table, runs aren't stored. `flowevent` logs `ElasticTableNoRoleForUser`. Easy to miss with locked-down service accounts and application users |
| Not lossless | The ingestion stream isn't transactional. `flowevent` (`EventType` = `FlowRunIngestion`) flags some gaps, not all. The flow's own run history in the portal is the complete log |
| Reads count against API limits | Writing runs doesn't count against entitlements; querying does. Poll on a schedule with `$select` and a date filter |
| Don't trigger on it | Every run creates a row, so a flow triggered on `flowrun` changes loops forever |

## A heartbeat for critical flows

Because `flowrun` can drop rows, I pair business-critical scheduled flows with their own check:

1. Wrap the main logic in a `Scope`, with a parallel branch whose `Configure run after` is *has failed* or *has timed out*. That branch logs the error and alerts support.
2. At the end of a clean run, stamp a single "last succeeded" row. Alert if it goes stale past the expected schedule.

That catches active failures and silent stalls without trusting one platform column.

## If you hit this

1. **Believe it can be real.** The flows list and the details page can disagree about whether a flow is on.
2. **Don't build monitoring on `workflow.statecode` alone.** If it drifts, your screen is wrong the same way.
3. **Ask "when did it last succeed?"** Query `flowruns` by `_workflowid_value`, newest first.
4. **Before trusting an empty `flowrun` result,** check `FlowRunTimeToLiveInSeconds`, the owner's Read privilege on `flowrun`, and `flowevent` for ingestion gaps.
5. **Add a heartbeat row to anything critical.**
