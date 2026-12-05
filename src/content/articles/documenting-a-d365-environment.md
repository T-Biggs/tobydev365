---
title: "Documenting an inherited Dynamics 365 environment automatically"
description: "Notes from building a small read-only tool to pull customisations out of an undocumented Dataverse org — why telling custom work apart from Microsoft's platform is the hardest part, and why keeping facts separate from AI narrative matters."
pubDate: 2026-09-18
updatedDate: 2026-12-03
category: Deep Dive
tags: [dynamics-365, dataverse, documentation, tooling, web-api, dotnet]
featured: false
code: ART-02
relatedBuild: atlas
draft: false
---

Most Dynamics 365 environments I pick up have little or no useful documentation. They've been built up over years by different people and partners, so the only reliable description of how things work is the environment itself. Clicking through the maker portal to map everything out takes days, and the notes are stale the moment someone makes a change.

To see if I could take some of that grunt work away, I built a small read-only documentation tool. You point it at an environment, it reads the custom metadata, and it puts together a searchable HTML overview, a data dictionary and a technical reference.

On one of the first real runs it surfaced an unnoticed bug and an operational risk sitting in existing plug-in code — which was enough to convince me the idea was worth refining.

## Two starting rules

Two simple constraints shaped everything else:

- **Strictly read-only.** The tool only sends read requests to the Dataverse Web API, with no create, update or delete paths in the code. That makes it much safer to run against environments you haven't worked in before.
- **Customer data stays local.** Extracted metadata stays in a local, git-ignored folder per environment and never pulls customer business records.

## The hard part: what actually counts as "custom"?

A Dynamics 365 environment is mostly Microsoft. Even a modest org carries thousands of tables, columns, forms and processes from first-party apps, while the bespoke work you actually need to understand is usually a small fraction of that.

Separating the two turned out to be far trickier than I expected. Nearly every shortcut I tried first fell over on a real environment:

- **System solutions pull in everything.** Including the Active or Default solutions explodes the scope with Microsoft's own components.
- **`IsCustomEntity` doesn't mean "yours".** Plenty of Microsoft's own first-party Dynamics tables also come back flagged as custom.
- **Publisher names alone aren't reliable.** Third-party solutions occasionally publish under familiar Microsoft-looking prefixes, and older add-ons carry legacy prefixes of their own.
- **Managed vs unmanaged isn't a clean divider.** Your own solutions are managed in test and production, while some Microsoft components show up unmanaged.
- **System plumbing inflates counts.** Virtual companion columns and automatic system relationships make simple custom tables look far more complex than they really are unless you filter them out.
- **Every org has an exception.** No hardcoded exclusion list survives every environment, so you still need a small per-org override file to exclude a specific vendor or pull back in something filtered out by mistake — plus a way to catch loose unmanaged work created outside any solution.

Before trusting a fresh run on a new org, I always do a quick sanity check against the maker portal: do the table and solution counts line up, and did any request fail silently?

## Web API quirks along the way

Reading a whole environment through the Dataverse Web API turned up a handful of quirks I hadn't bumped into during normal development:

- **Heavy columns need two passes.** Trying to fetch form XML, FetchXML, workflow definitions or plug-in assemblies in bulk list queries is slow and fragile — listing the rows first and fetching heavy payloads separately works much better.
- **Metadata endpoints have sharp edges.** Some relationship queries require derived-type casts, role privileges come from a dedicated Web API function rather than a plain entity set, and component layer queries fail unless you filter tightly by component ID and type.
- **Not every GUID column is an OData lookup.** Some system tables store plain GUID columns rather than `_<field>_value` lookup properties, which catches you out with `400` errors if you assume standard naming.
- **Keep annotations minimal.** Asking for `*` annotations inflates payloads massively; requesting only formatted values and lookup target names keeps responses much lighter.
- **Expect throttling.** Handling `429` responses, honouring `Retry-After`, and recording per-item failures rather than aborting the whole run is essential on larger orgs.

## Looking at unmanaged layers

One of the most useful additions came out of a real support question: *"why are there active unmanaged layers sitting on top of our managed solution?"*

Comparing the unmanaged layer against the base component helps separate harmless noise (like a cloud flow being turned on or off) from genuine drift — such as a form, view or site map edited directly in test or production that needs merging back into dev.

## Keeping facts and AI summaries apart

The best design decision I made — mostly after seeing how easily AI summaries can drift — was splitting generation into two completely separate steps:

1. **Facts first, deterministically.** The tool generates all structural documentation (tables, columns, relationships, steps, security roles) purely from the extracted metadata, leaving empty summary slots where plain-English context would help.
2. **Optional narrative second.** A separate pass fills only the empty slots from the underlying evidence, with strict instructions not to invent behaviour. If a summary is already filled and valid, re-running the extract keeps it instead of overwriting it.

Keeping those two steps apart means the core output stays repeatable and diffable, and every plain-English claim stays grounded in what's actually in the org.

## Moving from Python to .NET

The first prototype was written in Python to get something working quickly. Later, when I wanted it to live alongside the rest of my `.NET` tooling, I rebuilt it in C# — which also caught a few subtle Open XML (`.docx`) formatting mistakes that Word had been quietly repairing on open.

## What I'd do differently next time

- **Start with scope filtering and sanity checks.** Everything downstream is only as useful as your decision about what counts as custom.
- **Separate facts from narrative from day one.** It's the easiest way to keep automated docs trustworthy.
- **Make the output deterministic.** Once two runs produce identical files when nothing changed, diffs become genuinely useful.

---

**Update (December 2026):** Most of these ideas have since been folded into [Atlas](/builds/atlas), adding app-level scoping, lightweight usage counts and separate Developer, Functional Consultant and Customer outputs. I wrote up those next steps in [One estate model, three audiences: rethinking takeover reports](/articles/platform-neutral-discovery-and-takeover-reports).
