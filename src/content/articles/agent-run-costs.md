---
title: "Cutting AI agent runs from $3.65 to $0.38 per work item"
description: "How I measured where an agent delivery loop for Dynamics 365 spent its money and time, and the changes that brought each work item down to cents and a few minutes."
pubDate: 2026-11-26
category: Deep Dive
tags: [ai-agents, dynamics-365, tooling, cost, automation]
featured: true
code: ART-06
relatedBuild: atlas
draft: false
---

For a few weeks I've been testing an agent loop that takes a plain-language work item and carries it through to a draft PR on a Dynamics 365 dev environment. The first runs worked, which was the exciting part. They also cost **$3.65 per work item**, which was not.

That isn't much for one item. But the whole point was to run a loop like this on every small change, and at that price it was never going to be used routinely. This is how I got it down to **$0.38**, and later to a few cents for simple items, and what I learned about where agent cost actually comes from.

## The loop

Each work item goes through four steps, each one a separate headless agent run:

1. **Refine.** Turn the plain-language request into a user story with acceptance criteria, open questions, a short design note and a **change file**: a YAML description of the tables, columns, form fields and views the item needs.
2. **Build to approval.** Create a branch, check the change file and do a dry run against dev, then stop once for approval. That stop is where it says what will be permanent once applied, such as logical names, column types and choice values.
3. **Build after approval.** Apply the change to dev, sync the solution back into source control, bump the version, run the PR checks and commit.
4. **Review.** Read the diff and the PR check output, and bring in plug-in or PCF reviewers only if C# or PCF code changed.

All of it runs against throwaway test backlogs, such as asset maintenance, equipment loans and visitor management, with mistakes deliberately planted for the reviewer to find. That gives me a fixed answer key: I know exactly what a good review should catch.

## Measure first

The first thing I did was stop guessing. Every run now records its cost and timings, step by step, into a small self-hosted log (one JSON line per run, stored in Postgres and shown in Grafana):

```json
{
  "workItem": "104",
  "step": "build-after-approval",
  "model": "mid-tier",
  "turns": 14,
  "inputTokens": 182400,
  "cachedTokens": 149200,
  "outputTokens": 3120,
  "costUsd": 0.28,
  "modelMs": 31400,
  "toolMs": 96800,
  "outcome": "ok"
}
```

Breaking the $3.65 down showed this:

| Step | Cost | Notes |
|---|---|---|
| Refine | $0.15 | |
| Build to approval | $0.66 | ran on the largest model |
| Build after approval | $2.29 | 44 turns |
| Review | $0.55 | ran on the largest model |
| **Total** | **$3.65** | |

The cost of a step is roughly **turns × context per call × model price**. All three were too high.

### Every call started heavy

Before the agent had done anything, every single call carried around **58k tokens** of context:

- About 15k from my own user-level plugins and skills, which load for every session on my machine, whether a headless build needs them or not.
- About 9k from a 23 KB instructions file that the CLI generated into each project.
- Tool definitions for tools the step never used.

Multiply that by every turn of every step, and it adds up quickly.

### Two steps were on the wrong model

Two steps had no model set, so they quietly fell back to the largest and most expensive one. Nobody chose that; it was just the default.

### Most calls were mechanical

In a typical build, around **40 of 56 calls** were busywork rather than judgement: looking up `--help` text, retrying a formula column until the syntax was accepted, exporting form XML, editing it and putting it back. That's work a tool should do in one command, not an agent in a dozen turns.

### Blocked reruns

One more, smaller leak: a mismatch between how the allow-list named the CLI and how the agent called it meant some runs were blocked and re-run from scratch. That added about $2 before I noticed.

## Round one: $3.65 → $0.97

The first round went after the obvious waste:

- **Strip headless runs back to what they need.** Excluding my personal plugins and MCP tools from headless runs took about 40% off every step.
- **Set a model on every step on purpose.** A mid-size model became the default for building.
- **One approval gate per item.** Earlier versions stopped and resumed several times per item. Each resume reloaded context, so one stop is cheaper as well as easier to use.

The build-after-approval step went from 44 turns to 14, and from $2.29 to $0.50.

## Round two: $0.97 → $0.38

The second round moved work out of the agent and into the CLI:

- **Refine drafts the change file.** The structured part of the work is decided once, up front, in a small YAML format a tool can validate and apply deterministically:

```yaml
workItem: "104"
tables:
  - logicalName: demo_asset
    columns:
      - logicalName: demo_nextservicedate
        displayName: "Next Service Date"
        type: dateOnly
      - logicalName: demo_status
        displayName: "Asset Status"
        type: choice
        options:
          - { label: "In Service", value: 100000000 }
          - { label: "Due Maintenance", value: 100000001 }
          - { label: "Retired", value: 100000002 }
    forms:
      - name: "Information"
        addFields: [demo_nextservicedate, demo_status]
```

- **A read-only `change check`** validates the file before anything touches dev.
- **`change apply --finish`** applies the change, syncs the solution and bumps the version in one command, replacing a dozen agent calls with one.
- **Smallest model for refine and review.** This was the change I was most nervous about. It was around ten times cheaper and still found **28 of the 30 planted bugs**: 10 of 10 in the solution, 10 of 11 in plug-ins and 8 of 9 in PCF.
- **Reviews are diff-only**, and the plug-in and PCF reviewers only run when there's code to review. They stay on the mid-size model, because that's where the judgement is; a metadata-only review now costs about a cent.

