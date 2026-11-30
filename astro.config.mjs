import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import expressiveCode from 'astro-expressive-code';

// Configure via env vars in GitHub Actions or update directly once you attach a custom domain.
// For a project repo at https://<user>.github.io/<repo>, set SITE_URL and BASE_PATH.
// For a user/org repo (https://<user>.github.io) or custom domain, leave BASE_PATH as '/'.
const site = process.env.SITE_URL || 'https://tobydev365.github.io';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  output: 'static',
  integrations: [
    expressiveCode({
      themes: ['github-light-default', 'github-dark-default'],
      themeCssSelector: (theme) =>
        theme.type === 'dark' ? '[data-theme="dark"]' : ':root:not([data-theme="dark"])',
      styleOverrides: {
        borderRadius: '0.25rem',
        borderWidth: '1px',
        codeFontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
        uiFontFamily: "'Space Grotesk', system-ui, sans-serif",
      },
    }),
    mdx(),
    sitemap(),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
