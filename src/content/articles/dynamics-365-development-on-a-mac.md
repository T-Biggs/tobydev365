---
title: "Doing Microsoft Dynamics 365 development on a Mac"
description: "What works smoothly on macOS for Dynamics 365 and .NET work, where Microsoft's tooling still assumes Windows, and how to stay safe switching between customer environments from one terminal."
pubDate: 2026-09-04
category: Field Note
tags: [dynamics-365, dotnet, macos, tooling, dataverse]
featured: false
code: ART-01
relatedBuild: atlas
draft: false
---

For a long time, the standard advice for Dynamics 365 work was simple: buy a Windows laptop, install Visual Studio, download XrmToolBox and the Plug-in Registration Tool, and don't fight the ecosystem.

Most of my week now runs on a Mac — with a Windows machine kept around strictly for the handful of vendor tools that refuse to run anywhere else. Going macOS-first has an unexpected upside too: every Windows-only desktop tool you replace with a CLI or Git file is also one less thing blocking your Linux CI/CD pipeline.

Here is what works cleanly on macOS, where Microsoft's tools still assume Windows, and how I keep multiple customer environments separated safely.

## What works natively on macOS

More of the modern Dynamics 365 stack is cross-platform than most teams realise:

- **.NET 10 / C# development:** CLI tools, Azure Functions, early-bound models, and unit tests all run natively with the .NET SDK and VS Code or Cursor.
- **TypeScript, web resources & PCF controls:** Node, npm, TypeScript with `@types/xrm`, Vite/esbuild form bundles, Power Apps Component Framework (PCF) controls, and headless `jsdom` tests all run fast on Apple Silicon.
- **Power Platform CLI (`pac`):** Installs cleanly as a .NET global tool for auth profiles, solution export/unpack, Power Pages download/upload, and `pac plugin push`.
- **Browser-based diagnostics:** Replacing several Windows desktop utilities with a [Chrome Manifest V3 side-panel extension](/builds/d365-side-panel) covers form debugging, FetchXML/Web API queries, record inspection, and metadata lookups directly inside the browser.

## Four gaps that still bite on a Mac

There are four real places where macOS hits friction with Microsoft's toolchain.

### 1. Registering new plug-in steps

The Plug-in Registration Tool is still a Windows-only desktop app (`pac tool prt` doesn't exist on macOS or Linux), and neither the maker portal nor `pac plugin push` can register brand-new plug-in steps.

Because steps and images are just Dataverse rows (`sdkmessageprocessingstep` and `sdkmessageprocessingstepimage`), the clean fix is to declare them in YAML alongside the C# code in Git and sync them via the Dataverse SDK from a cross-platform .NET CLI. That solves macOS development, pull-request reviews, and CI/CD in one step — covered in more detail in the [Atlas build write-up](/builds/atlas).

### 2. Legacy `.NET Framework 4.6.2` plug-ins and merged DLLs

Dataverse plug-ins still target `.NET Framework 4.6.2`. For any new plug-in work, use **Dependent Assemblies (plug-in packages, `.nupkg`)** — Microsoft doesn't support IL-merged DLLs, and packages build cleanly with standard `dotnet build`.

When you inherit older customer solutions that still rely on merged DLLs or `FakeXrmEasy` tests targeting `net462`, `Mono` plus `dotnet-ilrepack` covers the build on macOS without switching machines:

```bash
brew install mono
dotnet tool install --global dotnet-ilrepack

# Keep Homebrew's .NET SDK and global tools on PATH
export DOTNET_ROOT="/opt/homebrew/opt/dotnet/libexec"
export PATH="$PATH:$HOME/.dotnet/tools"
```

### 3. `pac` CLI terminal (TTY) crashes in scripts

Some versions of the `pac` CLI crash on macOS when probing terminal capabilities inside scripts or non-interactive sub-processes. Redirecting stdin from `/dev/null` avoids the check cleanly:

```bash
pac solution export --path ./out/solution.zip --name ExampleCore --managed false < /dev/null
```

### 4. OS differences in .NET file locks and builds

Two cross-platform `.NET` quirks only show up once the same tooling runs across macOS, Linux CI, and Windows:

- **File-lock error codes differ by OS.** When a file lock is held by another process, Windows throws sharing/lock-violation `HResult` codes (`0x80070020` / `0x80070021`), while macOS (`errno 35`) and Linux (`errno 11`) raise `EAGAIN`/`EWOULDBLOCK`. Any CLI using lock files to coordinate parallel runs needs to handle both.
- **Parallel builds over SMB shares.** Building a repo mounted over a network share with parallel MSBuild workers hits file locks and stale embedded resources. Pass `dotnet build -m:1` and do a clean rebuild when checking embedded assets.

## Switching cleanly between customer environments

When you work across several clients in the same week — jumping from a functional workshop on one tenant straight into a dev deploy on another — the biggest risk isn't macOS, it's running a command against the wrong org. A simple terminal setup prevents almost every mistake:

- Name `pac` auth profiles consistently as `<client>-<env>` (for example `demo-dev`, `demo-test`).
- Keep a small shell helper (`ppctx` / `ppwhere`) that switches your active profile, publisher prefix, and environment variables together — pulling secrets on demand from a password manager CLI instead of leaving `.env` files scattered on disk.
- Keep production profiles read-only by default, and require typing the target hostname out before any write tool touches prod.

```bash
# Quick context check before running any deploy command
ppwhere() {
  echo "Context: ${PP_CONTEXT:-none} | Prefix: ${PP_PREFIX:-unset}"
  pac auth list | grep '\*'
}
```

## What I still keep Windows around for

Being honest about the last 5% saves a lot of wasted effort:

- **Vendor Windows-only designers:** Legacy on-premises integration designers and older thick-client ERP tools.
- **The occasional XrmToolBox plugin:** One-off bulk admin jobs that aren't worth scripting from scratch.
- **Verifying Windows-specific behaviour:** Checking MSI installers or desktop tools on the OS they'll actually run on.

Everything else — C# plug-ins, TypeScript form scripts, declarative step deploys, headless tests, and Power Pages checks — stays comfortably on macOS and matches Linux CI out of the box.
