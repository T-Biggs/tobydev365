---
title: "Syncing on-premises Sage 200 into Dynamics 365 without ever writing to Sage"
description: "How I built a near-real-time sync from on-premises Sage 200 to Dynamics 365 online through a third-party integration platform: staging, safe reads, watermarks, database-first error handling and generating the tasks from code."
pubDate: 2026-11-30
category: Deep Dive
tags: [dynamics-365, sage-200, integration, sql-server, architecture, tooling]
featured: true
code: ART-04
draft: false
---

This was the biggest piece of work I did this autumn, and the one I learned the most from. A customer runs Sage 200 on-premises and wanted their customers, orders and invoices visible in Dynamics 365 — close to real time, with no duplicates, and without putting Sage at any risk.

Here's how it ended up, including the parts I got wrong first.

## The setup

Nothing about this is a native Microsoft integration:

- **Sage 200** runs on a SQL Server inside the customer's own network. It holds several trading companies, each in its own database.
- **Dynamics 365** runs online, in Microsoft's cloud.
- In between sits a **commercial third-party integration platform**, installed on a server on-site. It's the only piece that can see both sides: it reads SQL Server locally and talks to Dynamics 365 through its own CRM connector.

I don't have direct access to that server. I build everything on my own machine — SQL scripts and the integration tasks themselves — and they're imported and run on-site, with the logs and exports sent back to me. That shaped a lot of the decisions below: every round trip is slow, so each change had to be small, deliberate and easy to check.

## The rules

I set three rules at the start, and they made a surprising number of later decisions for me.

**1. The sync never writes to Sage.** It's the system of record. No triggers, no change tracking, no helper tables in its databases. Anything that touches Sage's schema becomes a risk at the next Sage upgrade and a difficult support conversation.

**2. Only real source data goes into Dynamics 365.** If Sage has the value, send it as it is. If it doesn't, leave the field empty. I learned this one properly early on: my first full load gave every account number a company prefix to keep them unique across trading companies. It worked, it looked tidy, and it was wrong — those values didn't exist anywhere in Sage. A few hundred accounts were bulk-deleted and reloaded with the real codes.

**3. Design first, then build.** Every open question went into a short decisions workbook — a proposal per item and an agree/change drop-down — before any of it was built.

## The data model

Each customer becomes an **Account** in Dynamics 365, with its account number set to the Sage customer account code, unchanged.

Because one customer can trade with several of the Sage companies, each company's view of that customer becomes a separate **Sage Account** record underneath the main Account. It has an alternate key of *company + customer code*, which is what makes it safe to create-or-update without duplicates.

Linking customers across companies was the trickiest bit. The obvious approach — same customer code in each company means same customer — is wrong, because different customers often share a code across companies. Instead, the secondary companies hold the main company's customer code in a separate field, and that's what the link is built on.

Orders, order lines, invoices and invoice lines then hang off the right Sage Account.

## Two hops, via staging

Data moves in two hops rather than going straight from Sage to the cloud:

1. **Sage → staging.** Stored procedures read Sage and write into a staging database on the same on-premises SQL Server.
2. **Staging → Dynamics 365.** An integration task loops over the rows waiting to go, pushes each one through the CRM connector, and marks it as processed or failed back in staging.

Staging earned its place for a few reasons:

- **It stores the Dynamics 365 record IDs.** Once a row has been created, every later update goes straight to the right record. No searching, which is both faster and removes a whole class of "found two matches" problems.
- **It's restartable per row.** If a run dies halfway through, the next one carries on from where it stopped.
- **It can tell what's actually changed.** Each staged row carries a hash of its source values, so a row is only marked as changed when something that matters is different.
- **Errors stay on-site and queryable.** More on that below.
- **It matched the customer's existing pattern.** Their other integrations already worked this way, so it was familiar to the people who'd support it.

## Reading Sage safely

Even reading has to be done carefully. The customer had moved away from a previous Dynamics 365 integration partly because of record-locking problems in Sage, so the last thing I wanted was a sync that blocked people from saving orders.

Their Sage admin suggested a pattern that I've since adopted as my default:

- **One view per Sage table per company**, living in the staging database, each reading with `NOLOCK`.
- The views are **generated from a company config table**, so pointing at a different environment — or adding a company — just means re-running one procedure. Twelve tables across three companies came to 36 views without writing any of them by hand.
- Every extract reads through those views, never Sage's tables directly. It also gives the admin one place that lists every object we read, which is exactly what they grant access against.
- The admin added an **index on the last-modified column** of the busiest tables. Out of the box, most of them only had a primary key index, so the "anything changed?" check below would have been a full table scan every five minutes.

`NOLOCK` has well-known risks, so it's worth being explicit about why they're acceptable here:

| Risk | Why it's covered |
|---|---|
| A row is read halfway through an update | Its hash looks changed, so it's simply read again on the next run |
| A row is missed or read twice | The ten-minute overlap on every change check, plus the nightly full extract |
| A duplicate is inserted into staging | Staging is keyed on Sage's own ID |

## Near real time with a watermark

The first version ran the whole chain once an hour. When I looked at the timings, the extract only took seconds — the hour was purely the schedule. So the run now starts with a cheap check instead:

- **Every five minutes**, one query looks at the newest last-modified timestamp across six tables: customer accounts, orders and order lines, invoices and invoice lines, and the customer ledger (so payments count as a change too).
- If nothing has moved, the run ends in about **a second**.
- If something has, the extract runs from a stored **watermark minus ten minutes** of overlap, and only those rows go on to Dynamics 365.
- An **application lock** means a run that starts while another is still going reports "busy" and stops, and the schedule is set not to overlap anyway.
- A **full extract** runs nightly, on the first run after 2am.
- A **watchdog view** flags the sync as late if there's been no change check for 30 minutes, or no full extract for 26 hours.

