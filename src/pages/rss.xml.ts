import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import type { APIContext } from 'astro';
import { SITE } from '@/site.config';
import { withBase } from '@/utils/url';

export async function GET(context: APIContext) {
  const articles = (
    await getCollection('articles', ({ data }) => !data.draft)
  ).sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());

  return rss({
    title: `${SITE.name} — Field Notes & Builds`,
    description: SITE.description,
    site: context.site ?? 'https://tobydev365.github.io',
    items: articles.map((article) => ({
      title: article.data.title,
      pubDate: article.data.pubDate,
      description: article.data.description,
      categories: [article.data.category, ...article.data.tags],
      link: withBase(`/articles/${article.id}/`),
    })),
    customData: '<language>en-gb</language>',
  });
}
