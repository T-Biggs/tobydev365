---
title: "Automated metadata discovery for inherited Dynamics 365 estates"
description: "Architectural lessons from building a strictly read-only Dataverse documentation engine: why separating custom work from Microsoft's platform is the core engineering problem, Web API constraints at scale, unmanaged layer drift analysis, and keeping deterministic facts separate from AI prose."
pubDate: 2026-09-18
updatedDate: 2026-12-03
category: Architecture
tags: [dynamics-365, dataverse, documentation, tooling, web-api, dotnet]
featured: false
code: ART-02
relatedBuild: atlas
draft: false
---

Most inherited Dynamics 365 environments arrive with documentation that is either missing or dangerously out of date. After years of incremental delivery across multiple partners and internal teams, the only authoritative specification of the system is the live Dataverse metadata itself. Manual discovery through the maker portal consumes days of senior engineering time and begins rotting the moment the next release lands.

To make environment handovers repeatable and auditable, I designed a read-only metadata extraction and documentation pipeline. Pointed at a target org, it extracts the custom estate and generates three deterministic outputs:

- A **searchable HTML estate overview** with an entity relationship diagram.
- A **Word data dictionary** covering custom tables, columns, relationships, forms, and views.
- A **Word technical reference** documenting automation, plug-ins, custom APIs, security roles, model-driven apps, and web resources.

On its first production-scale validation run, automated extraction uncovered a latent defect and an unmitigated operational risk inside existing plug-in code—validating that structured discovery is a risk-reduction control, not merely a documentation exercise.

## Non-negotiable safety boundaries

Two invariants governed the architecture from the outset:

- **Transport-level read-only execution.** The extractor only issues `GET` requests against the Dataverse Web API, with no create, update, or delete paths anywhere in the codebase. That allows safe execution against unfamiliar customer environments, including production, under a least-privilege read-only application user.
- **Metadata only, stored locally.** Extracted artefacts—including decompiled custom plug-in assemblies—remain in a git-ignored per-environment directory. The tool never reads customer business records, and supports an explicit sanitisation pass prior to handover.

## The core engineering problem: defining "custom"

A typical Dynamics 365 org is overwhelmingly Microsoft platform plumbing: thousands of first-party tables, columns, forms, and workflows surrounding a comparatively small bespoke layer. Accurately isolating the customer's estate is the hardest and most consequential part of the pipeline. Nearly every naive heuristic fails on real estates:

1. **System solutions explode scope.** Reading solution components without excluding the `Active`, `Default`, and `Basic` solutions pulls in the entire Microsoft platform.
2. **`IsCustomEntity` is not an ownership signal.** First-party Dynamics tables (such as `msdyn_*` components) return `IsCustomEntity = true`. A table belongs in scope only when it is custom *and* carries a custom publisher prefix (or is unmanaged), or when it hosts customer-owned extensions such as custom columns, scripts, or plug-in steps.
3. **Publisher display names are insufficient.** Third-party ISVs occasionally publish under Microsoft-style prefixes (`msdyn`, `adx`), while legacy portal add-ons carry prefixes of their own. Exclusion must filter on both publisher identity and a maintained prefix blocklist (`msdyn`, `msdynce`, `msdynmkt`, `mspp`, `adx`, and related first-party prefixes).
4. **`ismanaged` cannot classify ownership.** Customer solutions are managed in test and production, while certain Microsoft components appear unmanaged. Managed state is only one signal among several, never a standalone filter.
5. **Virtual plumbing distorts complexity metrics.** Virtual companion columns (those carrying `AttributeOf`) and automatic system relationships (`lk_*`, `owner_*`) inflate table complexity dramatically unless filtered out explicitly.
6. **Prefix casing is inconsistent.** Publisher prefixes may be stored in mixed case while logical names are strictly lowercase; normalisation must happen before any comparison.
7. **Every mature estate has exceptions.** Hardcoded rules cannot anticipate every historical ISV or loose out-of-solution component. A per-environment override file—allowing targeted vendor exclusions, explicit inclusions, and detection of unmanaged components created outside any solution—is mandatory.

Treat the classification layer as critical infrastructure: lock every rule behind regression tests, and never simplify a filter without verifying it against a real estate. Before trusting a first run on a new org, reconcile extracted table and solution counts against the maker portal and inspect the run manifest for silent partial failures.

## Dataverse Web API constraints at estate scale

Extracting an entire environment's metadata surfaces several Web API behaviours that rarely appear in routine CRUD work:

- **Split lightweight listing from heavy payload retrieval.** Requesting form XML, FetchXML, workflow definitions, or plug-in assembly binaries in bulk list queries causes timeouts and memory pressure. Fetch lightweight indexes first, then retrieve heavy payloads in targeted secondary calls.
- **Metadata endpoints have non-uniform query semantics.** Relationship queries require OData derived-type casts; security role privileges must be fetched via dedicated Web API functions rather than standard entity sets; and solution layer queries fail unless tightly filtered by component ID and component type:

```http
GET /api/data/v9.2/msdyn_componentlayers?$filter=msdyn_componentid eq <component-guid> and msdyn_solutioncomponentname eq 'Workflow'&$orderby=msdyn_order asc
```

- **Not every GUID is an OData lookup property.** Several system tables expose raw GUID columns instead of `_<field>_value` navigation properties, returning HTTP `400` if queried using standard lookup conventions.
- **Restrict OData annotations.** Requesting `odata.include-annotations="*"` bloats payloads unnecessarily; limit annotations strictly to formatted values and lookup target logical names.
- **Design for throttling and partial degradation.** Honour `429` `Retry-After` headers (with capped exponential backoff on `5xx` responses) and record per-component extraction errors in a run manifest rather than aborting the full discovery pass.

## Classifying unmanaged layer drift

One of the highest-value operational outputs addresses a recurring governance failure in inherited estates: *unmanaged active layers sitting on top of managed solutions in test or production*.

Comparing each active unmanaged layer against its underlying managed base produces an actionable classification rather than raw noise:

| Observed layer delta | Governance verdict | Required action |
|---|---|---|
| Workflow `statecode` change only | **Expected** | Normal post-deploy activation; no remediation required |
| Unmanaged layer is the sole layer | **Direct creation** | Component built directly in target env; bring under ALM or retire |
| Form, view, FetchXML, or site map XML modified | **Environment drift** | Capture delta back into dev source control, then remove active layer |
| Other property delta over managed base | **Unmanaged override** | Audit intent before next managed upgrade masks or conflicts with it |

Turning opaque solution-layer tables into explicit governance verdicts removes hours of manual investigation during release triage.

## Architectural separation: deterministic facts vs. AI narrative

Mixing generative AI directly into a documentation extractor destroys repeatability and invites subtle hallucinations that undermine reader trust. The cleanest architecture splits generation into two strictly decoupled passes:

1. **Deterministic fact generation.** The extractor renders all structural documentation—tables, columns, relationships, plug-in steps, security privileges—purely from extracted metadata, emitting explicit, bounded placeholder markers wherever plain-English context adds value:

```markdown
## `example_ValidateOrder` (PreOperation · Update · Synchronous)

- **Filtering attributes:** `example_status`, `example_totalamount`
- **Execution order:** 10

<!-- NARRATIVE:plugin:example_ValidateOrder -->
```

2. **Optional, evidence-grounded narrative synthesis.** A separate pass populates only empty placeholders, supplying the exact supporting evidence (generated fact table, workflow JSON, or decompiled plug-in source) under strict constraints: concise factual prose, exact logical names, zero speculation. If synthesis fails or declines, the slot remains visibly empty rather than accepting partial or unverified text.

Existing verified narrative blocks are preserved across subsequent metadata runs. The structural core stays 100% deterministic and Git-diffable, while every plain-English claim remains auditable against live org metadata.

## Re-architecting from Python to .NET

The initial 4,300-line Python prototype validated the extraction model quickly, but integrating discovery into a unified `.NET` delivery toolchain required a native C# implementation. Rather than translating line-by-line, the generators were rebuilt rule-for-rule and validated via golden snapshot comparison against identical raw extracts—producing **19 byte-for-byte identical output documents**.

The .NET rebuild also surfaced latent defects in the Word (`.docx`) generator when validated strictly against the Open XML schema: out-of-order paragraph properties, missing table grids, and misordered border elements that Microsoft Word had been silently repairing on open. Schema validation caught every defect before delivery.

## Architectural takeaways

- **Lock down scope classification before building downstream reports.** Every diagram, metric, and executive summary inherits the accuracy of your custom-vs-platform boundary.
- **Make extraction deterministic and diffable from day one.** Identical inputs must yield identical files so repeat runs become change-detection tools rather than static snapshots.
- **Separate facts from narrative structurally.** Grounded, opt-in prose slots preserve auditability while still delivering readable handover packs.

---

**Update (December 2026):** This architecture has since been generalised inside [Atlas](/builds/atlas) into a platform-neutral estate model supporting app-scoped boundary slicing, zero-PII usage signals, SHA-256-verified narrative slots, and audience-specific Developer, Functional Consultant, and Customer deliverables. See [Platform-neutral estate discovery: designing read-only takeover reports for multiple audiences](/articles/platform-neutral-discovery-and-takeover-reports).
