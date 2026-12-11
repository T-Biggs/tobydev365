---
title: "Documenting an inherited Dynamics 365 environment automatically"
description: "Building a read-only tool to pull customisations out of an undocumented Dataverse org — why telling custom work apart from Microsoft's platform is the hardest part, Web API quirks, active layer checks, and keeping facts separate from AI summaries."
pubDate: 2026-09-18
updatedDate: 2026-12-03
category: Deep Dive
tags: [dynamics-365, dataverse, documentation, tooling, web-api, dotnet]
featured: false
code: ART-02
relatedBuild: atlas
draft: false
---

Most Dynamics 365 environments you inherit have little or no useful documentation. They've been built up over years by different partners, consultants, and in-house admins, so the only reliable description of how things actually work is the environment itself. Clicking through the maker portal to map everything out takes days — and the spreadsheet is out of date the moment someone deploys a fix.

To cut out that manual groundwork on support takeovers and discovery phases, I built a read-only metadata tool. Point it at a Dataverse org and it generates three outputs:

- A **searchable HTML overview** with an entity relationship diagram.
- A **Word data dictionary** listing custom tables, columns, relationships, forms, and views.
- A **Word technical reference** covering automation, plug-ins, custom APIs, security roles, apps, and web resources.

On its very first real run it surfaced an unnoticed bug and an operational risk sitting in existing plug-in code — which proved automated discovery is just as useful for risk-spotting as it is for handover docs.

## Two starting rules

Two simple ground rules shaped the whole design:

- **Strictly read-only.** The tool only sends `GET` requests to the Dataverse Web API, with no create, update, or delete paths anywhere in the code. That makes it safe to run against unfamiliar client environments, including production, under a read-only application user.
- **Metadata only, stored locally.** Extracted files — including decompiled custom plug-ins — stay in a git-ignored per-environment folder. It never pulls customer business records, and includes a sanitisation pass before anything is shared.

## The hard part: what actually counts as "custom"?

A Dynamics 365 org is mostly Microsoft. Even a modest system carries thousands of first-party tables, columns, forms, and processes, while the bespoke work your team actually needs to understand and support is a much smaller slice.

Separating the two accurately turned out to be the hardest part of the whole build. Nearly every obvious shortcut breaks on a real org:

1. **System solutions pull in everything.** Reading solution components without excluding the `Active`, `Default`, and `Basic` solutions pulls in the entire Microsoft platform.
2. **`IsCustomEntity` doesn't mean "yours".** Plenty of Microsoft's own first-party Dynamics tables (`msdyn_*`) come back with `IsCustomEntity = true`. A table only counts if it's custom *and* either unmanaged or carries a custom publisher prefix, or if it holds custom components of its own (like custom columns, scripts, or plug-in steps).
3. **Publisher names alone aren't reliable.** Third-party solutions occasionally publish under Microsoft-looking prefixes (`msdyn`, `adx`), and older add-ons carry legacy prefixes of their own. Filtering has to check both publisher identity and a prefix blocklist (`msdyn`, `msdynce`, `msdynmkt`, `mspp`, `adx`, etc.).
4. **Managed vs unmanaged isn't a clean split.** Your own solutions are managed in test and production, while some Microsoft components appear unmanaged. On its own, `ismanaged` is unreliable and should only ever be one signal among several.
5. **System plumbing inflates counts.** Virtual companion columns (anything with `AttributeOf` set) and automatic system relationships (`lk_*`, `owner_*`) make simple custom tables look far more complex than they really are unless filtered out.
6. **Prefix casing is inconsistent.** Publisher prefixes can be stored in mixed case while logical names are always lowercase — normalise casing before comparing.
7. **Every org has an exception.** No hardcoded rule list survives every environment, so you still need a small per-org override file to exclude a specific ISV, pull back in something filtered out by mistake, and catch loose unmanaged work created outside any solution.

Before trusting a fresh run on a new client org, always do a quick sanity check against the maker portal: do the table and solution counts match, and did any request fail silently in the run manifest?

## Dataverse Web API quirks along the way

Reading an entire environment through the Web API surfaces a handful of quirks you rarely meet during normal form or plug-in work:

