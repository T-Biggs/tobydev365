/**
 * Prefix internal paths with Astro's configured base URL so links work identically
 * on GitHub Pages project URLs (/repo-name/...) and custom root domains (/...).
 */
export function withBase(path: string): string {
  if (!path) return import.meta.env.BASE_URL;
  if (/^(https?:|mailto:|tel:|#)/.test(path)) return path;

  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}` || '/';
}

export function isActivePath(currentPathname: string, targetHref: string): boolean {
  const fullTarget = withBase(targetHref).replace(/\/$/, '') || '/';
  const cleanCurrent = currentPathname.replace(/\/$/, '') || '/';
  if (fullTarget === '/' || fullTarget === import.meta.env.BASE_URL.replace(/\/$/, '')) {
    return cleanCurrent === fullTarget;
  }
  return cleanCurrent === fullTarget || cleanCurrent.startsWith(`${fullTarget}/`);
}
