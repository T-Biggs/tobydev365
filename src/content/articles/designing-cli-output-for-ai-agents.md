---
title: "Fix your CLI's output, not your prompt"
description: "Why most wasted AI coding agent turns come from ambiguous CLI output rather than weak prompts, with real before-and-after examples that cut plug-in planning from 24 turns to 13."
pubDate: 2026-12-02
category: Deep Dive
tags: [ai-agents, tooling, cli, automation, dotnet]
featured: true
code: ART-10
relatedBuild: atlas
draft: false
---

When an AI coding agent burns twenty turns going in circles, the first instinct is almost always to edit the system prompt. Add another rule in capital letters. Tell it not to guess. Tell it to check the file first.

After logging hundreds of headless agent runs against real Dynamics 365 work items, I stopped touching the prompt first. Almost every loop of wasted turns had the same root cause: **a CLI command whose output left a gap**.

Humans quietly fill in those gaps using muscle memory and context. An agent sitting inside a headless loop doesn't have your muscle memory — it pays a full turn to check every assumption you left unspoken.

## The four output bugs that burned the most turns

Every one of these came straight out of reading run transcripts line by line.

### 1. The silent skip

A scaffold command created a new plug-in class, and in *some* project layouts it also generated a matching unit test stub — in others it skipped the test stub without mentioning it.

```text
# Before
Created plugins/ValidateOrderPlugin.cs
Done.
```

The agent expected a test file, didn't see one, and spent **five turns** searching directories, running `find`, checking `--help`, and wondering whether the command had failed.

```text
# After
Created: plugins/ValidateOrderPlugin.cs
Skipped: test stub (no *.Tests.csproj found in repo)
Next:    Register the step in plugins/steps.yaml, then run `change check`.
```

One extra line eliminated five turns immediately.

### 2. The hint without a file path

Our PR check printed a helpful suggestion when a documentation note was missing: *"Add a short release note explaining the schema change."* It didn't say **where**.

So the agent created a new Markdown file, read it back, amended the commit, ran the PR check again, saw the same warning because it had picked the wrong filename, and started over. Naming the exact target path in the warning fixed it permanently.

### 3. The expected warning that looked like an error

During a dry run before compilation, a validation step printed:

```text
Warning: Plugin class 'Example.ValidateBudget' was not found in the built package.
```

That's completely expected before `dotnet build` runs. To a human it's a shrug; to an agent it looks like a broken build. So the agent stopped planning, ran an unnecessary full build just to silence the warning, and burned extra wall-clock time and tokens.

Changing the message to distinguish **not built yet** from **missing after build** stopped the wasted rebuilds completely.

### 4. The error with no filename

When two parallel work items both appended to a shared YAML registration file, a merge left conflict markers behind. The parser failed with:

```text
# Before (~12 turns of git status / git diff / grep)
Error: YAML parse error at line 42: unexpected token '<<<<<<<'

# After (resolved in 1 turn)
Error: Merge conflict markers found in plugins/steps.yaml (line 42).
Next:  Resolve the conflict markers in plugins/steps.yaml, then re-run `change check`.
```

Those four output fixes — zero prompt edits — cut plug-in planning from **24 turns to 13**, and the heaviest plug-in builds from **~30 tool calls down to ~10**.

## A checklist for agent-friendly CLIs

The nice part about designing CLI output for agents is that **it makes the tool better for humans too**. Nobody likes guessing which file a parser choked on at the end of a long afternoon.

These are the rules I now follow in every `.NET` CLI command I write:

1. **No interactive prompts when stdin isn't a terminal (TTY).** Interactive `[y/N]` confirmations hang headless loops until timeout. Detect `Console.IsInputRedirected`, fail fast with a clear flag hint (`Pass --yes to confirm non-interactively`), and never sit waiting on stdin.
2. **Dual-mode output (`--json` + crisp text).** Pretty ANSI-formatted tables, spinners and progress bars waste tokens and break parsing. Support `--json` for structured consumers, and keep default plain-text output compact and grep-friendly.
3. **State what was created, skipped and untouched.** Silence is ambiguous. If a command skips a step because it's already up to date, print `skip` with the reason.
4. **Every error gets a location and a next step.** File path, line number (or resource ID), why it failed, and the exact command to run once fixed.
5. **Meaningful exit codes.** Don't return `0` when a dry run finds blocking issues, and don't collapse "nothing changed", "validation failed" and "transient network error" into the same exit code `1`.

Here's the JSON error shape I use across commands so both scripts and agents get deterministic structure without scraping prose:

```json
{
  "ok": false,
  "code": "CONFIG_UNKNOWN_KEY",
  "file": "plugins/steps.yaml",
  "line": 18,
  "message": "Unknown key 'filterAttributes' (did you mean 'filteringAttributes'?)",
  "next": "Fix the key name in plugins/steps.yaml and re-run `atlas check`."
}
```

## One question for every message

Whenever I write a log line, warning or exception message in a CLI now, I ask one question before committing it:

> *If an agent reads only this output, with no memory of how the tool is implemented, does it know the exact next command to run without guessing?*

If the answer is no, the bug is in the CLI — not the prompt.
