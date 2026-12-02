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
const normalizedBase = base.replace(/\/$/, '');

/**
 * Prefix root-relative links in Markdown/MDX (e.g. /articles/foo) with BASE_PATH
 * so internal cross-links work on both custom domains (/) and GitHub Pages project URLs (/repo).
 */
function remarkPrefixBaseLinks() {
  return (tree) => {
    if (!normalizedBase) return;
    const visit = (node) => {
      if (
        (node.type === 'link' || node.type === 'image') &&
        typeof node.url === 'string' &&
        node.url.startsWith('/') &&
        !node.url.startsWith('//') &&
        node.url !== normalizedBase &&
        !node.url.startsWith(`${normalizedBase}/`)
      ) {
        node.url = `${normalizedBase}${node.url}`;
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) visit(child);
      }
    };
    visit(tree);
  };
}

export default defineConfig({
  site,
  base,
  output: 'static',
  markdown: {
    remarkPlugins: [remarkPrefixBaseLinks],
  },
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