I started at a two-minute schedule and backed off to five while it bedded in. It can step back down once it's proven stable.

That nightly full extract turned out to matter more than I expected. **Overdue balances change when a due date passes**, even though nobody has edited the record, so no timestamp moves. On one night, six accounts changed with no edits at all. Only the full extract catches that.

The other limitation is that the change check only happens at the start of a run. Anything that changes during a long run comes through on the next one — which is fine, as long as you know it's how it works.

## Pushing to Dynamics 365

Every entity is handled by the same section pattern inside the integration task:

> next key → anything left? → query the row → is it already in Dynamics 365? → update or create → did it work? → mark processed, or mark failed

The load order matters: Accounts and Sage Accounts first, then contacts, orders, order lines, invoices and invoice lines, so every parent exists before its children arrive.

Speed per row:

| Entity | Time per row | Roughly |
|---|---|---|
| Accounts (with Sage Account, during the first load) | ~3.6 s | — |
| Orders | ~1.6 s | ~2,270 an hour |
| Order lines | — | ~2,550 an hour |

The interesting part is *where* that time goes. It isn't the call to Dynamics 365 — it's the overhead around each record inside the integration platform: the query, converting the result, parsing it, the decisions and the stored procedure call. That's why batching is the obvious next step for the initial load, although I've parked it for now while the row-by-row version proves itself.

## Errors: database first

The customer's existing integrations wrote a log file and emailed it at the end of each run. I didn't want to copy that, for a few reasons:

- The email only goes out **if the task reaches the end**. If it crashes — which is exactly when you need to know — nobody hears about it.
- On a five-minute schedule, that's up to **288 emails a day**. People stop reading them by lunchtime on day one.
- A log file isn't queryable, doesn't link to the record that failed, piles up on the server, and failures in it never get marked as resolved.

So errors live in the database instead:

1. **Every failure stores the connector's real error text** against the staging row — not "an error occurred".
2. **Every step carries on after a failure.** A decision after each create, update and search sends failures to their own "mark failed" step, so one bad record never stops the run.
3. **Failed rows retry automatically three times**, then move to *needs action* until someone looks at them.
4. **Monitoring views** answer the questions people actually ask: a summary per company and table, failed rows with their errors, rows stuck for more than two hours *with the reason* (for example, "its parent account isn't in Dynamics 365 yet"), extract health, data-quality problems such as values that won't map, and the last 24 hours of activity.
5. **Alerts only when action is needed**: failures in the last hour, a late extract, stuck rows, plus one daily summary that always goes out.

One pattern worth knowing: if every row fails in the same second with an **empty error message**, it's almost never the data. It's the connector or Dynamics 365 being unavailable. Check for half-created records, then retry the lot.

## Building the tasks in code

The integration platform has a drag-and-drop designer, and the full task ended up at more than 60 steps and nearly 80 links for the first few entities alone. Building and maintaining that by hand wasn't something I was willing to do.

Instead, I generate the tasks:

- **Start from a real, working export** made in the designer, and use it as a template.
- **Change only the parts I author** — names, SQL, scripts, field mappings, file paths, the links between steps — and write everything else back untouched. That avoids having to decode every built-in step's binary settings, which I have no business guessing at.
- **Prove a byte-for-byte rebuild first.** Before the generator is allowed to change anything, it has to rebuild the original export exactly. If it can't, I don't trust its edits either.
- **Keep the step scripts as plain files in Git**, so a mapping change is a reviewable diff rather than a hunt through dialog boxes.
- **Label every test item clearly**, and import each new version disabled, so nothing runs until it's been looked at.

Each version got a number, and there were a lot of them. Most of the early ones were deliberately small experiments: change one thing, import it, see what happened.

## Things that caught me out

- **The development copy of Sage was weeks out of date.** I spent time chasing "missing" data that simply didn't exist in the copy yet. Now I check how fresh a source is before trusting what it says.
- **Wiping Dynamics 365 means wiping staging's stored IDs too.** Otherwise the next run tries to update records that no longer exist. Clear the IDs and flags in staging first, then reload.
- **A business rule in Dynamics 365 silently blocked a batch of contacts.** The integration was fine; a validation rule on the form side was rejecting records that didn't meet a condition. Integration users hit the same rules as everyone else.
- **New tables need security role privileges.** The customer's own roles couldn't see the new Sage tables until privileges were added — easy to miss when you're testing as an admin.
- **The connector wouldn't connect out of the box.** It needed pointing at a different web service endpoint before it would talk to that Dynamics 365 environment at all.

## What's next

The sync is running in development with no duplicates, and secondary-company customers sit under the right parent wherever the link exists in Sage. One company's links still need agreeing with the customer. Still on the list:

- Building the alert emails, which need a step made in the platform's own designer.
- **Splitting the one large task into three** — accounts and contacts on a short schedule, orders and invoices on longer ones — so a big backlog of orders never delays a customer change.
- **Batching the initial load** instead of one record at a time.
- A small reverse flow for finance contacts, going from Dynamics 365 back out, which needs its own careful design given rule number one.

If there's one takeaway, it's this: **most of the reliability came from the boring parts.** Staging, a watermark with an overlap, a nightly safety net and errors you can query. None of it is clever, and all of it is the reason it works.
