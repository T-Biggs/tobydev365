---
title: "Moving cloud flows and workflows into plug-ins without changing what they do"
description: "Consolidating years of flows, classic workflows and scattered plug-in steps into one Dataverse plug-in package: a decision for every live item, a coverage check that fails the build, a read-only shadow run against production data, and why I ported the bugs too."
pubDate: 2026-12-21
category: Deep Dive
tags: [dynamics-365, dataverse, plugins, power-automate, dotnet, testing]
featured: false
code: ART-14
draft: false
---

Every long-lived Dynamics 365 environment ends up with its server logic spread out. Some of it is in a plug-in assembly, some in an older assembly nobody removed, some in cloud flows, some in classic workflows, and some only in form scripts, which means it only runs when someone has the form open. Each piece made sense when it was added. Together, nobody can say which thing writes a given column, or whether two things write it.

I recently took one of these on. The job was to move all the server-side logic into a single, structured plug-in package so overlaps could finally be seen. The first read of production found:

- **41 custom cloud flows** (26 unmanaged, 15 managed), not counting auto-generated journey flows and Microsoft's own
- **6 classic workflows**
- **24 active plug-in steps** across **6 assemblies**, some of them the same class registered from an old and a new assembly
- **17 custom form scripts**

That came to 119 live pieces of logic. This post is about how I moved them without breaking anything, and why the hardest decision turned out to be whether to fix the bugs on the way.

## What the first read turned up

Before writing any code I exported everything read-only: flow definitions, workflow XAML, plug-in steps with their images and filtering columns, custom APIs, business rules, form event handlers, and 90 days of flow run history. A few patterns came out straight away, and you'll probably find them in your own org too.

- **Copies that never got switched off.** Four versions of one import flow, three versions of a contact sync flow (one called "DO NOT RUN", still active), and test copies of a status flow. Two of the sync flows shared a trigger, so every contact change was posted to an external system twice.
- **Half-finished moves.** Two plug-ins had been moved into the main assembly in source control, but their steps still ran from the old assemblies. The new copies had no steps at all.
- **Code that was never registered.** One plug-in in the repo set a contact category from the parent account. It had never been registered, so the category only got set when someone opened the form.
- **Rules that only lived in the browser.** A "block bookings" flag on accounts was only checked by a form script. Portal bookings and imports ignored it.
- **Four writers for one total.** An event revenue total was recalculated by a plug-in, a manual flow, an unfiltered flow that fired on every registration change, and another flow on a related table.
- **A signed flow URL in a ribbon script.** Anyone who could load the script could start that flow.

None of this is unusual. It's simply what happens when logic is added in whichever tool is closest at the time.

## The plan: one decision per item, enforced by a test

The structure I settled on was simple. Every live item in production gets exactly one decision, written in a YAML file that sits next to the plug-in code:

| Decision | Meaning |
|---|---|
| `port` | Existing plug-in code moves into the new package, same behaviour |
| `replace` | A flow, workflow or old step re-implemented as a plug-in |
| `retire` | Not running today (disabled steps in dead assemblies) |
| `keep-flow` | Stays a flow: external HTTP call, mailbox trigger, schedule, or started by a person |
| `keep-email` | Stays a process because it sends email |
| `keep-rule` | Business rule stays; its columns still count as written |
| `keep-ux` | Form-only behaviour (visibility, required, notifications) that writes nothing |

Each entry names the plug-in class that takes it over and the columns it writes:

```yaml
- id: "flow:When a Registration is Created"
  decision: replace
  target: Example.Plugins.Registrations.AttendeePassPlugin
  writes: [example_pass.example_registrationid, example_pass.example_passtype]
  why: "Creates the attendee pass. As a plug-in it also covers API and import registrations."

- id: "flow:Contact Preferences - Sync (copy)"
  decision: keep-flow
  writes: []
  why: "Duplicate of the main sync flow. Kept as-is; the overlap is a follow-up."
```

The important part is that this file isn't documentation. A unit test reads it alongside the production inventory and the plug-in registration file, and `dotnet test` fails unless all of these hold:

- Every item in the production inventory has exactly one decision.
- Every `port` or `replace` decision names a plug-in class that exists and is registered.
- Every registered step and every plug-in class is the target of some decision, so nothing is orphaned or dead.
- No step is registered twice.
- Every Update step has filtering columns, unless its source had none (marked `unfiltered: true`).
- No column is written by two items that still run, unless both declare it in `sharedWrites`.
- Nothing writes a calculated, rollup or formula column.

