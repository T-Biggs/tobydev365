export const SITE = {
  name: 'Tobydev365',
  tagline: 'Notes, write-ups and tools around Dynamics 365, Dataverse and .NET.',
  author: 'Toby',
  location: 'UK',
  role: 'Dynamics 365 / Power Platform & .NET developer',
  description:
    'Personal dev notebook and build log by Toby, a UK-based Dynamics 365 and .NET developer. Notes on Dataverse, Power Platform, CLI tooling, integrations, legacy formats and AI agents.',
  githubUrl: 'https://github.com/T-Biggs',
  linkedinUrl: '',
  email: '',
  // Set up at https://giscus.app once the GitHub repo has Discussions enabled.
  // Comments appear automatically once repo, repoId, category, and categoryId are filled in.
  giscus: {
    repo: '', // e.g. 'T-Biggs/tobydev365'
    repoId: '',
    category: 'Announcements',
    categoryId: '',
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
