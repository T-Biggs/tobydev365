---
title: "Recent work: autumn 2026"
description: "What I've been up to lately — an ERP-to-CRM sync, letting AI agents loose on real work items, a portal security review, licensing, dashboards and a couple of tools I built for myself."
pubDate: 2026-11-30
category: Field Note
tags: [dynamics-365, power-pages, integration, ai-agents, tooling]
featured: false
code: ART-03
relatedBuild: atlas
draft: false
---

It's been a busy couple of months, so here's a quick look at what's been on my desk. A few of these deserve proper write-ups of their own, and they'll get them — this is the overview.

## Getting an ERP talking to Dynamics 365

The biggest piece of work this autumn was a sync from an ERP system into Dynamics 365, via a staging database in the middle.

I wanted it close to real time without touching the ERP itself, so the approach is simple: every few minutes, look at each record's last-modified timestamp and pull across only what changed, with a full extract now and again as a safety net. Triggers and change tracking were tempting, but both mean writing to the ERP, and my rule was that nothing ever does. It's a small rule that made a lot of decisions easy.

The integration tasks themselves I generate from code, by patching real exports, rather than building them in the vendor's drag-and-drop designer. Once you've got fifty near-identical tasks to maintain, you really don't want to be clicking.

## Letting AI agents loose on real work items

This one's been the most fun. I set up a loop where an agent takes a plain-language work item, turns it into a proper user story with acceptance criteria, builds it in a dev environment, reviews its own work and opens a draft PR.

The early runs worked, but they were expensive. What made the difference was logging every single run and actually looking at where the tokens went. Once I could see it, the fixes were fairly obvious, and the cost per work item dropped from about **$3.65 to $0.38**. Lesson learned: measure first, optimise second.

## A security review of a Power Pages site

I spent some time going through a Power Pages portal with a fine-tooth comb — strictly read-only. Web roles, every single table permission, Web API settings, security headers, and the secrets people leave lying around in site settings (there are always some).

I tried to make the output useful rather than scary: a ranked list of what to fix first, not a wall of findings nobody gets through.

## A customer portal and licensing

On the building side, I've been working on a Power Pages portal where customers can raise support requests and manage their licences, plus a licence-check core for Dataverse products. It works out access from a licence key or a Marketplace seat, and if a licence lapses it drops to read-only instead of falling over. Nobody likes being locked out of their own data.

## Health checks and dashboards

I built a read-only health-check site that keeps an eye on environments and shouts when something drifts. Alongside it, there's a Grafana dashboard running on a Mac mini under my desk that collects a log line from every run of my tools and agents. It's oddly satisfying watching the graphs fill up.

## Tools I built for myself

- A **Chrome side-panel extension** for day-to-day D365 work — form tools, record and metadata lookups, and a FetchXML / Web API runner — because I wanted everything I reach for in one place.
- A **desktop front end** for my command-line tooling that builds its forms straight from the CLI's own list of commands. It works, but I've parked it — more on that in the Atlas build write-up.

That's the round-up. If any of these sound useful, keep an eye on the feed — the deep dives are coming.
