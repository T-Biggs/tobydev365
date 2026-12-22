---
title: "PCF controls and model-driven modern themes: where the tokens come from and why yours are still #0f6cbd"
description: "How a CustomTheme reaches a PCF control in the New look through the platform's Fluent 9 provider, the 9.68.0 import refusal, the places controls drop out of the theme, and checking the computed token instead of a screenshot."
pubDate: 2026-12-21
updatedDate: 2026-12-21
category: Deep Dive
tags: [dynamics-365, pcf, fluent-ui, react, theming]
featured: false
code: ART-13
draft: false
---

```js
getComputedStyle(document.querySelector('.fui-FluentProvider'))
  .getPropertyValue('--colorBrandBackground');
// "#0f6cbd"
```

That's Fluent's default brand blue. The app header had the custom theme, links and primary buttons followed it, and the PCF control in the middle of the form didn't.

I built a small account health card as a PCF control and wanted it to pick up whatever theme the app has: no per-customer build, no hard-coded colours. The right setup needs almost no code. The work is in not breaking it, and in proving it's actually applied.

## Two theming systems, one that counts

Classic themes are rows in the `theme` table, published with `PublishTheme`. The **New look** ignores them, and the New look is on by default now, so publishing a classic theme on a modern app changes almost nothing.

[Modern theming](https://learn.microsoft.com/power-apps/maker/model-driven-apps/modern-theme-overrides) is wired differently:

1. Write an XML file with a `CustomTheme` element.
2. Upload it as a **Data (XML)** web resource.
3. Point the **Custom theme definition** setting (`CustomThemeDefinition`) at the web resource name, for the environment or as an app setting for one app.
4. Publish all customisations.

```xml
<CustomTheme basePaletteColor="#2E6B5E" lockPrimary="true">
  <AppHeaderColors background="#14213D" foreground="#FFFFFF" />
</CustomTheme>
```

| Attribute | Effect |
|---|---|
| `basePaletteColor` | Seed colour, expanded into a 16-slot palette |
| `lockPrimary="false"` (default) | Palette tuned for accessibility; the seed may not appear in it at all |
| `lockPrimary="true"` | Seed goes in the middle (primary) slot, the rest generated lighter and darker. Closer to a brand colour, but Learn says it may not meet contrast requirements |
| `<AppHeaderColors …/>` | Styles the header separately. With the newer header and navigation refresh, the header no longer uses the accent by default; an empty `<AppHeaderColors />` brings it back |

Two limits to know before someone asks:

- **Not everything is themed.** Learn lists legacy grids, row summaries, focus view and the sales pipeline as not using modern theming yet. The business process flow bar can't be customised.
- **The setting doesn't travel on its own.** A web resource and app setting created outside a solution sit in the Default solution. Add both to your solution or the theme won't reach test or production.

## The control side: share the platform's Fluent

PCF controls can use the platform's copy of React and Fluent instead of bundling their own. Declare them as [platform libraries](https://learn.microsoft.com/power-apps/developer/component-framework/react-controls-platform-libraries):

```xml
<resources>
  <code path="index.ts" order="1" />
  <platform-library name="React" version="16.14.0" />
  <platform-library name="Fluent" version="9.46.2" />
</resources>
```

Now the control runs on the same React and Fluent as the app, so it sits inside the app's own `FluentProvider` and the theme tokens arrive through React context ([Learn: style components with modern theming](https://learn.microsoft.com/power-apps/developer/component-framework/fluent-modern-theming)). There's no theme code to write. The health card picked up the custom brand colour on the next page load, with no change to the control and no redeploy.

The one rule is **tokens, not colours**:

```tsx
import { makeStyles, tokens } from "@fluentui/react-components";

const useStyles = makeStyles({
  card: {
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground1,
    paddingBlock: tokens.spacingVerticalL,
    paddingInline: tokens.spacingHorizontalL,
  },
  title: {
    color: tokens.colorBrandForeground1,
  },
});
```

One `#0f6cbd` in a style sheet is enough to make a control look wrong in every themed app. I treat any colour literal in a PCF control as a build error.

### The 9.68.0 refusal

`pac pcf init --framework react` declared Fluent **9.68.0** in both the manifest and `package.json`. The build accepted it. The solution import didn't:

```text
platform library fluent_9_68_0 with version 9.68.0 is not supported by the platform.
```

Learn's supported list explains the mismatch. For `@fluentui/react-components` the **allowed** range in the manifest is `>=9.4.0 <=9.46.2`, while the version the platform actually **loads** is 9.68.0. My guess is the template picked up the loaded version. Setting the manifest to 9.46.2 and pinning `@fluentui/react-components` to exactly `9.46.2` fixed it.

| Library | Manifest allowed | Loaded at runtime |
|---|---|---|
| React | 16.14.0 | 17.0.2 (model-driven), 16.14.0 (canvas) |
| Fluent 9 | >=9.4.0 <=9.46.2 | 9.68.0 |

Source: [supported platform libraries list](https://learn.microsoft.com/power-apps/developer/component-framework/react-controls-platform-libraries#supported-platform-libraries-list). Check it before trusting the template. These numbers move.

## Where controls fall out of the theme

With the setup right, the theme usually goes missing because of something the control does itself.

### Your own `FluentProvider`

A lot of React code wraps everything in a `FluentProvider` with a fixed theme, often `webLightTheme`. Inside a model-driven app that cuts the control off: the nearest provider wins, so it's back to default blue.

That's also the documented way to opt *out* of modern theming on purpose. If a control should look different from the app, a component-level provider with your own theme is the right tool. Just make sure it's a decision and not a template leftover.

### Portals: menus, popovers, tooltips, dialogs

Fluent components that render through a React portal are attached outside the control's part of the DOM. They can miss the theme even when the rest of the control has it. Rewrap them with the *app's* theme, not a fixed one:

```tsx
<FluentProvider theme={context.fluentDesignLanguage?.tokenTheme}>
  <Menu>{/* ... */}</Menu>
</FluentProvider>
```

### Controls not on Fluent 9

- **No Fluent:** read `context.fluentDesignLanguage.tokenTheme` and use its values in your own styles.
- **Fluent 8:** build a v8 theme with `createV8Theme(context.fluentDesignLanguage.brand, context.fluentDesignLanguage.theme)` from Fluent's migration package.

Either way, read the theme in **every** `updateView`, not once in `init`. The theme and display density can change while the control is on screen, and a value cached at start-up goes stale.

### Display density

With the header and navigation refresh, users can pick a display density. Only four spacing tokens change: `spacingVerticalS`, `spacingVerticalM`, `spacingVerticalL` and `spacingHorizontalL`. Use those for padding and gaps if the layout should respond. Don't try to detect the density and branch on it; the platform only gives you resolved values.

To check modern theming is on at all: `context.fluentDesignLanguage?.tokenTheme`, or `context.appSettings.getIsFluentThemingEnabled()` in a model-driven app.

## Proving it's applied

This took longer than the code, because two things made a working control look broken.

**The browser cache.** The first load after publishing still showed the default blue and a grey header. Nothing was wrong with the theme; the browser had the old one. Clearing the site's cache and reloading showed the new colours straight away. Rule this out before you publish again or touch code. It's an easy half-hour to lose.

**A card at rest shows very little brand colour.** A well-behaved Fluent control doesn't splash brand everywhere. On the health card, unselected toggle buttons were grey outlines and status badges kept their own colours. Brand colour only appeared on a selected toggle, focus rings, links and hover states. A screenshot of the card at rest looked the same themed or not.

So I stopped judging pixels and read the token, on the control's own element or its nearest `.fui-FluentProvider`:

```js
const el = document.querySelector('.fui-FluentProvider');
getComputedStyle(el).getPropertyValue('--colorBrandBackground');
```

| Result | Meaning |
|---|---|
| A colour from your theme's palette | The control has the theme |
| `#0f6cbd` | It doesn't |

The brand token is a palette step *near* the seed, not necessarily the seed itself, even with `lockPrimary` on (observed).

**Not every blue thing is yours.** The AI-generated record summary banner at the top of a record has its own `FluentProvider` with the default theme, so it stays blue in a themed app (observed). That's Microsoft's component, not your control, but worth knowing before someone points at it in a demo.

## If your control is still blue

1. The app uses the **New look**. Classic themes don't apply there.
2. The theme web resource and the **Custom theme definition** setting are both in your solution.
3. React and Fluent are **platform libraries**, with Fluent inside the allowed manifest range.
4. Styles use **tokens**. Grep for colour literals.
5. No fixed-theme `FluentProvider` around the control, unless you're opting out on purpose.
6. Portals are rewrapped with `context.fluentDesignLanguage?.tokenTheme`.
7. The theme is read in every `updateView`.
8. Clear the browser cache, then read the computed `--colorBrandBackground`.