The `sharedWrites` rule turned out to be the most useful one. Overlaps that exist today, like the manual flow and the plug-in that both write the event total, are declared on purpose so they stay visible. You can't accidentally add a third writer without the build telling you.

When production changes, the inventory is re-exported and rebuilt. Any new flow or step then fails the test until someone gives it a decision.

## Writing down what each flow actually does

Porting a flow means reading it properly: the trigger, its filter, every condition, every action, and what happens on the paths nobody tests. I had every flow, workflow, business rule and script written up as a spec before porting it, with the exact columns, formulas and odd cases. The spec ran to nearly 800 lines.

That spec is where the surprises came from:

- A flow that splits a group price evenly across linked registrations, rounding each share to the penny, so the shares can add up to a penny more or less than the price.
- A naming workflow whose output ended with a trailing space. Another flow wrote a choice column's *numeric value* into a name instead of its label.
- A flow that copied contact emails onto a record, and failed silently when the primary contact was empty but the secondary was set.
- A FetchXML condition using `ne true`, which also excludes rows where the column is empty, because null is never "not equal" to anything.
- A "last booking date" that took the start date of whichever registration was *created* most recently, not the latest event.

## The trap in `Depth`

One of the ported plug-ins had this at the top:

```csharp
if (context.Depth > 1) return;
```

It's a very common guard against a plug-in triggering itself. The problem is that registrations made by a custom API run at depth 2, because the API's own plug-in creates them. So every booking made through the portal was silently skipped, and the event total it maintained was wrong for portal bookings. On top of that, the step had no pre-image registered, so a Delete exited early and never reduced the total either.

Microsoft's docs are blunt about this: don't take any dependency on `Depth` in business logic, because the same operation can reach your plug-in by a different path at any time. If you need to stop a plug-in re-triggering itself, use a once-per-operation marker in `SharedVariables`, or better, filtering attributes and a check that the value actually changed.

## Porting a flow into a plug-in faithfully

A few rules kept the ports honest:

- **Same timing as the source.** Cloud flows and background workflows ran asynchronously, after the save. Their replacements run as **async post-operation** steps. Real-time workflows were synchronous, so they become synchronous steps. Moving async logic into the save transaction is a behaviour change: errors would now block the save and the user waits for it.
- **Same trigger shape.** If the flow fired on any change to the row, the plug-in's Update step has no filtering columns either, and the coverage file says so. If you add filters you have changed when the logic runs.
- **Same-record writes go on the Target.** Where a flow updated the record that triggered it, the plug-in sets the value on the Target in pre-operation instead. Same result, without a second update and a second round of triggers.
- **Narrow images.** Production captured every column in most step images. The new registration lists only the columns each plug-in reads.
- **Keep the public surface.** Custom API names, parameters and error formats stay the same, so the portal back end and the ribbon buttons calling them don't change.

## Strict port, or fix the bugs on the way?

Once the ports were written I had a list of behaviours that were plainly defects: the depth skip, the missed deletes, the double sync, the unchecked block flag, the trailing space. Fixing them during the port is tempting. My first version did: totals that update on delete and on moving a registration to another event, a paid flag that is true if *any* payment succeeded rather than the last one processed, block-bookings enforced on the server.

Then I reverted to a strict port, every quirk included. The reasoning:

- **You can't tell a port bug from a fix.** If the new code disagrees with production, you need to know whether that's a mistake in the port or an intended change. If you've changed behaviour on purpose in twenty places, every difference becomes an argument.
- **Users rely on the quirks.** Staff had been entering a whole table price on one registration and 0 on the rest, because the old split flow had stopped running months ago. A "fixed" split would have rewritten hundreds of registrations into even shares nobody wanted.
- **One change at a time is reviewable.** After cutover, each fix becomes its own small, testable change with its own sign-off.

So every quirk is now listed in the plug-in's class header, in the coverage file, and in the cutover document, as a note rather than a fix. The tests assert today's behaviour, quirks included. Duplicate and test flows stay as flows (`keep-flow`) so the overlap check keeps showing them. Form-only rules stay form-only.

## The shadow run: proving it against real data

The coverage check proves the declarations line up. It doesn't prove the behaviour matches, because the unit tests run against in-memory fakes, and fakes are optimistic. The `ne true` null behaviour above is one example. Another: empty values come back from Dataverse as missing attributes, not as nulls.

So I built a shadow run. It connects to production, reads real records, and runs the new plug-ins' own code on my machine against them. The plug-ins are handed a wrapper around the real service that passes reads through and records writes instead of sending them:

