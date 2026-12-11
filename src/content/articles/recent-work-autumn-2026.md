---
title: "Autumn 2026 round-up: ERP sync, agent costs, portal security and tooling"
description: "A round-up of what's been on my desk this autumn — syncing on-premises Sage 200 into Dynamics 365, measuring AI coding agent costs, reviewing Power Pages security, licensing lessons, and streamlining internal tools."
pubDate: 2026-12-01
category: Field Note
tags: [dynamics-365, power-pages, integration, ai-agents, tooling]
featured: false
code: ART-09
relatedBuild: atlas
draft: false
---

Autumn 2026 was a busy mix of client delivery, portal reviews, and building better tooling for day-to-day Dynamics 365 work. Here is a quick round-up of what worked, what took a few iterations, and one side project I decided to retire.

## Syncing on-premises Sage 200 into Dynamics 365

The biggest project this autumn was syncing multi-company on-premises **Sage 200** (customers, orders, and invoices) into **Dynamics 365 Online** via a third-party on-site integration platform — without ever writing back to Sage.

What actually made it reliable were the practical basics: agreeing tricky multi-company mapping rules up front, reading Sage strictly through read-only `NOLOCK` views so live staff aren't blocked, staging rows locally with stored Dataverse GUIDs and column hashes, running a short-interval watermark check backed by a nightly full pass (crucial for catching overdue balances that shift purely because a due date passes), and logging failures in queryable SQL tables instead of flooding inboxes with log emails.

To avoid hand-clicking 60+ steps in a drag-and-drop designer, we also kept the authored SQL and scripts in Git and patched golden vendor exports cleanly. Full write-ups: [Syncing on-premises Sage 200 into Dynamics 365](/articles/sage-200-to-dynamics-365) and [Patching a proprietary binary export format](/articles/patching-binary-export-formats).

## Measuring AI coding agent loops on Dynamics 365 backlogs

Alongside client work, I ran controlled tests to see how far headless AI coding loops can get on synthetic Dynamics 365 test backlogs — and what they actually cost.

Early runs worked on clean test items but came in around **$3.65 per item** due to hidden context baggage, default flagship models, mechanical CLI steps, and vague error messages. Logging every stage and tightening the CLI brought complex items down to **$0.38** (and simple metadata changes down to roughly **$0.05**), though messy real-world client requirements still need a human consultant and developer driving them. Full breakdown: [Cutting AI agent runs from $3.65 to $0.38 per work item](/articles/agent-run-costs) and [Fix your CLI output before tweaking your prompt](/articles/designing-cli-output-for-ai-agents).

## Power Pages security reviews

I also ran a read-only security review on a live Power Pages portal — downloading the site metadata locally and working through web roles, additive table permissions, Web API field lists, response headers, OIDC validation flags, client-side rules, and leftover starter pages.

The pattern was familiar: almost every real risk came from small shortcuts stacked up over time, and packaging fixes into four short phases with smoke tests gets acted on far faster than a huge audit report. Full checklist: [Seven things to check first in a Power Pages security review](/articles/power-pages-security-checklist).

## Portal work & fair product licensing in Dataverse

Working on customer portals and lightweight Dataverse product licensing also pushed one functional principle to the front: **fail gracefully on licence expiry**. If a licence lapses, blocking new writes with a clear message while still letting users view and export their own data is far fairer — and creates far better customer conversations — than locking a team out of their own records completely.

## Tooling clean-up & retiring a desktop UI

A few smaller tooling updates from the same stretch:

- **Basic run logging:** Streaming concise JSON run summaries from local CLI and agent runs into a self-hosted Postgres/Grafana setup so slow deploys and failures are measured instead of guessed.
- **Chrome side-panel workbench ([D365 Side Panel](/builds/d365-side-panel)):** Consolidating form helpers, record inspection, `GET`-only FetchXML/Web API queries, and a production write guard into one zero-build Manifest V3 side panel.
- **Retiring a desktop GUI wrapper:** I built a cross-platform Avalonia desktop wrapper over my CLI earlier in the year. It worked fine, but maintaining a second interface alongside the CLI and web side wasn't worth the overhead, so I shelved it and kept the focus on the core CLI.
