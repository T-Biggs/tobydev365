---
title: "Making PCF controls follow a model-driven app's modern theme"
description: "How a custom modern theme reaches a PCF control in the New look, why the platform's Fluent 9 library does most of the work, where controls drop out of the theme, and how to check it is actually applied."
pubDate: 2026-12-21
category: Deep Dive
tags: [dynamics-365, pcf, fluent-ui, react, theming]
featured: false
code: ART-13
draft: false
---

A custom theme in a model-driven app is one of the first things a customer notices. The app header turns their colour, links and primary buttons follow, and then a custom PCF control sits in the middle of the form in Fluent's default blue.

I built a small account health card as a PCF control and wanted it to pick up whatever theme the app has, with no per-customer build and no hard-coded colours. It turned out the right setup needs almost no code. The effort goes into not breaking it, and into proving it's really applied.

## Two theming systems, and only one counts

Model-driven apps have had themes for years: rows in the `theme` table, published with `PublishTheme`. Those are **classic themes**, and the **New look** ignores them. The New look is now on by default, so publishing a classic theme on a modern app changes almost nothing.

Modern theming works differently:

1. Write a small XML file with a `CustomTheme` element.
2. Upload it as a **Data (XML)** web resource.
3. Point the **Custom theme definition** setting at the web resource's name, either for the whole environment or as an app setting for one app.
4. Publish all customisations.

A minimal theme looks like this:

```xml
<CustomTheme basePaletteColor="#2E6B5E" lockPrimary="true">
  <AppHeaderColors background="#14213D" foreground="#FFFFFF" />
</CustomTheme>
```

`basePaletteColor` is a single seed colour that the platform expands into a 16-step palette. By default the palette is tuned for accessibility, and your exact colour may not appear in it at all. With `lockPrimary="true"`, the seed goes in the middle slot and the rest are generated lighter and darker around it. That's closer to a brand colour, but Microsoft is clear that it may not meet contrast requirements, so check it.

`AppHeaderColors` styles the header separately. If the newer header and navigation refresh is on, the header no longer uses the accent colour by default, and an empty `<AppHeaderColors />` brings it back.

Two limits are worth knowing before a customer asks:

- **Not everything is themed yet.** Microsoft lists legacy grids, row summaries, focus view and the sales pipeline as not using modern theming, and the business process flow bar can't be customised.
- **The setting doesn't travel on its own.** If you create the web resource and app setting outside a solution, they sit in the Default solution. Add both to your solution, or the theme won't arrive in test or production.

## The control side: let the platform do it

PCF controls can share the platform's copy of React and Fluent UI instead of bundling their own. Declare them as platform libraries in the manifest:

```xml
<resources>
  <code path="index.ts" order="1" />
  <platform-library name="React" version="16.14.0" />
  <platform-library name="Fluent" version="9.46.2" />
</resources>
```

Because the control then uses the same React and Fluent as the app, it sits inside the app's own `FluentProvider`, and the theme tokens arrive through React context. There's no theme code to write. My health card picked up the custom brand colour on the next page load, with no change to the control and no redeploy.

The only rule is to **style with tokens, not colours**:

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

A single `#0f6cbd` in a style sheet is enough to make a control look out of place in every themed app. I now treat any colour literal in a PCF control as a build error.

### Pin Fluent to a version the platform accepts

When I scaffolded the control, `pac pcf init --framework react` declared **Fluent 9.68.0** in both the manifest and `package.json`. The build was happy with that. The solution import wasn't:

```text
platform library fluent_9_68_0 with version 9.68.0 is not supported by the platform.
```

Microsoft's documented platform version at the time was **9.46.2**. Setting the manifest to 9.46.2 and pinning `@fluentui/react-components` to exactly `9.46.2` fixed it. The scaffolding, the build tooling and the documentation don't always agree here, so check the current list on Learn before assuming the template is right.

## Where controls fall out of the theme

Once the setup is right, the theme usually only goes missing because of something the control does itself.

### Wrapping the control in your own provider

