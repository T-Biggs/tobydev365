---
title: "Notes from autumn 2026: what I've been working on"
description: "A quick round-up of what's been on my desk this autumn — a Sage 200 to Dynamics 365 sync, experimenting with AI agent costs, a Power Pages security review, and a couple of small personal tools (including one I parked)."
pubDate: 2026-12-01
category: Field Note
tags: [dynamics-365, power-pages, integration, ai-agents, tooling]
featured: false
code: ART-09
relatedBuild: atlas
draft: false
---

It's been a busy couple of months with a lot of trial and error, so here's a quick round-up of what's been on my desk — what worked, what took a few tries, and a couple of side experiments that got parked.

## Syncing Sage 200 into Dynamics 365

The biggest project this autumn was syncing **on-premises Sage 200** into **Dynamics 365 online** through a third-party on-site integration platform, without ever writing back to Sage.

The parts that actually mattered ended up being the unglamorous ones: reading Sage strictly through read-only views, staging rows locally so updates keep track of Dynamics record IDs, running a lightweight change check on a short schedule with a nightly full pass as a safety net (which turned out to catch overdue balances that change without any row edit), and logging failures in the staging database instead of flooding inboxes with log emails.

To avoid hand-clicking dozens of near-identical tasks in a drag-and-drop designer, I also spent time experimenting with patching exported task templates from Git. I wrote up the lessons from both sides in [Syncing on-premises Sage 200 into Dynamics 365](/articles/sage-200-to-dynamics-365) and [Patching a proprietary binary export format](/articles/patching-binary-export-formats).

## Experimenting with AI agent loops (and their bills)

On the side, I've been testing how far headless AI coding loops can get on small, synthetic Dynamics 365 test backlogs — mostly to learn where they help and where they fall over.

Early runs worked on simple items, but cost around **$3.65 per item** because of hidden context baggage, oversized default models, and vague error messages from my own CLI. Logging every run and tightening the tooling brought simple test items down to well under a dollar, though messy real-world tickets are still a much harder problem. Full write-up in [What actually made my AI agent experiments so expensive](/articles/agent-run-costs).

## Power Pages security review

I also spent time doing a read-only security review of an existing Power Pages portal — downloading the metadata locally and checking web roles, table permissions, Web API settings, response headers, OIDC flags and leftover starter pages.

The biggest takeaway wasn't anything exotic: most real issues come from small, well-meaning shortcuts layered on top of each other over time, and a short phased fix plan gets acted on far faster than a giant audit document. I put my personal checklist in [Seven things I check first in a Power Pages security review](/articles/power-pages-security-checklist).

## Portal work & licensing lessons

Alongside support and integrations, I spent part of the autumn working on a customer portal and thinking through how lightweight product licensing should behave in Dataverse. The main principle I settled on is failing gracefully: if a licence lapses, blocking new writes with a clear message while still letting people view and export their own data feels far fairer than locking a team out completely.

## Local run logging & smaller tools

A couple of smaller personal tools from the same stretch:

- **Basic run logging:** sending a small summary line from local tool and agent runs into a self-hosted Postgres/Grafana setup so I can see what's slow or failing instead of guessing.
- **A Chrome side-panel extension ([D365 Side Panel](/builds/d365-side-panel)):** a plain-JavaScript Manifest V3 extension that keeps form helpers, record inspection, read-only FetchXML/Web API queries and a production write guard in one browser side panel.
- **A desktop UI wrapper (parked):** I built a small cross-platform desktop UI over my CLI as an experiment. It worked, but maintaining a second interface wasn't worth the time, so I shelved it and stuck to the CLI and web side.

That's most of autumn — plenty still rough around the edges, and plenty more to learn heading into winter.
