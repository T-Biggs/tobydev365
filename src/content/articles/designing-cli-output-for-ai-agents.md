---
title: "CLI contracts for autonomous agents: eliminating retry loops through deterministic diagnostics"
description: "Why wasted turns in autonomous coding loops stem from ambiguous CLI output rather than weak prompts—four concrete diagnostic failures, their exact fixes, and a machine-readable CLI design standard."
pubDate: 2026-12-02
category: Tooling
tags: [ai-agents, tooling, cli, automation, dotnet]
featured: true
code: ART-10
relatedBuild: atlas
draft: false
---

When an autonomous coding agent enters a twenty-turn retry loop, teams reflexively reach for prompt engineering—appending emphatic rules, adding negative constraints, or inflating system instructions.

Inspecting run transcripts consistently points to a different root cause: **human-centric CLI diagnostics that omit critical operational state**. When a tool author runs their own CLI, they silently bridge missing output using tribal memory—knowing which files a scaffold skips, which warnings are benign pre-build, and where a release note lives. A stateless agent (or a newly onboarded engineer) lacks that implicit context and pays a full discovery turn to verify every unspoken assumption.

Treating CLI stdout, stderr, and exit codes as a formal **machine-readable API contract** eliminates more wasted tokens and latency than any prompt rewrite.

## Four diagnostic anti-patterns that trigger retry loops

Each of the following failures appeared repeatedly in production-like delivery transcripts before the underlying tool contract was tightened.

### 1. Silent skips

A scaffold command generated a new C# plug-in class and conditionally generated a companion unit test stub—silently omitting the stub when no test project existed in the repository.

```text
# Anti-pattern: omits conditional decision
Created plugins/ValidateOrderPlugin.cs
Done.
```

Expecting a test file and finding none, the agent burned five turns running `find`, inspecting `--help`, and verifying whether scaffolding had failed partially.

```text
# Contract-compliant: explicit create/skip accounting + next command
Created: plugins/ValidateOrderPlugin.cs
Skipped: test stub (no *.Tests.csproj found in repo)
Next:    Register the step in plugins/steps.yaml, then run the check command.
```

Making every skipped action explicit terminated the discovery loop immediately.

### 2. Actionable hints without canonical paths

A validation check emitted a polite reminder when documentation was missing: *"Add a short note explaining the schema change."* It omitted the exact target path.

The agent fabricated a plausible Markdown filename, amended the commit, re-ran validation, hit the identical warning, and looped. Emitting the exact expected repository path removed the ambiguity permanently.

### 3. Pre-condition states misclassified as warnings or errors

During a pre-compile dry run, static validation printed:

```text
Warning: Plugin class 'Example.ValidateBudget' was not found in the built package.
```

Prior to `dotnet build`, that condition is completely expected. A human author ignores it; a conservative agent interprets the warning as a broken build artefact and executes redundant compilation cycles to clear it. Separating **"pending build"** (informational) from **"missing from compiled assembly"** (error) eliminated unnecessary rebuild loops entirely.

### 4. Parse failures without file provenance

When a parallel merge introduced Git conflict markers inside a YAML registration manifest, the parser surfaced only a line number:

```text
# Anti-pattern: agent spends ~12 turns running git status, git diff, and grep
Error: YAML parse error at line 42: unexpected token '<<<<<<<'

# Contract-compliant: exact file, line, cause, and remediation → resolved in 1 turn
Error: Merge conflict markers found in plugins/steps.yaml (line 42).
Next:  Resolve the conflict markers in plugins/steps.yaml, then re-run the check.
```

Resolving those four classes of diagnostic ambiguity—without modifying a single prompt—cut wasted turns roughly in half on heavier plug-in delivery runs (detailed alongside unit-cost telemetry in [Unit economics and reliability of autonomous coding agents](/articles/agent-run-costs)).

## A standard contract for agent-ready CLIs

Designing CLI diagnostics for headless automation produces a direct bonus: tools become dramatically clearer for human engineers returning to them six months later or debugging a failed CI pipeline.

1. **Fail fast in non-interactive shells.** Blocking on `[y/N]` stalls CI runners and headless agents until timeout. Detect redirected `stdin`, abort immediately with a non-zero exit code, and print the exact non-interactive confirmation flag required.
2. **Support `--json` as a first-class output mode.** Progress spinners, ANSI colour codes, and box-drawn tables degrade both log parsers and LLM token efficiency. Provide deterministic plain text by default and structured JSON via `--json`.
3. **Account explicitly for every target: created, updated, skipped, or unchanged.** Silence forces verification calls; explicit state accounting with concise reasons eliminates guesswork.
4. **Return structured, self-contained error payloads.** Every blocking failure should carry a stable error code, exact file path, line number (where applicable), human explanation, and deterministic next step:

```json
{
  "ok": false,
  "code": "CONFIG_UNKNOWN_KEY",
  "file": "plugins/steps.yaml",
  "line": 18,
  "message": "Unknown key 'filterAttributes' (did you mean 'filteringAttributes'?)",
  "next": "Fix the key name in plugins/steps.yaml and re-run the check."
}
```

5. **Enforce strict exit-code semantics.** Returning exit code `0` when a dry run or validation gate detected blocking defects breaks shell pipelines and misleads automated callers into proceeding with invalid state.

## The diagnostic review test

Apply one test before merging any new log line or error path into an internal engineering tool:

> *If a stateless caller reads strictly this message—with zero prior knowledge of the codebase—can it determine the exact file, failure class, and next command without issuing exploratory calls?*

Whenever an autonomous workflow stalls or loops, audit the tool's output contract before touching the prompt.
