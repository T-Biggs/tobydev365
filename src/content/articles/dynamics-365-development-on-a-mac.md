---
title: "Doing Microsoft Dynamics 365 development on a Mac"
description: "What works smoothly on macOS for pro-code Dynamics 365 and .NET development, where Microsoft's tooling still assumes Windows, and the setup that lets me spend 95% of my week on a MacBook."
pubDate: 2026-09-04
category: Field Note
tags: [dynamics-365, dotnet, macos, tooling, dataverse]
featured: false
code: ART-01
relatedBuild: atlas
draft: false
---

For a long time, the standard advice for Dynamics 365 developers was simple: buy a Windows laptop, install Visual Studio, download XrmToolBox and the Plug-in Registration Tool, and don't fight the ecosystem.

Most of my week now happens on a MacBook Pro (Apple Silicon). It isn't completely Windows-free — I still keep a Windows desktop around for the handful of tools that genuinely refuse to run anywhere else — but roughly 95% of my day-to-day pro-code Dataverse work runs natively on macOS.

Here's what works cleanly, what breaks, and how I bridged the gaps.

## What works natively on macOS

More of the modern Dynamics 365 stack is cross-platform than people assume:

- **.NET 10 / C# development:** building CLI tools, Azure Functions, early-bound models and unit tests works natively with the .NET SDK and an editor like VS Code or Cursor.
- **TypeScript & PCF controls:** Node, npm, TypeScript with `@types/xrm`, Vite/esbuild form bundles, Power Apps Component Framework (PCF) controls and headless `jsdom` tests all run fast on Apple Silicon.
- **Power Platform CLI (`pac`):** runs natively via the .NET global tool for auth profiles, solution export/unpack, Power Pages download/upload and `pac plugin push`.
- **Browser-based dev tooling:** replacing several Windows desktop utilities with a [Chrome Manifest V3 (MV3) side-panel extension](/builds/d365-side-panel) covers form debugging, FetchXML/Web API queries, record inspection and metadata browsing right inside the browser.

## The gaps that still bite on a Mac

There are four real places where macOS hits friction with Microsoft's tooling.

### 1. Registering plug-in steps

The official Plug-in Registration Tool is a Windows-only desktop app (`pac tool prt` isn't even available outside Windows), and neither the maker portal nor `pac plugin push` can create brand-new plug-in steps.

Because steps and images are just Dataverse rows (`sdkmessageprocessingstep` and `sdkmessageprocessingstepimage`), the fix is to declare them in YAML in the repo and deploy them via the Dataverse SDK from a cross-platform .NET CLI. That solves macOS *and* CI/CD in one go — I wrote up the full pattern in the [Atlas build note](/builds/atlas).

### 2. Legacy .NET Framework 4.6.2 plug-in tests and merged DLLs

Dataverse plug-ins still target `.NET Framework 4.6.2`. While modern plug-in packages (`.nupkg`) avoid assembly merging altogether, older legacy solutions sometimes still ship merged DLLs or run `FakeXrmEasy` tests against `net462`.

On macOS, `Mono` plus `dotnet-ilrepack` covers those legacy projects without booting Windows:

```bash
brew install mono
dotnet tool install --global dotnet-ilrepack

# Ensure Homebrew's dotnet SDK and global tools are on PATH
export DOTNET_ROOT="/opt/homebrew/opt/dotnet/libexec"
export PATH="$PATH:$HOME/.dotnet/tools"
```

For any new plug-in work, use **Dependent Assemblies (plug-in packages)** instead of IL-merging (combining multiple DLLs into one) — Microsoft doesn't support merged DLLs, and packages build cleanly with standard `dotnet build`.

### 3. `pac` CLI terminal (TTY) crashes in scripts

Some versions of the `pac` CLI crash on macOS when probing terminal (TTY) capabilities in non-interactive shells or sub-processes. Redirecting stdin from `/dev/null` (or piping output through `cat`) avoids the check:

```bash
pac solution export --path ./out/solution.zip --name ExampleCore --managed false < /dev/null
```

### 4. OS differences in .NET file locks and builds

Two cross-platform `.NET` details that only show up once you run the same tooling on macOS, Linux CI and Windows:

- **File lock error codes differ by OS.** When a file lock is held by another process, Windows raises sharing- or lock-violation `HResult` codes (`0x80070020` / `0x80070021`), whereas macOS (`errno 35`) and Linux (`errno 11`) surface `EAGAIN`/`EWOULDBLOCK`. If your CLI coordinates parallel runs with file locks, handle both.
- **Parallel builds over network (SMB) shares.** If you ever build a repo mounted over a network share, parallel MSBuild workers hit file locks and stale embedded resources — pass `dotnet build -m:1` and do a clean rebuild when checking embedded assets.

## Managing multiple customer environments cleanly

When you work across several tenants from one terminal, the biggest risk is running a command against the wrong org. A simple shell convention prevents almost every mistake:

- Name `pac` auth profiles consistently as `<project>-<env>` (for example `demo-dev`, `demo-test`).
- Keep a tiny shell helper (`ppctx` / `ppwhere`) that switches your active profile, publisher prefix and environment variables together — pulling secrets on demand from a password manager CLI rather than leaving `.env` files scattered on disk.
- Keep production profiles read-only by default, and require typing the target hostname out in full before any write tool touches prod.

```bash
# Quick prompt/terminal check before running any deploy command
ppwhere() {
  echo "Context: ${PP_CONTEXT:-none} | Prefix: ${PP_PREFIX:-unset}"
  pac auth list | grep '\*'
}
```

## What I still keep Windows around for

Being honest about the last 5% saves frustration:

- **Vendor Windows-only designers** (legacy on-premises integration designers and older thick-client enterprise resource planning tools).
- **The occasional XrmToolBox plugin** that does a one-off bulk admin job I haven't bothered scripting yet.
- **Verifying Windows-specific behaviour** on desktop or MSI-installed tooling.

Everything else — writing C#, building TypeScript form bundles, deploying plug-ins and steps, running headless tests, auditing Power Pages, and running overnight agent jobs on a headless Mac mini — stays comfortably on macOS.
