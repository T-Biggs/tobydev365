---
title: "Fix your CLI output before tweaking your prompt"
description: "Most wasted turns in headless coding-agent runs came from vague CLI messages I had written for myself, not weak prompts. Four real before-and-after fixes and practical CLI habits that help humans too."
pubDate: 2026-12-02
category: Tooling
tags: [ai-agents, tooling, cli, automation, dotnet]
featured: true
code: ART-10
relatedBuild: atlas
draft: false
---

Whenever an AI coding agent went in circles for twenty turns during my Dynamics 365 backlog runs, my first reaction was always to edit the prompt — add another rule in capital letters, tell it not to guess, tell it to read the file first.

Reading through enough run transcripts proved most of those loops were my own fault — not because of the prompt, but because **my CLI output left out context I was quietly filling in from memory**.

When you run a tool you built yourself, you remember which files it skips and which warnings are harmless. An agent running headlessly — or another developer picking up your tool for the first time — doesn't have that memory, so it burns extra turns verifying every unspoken assumption.

## Four CLI output mistakes that burned the most turns

Every one of these came straight out of watching my own commands trip an agent up.

### 1. The silent skip

A scaffold command created a new C# plug-in class, and in *some* project layouts it also generated a matching unit test stub — in others it skipped the stub without saying anything.

```text
# Before
Created plugins/ValidateOrderPlugin.cs
Done.
```

The agent expected a test file, didn't see one, and spent five turns running `find`, checking `--help`, and trying to work out whether the command had half-failed.

```text
# After
Created: plugins/ValidateOrderPlugin.cs
Skipped: test stub (no *.Tests.csproj found in repo)
Next:    Register the step in plugins/steps.yaml, then run the check command.
```

One extra line stopped the guessing immediately.

### 2. The hint without a file path

A validation check printed a polite reminder when a release note was missing: *"Add a short note explaining the schema change."* It didn't say **where**.

So the agent invented a Markdown filename, amended the commit, re-ran the check, saw the same warning, and started over. Printing the exact expected path in the warning fixed it permanently.

### 3. The expected warning that sounded like a failure

During a dry run before compilation, a validation step printed:

```text
Warning: Plugin class 'Example.ValidateBudget' was not found in the built package.
```

Before `dotnet build` runs, that's completely normal. As the author, I'd shrug and carry on; the agent treated it like a broken build and ran redundant rebuilds trying to clear it. Splitting **"not built yet"** from **"missing after build"** stopped the wasted rebuilds straight away.

### 4. The parse error with no filename

When a merge left Git conflict markers in a YAML file, the parser printed:

```text
# Before (lots of git status / git diff / grep turns)
Error: YAML parse error at line 42: unexpected token '<<<<<<<'

# After (fixed in one turn)
Error: Merge conflict markers found in plugins/steps.yaml (line 42).
Next:  Resolve the conflict markers in plugins/steps.yaml, then re-run the check.
```

Fixing those four kinds of messages — without touching a single prompt — roughly halved the wasted turns on heavier plug-in runs (full breakdown in [Cutting AI agent runs from $3.65 to $0.38 per work item](/articles/agent-run-costs)).

## Practical CLI habits that help both agents and humans

The nice bonus is that clearer CLI output makes your tools much easier for colleagues — and future-you six months later — to use too:

1. **Fail fast instead of hanging on interactive prompts.** Waiting on `[y/N]` stalls CI runners and headless agents until timeout. Detect redirected `stdin`, exit non-zero, and print the exact confirmation flag needed.
2. **Offer `--json` alongside plain text.** Fancy tables and spinners look tidy in a terminal, but plain text and `--json` are far easier for both scripts and agents to parse.
3. **Say what was created, skipped, and untouched.** Silence is ambiguous; printing `Skipped:` with a short reason removes the guesswork.
4. **Put the file path, line number, and next step in errors.** Even a compact JSON error payload makes failures predictable:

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

5. **Return honest exit codes.** Returning `0` when a dry run found blocking issues hides failures from CI pipelines and tells callers it's safe to keep going.

## One quick check before merging any error message

Before leaving a log line or error in a CLI, ask one simple question:

> *If someone (or an agent) reads only this message, with no memory of how the tool was built, do they know which file broke and what to run next without guessing?*

Most of the time, fixing the error message beats rewriting the prompt.
