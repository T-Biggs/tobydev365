import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import type { APIContext } from 'astro';
import { SITE } from '@/site.config';
import { sortArticles } from '@/utils/content';
import { withBase } from '@/utils/url';

export async function GET(context: APIContext) {
  const articles = sortArticles(
    await getCollection('articles', ({ data }) => !data.draft),
  );
  const siteBase = new URL(
    import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`,
    context.site ?? 'https://tobydev365.github.io',
  );
  const feedUrl = new URL('rss.xml', siteBase).href;

  return rss({
    title: `${SITE.name} — Field Notes & Builds`,
    description: SITE.description,
    site: siteBase,
    xmlns: {
      atom: 'http://www.w3.org/2005/Atom',
    },
    items: articles.map((article) => ({
      title: article.data.title,
      pubDate: article.data.pubDate,
      description: article.data.description,
      categories: [article.data.category, ...article.data.tags],
      link: withBase(`/articles/${article.id}/`),
    })),
    customData: `<language>en-gb</language><copyright>All thoughts, views and opinions are my own and do not represent any employer, client or vendor.</copyright><atom:link href="${feedUrl}" rel="self" type="application/rss+xml" />`,
  });
}
