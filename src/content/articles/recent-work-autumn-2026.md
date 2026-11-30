---
title: "Recent work: autumn 2026"
description: "A round-up of what I've been building lately — an ERP-to-CRM sync, an AI agent delivery trial, a portal security review, licensing, dashboards and developer tools."
pubDate: 2026-11-30
category: Field Note
tags: [dynamics-365, power-pages, integration, ai-agents, tooling]
featured: false
code: ART-03
draft: false
---

A quick round-up of what's been on my desk over the last couple of months. Each of these will probably get its own write-up; this is the overview.

## ERP to CRM integration

An ERP-to-Dynamics 365 sync through a staging database. Updates are near real time: a short schedule checks each record's last-modified timestamp and only extracts what changed, with a periodic full extract as a safety net.

Database triggers and change tracking were ruled out on purpose — both would have meant writing to the ERP, and the rule was that nothing ever does. The integration tasks themselves are generated from code by patching real exports, rather than built by hand in the vendor designer.

## AI agent delivery trial

A loop that takes a work item, refines it into a user story with acceptance criteria, builds it in a dev environment and reviews it before opening a draft PR.

Measuring every run was the important part. Once I could see where the tokens went, the cost per work item dropped from about **$3.65 to $0.38**.

## Portal security review

A read-only audit of a Power Pages site: web roles, every table permission, Web API settings, security headers and secrets left in site settings. The output was a ranked list of fixes rather than a wall of findings.

## Customer portal and licensing

A Power Pages customer portal for support and licensing, plus a licence-check core for Dataverse products. It decides access from a licence key or a Marketplace seat, and falls back to read-only rather than breaking when a licence lapses.

## Health checks and dashboards

A read-only environment health-check site that sends alerts when something drifts, and a self-hosted Grafana + Postgres dashboard that collects run logs from my tools and agents.

## Developer tools

- A Chrome side-panel extension for D365 work: form tools, record and metadata lookups, and a FetchXML / Web API runner.
- A cross-platform desktop front end for my CLI tooling, which builds its forms straight from the CLI's own command list.
