---
title: "Dynamics 365 development on a Mac: what runs natively, and the four places Windows still wins"
description: "What works on macOS for Dataverse and .NET work, the four real gaps (plug-in step registration, net462 merged DLLs, pac TTY crashes, OS-specific file locks) and how I work around each, plus how I keep several customer orgs apart in one terminal."
pubDate: 2026-09-04
updatedDate: 2026-12-21
category: Field Note
tags: [dynamics-365, dotnet, macos, tooling, dataverse]
featured: false
code: ART-01
relatedBuild: atlas
draft: false
---

```text
pac tool prt                  → Windows only
pac plugin push               → updates an assembly; can't register new steps
net462 + merged DLL           → needs Mono to build
pac in a script, no TTY       → crashes on some versions
```

That's most of the friction of doing Dynamics 365 work on macOS. The old advice was to buy a Windows laptop, install Visual Studio, XrmToolBox and the Plug-in Registration Tool, and not fight it. Most of my week now runs on a Mac, with a Windows machine kept for the few vendor tools that won't run anywhere else.

There's a side effect I didn't expect. Every Windows-only desktop tool I replace with a CLI or a file in Git is also one less thing blocking a Linux CI pipeline.

## What runs natively

| Area | On macOS |
|---|---|
| .NET 10 / C# | CLI tools, Azure Functions, early-bound models and unit tests with the .NET SDK and VS Code |
| Front end | Node, npm, TypeScript with `@types/xrm`, Vite/esbuild form bundles, PCF controls, headless `jsdom` tests, all fast on Apple Silicon |
| `pac` | Installs as a .NET global tool: auth profiles, solution export/unpack, Power Pages download/upload, `pac plugin push` |
| Diagnostics | A Chrome Manifest V3 side-panel extension I built covers form debugging, FetchXML/Web API queries, record inspection and metadata lookups, which replaced several Windows desktop utilities |

## The four gaps

### 1. Registering new plug-in steps

The Plug-in Registration Tool is a Windows desktop app; `pac tool prt` doesn't exist on macOS or Linux. Neither the maker portal nor `pac plugin push` can register a brand-new step.

But steps and images are just Dataverse rows: `sdkmessageprocessingstep` and `sdkmessageprocessingstepimage`. So I declare them in YAML next to the C# in Git and sync them with the Dataverse SDK from a cross-platform .NET CLI. That fixes macOS, makes steps reviewable in a pull request, and works in CI, all at once.

```yaml
# Sketch
steps:
  - plugin: Example.Plugins.ValidateOrder
    message: Update
    table: example_order
    stage: PreOperation
    mode: Synchronous
    filteringAttributes: [example_status, example_totalamount]
```

### 2. `net462` plug-ins and merged DLLs

Dataverse plug-ins still target .NET Framework 4.6.2. For new work I use dependent assemblies (plug-in packages, `.nupkg`), which build with plain `dotnet build`. [Microsoft doesn't support ILMerge](https://learn.microsoft.com/power-apps/developer/data-platform/build-and-package#dependent-assemblies), and Learn describes dependent assemblies as doing what ILMerge did and more.

Inherited solutions still use merged DLLs, or `FakeXrmEasy` tests targeting `net462`. Mono plus `dotnet-ilrepack` builds those on macOS without switching machines:

```bash
brew install mono
dotnet tool install --global dotnet-ilrepack

# Keep Homebrew's .NET SDK and global tools on PATH
export DOTNET_ROOT="/opt/homebrew/opt/dotnet/libexec"
export PATH="$PATH:$HOME/.dotnet/tools"
```

### 3. `pac` crashing without a terminal

Some `pac` versions crash on macOS when they probe terminal capabilities from a script or a non-interactive subprocess. Redirecting stdin from `/dev/null` skips the probe:

```bash
pac solution export --path ./out/solution.zip --name ExampleCore --managed false < /dev/null
```

### 4. File locks and builds differ by OS

These only show up once the same tooling runs on macOS, Linux CI and Windows.

**A held file lock surfaces differently on each OS:**

| OS | What you get |
|---|---|
| Windows | `HResult` `0x80070020` (sharing violation) / `0x80070021` (lock violation) |
| macOS | `errno 35` (`EAGAIN` / `EWOULDBLOCK`) |
| Linux | `errno 11` (`EAGAIN` / `EWOULDBLOCK`) |

Any CLI that uses lock files to coordinate parallel runs has to treat all of them as "locked".

**Parallel builds over SMB.** Building a repo mounted from a network share with parallel MSBuild workers hits file locks and stale embedded resources. I use `dotnet build -m:1`, and a clean rebuild when I'm checking embedded assets.

## Keeping customer orgs apart

When I go from a support ticket on one tenant straight into a dev deploy on another in the same afternoon, the real risk isn't macOS. It's running a command against the wrong org. Three habits:

- Name `pac` auth profiles `<client>-<env>` (for example `demo-dev`, `demo-test`).
- One shell helper switches the active profile, publisher prefix and environment variables together, and pulls secrets on demand from a password manager CLI instead of leaving `.env` files around.
- Production profiles are read-only by default. Any write tool aimed at prod makes me type the target hostname first.

```bash
# Sketch: context check before any deploy command
ppwhere() {
  echo "Context: ${PP_CONTEXT:-none} | Prefix: ${PP_PREFIX:-unset}"
  pac auth list | grep '\*'
}
```

## What I still use Windows for

- Vendor designers that only run on Windows: older on-premises integration designers and thick-client ERP tools.
- The odd XrmToolBox plugin for a one-off bulk admin job that isn't worth scripting.
- Checking Windows-specific behaviour, like MSI installers or desktop tools, on the OS they'll run on.

## If you're moving to a Mac

1. **Put plug-in steps in source control** as data and sync them with the SDK. That removes the one tool you'd otherwise need Windows for every week.
2. **Use plug-in packages for new plug-ins.** Keep Mono and `dotnet-ilrepack` only for inherited merged DLLs.
3. **Add `< /dev/null` to every scripted `pac` call.**
4. **Treat Windows sharing/lock violations and `EAGAIN` the same** in any lock-file code.
5. **Make the active org visible** before every deploy, and make prod writes ask you to type the hostname.
