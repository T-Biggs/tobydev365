---
title: "When a cloud flow says it's off, but it isn't"
description: "A short note on a dead end: a production cloud flow listed as Off while it was running, a status dashboard that reported the same wrong answer, and why run history is a better signal than status."
pubDate: 2026-12-01
category: Field Note
tags: [power-automate, dataverse, monitoring, cloud-flows]
featured: false
code: ART-07
draft: false
---

This one doesn't have a tidy ending, but it's a trap worth knowing about.

## What I saw

A customer asked why one of their production cloud flows was turned off. In the cloud flows list it showed as **Off**. Open the flow itself, and it showed as **On**. Same flow, same environment, two different answers, depending on which screen you looked at.

That's an awkward conversation to have. Nobody wants to tell a customer "it depends where you look" when they ask whether their automation is running.

## The plan: just read it from Dataverse

Solution-aware cloud flows are stored in Dataverse as rows in the `workflow` table, with `category` set to 5. Their state is the usual `statecode`:

| `statecode` | Meaning |
|---|---|
| 0 | Draft (off) |
| 1 | Activated (on) |
| 2 | Suspended |

So my plan was simple: build a small HTML web resource inside the app that reads every flow's `statecode` straight from Dataverse, and shows the true status of each one in a single list. No Power Automate portal needed, and no confusion between screens.

## Why it didn't work

The dashboard worked perfectly, and it was wrong in exactly the same way. It reported the flow as **Off**, because that's what Dataverse said.

So the list wasn't misreading anything. It was showing the stored state faithfully, and the stored state disagreed with what the flow itself was doing. Reading the same field more directly doesn't help when the field is the problem.

That's the lesson I'd pass on: **a status column only tells you what the platform has recorded, not what's actually happening.** If the two drift apart, every tool built on that column inherits the same answer, including the one you built to get around it.

I've raised it with Microsoft support, and the ticket is still open.

## A better signal: is it actually running?

The question the customer actually cares about isn't "what does the status say?" It's "is this flow doing its job?" For that, run history is a far better answer than status.

Solution-aware cloud flows can record their runs in Dataverse, in the **FlowRun** table. Each row holds the start and end time, the duration, the status (**Success**, **Failed** or **Cancelled**), the trigger type, any error code and message, and the ID of the flow it belongs to. That's enough to answer:

- When did this flow last run?
- Did it succeed?
- Is it failing repeatedly, and with what error?

A flow that ran successfully ten minutes ago is on, whatever its status column says. A flow that's "on" but hasn't run in a week, when it normally runs hourly, is a problem, whatever its status says.

That's the next version of the dashboard: last run, last result and recent failures per flow, with status shown alongside rather than trusted on its own.

### Things to know about FlowRun before relying on it

Run history in Dataverse comes with a few conditions, all from Microsoft's documentation:

- **Solution flows only.** Flows outside a solution don't write their runs to Dataverse.
- **Kept for 28 days by default.** Retention is set per environment, and can be shortened or turned off altogether. If ingestion is off, the table is simply empty.
- **The flow owner needs read access to FlowRun.** If the primary owner can't read the table, their runs aren't stored.
- **It isn't lossless.** The feed into Dataverse isn't transactional, so a few runs can go missing. A separate **FlowEvent** table signals some known gaps, but not all of them. The run history in the flow's own details page is the complete record.
- **Reading it counts against request limits**, even though writing it doesn't.
- **Don't trigger a flow on FlowRun.** Every flow run writes a row, so a flow triggered by new FlowRun rows will loop forever.

So it's a much better signal than status, but not a perfect one. For anything critical, I'd also have the flow itself report in, for example by writing a heartbeat row or sending an alert when it fails, so the check doesn't depend on a single feed.

## Takeaways

- **Two screens disagreeing can be real.** The flows list and the flow details page don't always agree on whether a flow is on.
- **Don't build monitoring on a single status field.** If that field is wrong, the monitoring is wrong in exactly the same way.
- **Watch behaviour, not state.** "When did it last run successfully?" is a more useful question than "is it switched on?"
- **Know your run history's limits** before you promise a customer it's complete.

I'll update this if Microsoft's answer turns up anything more specific.
