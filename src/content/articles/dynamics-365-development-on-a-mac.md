---
title: "Platform-independent Dynamics 365 engineering: macOS, CI parity, and multi-tenant safety"
description: "Why decoupling Dynamics 365 delivery from Windows desktop tools improves CI/CD parity as well as developer workflow, where Microsoft's toolchain still assumes Windows, and how to isolate multi-tenant terminal environments safely."
pubDate: 2026-09-04
category: Field Note
tags: [dynamics-365, dotnet, macos, tooling, dataverse]
featured: false
code: ART-01
relatedBuild: atlas
draft: false
---

For years, Dynamics 365 delivery assumed a single workstation blueprint: Windows, Visual Studio, XrmToolBox, and the Plug-in Registration Tool. That assumption creates a quiet architectural liability that extends well beyond workstation preference—any delivery workflow that depends on Windows GUI utilities cannot run cleanly on Linux CI runners, cannot be peer-reviewed as code, and cannot be reproduced reliably across a distributed team.

Running primary Dynamics 365 development on macOS exposes those hidden desktop dependencies immediately. Once you replace click-driven Windows tooling with cross-platform CLIs, declarative configuration, and browser-native diagnostics, you gain both a Unix workstation workflow and genuine parity with Linux build agents.

Here is where the modern stack runs natively, where Microsoft's tooling still breaks outside Windows, and the operational controls required when managing multiple customer tenants from one machine.

## What runs natively across macOS and Linux

Most of the contemporary Dynamics 365 engineering stack is already OS-agnostic:

- **.NET 10 and C# server-side tooling:** CLI utilities, Azure Functions, early-bound model generation, and unit test suites run natively under the .NET SDK without Visual Studio.
- **TypeScript, web resources, and PCF controls:** Node, npm, TypeScript with `@types/xrm`, Vite/esbuild form bundles, Power Apps Component Framework (PCF) builds, and headless `jsdom` harnesses execute fast on Apple Silicon and identically in Linux CI.
- **Power Platform CLI (`pac`):** Available as a cross-platform .NET global tool for authentication profiles, solution export/unpack, Power Pages metadata sync, and `pac plugin push`.
- **Browser-native diagnostics:** Replacing ad-hoc Windows desktop utilities with a [Chrome Manifest V3 side-panel workbench](/builds/d365-side-panel) covers form debugging, read-only FetchXML and Web API inspection, record audits, and metadata exploration directly inside the active browser session.

## Four platform gaps that still surface outside Windows

Cross-platform delivery hits four concrete points of friction. Treating each as an engineering boundary rather than an annoyance prevents brittle workarounds.

### 1. Plug-in step registration remains Windows-bound

The official Plug-in Registration Tool is a Windows-only desktop binary (`pac tool prt` is unavailable on macOS and Linux). Neither the Power Apps maker portal nor `pac plugin push` can register brand-new plug-in steps from scratch.

Because steps and images are standard Dataverse tables (`sdkmessageprocessingstep` and `sdkmessageprocessingstepimage`), the durable fix is architectural: declare step registrations and images in version-controlled YAML alongside the C# source, and reconcile them through the Dataverse SDK via a cross-platform .NET CLI. That single design decision eliminates both the macOS blocker and the CI/CD registration gap—the pattern is detailed in the [Atlas architecture write-up](/builds/atlas).

### 2. Legacy `.NET Framework 4.6.2` plug-ins and merged assemblies

Dataverse server-side plug-ins still target `.NET Framework 4.6.2`. Modern estates should standardise on **Dependent Assemblies (plug-in packages, `.nupkg`)**, which build cleanly with standard `dotnet build` and are Microsoft's supported model. Microsoft does not support IL-merged DLLs.

When inheriting legacy solutions that still require IL-merging or `FakeXrmEasy` test suites targeting `net462`, `Mono` paired with `dotnet-ilrepack` covers the build without switching hosts:

```bash
brew install mono
dotnet tool install --global dotnet-ilrepack

# Ensure Homebrew's .NET SDK and global tools resolve consistently on PATH
export DOTNET_ROOT="/opt/homebrew/opt/dotnet/libexec"
export PATH="$PATH:$HOME/.dotnet/tools"
```

Treat this purely as a legacy compatibility bridge—new plug-in assemblies should never introduce IL-merging.

### 3. `pac` CLI terminal (TTY) failures in non-interactive shells

Certain releases of the `pac` CLI crash on macOS when probing terminal capabilities inside scripts, sub-processes, or automated runners without an attached TTY. Redirecting standard input from `/dev/null` bypasses the probe reliably:

```bash
pac solution export --path ./out/solution.zip --name ExampleCore --managed false < /dev/null
```

Any automation wrapper invoking `pac` on macOS should apply stdin redirection defensively by default.

### 4. Cross-OS .NET file-locking and MSBuild behaviour

Running shared .NET tooling across macOS workstations, Linux CI runners, and Windows hosts exposes two runtime differences that single-OS teams rarely catch early:

- **Divergent file-lock error codes.** Contended file locks surface as sharing- or lock-violation `HResult` values on Windows (`0x80070020` / `0x80070021`), whereas macOS (`errno 35`) and Linux (`errno 11`) raise `EAGAIN` / `EWOULDBLOCK`. Any CLI coordinating parallel execution via lock files must handle both error families explicitly.
- **Parallel MSBuild over SMB mounts.** Building repositories hosted on network shares with parallel MSBuild workers triggers transient file-lock failures and stale embedded resources. Constrain parallelism with `dotnet build -m:1` and force a clean rebuild whenever verifying embedded assets across network mounts.

## Multi-tenant blast-radius control

Operating across multiple client tenants and environments from a single terminal introduces a far higher risk than OS incompatibility: executing a write command against the wrong organisation. Governance belongs in the shell and tooling layer, not in human vigilance:

- **Deterministic profile naming:** Standardise `pac` authentication profiles strictly as `<client-or-project>-<env>` (for example, `acme-dev`, `acme-test`).
- **Atomic context switching:** Use a lightweight shell wrapper (`ppctx` / `ppwhere`) that binds the active `pac` profile, publisher prefix, and environment variables together—resolving credentials on demand via a password manager CLI rather than leaving static `.env` files on disk.
- **Production write guards:** Treat production profiles as read-only by default, and require explicit confirmation of the full target hostname before any write-capable utility can execute against a production URL.

```bash
# Verify active context before executing any state-changing command
ppwhere() {
  echo "Context: ${PP_CONTEXT:-none} | Prefix: ${PP_PREFIX:-unset}"
  pac auth list | grep '\*'
}
```

## Retaining Windows strictly where justified

Pragmatic architecture draws a clear boundary rather than chasing 100% purity at the expense of delivery velocity. Windows remains necessary for a narrow set of tasks:

- **Legacy vendor thick clients:** On-premises integration designers and older ERP administration consoles with no cross-platform equivalent.
- **One-off XrmToolBox operations:** Infrequent bulk administrative tasks that do not justify building and maintaining a dedicated CLI command.
- **Windows runtime verification:** Validating MSI installers or OS-specific desktop behaviour where targets run on Windows.

Everything in the core engineering loop—C# server code, TypeScript form bundles, declarative plug-in step deployment, headless front-end verification, and Power Pages security inspection—operates cleanly on macOS and mirrors Linux CI behaviour end to end.
