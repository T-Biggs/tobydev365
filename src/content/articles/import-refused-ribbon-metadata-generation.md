---
title: "\"Another [RibbonMetadataGeneration] running\": when Microsoft's own patches block your import"
description: "A solution import that's accepted, then refused because the environment is busy with work you can't see. Why a pre-check misses it, why retrying is safe, and how I made deploys wait it out instead of failing."
pubDate: 2026-12-21
category: Field Note
tags: [dynamics-365, dataverse, alm, pcf, deployment]
featured: false
code: ART-14
draft: false
---

I was pushing a small update to a PCF control on a dev environment early one morning: a version bump from 1.0.4 to 1.0.5, nothing else. The import failed twice in a row with this:

```text
Cannot start the requested operation [Import] because there is another [RibbonMetadataGeneration] running at this moment.
```

Nothing was imported and nothing changed. But my deploy tool checks for running imports and system jobs *before* it applies anything, and that check had come back clear. So what was running?

## What was actually happening

The solution history showed Microsoft had just patched the environment. Two of its own solutions (`CustomControlsCore` and `msdynce_ClientUtilityPatch`) had installed a few minutes before my first attempt. After an install like that, the platform regenerates ribbon metadata in the background, and while it does, it holds the same lock your import needs.

Microsoft's troubleshooting docs say it plainly: **Dataverse allows only one solution operation at a time**. Import, delete, publish, creating a solution component and *background ribbon calculation* all queue behind each other. Any concurrent request is refused until the previous one finishes.

The block cleared on its own in about 20 minutes. My retry, 15 minutes after the second failure, went straight through.

## Why a pre-check doesn't see it

This was the useful part. Before applying, my tool looked in the obvious places:

- `importjobs` for a running import
- `asyncoperations` for system jobs in progress
- the solution history for anything marked as started

The ribbon regeneration didn't show up in any of them. The failure also didn't come back as an error on the request. The import request was **accepted**, an import job was created, and then that *job* failed with the message above.

That has two consequences:

1. **You can't check for it up front.** Any "is the environment free?" check passes, and the conflict only appears once the import job runs.
2. **A retry on the request never fires.** Retry logic that wraps the HTTP call sees a success, because the call did succeed. The failure turns up later, when you poll the job.

## Why retrying is safe

When an import job fails this way, nothing has been imported. The lock is refused before any component is touched. My tool imports through a temporary unmanaged solution and deletes it afterwards, and both failed attempts cleaned up after themselves. So staging the same package and importing it again is safe, because the environment is in exactly the state it was before.

That's what made waiting it out the right fix, rather than failing and asking a person to try later.

## The fix: wait it out

The deploy now treats this specific failure as a reason to wait:

- When a polled import job fails with "Cannot start the requested operation … because there is another […] running", it's classed as **busy**, not as a failed deploy.
- The tool stages and imports again **every 30 seconds for up to 15 minutes**.
- If it's still busy after that, it fails with the environment's own message and says clearly that nothing was imported.
- Release installs and upgrades get the same treatment, and each retry shows up in the release's step log, so you can see it waited and why.

The 15-minute cap is a judgement call. In my case the block lasted about 20 minutes from the patch, and I've noted Microsoft installs elsewhere that blocked imports for 30 minutes or more. Microsoft's own guidance for "a solution is currently being imported" errors during system updates says the updates can arrive in waves over about an hour. If you deploy unattended overnight, which is exactly when Microsoft patches, a longer cap is reasonable.

## A related catch: the update wasn't live until it was published

Once the import went through, the control still showed 1.0.4. Importing a new version of a code component through an unmanaged solution succeeds, but the new version isn't live until customisations are published. `PublishXml` has no element for code components, and `pac pcf push` does a publish-all too, so the only option is `PublishAllXml`.

My tool normally never publishes everything, because that publishes any unrelated work in progress in the environment. I made one exception: on a PCF *update* whose first read-back still shows the old version, it publishes all once, then reads again. Creates never publish.

That publish is a solution operation too. It's refused with `0x80071151` while another import holds the lock, so it needs the same patience. On the successful run the import took 22 seconds and the publish about two minutes, and then the control showed 1.0.5.

## What to take from it

- **"Environment busy" is not always visible beforehand.** Ribbon metadata regeneration after a Microsoft patch holds the solution lock without showing up in import jobs, system jobs or solution history.
- **Check the job, not just the request.** An accepted import request says nothing about whether the import ran.
- **Busy failures are safe to retry.** Nothing was imported, so wait and try again rather than failing the deploy.
- **Know your maintenance window.** This patch landed just after 3am, which is also when unattended deploys tend to run. Check the environment's maintenance window and either schedule around it or make the deploy patient.
- **An updated PCF control needs a publish.** Bump the version, import, then publish all customisations, or it keeps serving the old one.