| Step | Start | Round 1 | Round 2 |
|---|---|---|---|
| Refine | $0.15 | $0.16 | $0.008 |
| Build to approval | $0.66 | $0.16 | $0.08 |
| Build after approval | $2.29 | $0.50 | $0.28 |
| Review | $0.55 | $0.15 | $0.015 |
| **Total** | **$3.65** | **$0.97** | **$0.38** |

## Round three: trimming the context

With the obvious waste gone, the fixed cost of each call started to matter:

- **Only the tools a step uses.** Limiting headless runs to seven built-in tools removed about 21k tokens of unused tool definitions per call, taking a call from **36k to 15k tokens**.
- **No personal instructions in headless runs.** Every step had been reading my own global instructions file, which pointed it at a 47 KB index of my notes. Excluding it cost nothing and saved a lot.
- **Feed the agent its context directly.** Instead of each step re-reading the work item and re-running a solution digest, the script now puts the item, the refined story, the change file and digests of only the tables it names into the prompt. That's about 11k characters for a two-table item.

After this round a metadata-only item cost about **$0.14**, and a plug-in item **$0.27–0.32**.

## Time, not just money

Once the cost was low, wall-clock time became the thing I noticed. And the model turned out to be a small part of it: only **20–35%** of a build was spent waiting for the model. The rest was tools and Dataverse.

| Where the time went | Before | After |
|---|---|---|
| Solution sync (unmanaged + managed export) | 70–145 s | 27–40 s |
| PCF deploy | ~152 s | ~10 s |
| Build, metadata item | 145–256 s | 111–148 s |
| Build, plug-in item | 256–517 s | 120–147 s |

The sync was slow because it exported the unmanaged and managed solutions one after the other. Running both exports at the same time on two connections produced identical files in a fraction of the time. The PCF deploy now uploads only the control files that actually changed, as long as the manifest's shape hasn't. The rest came from small things, such as a deploy that slept a fixed 60 seconds and a shell timeout that cut off a long command, so the agent then sat polling it for several calls.

To find these, I split each step into **model time** and **tool time** from the run's transcript: the gap between a tool call and its result is tool time, and the rest is the model. A metadata item came to about 3m20s in total, and one command, applying the change, was 77–97 seconds of it. Dataverse's own latency also varies by ±20 seconds between runs, so I learned to judge timings over several items rather than one.

## Losing an item costs more than a slow step

The biggest waste wasn't any single slow step. It was **items that didn't finish**.

Several runs stopped because the solution sync picked up a tiny, unrelated difference from dev, like a publisher name or a control's help text, and the agent quite reasonably paused to ask about it. In an unattended run, that's a whole item thrown away, plus the time to restart it.

The fix was to make each run **commit only its own item's files** and set everything else aside, then merge back and restore dev's state afterwards. The first fully green run of the whole test backlog followed: **17 of 17 items** built, checked and merged.

Running items side by side helped too. Each item gets its own clone, and only the parts that touch dev share a lock, because a sync pulls every unsynced change in the environment. A full test backlog went from about 23 minutes to 13½ at the same cost. On the later backlogs, items averaged around **four minutes and five cents each**, at roughly **17 items an hour** with six running at once.

## Fix the tool's output, not the prompt

The most useful lesson from all of this was where wasted calls really come from. Almost every time, it was **tool output that left a gap**:

- **A silent skip.** A command scaffolded a new plug-in but only wrote a test stub in some projects, and didn't say so. The agent spent five calls looking for a file that was never created.
- **A hint without a path.** The PR check's own "next step" hint suggested writing to a file, so the agent wrote it, read it back, amended the commit and ran the check again.
- **An expected warning that looked like an error.** A dry run warned that a new plug-in class "isn't in the package", which is true until you build, so the agent ran an extra build to make the warning go away.
- **An error with no location.** When two parallel items both appended to the same registration file, a merge left conflict markers, and the YAML error didn't name the file. The agent spent about twelve calls digging through git to find it.

None of these needed a better prompt. Each one needed the tool to say what it had done, or exactly what to do next:

```text
# Before: vague error → agent spends ~12 turns running git status/diff/grep
Error: YAML parse error at line 42: unexpected token '<<<<<<<'

# After: exact path + explicit remediation → resolved in 1 turn
Error: Merge conflict markers found in plugins/steps.yaml (line 42).
Next:  Resolve the conflict markers in plugins/steps.yaml, then re-run `change check`.
```

After those fixes, plug-in planning went from **24 turns to 13**, and the heaviest plug-in builds from around 30 calls to about 10. Refine is now two tool calls plus the reply.

It changed how I write CLI output in general. I now ask of every message: if an agent reads only this, does it know the next step without guessing?

## What I'd tell anyone starting out

- **Log cost per step from day one.** Without the breakdown I'd have tuned prompts and never found the 58k tokens of baggage.
- **Check what loads before the agent does anything.** User-level plugins, instruction files and unused tool definitions are paid for on every call.
- **Pick a model for every step.** Defaults quietly pick the most expensive one.
- **Small models are better than I expected** at structured work with a clear answer key, as long as you measure it.
- **Move anything deterministic into a tool.** If it doesn't need judgement, it shouldn't cost a turn.
- **Optimise for finished items, not fast steps.** One lost item costs more than any slow step.
- **Watch for cumulative numbers.** Resumed sessions reported their cost for the whole session so far, not the step, so my early "build" costs quietly included the planning. Check what a number actually measures before you optimise against it.

## What's next

Plug-in planning is now the most expensive part of an item, so that's where I'm looking next. I'm also working on a planning step that reads a whole backlog, works out which items depend on which, and runs them in waves, so a failure only holds back the items that depend on it.

Everything here runs inside an OS-level sandbox, with network access limited to the environments I've pinned for it. Cheap is only useful if it's also safe to leave running.
