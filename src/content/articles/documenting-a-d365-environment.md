---
title: "Documenting an inherited Dynamics 365 environment automatically"
description: "How I built a read-only tool that pulls only the custom parts out of a Dataverse environment and turns them into a searchable report, a data dictionary and a technical reference, and why separating custom from Microsoft is the hard part."
pubDate: 2026-09-18
updatedDate: 2026-12-03
category: Deep Dive
tags: [dynamics-365, dataverse, documentation, tooling, web-api, dotnet]
featured: false
code: ART-02
relatedBuild: atlas
draft: false
---

Most Dynamics 365 systems I pick up have no documentation worth the name. They've been built up over years by different people and partners, and the only reliable description of them is the environment itself. Working out what's there by clicking through the maker portal takes days, and the result is out of date the moment someone changes something.

So I built a tool to do it for me. You point it at an environment, it reads everything, and it produces three things:

- A **searchable HTML report** with an entity relationship diagram.
- A **data dictionary** as a Word document: every custom table, its columns, relationships, forms and views.
- A **technical reference** as a Word document: automation, plug-ins, custom APIs, security, apps and web resources.

On its very first real run, it flagged a genuine bug and an operational risk in existing plug-in code, both of which had been sitting there unnoticed. That convinced me it was worth finishing properly.

## The rules

Two rules shaped everything else.

**It never writes.** The tool only ever sends GET requests to the Dataverse Web API. There's no create, update or delete anywhere in the code, and the project's own rules say never to add one. That makes it safe to run against an environment I don't own yet, including production.

**Customer data stays local.** Everything it extracts, including decompiled plug-in source, goes into a per-environment folder that's excluded from source control and never pasted anywhere. There's an optional sanitise step before anything is handed over.

## The hard part: what counts as custom?

A Dynamics 365 environment is mostly Microsoft. A typical one carries thousands of tables, columns, forms and processes from first-party apps, and the custom part you actually care about is a small slice of that. Getting that slice right is the heart of the tool, and the filtering code is the one part I've been strictest about. Every rule in it exists because of a trap I hit on a real environment, so nothing gets "simplified" without a failing test first.

These are the traps, and the rules that came out of them.

### 1. The system solutions contain everything

The obvious approach is to read the solutions and their components. But the **Active** and **Default** solutions list *every* component in the environment, including all of Microsoft's. Include them and the scope explodes. They're excluded, along with the Basic solution.

### 2. "Is custom" doesn't mean yours

Dataverse has an `IsCustomEntity` flag, and you'd think that settles it. It doesn't: Microsoft's own first-party tables, such as the `msdyn_` ones from Dynamics apps, come through as custom too. So a table only counts if it's custom **and** either unmanaged or carries a custom publisher prefix, or if it holds custom components of its own.

### 3. Publisher names aren't enough

Excluding anything published by Microsoft sounds simple: skip publishers whose name starts with `microsoft`, plus a list of known first-party ones. But third-party publishers sometimes use Microsoft's prefixes. I've found a third-party solution publishing under `msdyn`, and an older portal product using `adx`. So the tool excludes by **prefix** as well as by publisher, using a built-in list (`msdyn`, `msdynce`, `msdynmkt`, `mspp`, `adx` and others).

### 4. Managed state lies

It's tempting to use "managed" as a shortcut for "not ours" (in Dataverse, managed solutions are locked packages installed into test and production, while unmanaged ones are editable source layers). But your own solutions are managed in test and production, and some Microsoft components show up unmanaged. On its own, `ismanaged` is unreliable, so it's only ever one signal among several.

### 5. Counts get inflated by plumbing

Some columns are virtual companions of another column (they have `AttributeOf` set), and relationships named `lk_*` or `owner_*` are system plumbing on every table. Left in, they make every table look far more complicated than it is. Columns with `AttributeOf` are dropped, and a relationship only counts if its schema name carries a custom prefix.

### 6. Case matters, until it doesn't

Publisher prefixes can be stored in mixed case, while logical names are always lowercase. Every comparison is case-insensitive.

### 7. Every org has one weird publisher

