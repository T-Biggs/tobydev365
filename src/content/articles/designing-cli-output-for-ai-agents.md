---
title: "Fix your CLI output before tweaking your prompt: four messages that cost a headless agent 5–12 turns each"
description: "Most wasted turns in my headless coding-agent runs came from CLI messages I'd written for myself: a silent skip, a hint with no path, a normal warning that read like a failure, a parse error with no filename. Before-and-after output and the rules I now follow."
pubDate: 2026-12-02
updatedDate: 2026-12-21
category: Tooling
tags: [ai-agents, tooling, cli, automation, dotnet]
featured: true
code: ART-10
relatedBuild: atlas
draft: false
---

```text
Error: YAML parse error at line 42: unexpected token '<<<<<<<'
```

That line cost about 12 turns of `git status`, `git diff` and `grep` in a headless agent run. It's from my own CLI. When an agent went in circles during my Dynamics 365 backlog runs, my first move was to edit the prompt: another rule in capitals, "don't guess", "read the file first". Reading enough transcripts showed most loops were caused by output that left out something I'd been filling in from memory.

When you run a tool you wrote, you know which files it skips and which warnings are harmless. An agent, or a colleague using the tool for the first time, doesn't. So it spends turns checking every unstated assumption.

## The four messages

| # | Message problem | What the agent did | Cost |
|---|---|---|---|
| 1 | Silent skip | Hunted for a missing file | 5 turns |
| 2 | Hint without a path | Invented a filename, looped | Repeat until stopped |
| 3 | Normal warning that read like failure | Rebuilt to clear it | Redundant builds |
| 4 | Parse error without a filename | Searched the repo | ~12 turns |

### 1. The silent skip

The scaffold command creates a C# plug-in class. In some project layouts it also creates a unit test stub; in others it skips the stub and says nothing.

```text
# Before
Created plugins/ValidateOrderPlugin.cs
Done.
```

The agent expected a test file, didn't find one, and spent five turns running `find`, reading `--help`, and working out whether the command had half-failed.

```text
# After
Created: plugins/ValidateOrderPlugin.cs
Skipped: test stub (no *.Tests.csproj found in repo)
Next:    Register the step in plugins/steps.yaml, then run the check command.
```

### 2. The hint without a path

A check printed a reminder when a release note was missing: "Add a short note explaining the schema change." It didn't say where.

The agent made up a Markdown filename, amended the commit, re-ran the check, got the same warning, and started again. Printing the exact expected path in the warning ended it.

### 3. The normal warning that read like a failure

A dry run before compilation printed:

```text
Warning: Plugin class 'Example.ValidateBudget' was not found in the built package.
```

Before `dotnet build` has run, that's expected. I'd ignore it; the agent treated it as a broken build and rebuilt to clear it. Splitting the message into **"not built yet"** and **"missing after build"** stopped the rebuilds.

### 4. The parse error without a filename

Git conflict markers left in a YAML file after a merge:

```text
# Before (many git status / git diff / grep turns)
Error: YAML parse error at line 42: unexpected token '<<<<<<<'

# After (fixed in one turn)
Error: Merge conflict markers found in plugins/steps.yaml (line 42).
Next:  Resolve the conflict markers in plugins/steps.yaml, then re-run the check.
```

## Result

Fixing those four messages, without touching a prompt, cut plug-in planning from 24 turns to 13 and heavy plug-in builds from ~30 calls to ~10. Roughly half the wasted turns on the heavier runs went. The cost breakdown is in [$3.65 to $0.38 per work item](/articles/agent-run-costs).

## Rules I now follow

These help a person reading the output too, including me in six months.

1. **Fail fast instead of prompting.** A `[y/N]` prompt stalls CI runners and headless agents until they time out. Detect redirected `stdin`, exit non-zero, and print the flag that confirms.
2. **Offer `--json` next to plain text.** Tables and spinners look good in a terminal; scripts and agents parse plain text and JSON.
3. **Say what was created, skipped and left alone.** Silence is ambiguous. `Skipped:` with a reason removes the guess.
4. **Put file, line and next step in every error.** As JSON:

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

5. **Return honest exit codes.** Exit `0` from a dry run that found blocking issues and CI, and any caller, carries on as if it's safe.

## The check before merging any message

> If someone reads only this message, with no memory of how the tool was built, do they know which file broke and what to run next?

If the answer is no, fix the message before the prompt. To find the candidates, grep your agent transcripts for the same tool called three or more times in a row, and read the output just before the first call.
