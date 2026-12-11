---
title: "Engineering notes, Autumn 2026: ERP resilience, agent economics, portal security, and tooling"
description: "A quarterly technical synthesis covering on-premises Sage 200 to Dynamics 365 integration patterns, autonomous agent unit economics, Power Pages security posture audits, graceful licensing design, and tooling consolidation."
pubDate: 2026-12-01
category: Field Note
tags: [dynamics-365, power-pages, integration, ai-agents, tooling]
featured: false
code: ART-09
relatedBuild: atlas
draft: false
---

Autumn 2026 concentrated around four recurring themes across enterprise Dynamics 365 delivery: protecting legacy on-premises ERPs during cloud synchronisation, quantifying the real economics of AI-assisted delivery pipelines, auditing accumulated Power Pages security drift, and consolidating internal developer tooling.

This quarterly summary links the deeper architectural write-ups alongside a few operational decisions—including one interface deliberately retired.

## On-premises Sage 200 to Dynamics 365 Online integration

The largest integration engagement this quarter synchronised multi-company on-premises **Sage 200** data (customers, orders, invoices) into **Dynamics 365 Online** through a commercial on-site integration platform under a strict zero-write boundary on the ERP.

Reliability came from disciplined fundamentals rather than complex middleware: dedicated read-only `NOLOCK` views insulating live ERP transactions, a local SQL staging database owning Dataverse GUID correlation and content hashes, short-interval watermark polling backed by a mandatory nightly full reconciliation (essential for catching calendar-driven overdue balance shifts that do not update modified timestamps), and database-first error queues replacing noisy log emails.

To eliminate manual maintenance across dozens of near-identical tasks in a drag-and-drop designer, authored SQL and step scripts were moved into Git and compiled via byte-verified patching of golden vendor exports. Full architectural analyses: [Read-only ERP integration architecture: Sage 200 to Dynamics 365](/articles/sage-200-to-dynamics-365) and [Bringing source control to closed enterprise platforms](/articles/patching-binary-export-formats).

## Unit economics and containment for autonomous coding loops

In parallel, controlled trials measured how far headless AI coding workflows can take Dynamics 365 work items from specification to draft pull request inside an OS-level sandbox pinned to disposable dev environments.

Baseline runs succeeded on synthetic test items at **$3.65 per item**—far too high for routine adoption. Stage-level telemetry traced the spend to 58k tokens of ambient context baggage, unpinned flagship model defaults, deterministic orchestration wasted on LLM turns, and ambiguous CLI diagnostics. Fixing those structural leaks dropped cost to **$0.38** on complex items and roughly **$0.05** on straightforward metadata changes, while clarifying the sharp gap that still exists between structured test backlogs and ambiguous legacy enterprise tickets. Full breakdown: [Unit economics and reliability of autonomous coding agents](/articles/agent-run-costs) and [CLI contracts for autonomous agents](/articles/designing-cli-output-for-ai-agents).

## Metadata-first Power Pages security posture reviews

Security reviews on mature Power Pages estates reinforced a consistent pattern: severe exposures rarely stem from platform bugs—they emerge from additive legacy Global table permissions, wildcard Web API column lists, plain-text site-setting secrets, contradictory CSP/CORS headers, and orphaned starter routes.

Treating downloaded portal YAML and Liquid metadata as auditable code—and translating findings into a four-phase, risk-ranked remediation plan with per-phase smoke tests and rollback steps—consistently drives faster remediation than exhaustive unstructured audit reports. Full checklist: [Auditing Power Pages security posture from metadata snapshots](/articles/power-pages-security-checklist).

## Customer portal work and graceful-degradation licensing

Product and portal architecture work this quarter also revisited how lightweight commercial licensing should behave inside Dataverse solutions.

The governing principle settled on **graceful degradation over punitive lockouts**: if a subscription lapses, enforcement should block new record writes with an explicit administrative message while preserving read access and full data export. Customers retain sovereignty over their operational data, support escalations stay constructive, and renewal conversations remain commercial rather than adversarial.

## Tooling observability and deliberate consolidation

Three smaller engineering investments rounded out the quarter:

- **Structured run telemetry:** Emitting concise JSON run records from local CLI and agent executions into a self-hosted Postgres and Grafana stack so latency regressions and failure rates are measured rather than guessed.
- **Browser-native diagnostics ([D365 Side Panel](/builds/d365-side-panel)):** Consolidating form debugging, record inspection, `GET`-only FetchXML/Web API queries, and hostname-gated production write guards into a zero-build Manifest V3 Chrome side panel.
- **Retiring a redundant desktop UI surface:** An early cross-platform Avalonia desktop wrapper over the CLI proved viable technically, but maintaining a second GUI alongside the CLI and read-only web layer diluted engineering focus without adding proportional value. Retiring it early kept the core toolchain leaner and faster to evolve.
