---
title: "dv — Dataverse CLI Toolkit"
tagline: "A .NET CLI that replaces a pile of per-project scripts for Dataverse schema, deploys, tests and solution checks."
summary: "One command-line tool for everyday Dataverse work: schema-as-code, plug-in and web resource deploys that skip unchanged items, live tests, solution sync and packaging — with a write guard so it can't touch the wrong environment."
status: Active
year: "2026"
stack: [".NET", "C#", "Dataverse SDK", "Power Platform CLI", "CLI"]
highlight: "Unchanged web resource deploy: 0.7\u00A0s vs 11.3\u00A0s · ribbon no-op: 30\u00A0s vs 137\u00A0s"
featured: true
order: 2
code: BLD-02
---

## Problem

Every project had grown its own folder of Python scripts: one to push web resources, one to register plug-in steps, one for smoke tests, one for solution exports. They re-uploaded and republished everything on every run, slept for fixed periods waiting for things to land, and occasionally left test records behind when they failed.

## Approach

- **One .NET CLI** with early-bound types shared by the plug-in project and the live tests.
- **Schema as code:** tables, columns, choices and alternate keys declared in files and applied idempotently — a re-run reports `skip` for everything already in place.
- **Change-aware deploys:** plug-in packages, steps, images, Custom APIs, web resources and ribbon buttons only go up when they've actually changed.
- **Write guard:** environments must be explicitly listed as writable, otherwise any change needs `--allow-write`.
- **Live tests** that create clearly marked throwaway records and sweep them up afterwards, plus solution sync, secret scanning and packaging (managed, unmanaged and Marketplace).

## Results

| Case | dv | Old scripts |
|---|---|---|
| Web resources, nothing changed | 0.7 s | 11.3 s |
| Web resources, one file changed | 8.1 s | 10.8 s |
| Plug-in, nothing changed | 2.4 s | 4.1 s |
| Ribbon, nothing changed | 30 s | 137 s |
| Ribbon, label change | 78 s | 145 s |

## What I learned

- One-off lookups are actually **0.1–0.3 s slower** than Python: .NET start-up plus the SDK handshake. Precompiling saved only 0.06 s, so I dropped it.
- The big wins come from *not doing work* — skipping unchanged components — rather than doing the same work faster.
- A write guard is worth more than any speed-up when you switch between many environments a day.
