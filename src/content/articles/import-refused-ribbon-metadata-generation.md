---
title: "Accepted, then refused: Dataverse's solution lock and the [RibbonMetadataGeneration] you can't see"
description: "An ImportSolutionAsync call that returns fine, a system job that fails with 'another [RibbonMetadataGeneration] running', and a pre-check that saw nothing. What holds the lock, why no query shows it, and how to wait it out."
pubDate: 2026-12-21
updatedDate: 2026-12-21
category: Field Note
tags: [dynamics-365, dataverse, alm, pcf, deployment, web-api]
featured: false
code: ART-14
draft: false
---

```text
Cannot start the requested operation [Import] because there is another [RibbonMetadataGeneration] running at this moment.
```

I got that from a routine PCF control update: a version bump and nothing else. It failed, retried, and failed again with the same message. Three things made it worth writing up:

- The import **request** succeeded. It was the system **job** that failed.
- My deploy script checks the environment is free before it imports, and that check had passed.
- Nothing I could query showed what was holding the environment.

## How the import is wired

The control goes in through a temporary unmanaged solution, using the async import path:

```http
POST /api/data/v9.2/StageSolution
{ "CustomizationFile": "<base64 zip>" }
→ StageSolutionResults { StageSolutionUploadId, StageSolutionStatus, MissingDependencies, ... }

POST /api/data/v9.2/ImportSolutionAsync
{
  "OverwriteUnmanagedCustomizations": false,
  "PublishWorkflows": false,
  "ImportJobId": "<new guid>",
  "SolutionParameters": {
    "@odata.type": "Microsoft.Dynamics.CRM.SolutionParameters",
    "StageSolutionUploadId": "<from StageSolution>"
  }
}
→ { "AsyncOperationId": "...", "ImportJobKey": "..." }
```

`StageSolution` validates the zip before anything is written. `ImportSolutionAsync` only queues the work, so you poll the system job:

```http
GET /api/data/v9.2/asyncoperations(<id>)?$select=statecode,statuscode,message,friendlymessage
```

The job is finished once `statecode` is `3` (Completed). Then `statuscode` tells you how it ended: `30` Succeeded, `31` Failed or `32` Canceled. On a failure, the per-component detail is in the `data` XML on `importjobs(<ImportJobKey>)`.

Both attempts went the same way. Staging was fine, the import returned ids, and then the job ended with statuscode `31` and the message above.

## Why the pre-check missed it

Before importing, the script refuses to start if anything that holds the customisation lock is already running:

```http
GET importjobs?$select=importjobid,solutionname,startedon
    &$filter=completedon eq null&$top=1

GET asyncoperations?$select=asyncoperationid,name,operationtype,startedon
    &$filter=(operationtype eq 203 or operationtype eq 204 or operationtype eq 207
              or operationtype eq 208 or operationtype eq 211)
         and (statecode eq 0 or statecode eq 2)&$top=1
```

Those operation types are solution import (203), publish all (204), delete-and-promote (207), uninstall (208) and stage-and-upgrade (211), in the Waiting or In Progress state. Both came back empty, and nothing showed in `msdyn_solutionhistories` either.

What the solution history did show was a pair of Microsoft patch solutions that had installed a few minutes earlier, already marked complete. The ribbon metadata rebuild that follows an install like that was still running in the background, and it doesn't appear in any of these tables.

## The lock

Microsoft's article on [concurrent solution operation failures](https://learn.microsoft.com/troubleshoot/power-platform/dataverse/working-with-solutions/concurrent-solution-operation-failures) explains it: **Dataverse allows only one solution operation at a time**. Import, delete, publish, creating a solution component and *background ribbon calculation* all take the same lock, and a second operation gets a `CustomizationLockException`:

```text
Cannot start the requested operation [<yours>] because there is another [<theirs>] running at this moment.
```

The same lock shows up in other ways too:

| Code | When | Message (trimmed) |
|---|---|---|
| `0x80071151` | Import or `PublishAllXml` during another import | "…because there is another [Import] running…" |
| `0x80048563` | Creating a Custom API while a column is being created (HTTP 429, no `Retry-After`) | "…a schema customization request is currently being ran" |
| `0x80040216` | Creating a lookup seconds after another (HTTP 400) | "Cannot start the Cascade SP generation as there is already one running" |
| *(job message)* | Import system job, after a platform patch | "…because there is another [RibbonMetadataGeneration] running…" |