```csharp
public sealed class DryRunService(IOrganizationService real) : IOrganizationService
{
    public List<Change> Changes { get; } = new();

    public Entity Retrieve(string entity, Guid id, ColumnSet cols) => real.Retrieve(entity, id, cols);
    public EntityCollection RetrieveMultiple(QueryBase query) => real.RetrieveMultiple(query);

    public void Update(Entity e)
    {
        var current = real.Retrieve(e.LogicalName, e.Id, new ColumnSet(e.Attributes.Keys.ToArray()));
        foreach (var (column, proposed) in e.Attributes)
            if (!Equals(Normalise(current.GetAttributeValue<object>(column)), Normalise(proposed)))
                Changes.Add(new Change("update", e.LogicalName, e.Id, column, current[column], proposed));
    }

    public Guid Create(Entity e) { Changes.Add(Change.Created(e)); return Guid.NewGuid(); }
    public void Delete(string entity, Guid id) => Changes.Add(Change.Deleted(entity, id));
    // Associate, Disassociate and Execute are recorded the same way.
}
```

A unit test proves that no create, update, delete, associate or other request ever reaches the inner service. The output is a `report.md` and a `changes.csv` of every column the new code would change and from what to what.

Each difference is one of two things: an existing production error that the new code would correct, or a mistake in the port. You go through them before cutover, not after.

### What it caught

It caught two of my own mistakes that unit tests had passed:

- **A naming plug-in would have overwritten names staff had typed by hand.** The old flow only ran in one case; my port ran on every update.
- **"Last booking date" would have cleared the date on 85 contacts and moved it earlier on 55.** My port counted registrations differently from the workflow.

It also showed how far production had drifted, which nobody knew:

- Event revenue totals that still included superseded registrations. One showed about £81k stored against about £35k from live registrations.
- Pass totals with negative "remaining" counts, because the flow that maintained them never handled deletes or moves.
- 27 registrations with a succeeded payment still marked unpaid.
- Most contacts with no category, because the plug-in that set it was never registered.
- Hundreds of consent rows with a matching contact but no link.

Attendee passes, P&L records and legacy rates matched production exactly, which was just as useful to know.

A plug-in only corrects a record the next time that record changes, so drift like this needs a one-off backfill at cutover, planned and signed off separately.

### What the shadow run doesn't see

It's the best single check, but it isn't everything. Things still outside it:

- **Speed.** Logic that used to run in a background flow now runs inside the save. A 500-row import recalculates an event total 500 times. Load-test an import and a large booking in a dev copy before going live.
- **Writers outside the inventory.** Integrations writing through the Web API as an application user don't appear in any flow or step list. The audit history, counted per user and per application user, is how unknown writers show up.
- **Rollups refresh on a schedule.** Plug-ins and processes read the last *calculated* value of a rollup column, which the system job updates incrementally, hourly by default. If a new plug-in sums a rollup, its result is only as fresh as that job.
- **Reads still cost.** The shadow run does a lot of reads, and they count towards the environment's API limits. Run it outside office hours and keep the per-check limits sensible.

## Cutover order matters

New plug-in steps are enabled as soon as they're registered. If you deploy the package in office hours and switch the flows off afterwards, both run for a while. The cutover document therefore pairs every change:

1. Deploy the package with the new steps disabled, or in a quiet window.
2. Re-point the existing custom APIs to the new plug-in types, keeping their names and privileges.
3. For each row in the swap table, disable the old step or flow **in the same minute** the new step goes on.
4. Only then delete the old assemblies, which by now have no enabled steps.
5. Run the live checks: the same actions in the app, compared with what production did before.

Some items need trimming rather than switching off. One flow both set a flag and sent an alert email. The flag moved to a plug-in, so the flow kept its email and lost its update action, leaving the flag with one writer.

## Key takeaways

- **Inventory first, from production, not from source control.** The repo and the environment had drifted apart: unregistered code, steps running from old assemblies, flows nobody remembered.
- **Make coverage a failing test, not a spreadsheet.** One decision per item, declared writes, and a build that breaks when something is missing, orphaned or writing a column twice.
- **Don't trust `Depth`.** Any logic that depends on it will skip work when the call path changes.
- **Port strictly, fix later.** It's the only way to tell a port mistake from an intended change, and users often depend on the quirks.
- **Shadow-run against real data before cutover.** Unit tests against fakes passed code that would have rewritten hundreds of real records.
