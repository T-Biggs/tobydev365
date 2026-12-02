import type { APIRoute } from 'astro';
import { withBase } from '@/utils/url';

export const GET: APIRoute = ({ site }) => {
  const siteOrigin = site ?? new URL('https://tobydev365.github.io');
  const sitemapUrl = new URL(withBase('/sitemap-index.xml'), siteOrigin).href;

  const body = `User-agent: *\nAllow: /\n\nSitemap: ${sitemapUrl}\n`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
