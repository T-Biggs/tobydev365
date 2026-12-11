---
title: "Control-plane state vs. execution telemetry: why workflow.statecode cannot monitor Power Automate"
description: "An operational field note on state drift in Dataverse cloud flows: why a flow can show Off while actively executing, why querying workflow.statecode directly inherits the same lie, and how to design reliable behaviour-based health monitoring."
pubDate: 2026-10-22
category: Field Note
tags: [power-automate, dataverse, monitoring, cloud-flows]
featured: false
code: ART-04
draft: false
---

Observability built on declared configuration state fails silently the moment the control plane drifts from runtime behaviour. In Power Platform, a recurring example of that drift occurs when a solution-aware cloud flow displays conflicting operational states across Microsoft's own portals—and proves why production monitoring must track observed execution rather than metadata flags.

## The symptom: split-brain flow status

In a live production environment, a critical cloud flow appeared as **Off** in the solution's cloud flows list, yet opening the flow's details page showed it as **On**—and it was actively processing events. Same flow, same environment, two contradictory answers from Microsoft's own UI.

From an operational governance perspective, ambiguous health reporting is worse than no reporting: stakeholders lose confidence in platform status screens, and support teams risk toggling live automation unnecessarily during triage.

## Why querying Dataverse directly fails the same way

Solution-aware cloud flows are represented in Dataverse as rows in the `workflow` table with `category = 5` (modern flow) and `type = 1` (definition), exposing activation via `statecode`:

| `statecode` | Meaning |
|---|---|
| `0` | Draft (Off) |
| `1` | Activated (On) |
| `2` | Suspended |

Retrieving all solution-aware cloud flow states via the Dataverse Web API (OData v4) is a single query:

```http
GET /api/data/v9.2/workflows?$select=workflowid,name,statecode,statuscode,modifiedon&$filter=category eq 5 and type eq 1&$orderby=name asc
Prefer: odata.include-annotations="OData.Community.Display.V1.FormattedValue"
```

The intuitive engineering workaround is to bypass the Power Automate portal UI entirely and surface `workflow.statecode` directly inside an in-app health dashboard.

In practice, that dashboard reproduced the exact same defect: it reported the running flow as **Off** because Dataverse itself held the stale `statecode = 0` value. The list view was not misrendering anything—it was faithfully reading an out-of-sync control-plane column.

This exposes a fundamental monitoring principle: **a metadata status column records intended platform state, not observed runtime execution.** When the control plane and execution engine diverge (an issue escalated to Microsoft Support), every downstream dashboard built on that column inherits the exact same blind spot.

## Moving from state checks to execution telemetry

The operational question that actually matters is never *"is the switch flipped?"*—it is *"did this automation run on schedule and complete cleanly?"* Answering that requires execution telemetry.

Solution-aware cloud flows can log run history directly into the Dataverse **FlowRun** (`flowrun`) table. Each row records start/end timestamps, duration, terminal status (`Success`, `Failed`, `Cancelled`), trigger type, error code/message, and the parent flow lookup (`_workflowid_value`).

Inspecting recent executions for a single flow:

```http
GET /api/data/v9.2/flowruns?$select=flowrunid,status,starttime,endtime,duration,triggertype,errorcode,errormessage&$filter=_workflowid_value eq <workflow-guid>&$orderby=starttime desc&$top=20
```

Scanning environment-wide failures within a defined window:

```http
GET /api/data/v9.2/flowruns?$select=_workflowid_value,status,starttime,errorcode,errormessage&$filter=status eq 'Failed' and starttime ge 2026-10-21T00:00:00Z&$orderby=starttime desc
```

A flow that completed cleanly ten minutes ago is healthy regardless of what `workflow.statecode` claims. Conversely, an hourly flow reporting `statecode = 1` with zero executions in a week is a production incident regardless of its "On" badge. Display `statecode` as secondary context alongside last-run timestamp, last outcome, and recent failure counts—never as the sole health indicator.

### Operational constraints of the `FlowRun` table

Before committing to `FlowRun` in a support SLA or customer monitoring pack, account for six documented platform constraints:

- **Solution-aware scope only:** Unmanaged flows created outside a solution do not write records to `flowrun`.
- **Configurable TTL (28 days default):** Retention is governed by the environment's `FlowRun` time-to-live policy and can be shortened or disabled completely. If ingestion is disabled, queries return an empty set without error.
- **Owner read privilege requirement:** The flow's primary owner must hold Read privilege on the `FlowRun` table for runs to be recorded—a frequent silent failure when flows are owned by tightly locked-down service accounts or application users.
- **Best-effort, non-transactional delivery:** Ingestion into Dataverse is not lossless under heavy load. The companion **FlowEvent** (`flowevent`) table flags certain ingestion gaps, but not all; the flow's native run-history pane remains the canonical audit log.
- **API entitlement impact:** While platform writes to `flowrun` do not consume entitlement limits, *reading* it does. Poll on a controlled schedule with explicit `$select` projections and strict date filters rather than scanning the table.
- **Infinite trigger-loop hazard:** Never register a cloud flow triggered by creation of `flowrun` rows—every execution generates another row, creating a self-amplifying loop.

## Closing the gap for business-critical flows: explicit heartbeats

Because `FlowRun` is best-effort rather than transactional, high-criticality automation warrants an explicit application-level telemetry pattern:

1. **Structured error capture:** Wrap the flow's core logic in a `Scope` action paired with a parallel failure branch (`Configure run after` set to *has failed* or *has timed out*) that writes structured error context to a dedicated log table or telemetry sink and raises an operational alert.
2. **Dead-man's-switch heartbeat:** For scheduled workflows, update a single `last_succeeded_on` watermark at the end of a clean run, and alert externally whenever that timestamp breaches the expected cadence threshold.

Combining `FlowRun` telemetry with an explicit failure branch and stale-heartbeat detection catches both noisy failures and silent stalls—without staking operational visibility on a single mutable status column.

## Architectural takeaways

- **Never rely on a single control-plane flag for operational health.** If the platform's stored state drifts, every dashboard built on it reports the same false signal.
- **Monitor observed behaviour, not declared state.** Recency of clean execution and failure rate are far stronger health signals than `statecode`.
- **Audit telemetry prerequisites before trusting absence of errors.** Verify solution membership, `FlowRun` retention, and flow-owner read permissions—otherwise an empty table looks indistinguishable from a quiet day.
- **Add explicit heartbeats to critical scheduled automation** so silent stalls trigger alerts just as reliably as unhandled exceptions.
