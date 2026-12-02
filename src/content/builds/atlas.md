---
title: "Atlas"
tagline: "A .NET toolkit for checking, deploying and maintaining Dynamics 365 environments from the CLI, a web UI, or an AI agent."
summary: "A .NET 10 toolkit for D365 delivery: a CLI that deploys solution pieces individually, a read-only health-check site with alerts, an MCP endpoint for AI assistants, and an agent kit that takes work items to a draft PR."
status: Active
year: "2026"
stack: [".NET 10", "C#", "Dataverse", "Blazor", "MCP", "Grafana"]
highlight: "Plan → review → apply exact plan hash · agent runs cut from $3.65 to $0.38 per item"
featured: true
order: 1
code: BLD-01
---

## Why I built it

Looking after several Dynamics 365 environments means repeating the same handful of jobs all week: checking environment health, seeing what changed since the last release, pushing a single plug-in without importing a full solution, or unpicking a vague support ticket.

Those jobs used to be spread across separate scripts, portals and manual steps, and too many of them made it easy to point at the wrong environment by mistake. I wanted one toolkit that covered all of it, with safety checks built in rather than remembered.

## Where it started

Atlas began as a smaller Dataverse CLI that replaced a folder of per-project Python scripts. Those scripts re-uploaded and republished everything on every run, slept for fixed periods waiting for things to land, and sometimes left test records behind when they failed.

The first job was simply to stop doing work that didn't need doing:

| Deploy | New CLI | Old scripts |
|---|---|---|
| Web resources, nothing changed | 0.7 s | 11.3 s |
| Web resources, one file changed | 8.1 s | 10.8 s |
| Plug-in, nothing changed | 2.4 s | 4.1 s |
| Ribbon, nothing changed | 30 s | 137 s |
| Ribbon, label change | 78 s | 145 s |

Not everything got faster — one-off lookups were 0.1–0.3 s *slower*, thanks to .NET start-up and the SDK handshake. The big wins came from skipping unchanged components, not from doing the same work quicker. The same idea later took PCF deploys from about 152 seconds to 10, by uploading only the control files that had actually changed.

## What it covers

It's since grown into four parts.

### The CLI

The CLI builds and deploys solutions piece by piece: schema, plug-ins and their steps, web resources, PCF controls, Power Pages, ribbons, security roles and environment settings. Schema lives in YAML and is applied idempotently — a re-run reports `skip` for everything already in place.

It also has commands for the jobs around delivery:

- **Estate scans** that reverse-engineer an environment into a dated snapshot, so I can diff what changed between two points in time.
- **Ticket triage**, which gathers evidence from the environment, runs it through a set of rules, suggests a likely cause and drafts a reply.
- **Solution checks** — secret scans, component checks and drift detection before anything goes into a PR.

Every command works the same by hand or in a pipeline: `--json` output, real exit codes, no prompts when the input is redirected, and secrets read from environment variables. The CLI has around 2,500 unit tests.

### The health-check website

A Blazor site runs read-only checks across environments nightly or on demand, stores the results and sends an alert to Teams when something drifts. Admin actions are limited to an admin role, checked on the server and logged.

### The MCP endpoint

The same read-only tools are exposed over MCP, so AI assistants — in an editor, in a terminal or in Teams — can inspect an environment directly instead of guessing at its shape.

### The agent kit

A plugin of skills, agents and commands that takes a plain-language work item through story refinement, a dev build, a review and a draft PR. Two things keep it on a short leash:

- **A guard hook** checks every command an agent tries to run. Agents can only reach environments I've pinned for them, and a project's own settings can narrow that list but never widen it.
- **An OS-level sandbox** wraps every run, with network access limited to the pinned hosts, sign-in and package feeds.

Over a series of hardening rounds, the kit went from 12 of 14 test items passing to 14 of 14 inside the sandbox, and the reviewer went from catching 13 to 26 of 30 deliberately planted bugs (later reaching 28 of 30 once the review step was reworked). [Cutting AI agent runs from $3.65 to $0.38 per work item](/articles/agent-run-costs) covers how the cost per item came down.

### Run logging

Every run sends one JSON line to a self-hosted ingest API, stored in Postgres and shown in Grafana: runs, applies, environments, and drill-downs into a single run or work item. It's how I know what actually happened, rather than what I think happened.

## The plug-in step gap

One of the odder things about Dataverse is that you can't fully register a plug-in from the product itself.

A plug-in on its own does nothing. It needs **steps**: records that say "run this class on Update of Account, PreOperation, synchronously, only when these columns change", plus any pre- or post-images it reads. Out of the box, here's what the official tooling gives you:

- **The maker portal** lets you add a plug-in assembly to a solution and add steps that *already exist*. As far as I can find in Microsoft's documentation, there's no way to create a new step there.
- **The Power Platform CLI** has `pac plugin init` to scaffold a project and `pac plugin push` to upload code. But `push` needs the ID of an assembly or package that's already registered, so it only updates code — it doesn't create assemblies, steps or images.
- **The Plug-in Registration Tool** is the route Microsoft's docs point to. It's Microsoft's own, but it's a separate Windows-only desktop app (launched with `pac tool prt`, which is itself only available in the Windows build of the CLI). It also always registers into the system Default Solution — you then have to add each step to your own solution by hand, because adding the assembly doesn't bring its steps with it.
- **Visual Studio's Power Platform Tools** extension can register steps too, but that's Visual Studio on Windows again.

In practice, most people end up using the Registration Tool or a community tool like XrmToolBox — both Windows, both clicking through dialogs, and neither leaving anything you can review in a pull request. On a Mac, or in a build pipeline, there's no first-party option at all.

### How Atlas handles it

Under the hood, a step is just a row in the `sdkmessageprocessingstep` table, with images in `sdkmessageprocessingstepimage`. Anything that can call the Dataverse SDK can create them. So Atlas treats steps as source code:

- Steps and images are declared in a **registration file** in the repo, right next to the plug-in classes they belong to.
- `plugin deploy` uploads the package, then creates or updates each step and image through the SDK and adds them to the right solution — no Default Solution clean-up afterwards.
- Unchanged steps are **skipped**, so a re-run is cheap and safe.
- Removed steps are **pruned**, and in the right order: steps go first, then the class. (An earlier version did it the other way round, and the clean-up failed because Dataverse won't remove a class that still has steps pointing at it.)
- Because the registration is written down, it's easy to review the things that are easy to miss in a dialog: **filtering attributes** on every Update step, and an execution order set on purpose rather than left at the default.

It runs the same on macOS, Windows or a pipeline agent, and every step change shows up as a diff in the PR.

## Safety rules

A few constraints are enforced in code rather than left to habit:

- Reads run as the app identity. **Writes only run as a named user**, in dev, or via an approved release pipeline.
- Credentials are declared with an intent — read-only, maker or support. If a read-only credential turns out to have write permissions, Atlas refuses to run with it.
- Any action touching production requires typing the host name out in full.
- Never a full solution import into dev; changes go in piece by piece.
- Snapshots strip secrets and URL keys, and users are counted rather than named.
- Test records are clearly marked and deleted at the end of each run.

## Rewriting the core

The first version had Dataverse assumptions baked in everywhere — around 190 subcommands organised by component type and a single 77,000-line core library — which made it awkward to extend to anything else. I'm currently rewriting it around a **platform-neutral core** (`check → build → plan → apply → test → record → release`) with pluggable **providers**, starting with Dataverse.

### Design choices I'm happiest with

- **Apply matches the reviewed plan.** `plan` writes a plan file tied to a specific environment and its last-known state. `apply` takes that file and its SHA-256 hash, re-checks the environment while holding the lock, and refuses if the plan was re-pointed, is stale, or overlaps another target.
- **One writer per environment.** An OS-level file lock keyed by environment stops two agents, or me and an agent, from writing to the same place at once — across processes, not just threads.
- **Ordered lanes.** Plans run in a fixed order — code, metadata, steps, then deletes in reverse — and updates only carry what the intent file actually states, so they can't undo someone's hand edits.
- **Strict config validation.** Every unknown key is reported up front, all at once. I added this after an earlier version silently ignored two config properties and deployed a ribbon button that stayed visible everywhere.
- **Architecture tests.** The build fails if any platform names or SDK references leak into the core assembly.
- **Cancellation between operations only.** Ctrl+C stops at the next safe point rather than halfway through a write.

The Dataverse provider currently works offline — reading the solution as unpacked XML, planning against it and tracing changes back to work items — with around 540 tests.

## Notes from building it

- **Log costs before optimising.** Recording token usage per work item made the waste obvious straight away and brought runs down from about $3.65 to $0.38 each.
- **Fix the tool's output, not the prompt.** Most wasted agent calls came from output that left a gap — a silent skip, a hint with no file path, a warning that was actually expected.
- **Git history beats line blame for config ownership.** When several tickets append to the same shared config file, line blame points at the wrong one. The commit that introduced the related class file is a much more reliable way to trace ownership.
- **File locks behave differently across OSes.** On macOS and Linux, .NET surfaces a held lock as a raw errno (35 or 11) rather than the Windows sharing-violation codes, which took some digging to catch.
- **Leave the desktop UI until last.** I built a desktop front end that generated forms straight from the CLI's command metadata. It worked, but it was rough and duplicated effort better spent on the web UI, so I parked it.