It's common in React code to wrap everything in a `FluentProvider` with a fixed theme, often `webLightTheme`. Inside a model-driven app, that cuts the control off from the app's theme: your provider wins, so the control is back to default blue.

That's also Microsoft's documented way to opt *out* of modern theming on purpose. If you do want a control to look different from the app, a component-level `FluentProvider` with your own theme is the right tool. Just make sure it's a decision, not a leftover from a template.

### Popovers, menus and dialogs

Fluent components that render through a React portal, such as menus, popovers, tooltips and dialogs, are attached outside the control's part of the page. They can miss the theme even when the rest of the control has it. The fix is to wrap them in a provider that uses the *app's* theme, not a fixed one:

```tsx
<FluentProvider theme={context.fluentDesignLanguage?.tokenTheme}>
  <Menu>{/* ... */}</Menu>
</FluentProvider>
```

### Controls that don't use Fluent 9

The same tokens are available to controls that don't use Fluent 9:

- **No Fluent at all:** read `context.fluentDesignLanguage.tokenTheme` and use its values in your own styles.
- **Fluent 8:** build a v8 theme from the v9 tokens with `createV8Theme(context.fluentDesignLanguage.brand, context.fluentDesignLanguage.theme)` from Fluent's migration package.

Either way, read the theme in **every** `updateView` call, not once in `init`. The theme and display density can change while the control is on screen, and a value cached at start-up goes stale.

### Display density

In model-driven apps with the header and navigation refresh, users can pick a display density. Only four spacing tokens change with it: `spacingVerticalS`, `spacingVerticalM`, `spacingVerticalL` and `spacingHorizontalL`. If your layout should respond, use those for padding and gaps. Don't try to detect the density level and branch on it; the platform only gives you the resolved values.

To check whether modern theming is on at all, look for `context.fluentDesignLanguage?.tokenTheme`, or call `context.appSettings.getIsFluentThemingEnabled()` in a model-driven app.

## Checking the theme is actually applied

This took me longer than the code did, mostly because of two things that made a working control look broken.

### The browser cache hides a new theme

The first time I opened the app after publishing, the control and header were still Fluent's default blue and grey. Nothing was wrong with the theme. The browser had cached the old one, and clearing the site's cache and reloading showed the new colours straight away.

Rule out the cache before publishing again or changing code. It's an easy way to lose half an hour.

### A card at rest shows very little brand colour

A well-behaved Fluent control doesn't splash brand colour everywhere. On my health card, unselected toggle buttons were grey outlines and status badges kept their own colours. The brand colour only showed on a selected toggle, focus rings, links and hover states. A screenshot of the card at rest looked exactly the same themed or not.

So I stopped judging by eye and checked the token instead. In the browser console:

```js
const el = document.querySelector('.fui-FluentProvider');
getComputedStyle(el).getPropertyValue('--colorBrandBackground');
```

Run it on the control's own element or its nearest `.fui-FluentProvider`. If it returns a colour from your theme's palette, the control has the theme. If it returns `#0f6cbd`, it doesn't. Note that the brand token is a palette step *near* your seed colour, not necessarily the seed itself, even with `lockPrimary` on.

### Not every blue thing is yours

The Copilot summary banner at the top of a record has its own `FluentProvider` with the default theme, so it stays blue in a themed app. That's Microsoft's component, not a bug in your control, but it's worth knowing before someone points at it in a demo.

## Checklist

- The app uses the **New look**; classic themes don't apply there.
- The theme XML web resource and the **Custom theme definition** setting are both in your solution.
- The control declares React and Fluent as **platform libraries**, with a Fluent version the platform accepts.
- Styles use **tokens**, with no colour literals.
- No fixed-theme `FluentProvider` around the control, unless you're opting out on purpose.
- Portals are rewrapped with `context.fluentDesignLanguage?.tokenTheme`.
- The theme is read in every `updateView`, not cached.
- Verify with the computed `--colorBrandBackground`, after clearing the browser cache.
