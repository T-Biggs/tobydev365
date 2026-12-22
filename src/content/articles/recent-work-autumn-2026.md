---
title: "Autumn 2026 round-up: Sage 200 sync, $3.65 → $0.38 agent runs, portal security and tooling"
description: "What was on my desk this autumn: a read-only Sage 200 to Dynamics 365 sync, cutting coding-agent cost per work item, a Power Pages security review, a licensing rule, and retiring a desktop UI."
pubDate: 2026-12-01
updatedDate: 2026-12-21
category: Field Note
tags: [dynamics-365, power-pages, integration, ai-agents, tooling]
featured: false
code: ART-09
relatedBuild: atlas
draft: false
---

```text
Agent run, complex item     $3.65 → $0.38
Agent run, metadata item    ~$0.05
Sync change check           seconds, every few minutes; full pass nightly
```

Delivery work, portal reviews and tooling. Here's what worked, what took a few goes, and one thing I retired.

## Sage 200 into Dynamics 365, read-only

Multi-company on-premises **Sage 200** (customers, orders, invoices) into **Dynamics 365 Online** through a third-party on-site integration platform, with nothing ever written back to Sage.

The reliability came from the basics. Mapping rules signed off before build. Reads only through `NOLOCK` views so staff saving orders aren't blocked. A local staging database holding each row's Dataverse GUID and a hash of its mapped columns. A short-interval watermark check, plus a nightly full pass, because overdue balances change when a due date passes and no modified timestamp moves. Failures stored as queryable rows, not emailed as logs.

To avoid hand-editing 60+ steps in a drag-and-drop designer, the SQL and scripts live in Git and the vendor exports are patched from a verified template. Write-ups: [Syncing on-premises Sage 200 into Dynamics 365](/articles/sage-200-to-dynamics-365) and [Patching a proprietary binary export format](/articles/patching-binary-export-formats).

## Cost per item for headless coding agents

I ran controlled tests of headless coding-agent loops on synthetic Dynamics 365 backlogs to see how far they get and what they cost.

Early runs passed on clean items but cost about **$3.65 per item**. The causes were hidden context baggage, defaulting to the largest model, the agent doing mechanical CLI steps itself, and vague error messages. Logging every stage and tightening the CLI output brought complex items to **$0.38** and simple metadata changes to about **$0.05**. Messy real requirements still need a developer driving. Write-ups: [Cutting AI agent runs from $3.65 to $0.38 per work item](/articles/agent-run-costs) and [Fix your CLI output before tweaking your prompt](/articles/designing-cli-output-for-ai-agents).

## Power Pages security review

A read-only review of a live portal: `pac pages download`, then web roles, additive table permissions, `Webapi/*` field lists, response headers, OIDC validation flags, client-side rules and leftover starter pages, all read as files.

Almost every real risk was a small shortcut stacked on others. Four short fix phases, each with a smoke test, got acted on far faster than a long report would have. Checklist: [Seven things to check first in a Power Pages security review](/articles/power-pages-security-checklist).

## Licensing rule: fail gracefully on expiry

Portal work and lightweight Dataverse product licensing settled one rule. When a licence lapses, block new writes with a clear message but keep read and export of the customer's own data. Locking a team out of their own records is unfair, and it starts a worse conversation.

## Tooling

- **Run logging.** My CLI and agent runs stream short JSON summaries into a self-hosted Postgres and Grafana setup, so slow deploys and failures are measured, not guessed.
- **A Chrome side panel.** Form helpers, record inspection, `GET`-only FetchXML and Web API queries, and a production write guard in one zero-build Manifest V3 side panel.
- **Retired: a desktop GUI.** Earlier in the year I built a cross-platform Avalonia wrapper over my CLI. It worked, but a second interface alongside the CLI and the web side wasn't worth maintaining. I shelved it and kept the focus on the CLI.
