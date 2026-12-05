export const SITE = {
  name: 'Tobydev365',
  tagline: 'Notes, write-ups and tools around Dynamics 365, Dataverse and .NET.',
  author: 'Toby',
  location: 'UK',
  role: 'Dynamics 365 & Power Platform developer',
  description:
    'Personal dev notebook by Toby, a UK-based Dynamics 365 and Power Platform developer (nearly nine years in the job, self-taught on the coding side). Notes on Dataverse, integrations, small tools and lessons learned.',
  githubUrl: 'https://github.com/T-Biggs',
  linkedinUrl: 'https://www.linkedin.com/in/toby-biggs-a391075b/',
  email: '',
  // Optional SEO & cookieless analytics hooks (prod builds only; leave blank to disable).
  seo: {
    googleSiteVerification: '', // Google Search Console HTML tag token
  },
  analytics: {
    goatcounterSite: 'tobybiggs', // https://tobybiggs.goatcounter.com/count
    cloudflareBeaconToken: '', // Cloudflare Web Analytics beacon token
  },
  // Powered by GitHub Discussions on T-Biggs/tobydev365 (install https://github.com/apps/giscus once).
  giscus: {
    repo: 'T-Biggs/tobydev365',
    repoId: 'R_kgDOWB7O7A',
    category: 'Announcements',
    categoryId: 'DIC_kwDOWB7O7M4DMeho',
    mapping: 'pathname' as const,
    strict: '0' as const,
    reactionsEnabled: '1' as const,
    emitMetadata: '0' as const,
    inputPosition: 'top' as const,
    lang: 'en',
  },
} as const;

export const NAV_LINKS = [
  { label: 'Articles', href: '/articles', code: '01' },
  { label: 'Builds', href: '/builds', code: '02' },
  { label: 'Tags', href: '/tags', code: '03' },
  { label: 'About', href: '/about', code: '04' },
] as const;