- **Fetch heavy columns in a second pass.** Pulling form XML, FetchXML, workflow definitions, or plug-in assemblies inside bulk list queries is slow and fragile. List the rows first, then fetch heavy payloads separately.
- **Metadata endpoints have sharp edges.** Relationship queries need derived-type casts, security role privileges come from a dedicated Web API function rather than a plain entity set, and solution layer queries fail unless you filter tightly by component ID and type:

```http
GET /api/data/v9.2/msdyn_componentlayers?$filter=msdyn_componentid eq <component-guid> and msdyn_solutioncomponentname eq 'Workflow'&$orderby=msdyn_order asc
```

- **Not every GUID is an OData lookup.** Some system tables store plain GUID columns rather than `_<field>_value` lookup properties, returning `400` errors if you assume standard OData naming.
- **Keep annotations minimal.** Asking for `odata.include-annotations="*"` bloats payloads heavily; ask only for formatted values and lookup target names.
- **Plan for throttling and partial failures.** Handle `429` responses using `Retry-After` (with capped backoff on `5xx`), and log per-item failures in the run manifest instead of aborting the entire extract.

## Checking unmanaged active layers

One of the most useful additions came straight from a common release-day question: *"why are there active unmanaged layers sitting on top of our managed solution in test or prod?"*

Comparing the active unmanaged layer against the managed base turns raw layer data into a clear verdict for functional consultants and developers alike:

| What changed in the unmanaged layer | Verdict | What to do |
|---|---|---|
| Only a workflow's on/off status | **Expected** | Normal activation after import — leave as is |
| Unmanaged layer is the only layer | **Created directly** | Built straight in this env — bring into ALM or clean up |
| Form, view, FetchXML, or site map XML | **Environment drift** | Merge changes back into dev, then remove the active layer |
| Other property change over managed base | **Unmanaged override** | Review before the next managed upgrade clashes with it |

## Keeping facts and AI summaries separate

Mixing AI summaries directly into an extractor makes output unpredictable and lets invented details slip past unnoticed. Splitting the pipeline into two completely separate steps keeps the documentation trustworthy:

1. **Facts first, deterministically.** The tool renders all structural documentation — tables, columns, relationships, plug-in steps, security privileges — purely from extracted metadata, leaving a clear placeholder wherever a plain-English summary would help:

```markdown
## `example_ValidateOrder` (PreOperation · Update · Synchronous)

- **Filtering attributes:** `example_status`, `example_totalamount`
- **Execution order:** 10

<!-- NARRATIVE:plugin:example_ValidateOrder -->
```

2. **Optional plain-English narrative second.** A separate pass fills only empty placeholders using the exact underlying evidence (generated table, workflow JSON, or decompiled plug-in source) with strict instructions: one to three factual sentences, exact logical names, no guessing. If the model can't answer cleanly, the placeholder stays blank.

Existing filled-in summaries are preserved on future extracts, so re-running discovery doesn't overwrite verified text and diffs stay clean.

## Moving from Python to .NET

The first version was roughly 4,300 lines of Python to prove the workflow quickly. When I rebuilt it in C# so it lived cleanly alongside my `.NET` tooling, I validated the port against identical test snapshots — all **19 generated documents came out byte-for-byte identical**.

Running strict Open XML (`.docx`) schema validation on the `.NET` output also caught subtle formatting errors the Python version had been getting away with (paragraph spacing before indentation, missing table grids, out-of-order borders) that Word had been quietly repairing on open.

## Key takeaways

- **Lock down custom-vs-Microsoft filtering first.** Everything downstream is only as reliable as your scope rules.
- **Make the output deterministic.** Once two runs on an unchanged org produce identical files, diffs become genuinely useful for tracking drift.
- **Keep facts and AI prose apart from day one.** Every plain-English claim stays grounded in what's actually in the environment.

---

**Update (December 2026):** These ideas have since been folded into [Atlas](/builds/atlas), adding app-scoped discovery, usage counts without reading customer data, and separate Developer, Functional Consultant, and Customer reports. See [One estate model, three audiences: building takeover reports for devs, consultants and customers](/articles/platform-neutral-discovery-and-takeover-reports).