No built-in list survives contact with every environment. Each environment gets a small config file that can **extend** the Microsoft lists (exclude this vendor's publisher and prefix) or **un-exclude** something that was caught by mistake. Naming specific solutions narrows things further, but the publisher and prefix rules still catch loose unmanaged items that live outside any solution, which is usually where the surprises are.

### Checking the first run

Because the scope rules matter so much, every new environment gets a quick check before I trust its output:

- The counts match what the maker portal shows.
- Every in-scope solution component appears somewhere in the extract.
- A known plug-in decompiles into readable code.
- Nothing in the run log failed or was blocked.

## How it reads an environment

The extract runs in a fixed order, and each step writes one JSON file:

| Step | What it reads |
|---|---|
| Solutions | Publishers, solutions, components, environment variables, connection references |
| Schema | Tables, columns, relationships, global choices |
| UI | Forms and views |
| Automation | Classic workflows, business rules, actions, business process flows and cloud flows |
| Code | Plug-in assemblies, types, steps and images, service endpoints, custom APIs |
| Web resources | Every web resource and its content |
| Security | Roles and their privileges, column security profiles |
| Apps | Model-driven apps, their components and site maps |
| Layers | The solution layer stack for each component |

The first two steps always run, because they build the scope everything else depends on. The rest can be resumed: if an earlier run already wrote the file, it's skipped unless I ask for a fresh one. A step that depends on a failed one is marked **blocked** rather than skipped, so a resume can't quietly carry on without it.

Plug-in assemblies are saved as DLLs and decompiled, and the solutions are exported and unpacked alongside the Web API data, so the documentation can point at real code rather than just names.

### Web API things I learned the hard way

The Web API has a few habits that aren't obvious until you're pulling a whole environment through it:

- **Large columns need a second request.** Form XML, view FetchXML and layout, workflow definitions, web resource content and plug-in assembly content are too heavy to list in bulk. The tool lists the rows first, then fetches the heavy column per row, in parallel.
- **Relationships need type casts.** `RelationshipDefinitions` only returns the one-to-many or many-to-many details if you cast to the derived type.
- **Role privileges come from a function**, `RetrieveRolePrivilegesRole`, not from a table you can query.
- **Component layers must be filtered.** `msdyn_componentlayers` refuses a query unless you give it both a component ID (`msdyn_componentid`) and a component type name (`msdyn_solutioncomponentname`).
- **Not every lookup is a lookup.** On `appmodulecomponents`, the object ID is a plain GUID column (`objectid`), and asking for `_objectid_value` returns a 400.
- **Ask only for the annotations you need.** Requesting `*` inflates every payload; formatted values and lookup table names are enough.

Here are the exact request shapes that save the most guesswork:

```http
# Only the two annotations you actually need
Prefer: odata.include-annotations="OData.Community.Display.V1.FormattedValue,Microsoft.Dynamics.CRM.lookuplogicalname"

# RelationshipDefinitions requires a derived-type cast for 1:N (or N:N) properties
GET /api/data/v9.2/RelationshipDefinitions/Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata?$select=SchemaName,ReferencedEntity,ReferencingEntity,ReferencingAttribute

# Role privileges come from a function, not a queryable entity set
GET /api/data/v9.2/RetrieveRolePrivilegesRole(RoleId=<role-guid>)

# Component layers require BOTH msdyn_componentid and msdyn_solutioncomponentname
GET /api/data/v9.2/msdyn_componentlayers?$filter=msdyn_componentid eq <component-guid> and msdyn_solutioncomponentname eq 'Workflow'&$orderby=msdyn_order asc
```

The client retries on throttling (`429`) and server errors (`500`/`502`/`503`/`504`), honouring `Retry-After` where it's given (or exponential backoff capped at 30 seconds), and records failures per item in the run manifest rather than stopping the whole run.

## From raw data to documents

Each section of the documentation is generated from the raw JSON, and each one owns its own files: stale pages for components that have since been removed are pruned, and one section failing doesn't stop the others. The output is **deterministic**, so running it twice on the same environment gives identical files, and a diff between two runs shows exactly what changed.

### Telling you what's been changed in the wrong place

One section I added later reads the solution layers. A common problem in inherited systems is changes made directly in test or production rather than coming through a release. The tool looks at the unmanaged layer sitting on top of each component and gives a plain verdict:

- Only a workflow's on/off status changed: **expected**, that's just activation.
- The unmanaged layer is the only layer: **created directly** in this environment.
- Form, view, FetchXML or site map XML changed: **drift**, which needs merging back into dev.
- Anything else: an **unmanaged change over a managed base**, worth reviewing.

That question, "why are there active layers on this?", came up after a real deployment, and having a tool answer it took the guesswork out.

### Facts first, narrative second

The documents are built in two passes, and keeping them separate is the most important design choice in the whole tool.

The first pass writes **only facts**, straight from the data: names, types, columns, steps, privileges. Wherever a human-friendly explanation would help, it leaves a clearly marked placeholder:

```markdown
## `example_ValidateOrder` (PreOperation · Update · Synchronous)

- **Filtering attributes:** `example_status`, `example_totalamount`
- **Execution order:** 10

<!-- NARRATIVE:plugin:example_ValidateOrder -->
```

The second pass is optional. It sends each empty placeholder to an AI model, along with the evidence for it: the generated page, the raw workflow definition, the decompiled plug-in source, or the overall manifest. The instructions are strict: one to three factual sentences, never invent behaviour, and quote logical names exactly. If the model refuses or runs out of room, the placeholder stays as it was rather than being filled with something half-finished.

Filled-in explanations are kept when the documents are regenerated, so re-running the extract doesn't throw that work away, and only empty placeholders are ever sent. The result reads well, but every statement in it can be traced back to something in the environment.

## Rewriting it in .NET

The first version was about 4,300 lines of Python. When I rewrote it in .NET, I didn't wrap or translate it line by line; I rebuilt it, and ported the generators rule for rule. To prove the port was right, I ran both versions on the same test data and compared the output: **all 19 documents were byte-for-byte identical**.

The rewrite also turned up something the Python version had got away with. Validating the Word output against the Open XML (`.docx`) schema found elements in the wrong order: paragraph spacing before indentation, a missing table grid, borders out of sequence. Word tends to repair those silently, which is exactly why nobody had noticed. They're fixed now.

## What I'd do differently, and what's next

- **Start with the scope rules and their tests.** Everything downstream is only as good as the decision about what's custom.
- **Keep facts and narrative apart from day one.** It's what makes the output trustworthy.
- **Make output deterministic early.** It turns the documentation into something you can diff.

Next on the list are choice values in the data dictionary, a summary of form layouts, and diffing two snapshots of the same environment to produce a "what changed since last time" report.

---

**Update (December 2026):** That wishlist grew into a full rewrite inside [Atlas](/builds/atlas). Discovery now writes a platform-neutral **estate** covering choice options, form and view layouts, business rules, business process flows, loose out-of-solution components and decompiled customer-owned plug-ins, cuts app-scoped slices with honest boundaries, and renders separate Dev, Functional Consultant and Customer reports with SHA-256-verified prose slots — working across both Dataverse and SharePoint. The full follow-up is in [One estate model, two platforms, three audiences](/articles/platform-neutral-discovery-and-takeover-reports).
