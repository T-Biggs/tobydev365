import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { SITE } from '@/site.config';
import { renderOgPng, type OgCardData } from '@/utils/og';
import { formatDate } from '@/utils/readingTime';

interface OgRouteProps {
  card: OgCardData;
}

export async function getStaticPaths() {
  const articles = await getCollection('articles', ({ data }) =>
    import.meta.env.PROD ? !data.draft : true,
  );
  const builds = await getCollection('builds', ({ data }) =>
    import.meta.env.PROD ? !data.draft : true,
  );

  const paths: Array<{ params: { slug: string }; props: OgRouteProps }> = [
    {
      params: { slug: 'default' },
      props: {
        card: {
          kicker: 'SHEET // 00-INDEX',
          title: 'Notes on Dynamics 365, odd problems, and the tools I build.',
          subtitle: SITE.tagline,
          footerLeft: `${SITE.author} · ${SITE.location} · Dev Notebook & Workshop`,
          accent: 'cobalt',
        },
      },
    },
  ];

  for (const article of articles) {
    const code = article.data.code ? `${article.data.code} // ` : '';
    paths.push({
      params: { slug: `articles/${article.id}` },
      props: {
        card: {
          kicker: `${code}${article.data.category}`,
          title: article.data.title,
          subtitle: article.data.description,
          footerLeft: `${formatDate(article.data.pubDate)}  ·  ${article.data.tags.slice(0, 3).map((t) => `#${t}`).join('  ')}`,
          accent: 'cobalt',
        },
      },
    });
  }

  for (const build of builds) {
    const code = build.data.code ? `${build.data.code} // ` : '';
    paths.push({
      params: { slug: `builds/${build.id}` },
      props: {
        card: {
          kicker: `${code}${build.data.status}`,
          title: build.data.title,
          subtitle: build.data.tagline,
          footerLeft: `${build.data.year}  ·  ${build.data.stack.slice(0, 4).join(' · ')}`,
          accent: 'vermilion',
        },
      },
    });
  }

  return paths;
}

export const GET: APIRoute<OgRouteProps> = async ({ props }) => {
  const png = await renderOgPng(props.card);
  return new Response(png as unknown as BodyInit, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
};
