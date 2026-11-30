import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const articles = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/articles' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.enum(['Deep Dive', 'Field Note', 'Architecture', 'Tooling', 'Postmortem']).default('Deep Dive'),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
    featured: z.boolean().default(false),
    relatedBuild: z.string().optional(),
    code: z.string().optional(), // e.g. 'ART-01'
  }),
});

const builds = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/builds' }),
  schema: z.object({
    title: z.string(),
    tagline: z.string(),
    summary: z.string(),
    status: z.enum(['Shipped', 'Active', 'Lab', 'Archived']).default('Active'),
    year: z.string(),
    stack: z.array(z.string()).default([]),
    highlight: z.string().optional(), // short measurable outcome or key hook
    repoUrl: z.string().url().optional(),
    liveUrl: z.string().url().optional(),
    featured: z.boolean().default(false),
    order: z.number().default(100),
    code: z.string().optional(), // e.g. 'BLD-01'
    draft: z.boolean().default(false),
  }),
});

export const collections = { articles, builds };
