---
title: "Atlas"
tagline: "My toolkit for checking, fixing and releasing Dynamics 365 systems without the 3am panic — from the command line, a website, or an AI agent."
summary: "A .NET 10 toolkit I built for D365 delivery: a CLI that deploys solutions piece by piece, a read-only health-check site with alerts, an MCP endpoint so AI assistants can ask it questions, and an agent kit that takes work items to a draft PR."
status: Active
year: "2026"
stack: [".NET 10", "C#", "Dataverse", "Blazor", "MCP", "Grafana"]
highlight: "Plan → review → apply exactly what was reviewed · agent runs cut from $3.65 to $0.38 per item"
featured: true
order: 1
code: BLD-01
---

## Why I built it

When you look after several Dynamics 365 customers at once, you end up doing the same jobs again and again. Is this environment healthy? What's changed since last week? Can I deploy just this one plug-in without importing the whole solution? And what on earth does this ticket mean?

Every one of those jobs used to be a different script, a different portal or a lot of clicking. Worse, every one of them could quietly write to the wrong environment if I wasn't paying attention. I wanted one place to do all of it, with guard rails I couldn't forget to switch on.

## What it is

Atlas started life as a much smaller Dataverse CLI and kept growing. Today it's four things:

- **A CLI** that builds and deploys solutions one piece at a time — schema, plug-ins, web resources, PCF controls, Power Pages and settings.
- **A health-check website** that runs read-only checks across environments every night (or whenever I ask), keeps the results and pings me when something drifts.
- **An MCP endpoint** that exposes the same read-only tools to AI assistants, so an agent can ask Atlas a question instead of guessing.
- **An agent kit** — skills, agents and a guard hook — that takes a work item from a plain-language request to a refined story, a dev environment and a draft PR.

There's also a little Grafana + Postgres dashboard on the Mac mini under my desk. Every run sends it a log line, so I can see what got applied, what failed and how long it all took.

## The rules I don't bend

These are baked in, because I know I'll be tired one day:

- Reads run as the app. **Writes only ever run as a named person**, in dev, or through an approved release pipeline.
- If a "read-only" login can actually write, Atlas refuses to use it.
- Before touching production, you have to type the host name out. Annoying on purpose.
- Snapshots never store secrets, and people are counted, never named.
- Test records are clearly labelled and cleaned up after every run.

## Starting again, properly

The first version was Dataverse-shaped all the way down, which made it hard to grow. So I'm rewriting it around a **platform-neutral core** — check → build → plan → apply → test → record → release — with **providers** that plug in each platform, Dataverse first.

The bits I'm most pleased with:

- **You apply exactly what you reviewed.** `plan` writes a plan file; `apply` takes that file and its hash, re-checks the environment while holding the lock, and refuses if anything has moved underneath it.
- **One writer per environment.** A file lock keyed by environment means two agents (or me and an agent) can't write to the same place at once.
- **Strict config files.** Every unknown key gets flagged up front. I added this after an earlier version silently ignored two settings and shipped a button that was visible all the time. That one stung.
- **Architecture tests** that fail the build if any platform names or SDKs sneak into the core.

## What I learned

- **Measure agent runs before you try to make them cheaper.** Once I logged the cost of every work item, it was obvious where the money went. Runs went from about $3.65 to $0.38 each.
- **Git history is more honest than line blame.** To work out which work item owns an entry in a shared config file, the commit that added the related class file is the real answer.
- **File locks aren't the same everywhere.** On macOS and Linux, .NET reports a held lock as a raw error number (35 or 11), not the sharing-violation codes you get on Windows. That took a while to spot.
- **Build the UI last.** I made a desktop app that generated its forms from the CLI's own command list. It worked, but it was rough, and I realised the effort was better spent on the website everyone already uses — so I parked it.
