---
title: "Patching a proprietary binary export format without writing a parser from scratch"
description: "Why patching a verified template export beat trying to reverse-engineer a closed enterprise tool's entire file format, and the discipline of proving a byte-for-byte round-trip before editing a single field."
pubDate: 2026-11-12
category: Deep Dive
tags: [reverse-engineering, integration, tooling, automation, architecture]
featured: false
code: ART-06
draft: false
---

Older enterprise integration platforms love drag-and-drop designers that save their work into opaque, proprietary binary export files. That's manageable when you only have two or three small tasks. Once you're maintaining dozens of near-identical sync tasks — each with SQL queries, scripts and field mappings — clicking through modal dialogs stops being realistic.

My first instinct was to try decoding the entire file format from scratch so I could generate valid exports cleanly from code. I wasted plenty of time down that rabbit hole before realising it was the wrong trade-off. What actually worked was much simpler: **patching a known-good template export**.

## Why building from scratch breaks

Proprietary task exports tend to carry twenty years of accumulated internals: custom headers, internal lookup indexes, nested compression streams, and serialised vendor objects full of version-sensitive flags and layout data.

If you generate a file from scratch and get even one undocumented flag wrong, the importer rarely gives a helpful message — you just get a cryptic error code or a designer that crashes when someone opens a step.

## What ended up working: patch only what you author

Instead of trying to understand 100% of a closed format, only touch the small slice you actually care about:

1. **Export a real, working task** built in the vendor's own designer to act as a golden template.
2. **Unpack the container into raw chunks** without trying to re-serialise chunks you don't need to edit.
3. **Prove a byte-for-byte round-trip first.** Before editing a single character, make sure your unpack → repack step produces the exact same SHA-256 hash as the untouched original:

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

4. **Patch only the authored pieces** — task names, unique IDs, SQL queries, scripts, mappings and links — and write every untouched binary chunk straight back verbatim.

That single round-trip assertion saved me from a lot of guesswork. If the tool can't rebuild an untouched export identically, I don't let it touch a real task.

## Surprises that still bit me along the way

Even with a clean round-trip, closed importers enforce hidden invariants that only show up through careful testing:

- **Internal indexes matter.** Tidying up or renumbering internal table-of-contents indexes can cause an import to fail outright; keeping the template's internal layout alone and only rotating the logical task ID when cloning is far safer.
- **Cloned steps carry hidden cross-references.** Copying a step blob without updating internal step references can import cleanly and then crash at runtime pointing at the wrong step.
- **Metadata is often stored in more than one place.** Some legacy tools duplicate variable or step definitions across separate sections of the export — updating only one imports fine and fails mysteriously when the task runs.
- **Copied steps pile on top of each other visually.** Generating steps from a template gives them all the same canvas position until you lay out explicit `(x, y)` coordinates so the imported task is still readable in the designer.

## Habits that kept testing safe

When you don't have direct access to the integration server and every test goes through an import cycle, small boring habits help a lot:

- **Always import generated tasks disabled** so nothing runs against live connections until someone has opened and checked it.
- **Test one new edit type at a time** against a minimal task before wiring it into a larger generator.
- **Re-export after the first clean import and diff it.** Comparing what you imported against what the server exports back immediately shows fields the server normalised or filled in automatically.
- **Keep authored SQL and scripts as plain text in Git.** Generating the binary export from versioned text files means business-logic edits look like normal diffs instead of opaque blobs.

You don't need to master every byte of a proprietary format to automate the painful parts safely — you just need to prove you haven't disturbed the bytes you didn't mean to touch.
