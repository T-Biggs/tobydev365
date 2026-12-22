---
title: "Documenting an inherited Dataverse org from the Web API: the hard part is deciding what's custom"
description: "A read-only, GET-only extractor that turns an undocumented Dynamics 365 org into a data dictionary and technical reference. Why IsCustomEntity, ismanaged and publisher prefixes all lie, the Web API edges you hit reading a whole org, layer verdicts, and keeping generated prose away from the facts."
pubDate: 2026-09-18
updatedDate: 2026-12-21
category: Deep Dive
tags: [dynamics-365, dataverse, documentation, tooling, web-api, dotnet]
featured: false
code: ART-02
relatedBuild: atlas
draft: false
---

```text
IsCustomEntity = true   →   msdyn_* (Microsoft first-party tables)
ismanaged      = true   →   your own solutions, once they reach test and prod
ismanaged      = false  →   some Microsoft components
```

That's the problem in three lines. I wanted a tool that points at an inherited Dataverse org and writes down what's actually been built in it. Every obvious flag for "is this ours?" turns out to be wrong somewhere.

Inherited orgs are usually built up over years by different partners, consultants and in-house admins. The only reliable description is the org itself. Clicking through the maker portal takes days, and the spreadsheet is stale after the next deploy. So I built a read-only extractor that produces:

- a searchable HTML overview with an entity relationship diagram
- a Word data dictionary: custom tables, columns, relationships, forms, views
- a Word technical reference: automation, plug-ins, Custom APIs, security roles, apps, web resources

On its first real run it found a bug and an operational risk in existing plug-in code that nobody had noticed. Discovery turned out to be as useful for spotting risk as for handover.

## Two rules

- **GET only.** The tool sends nothing but `GET` requests to the Web API. There are no create, update or delete paths in the code. That makes it safe to run against an unfamiliar org, production included, under a read-only application user.
- **Metadata only, kept local.** Extracted files, decompiled custom plug-ins included, go into a git-ignored folder per environment. It never reads business records, and there's a sanitisation pass before anything is shared.

## What counts as custom

A D365 org is mostly Microsoft. Even a small system carries thousands of first-party tables, columns, forms and processes. The bespoke part is a small slice. Separating the two was the hardest part of the build, and nearly every shortcut broke on a real org:

| Shortcut | Why it fails | What I do instead |
|---|---|---|
| Read all solution components | The `Active`, `Default` and `Basic` solutions contain the whole platform | Exclude them |
| `IsCustomEntity = true` | Plenty of Microsoft's own `msdyn_*` tables return true | Custom **and** (unmanaged **or** custom publisher prefix), **or** the table holds custom components of its own (columns, scripts, plug-in steps) |
| Trust the publisher | Third-party solutions sometimes publish under Microsoft-looking prefixes (`msdyn`, `adx`); old add-ons carry legacy prefixes | Check publisher identity **and** a prefix blocklist (`msdyn`, `msdynce`, `msdynmkt`, `mspp`, `adx`, …) |
| `ismanaged` | Your solutions are managed in test/prod; some Microsoft components are unmanaged | One signal among several, never alone |
| Count everything on a custom table | Virtual companion columns (`AttributeOf` set) and system relationships (`lk_*`, `owner_*`) inflate it | Filter them out |
| Compare prefixes as stored | Publisher prefixes can be mixed case; logical names are always lowercase | Normalise casing first |
| One rule set for every org | Every org has an exception | A small per-org override file: exclude an ISV, pull back a false negative, catch loose unmanaged work outside any solution |

Before I trust a first run on a new org, I check two things against the maker portal: do the table and solution counts match, and did any request fail quietly in the run manifest.

## Web API edges

Reading a whole org through the Web API hits things you rarely meet in form or plug-in work:

- **Heavy columns in a second pass.** Pulling form XML, FetchXML, workflow definitions or plug-in assembly content inside list queries is slow and fragile. List the rows, then fetch the payloads one by one.
- **Metadata endpoints have sharp edges.** Relationship queries need derived-type casts. Security role privileges come from a dedicated Web API function, not a plain entity set. Solution layer queries fail unless you filter tightly by component id and type:

```http
GET /api/data/v9.2/msdyn_componentlayers
    ?$filter=msdyn_componentid eq <component-guid>
         and msdyn_solutioncomponentname eq 'Workflow'
    &$orderby=msdyn_order asc
```

- **Not every GUID is a lookup.** Some system tables store plain GUID columns, not `_<field>_value` lookup properties. Assume OData lookup naming and you get a `400`.
- **Keep annotations narrow.** `odata.include-annotations="*"` bloats every payload. Ask for formatted values and lookup target names only.
- **Throttling and partial failure.** Honour `Retry-After` on `429`, use capped backoff on `5xx`, and log per-item failures to the run manifest instead of aborting the extract.

## Active unmanaged layers

This came from a common release-day question: why is there an active unmanaged layer on top of our managed solution in test or prod? Diffing the unmanaged layer against the managed base turns raw layer data into a verdict:

| What changed in the unmanaged layer | Verdict | What to do |
|---|---|---|
| Only a workflow's on/off state | **Expected** | Normal activation after import. Leave it. |
| Unmanaged is the only layer | **Created directly** | Built in this environment. Bring it into ALM or clean it up. |
| Form, view, FetchXML or site map XML | **Environment drift** | Merge back into dev, then remove the active layer. |
| Any other property over the managed base | **Unmanaged override** | Review it before the next managed upgrade clashes with it. |

## Facts first, prose second

If the extractor generates plain-English summaries inline, the output stops being predictable and invented details slip through. So it's two separate steps.

**1. Facts, deterministically.** Everything structural (tables, columns, relationships, plug-in steps, privileges) is rendered straight from extracted metadata. Where a summary would help, the renderer leaves a placeholder:

```markdown
## `example_ValidateOrder` (PreOperation · Update · Synchronous)

- **Filtering attributes:** `example_status`, `example_totalamount`
- **Execution order:** 10

<!-- NARRATIVE:plugin:example_ValidateOrder -->
```

**2. Narrative, optionally.** A separate pass fills only empty placeholders, and only from the evidence behind them: the generated table, the workflow JSON or the decompiled plug-in source. The instructions are strict: one to three factual sentences, exact logical names, no guessing. If the model can't answer cleanly, the placeholder stays empty.

Filled placeholders survive the next extract. Re-running discovery doesn't overwrite text someone has verified, and the diff stays clean.

## Python to .NET

The first version was about 4,300 lines of Python, written to prove the workflow. I rebuilt it in C# to sit next to the rest of my .NET tooling, and validated the port against the same test snapshots: all **19 generated documents came out byte-for-byte identical**.

Running strict Open XML schema validation on the .NET output then caught things the Python version had been getting away with, because Word repairs them quietly on open:

- paragraph spacing written before indentation (wrong element order)
- tables with no grid
- borders out of order

## If you're building one

1. **Settle custom-vs-Microsoft scope before anything else.** Everything downstream is only as good as those rules, and you will need a per-org override file.
2. **Check counts against the maker portal on every new org,** and read the run manifest for quiet failures.
3. **Make two runs on an unchanged org produce identical files.** Then the diff is a drift report.
4. **Keep generated prose in placeholders, fed only by the evidence for that item.** Empty is better than invented.

I've since extended the same approach with app-scoped discovery, usage counts that don't read customer data, and separate reports for developers, functional consultants and customers: [One estate model, three audiences: building takeover reports for devs, consultants and customers](/articles/platform-neutral-discovery-and-takeover-reports).