The first three come back on the HTTP response, so a normal retry handles them. The last one doesn't, because the request succeeded. It only exists on the job record, minutes later.

## Retrying safely

The lock is refused before any component is imported, so a failed job changes nothing. After both failures the control was still on its old version and no temporary solution was left behind. That means you can safely run the whole sequence (stage, import, poll) again from scratch.

The fix is to classify the **job's** failure, not just the request's, and to loop around the whole sequence:

```csharp
// Sketch
var deadline = now + TimeSpan.FromMinutes(15);
while (true)
{
    var uploadId = await Stage(zip);
    var job = await ImportAsync(uploadId);
    var result = await WaitForJob(job);

    if (result.StillRunning) return Fail(result);   // past the import timeout: leave it alone
    if (result.Succeeded) break;
    if (result.Canceled || !IsBusy(result.Message)) return Fail(result);

    if (now + TimeSpan.FromSeconds(30) > deadline)
        return Fail($"{result.Message} (still busy after 15 minutes; nothing was imported)");
    await Delay(TimeSpan.FromSeconds(30));
}

static bool IsBusy(string message) =>
    message.Contains("because there is another", StringComparison.OrdinalIgnoreCase)
    || message.Contains("Cannot start the requested operation", StringComparison.OrdinalIgnoreCase)
    || message.Contains("solution is currently being imported", StringComparison.OrdinalIgnoreCase);
```

The decisions behind it:

- **Loop the whole sequence, not the HTTP call.** Retrying only the poll just reads the same failed job again.
- **"Still running" and "busy" are different outcomes.** A job still running past the timeout might yet succeed. Starting another import on top of it would make things worse.
- **Never retry a canceled job (statuscode 32).** Someone or something stopped it on purpose.
- **The 15-minute cap is a guess.** This block cleared in about 20 minutes from the patch, and I've seen larger Microsoft installs hold imports for 30 minutes or more. Microsoft's [guidance on update waves](https://learn.microsoft.com/troubleshoot/dynamics-365/customer-service/channel-integration-framework/troubleshoot-third-party-contact-center#deployment-and-publishing) says they can arrive over about an hour, so raise the cap for unattended deploys.
- **Say "nothing was imported" in the error.** That's what the person reading it needs to know first.

## A job that just sits there

Sometimes it goes the other way. I've seen a queued `ImportSolution` job sit at **Waiting** for 30 minutes during a Microsoft install. Canceling it and importing again went through straight away:

```http
PATCH /api/data/v9.2/asyncoperations(<id>)
{ "statecode": 3, "statuscode": 32 }
```

That's observed behaviour, not documented. Check the solution history before you cancel anything.

## Then the publish

Once the import went through, the form *still* served the old control. Importing a code component through an unmanaged solution doesn't make the new version live until customisations are published. `PublishXml` has no element for code components, and `pac pcf push` does a publish-all itself, so the only route is `PublishAllXml`.

I avoid publishing everything as a rule, because it also publishes whatever else is pending in the environment. So the script publishes only on a PCF update whose read-back of `customcontrols` still shows the old version, once, and then reads again. That publish takes the same lock, so it can be refused with `0x80071151` too. On the run that worked, the import took 22 seconds and the publish about 2 minutes.

## If you hit this

1. **Don't trust the request.** For `ImportSolutionAsync`, success is `asyncoperations` statecode 3 with statuscode 30. For anything else, read `importjobs.data`.
2. **Treat "Cannot start the requested operation … another […]" on a job as busy.** Nothing was imported. Wait, then start the whole import again.
3. **Don't expect a pre-check to catch it.** Ribbon regeneration after a patch doesn't show in `importjobs`, `asyncoperations` or solution history. Look for recent Microsoft installs in the history and give them time.
4. **Know your maintenance window.** Patches tend to land overnight, which is exactly when unattended deploys run.
5. **Bump the PCF version and publish all.** Otherwise the form keeps serving the old bundle.
