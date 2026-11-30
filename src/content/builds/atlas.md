---
title: "Atlas"
tagline: "One toolkit to check, fix and release Dynamics 365 / Power Platform systems safely — from the command line, a website, or an AI agent."
summary: "A .NET 10 toolkit for D365 delivery: a CLI for building and deploying solutions piece by piece, a read-only health-check site with alerts, an MCP endpoint so AI assistants can ask it questions, and an agent kit that takes work items to a draft PR."
status: Active
year: "2026"
stack: [".NET 10", "C#", "Dataverse", "Blazor", "MCP", "Grafana"]
highlight: "Plan → review → apply exactly what was reviewed · agent runs cut from $3.65 to $0.38 per item"
featured: true
order: 1
code: BLD-01
---

## Problem

Supporting several Dynamics 365 customers at once means the same jobs over and over: checking an environment is healthy, working out what changed, deploying one plug-in or web resource without a full solution import, and answering support tickets that arrive with no detail. Every one of those jobs was a different script, a different portal or a lot of clicking — and every one of them could write to the wrong environment.

## What it is

Atlas grew out of a smaller Dataverse CLI and now has four parts:

- **CLI** — builds and deploys solutions component by component: schema, plug-ins, web resources, PCF controls, Power Pages and settings.
- **Health-check website** — runs read-only checks across environments nightly and on demand, stores the results and sends alerts when something drifts.
- **MCP endpoint** — the same read-only tools exposed to AI assistants, so an agent can ask Atlas questions instead of guessing.
- **Agent kit** — skills, agents and a guard hook that take a work item from plain-language request to refined story, dev environment and draft PR.

A self-hosted Grafana + Postgres dashboard collects a log line from every run, so I can see what was applied, what failed and how long it took.

## Safety rules

- Reads run as the app; **writes run only as a named person**, in dev, or through an approved release pipeline.
- Read-only credentials are refused if the identity behind them can actually write.
- Production needs the host typed out before anything changes.
- Snapshots never store secrets, and people are counted, never named.
- Test records are clearly marked and cleaned up after every run.

## The rewrite: core and providers

The first version was Dataverse-shaped all the way down. The current rewrite splits it into a **platform-neutral core** — check → build → plan → apply → test → record → release — and **providers** for each platform, starting with Dataverse.

- **Apply exactly what was reviewed.** `plan` writes a plan file; `apply` takes that file and its hash, re-checks the environment's state while holding the writer lock, and refuses if anything moved.
- **One writer per environment.** An OS-level file lock keyed by environment stops two agents or CLI runs from writing at the same time.
- **Strict intent files.** Every unknown key is reported up front, after an earlier version silently dropped two settings and shipped a button that was always visible.
- **Architecture tests** make sure no platform names or SDKs leak into the core.

## What I learned

- **Measure agent runs before optimising them.** Logging cost per work item showed where the tokens went; the fixes took runs from about $3.65 to $0.38 each.
- **Git history beats line blame** for working out which work item owns a shared config entry — the commit that added the related class file is the honest answer.
- **Cross-platform file locks differ.** On macOS and Linux, .NET reports a held lock as the raw errno (35 or 11), not the Windows sharing-violation codes.
- **A UI is the last thing to build.** A desktop front end that generated its forms from the CLI's own command list worked, but the effort is better spent on the web site that everyone already uses.
