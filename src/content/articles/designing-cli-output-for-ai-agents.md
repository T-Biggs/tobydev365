---
title: "What I changed in my CLI output for AI agents"
description: "Most wasted turns in my headless coding-agent experiments came from ambiguous CLI messages I had written for myself, not weak prompts. Four real before-and-after fixes."
pubDate: 2026-12-02
category: Deep Dive
tags: [ai-agents, tooling, cli, automation, dotnet]
featured: true
code: ART-10
relatedBuild: atlas
draft: false
---

Whenever an AI coding agent went in circles for twenty turns during my experiments, my first instinct was always to edit the prompt. Add another rule in capital letters. Tell it not to guess. Tell it to check the file first.

After reading through enough run transcripts, I realised most of those loops were my own fault — not because of the prompt, but because **my CLI output left out context I was quietly filling in from memory**.

When I run a command I wrote myself, I remember which files it skips and which warnings are harmless. An agent running headlessly doesn't have that memory, so it burns a full turn verifying every unspoken assumption.

## Four output mistakes that burned the most turns

Every one of these came straight out of watching my own tools trip an agent up.

### 1. The silent skip

A scaffold command created a new plug-in class, and in *some* project layouts it also generated a matching unit test stub — in others it skipped the test stub without saying anything.

```text
# Before
Created plugins/ValidateOrderPlugin.cs
Done.
```

The agent expected a test file, didn't see one, and spent five turns running `find`, checking `--help`, and trying to figure out whether the command had failed.

```text
# After
Created: plugins/ValidateOrderPlugin.cs
Skipped: test stub (no *.Tests.csproj found in repo)
Next:    Register the step in plugins/steps.yaml, then run the check command.
```

One extra line stopped the guessing straight away.

### 2. The hint without a file path

A check printed a polite reminder when a release note was missing: *"Add a short note explaining the schema change."* It didn't say **where**.

So the agent invented a new Markdown filename, amended the commit, re-ran the check, saw the same warning, and started over. Printing the exact expected path in the message fixed it permanently.

### 3. The expected warning that looked like a failure

During a dry run before compilation, a validation step printed:

```text
Warning: Plugin class 'Example.ValidateBudget' was not found in the built package.
```

Before `dotnet build` runs, that's completely normal. I'd shrug and move on; the agent treated it like a broken build and ran an unnecessary rebuild just to clear the warning. Distinguishing **"not built yet"** from **"missing after build"** stopped the wasted rebuilds.

### 4. The error with no filename

When a merge left conflict markers in a YAML file, the parser printed:

```text
# Before (lots of git status / git diff / grep turns)
Error: YAML parse error at line 42: unexpected token '<<<<<<<'

# After (fixed in one turn)
Error: Merge conflict markers found in plugins/steps.yaml (line 42).
Next:  Resolve the conflict markers in plugins/steps.yaml, then re-run the check.
```

Just fixing those four kinds of messages — without touching a prompt — roughly halved the wasted turns on my heavier test runs.

## Habits I now try to follow in my own CLI commands

The nice side effect is that **clearer output makes tools nicer for humans too** — especially when I come back to a command six months after writing it.

1. **Fail fast instead of hanging on interactive prompts.** Waiting on `[y/N]` hangs non-interactive runs until timeout. Detecting redirected stdin and printing the exact confirmation flag saves a lot of head-scratching.
2. **Offer `--json` alongside plain text.** Fancy tables and spinners look nice in a terminal, but plain text or structured JSON is far easier for both scripts and agents to read.
3. **Say what was created, skipped and untouched.** Silence is ambiguous; printing `skip` with a short reason removes the guesswork.
4. **Include the file path, line and next step in errors.** Even a short JSON error payload makes failures predictable:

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

5. **Use sensible exit codes.** Returning `0` when a dry run found blocking issues hides failures from any script calling the tool.

## One question I try to ask now

Before I leave a log line or error message in a CLI, I try to ask one simple question:

> *If someone (or an agent) reads only this message, with no memory of how I wrote the tool, do they know what to run next without guessing?*

Usually, when a loop goes sideways, fixing the message beats rewriting the prompt.
