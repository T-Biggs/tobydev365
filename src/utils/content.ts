import type { CollectionEntry } from 'astro:content';

/**
 * Sort articles newest-first with a deterministic tie-breaker (code descending, then id)
 * so posts published on the same date always appear in the same order across builds.
 */
export function sortArticles(articles: CollectionEntry<'articles'>[]): CollectionEntry<'articles'>[] {
  return [...articles].sort((a, b) => {
    const dateDiff = b.data.pubDate.valueOf() - a.data.pubDate.valueOf();
    if (dateDiff !== 0) return dateDiff;

    const codeDiff = (b.data.code ?? '').localeCompare(a.data.code ?? '', undefined, { numeric: true });
    if (codeDiff !== 0) return codeDiff;

    return b.id.localeCompare(a.id);
  });
}
