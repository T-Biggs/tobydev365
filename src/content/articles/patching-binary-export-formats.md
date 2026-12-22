---
title: "Don't rebuild a closed binary export format: patch a known-good one and prove the round-trip"
description: "Generating task exports for a closed integration designer from code. Why decoding the whole format is the wrong trade-off, the SHA-256 round-trip gate that makes patching safe, and the undocumented rules the importer still enforces."
pubDate: 2026-11-12
updatedDate: 2026-12-21
category: Deep Dive
tags: [reverse-engineering, integration, tooling, automation, architecture]
featured: false
code: ART-06
draft: false
---

```text
Round-trip mismatch: <n>B (<sha256[:12]>) != <m>B (<sha256[:12]>)
```

That's the only error my export generator is allowed to throw before it touches a single field. If it can't unpack and repack an untouched export byte for byte, it doesn't get to write a real one.

The background: an older on-premises integration platform with a Windows drag-and-drop designer. Tasks export to an opaque, proprietary binary file. Two or three tasks are fine to maintain by clicking through dialogs. Dozens of near-identical sync tasks, each full of SQL, scripts and field mappings, are not: GUI edits are slow, easy to get wrong, and impossible to review in a pull request.

## The dead end: decode everything

The obvious move is to decode the whole format and generate clean exports from code. I went some way down that road before deciding it's the wrong trade-off.

An export like this carries years of accumulated internals:

- custom headers
- an internal table-of-contents index
- nested compression streams
- serialised vendor objects full of version-sensitive flags and canvas layout metadata

Get one undocumented byte wrong in a from-scratch file and the importer rarely tells you why. Either you get a cryptic error code on import, or it imports fine and the designer crashes when someone opens a step three months later. The second failure is the expensive one.

## Patch only what you author

Instead of understanding 100% of a closed format, I only touch the slice I write myself.

1. **Build a real task in the vendor's designer and export it.** That's the golden template. Every undocumented version flag and default object in it is valid by construction.
2. **Unpack only the container framing** into raw chunks. Don't deserialise or rebuild chunks you don't need to edit.
3. **Prove a byte-for-byte round-trip** on the untouched template before editing anything.
4. **Patch only the authored pieces**: task name, task GUID, SQL, scripts, field mappings and step links. Write every other chunk back verbatim.

The gate in step 3:

```python
import hashlib
from pathlib import Path

def assert_byte_identical_roundtrip(export_path: Path, unpack, pack) -> None:
    original = export_path.read_bytes()
    records = unpack(original)
    rebuilt = pack(records)

    if rebuilt != original:
        orig_hash = hashlib.sha256(original).hexdigest()[:12]
        new_hash = hashlib.sha256(rebuilt).hexdigest()[:12]
        raise AssertionError(
            f"Round-trip mismatch: {len(original)}B ({orig_hash}) != {len(rebuilt)}B ({new_hash})"
        )
```

That one check removes most of the guesswork. If the packer reproduces the template exactly, any difference in a generated export is a difference I made on purpose.

## What the importer still enforces

A clean round-trip doesn't mean a clean import. The importer has rules that only showed up by testing one change at a time:

| Rule | What goes wrong if you ignore it | What I do |
|---|---|---|
| Internal indexes matter | Tidying or renumbering the table-of-contents index makes the import fail outright | Leave the template's index layout alone; rotate only the logical task ID when cloning |
| Cloned steps carry hidden cross-references | A copied step blob with stale internal step pointers imports cleanly, then jumps to the wrong step at runtime | Update the step pointers whenever a step is cloned |
| Metadata is duplicated across sections | Variable or step definitions live in two chunks; updating one imports fine and fails when the task runs | Patch both copies together |
| Canvas coordinates | Cloned steps inherit the same `(x, y)` and stack on top of each other in the designer | Lay generated steps out on a grid so a human can still open and read the task |

The last one isn't a correctness problem. It's a supportability one: someone who isn't me will open these tasks in the designer.

## Testing across an on-site boundary

I don't have direct access to the integration server. Every test is an import cycle done by someone else, so each one has to count.

- **Import generated tasks disabled.** Nothing runs against live connections until someone has opened and checked it.
- **One new edit type at a time,** on a minimal task, before it goes into the full generator.
- **Re-export after the first clean import and diff it.** Comparing what I sent with what the server exports back shows every field the server normalised or defaulted.
- **Keep authored SQL and scripts as plain text in Git.** The binary export is generated from versioned text, so a mapping or SQL fix shows up as a normal diff instead of an opaque blob.

## If you're about to do this

1. Export a working task from the vendor's own tool and treat it as read-only.
2. Write the unpack/pack pair for the container only, and don't move on until the round-trip hash matches.
3. List exactly which fields you author. Everything else is copied verbatim.
4. When you clone anything, look for the second copy of its metadata and its internal pointers.
5. Import disabled, re-export, diff.
