#!/usr/bin/env node
/**
 * Promote a note from ~/Brain (defaults to ~/Brain/Blog/) into a draft article or build.
 *
 * Usage:
 *   npm run promote -- "Blog/My Topic.md"
 *   npm run promote -- "My Topic"
 *   npm run promote -- "Projects/Some Tool.md" --type build --slug some-tool
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
let inputArg = '';
let kind = 'article';
let customSlug = '';
let force = false;

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--type' && args[i + 1]) {
    kind = args[++i];
  } else if (a === '--slug' && args[i + 1]) {
    customSlug = args[++i];
  } else if (a === '--force') {
    force = true;
  } else if (!a.startsWith('--') && !inputArg) {
    inputArg = a;
  }
}

if (!inputArg) {
  console.error('Usage: npm run promote -- "<note path or name>" [--type article|build] [--slug name] [--force]');
  process.exit(1);
}

const brainDir = process.env.BRAIN_DIR || path.join(os.homedir(), 'Brain');

function resolveNotePath(raw) {
  const candidates = [
    path.isAbsolute(raw) ? raw : null,
    path.join(brainDir, raw),
    path.join(brainDir, raw.endsWith('.md') ? raw : `${raw}.md`),
    path.join(brainDir, 'Blog', raw),
    path.join(brainDir, 'Blog', raw.endsWith('.md') ? raw : `${raw}.md`),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

const sourcePath = resolveNotePath(inputArg);
if (!sourcePath) {
  console.error(`Could not find note "${inputArg}" in ${brainDir} or ${path.join(brainDir, 'Blog')}.`);
  process.exit(1);
}

const rawContent = fs.readFileSync(sourcePath, 'utf8');

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: content };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    meta[key] = val;
  }
  return { meta, body: match[2] };
}

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/\.mdx?$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const { meta, body: rawBody } = parseFrontmatter(rawContent);

// Extract H1 title if present, otherwise use filename
let body = rawBody.trim();
const h1Match = body.match(/^#\s+(.+)\r?\n+/);
const baseName = path.basename(sourcePath, path.extname(sourcePath));
const title = (h1Match ? h1Match[1].trim() : baseName).replace(/"/g, '\\"');
if (h1Match) {
  body = body.slice(h1Match[0].length).trim();
}

// Convert Obsidian [[target|alias]] and [[target]] wikilinks to plain text
body = body
  .replace(/!\[\[([^\]]+)\]\]/g, '<!-- TODO: embed diagram/image: $1 -->')
  .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1')
  .replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/\n+Related:.*$/s, '')
  .trim();

// Extract non-vault tags (skip type/... and area/...)
let tags = [];
if (meta.tags) {
  const cleaned = meta.tags.replace(/^\[|\]$/g, '');
  tags = cleaned
    .split(',')
    .map((t) => t.trim().replace(/^#/, ''))
    .filter((t) => t && !t.startsWith('type/'))
    .map((t) => t.replace(/^area\//, ''));
}

const summary = (meta.summary || `Draft promoted from ${baseName}`).replace(/"/g, '\\"');
const today = new Date().toISOString().slice(0, 10);
const slug = customSlug || slugify(baseName);

// Privacy / sanitisation warnings
const checks = [
  { label: 'Email address', regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { label: 'Dataverse org URL', regex: /https?:\/\/[a-z0-9-]+\.crm[0-9]*\.dynamics\.com/gi },
  { label: 'Local filesystem path', regex: /(\/Users\/[^\s`)]+|C:\\[^\s`)]+)/g },
  { label: 'IPv4 address', regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
  { label: 'Possible secret/credential keyword', regex: /\b(client_secret|password\s*=|api[_-]?key\s*=|Bearer\s+[A-Za-z0-9._-]{12,})\b/gi },
];

const warnings = [];
for (const check of checks) {
  const matches = body.match(check.regex);
  if (matches && matches.length > 0) {
    warnings.push(`- ${check.label}: ${[...new Set(matches)].slice(0, 4).join(', ')}`);
  }
}

let output = '';
let targetDir = '';
if (kind === 'build') {
  targetDir = path.resolve('src/content/builds');
  output = `---
title: "${title}"
tagline: "${summary}"
summary: "${summary}"
status: Active
year: "${today.slice(0, 4)}"
stack: [${tags.map((t) => `"${t}"`).join(', ')}]
featured: false
draft: true
---

${body}
`;
} else {
  targetDir = path.resolve('src/content/articles');
  output = `---
title: "${title}"
description: "${summary}"
pubDate: ${today}
category: Deep Dive
tags: [${tags.join(', ')}]
draft: true
---

${body}
`;
}

fs.mkdirSync(targetDir, { recursive: true });
const outPath = path.join(targetDir, `${slug}.md`);

if (fs.existsSync(outPath) && !force) {
  console.error(`Target already exists: ${outPath}\nPass --force to overwrite or --slug <name> for a new filename.`);
  process.exit(1);
}

fs.writeFileSync(outPath, output, 'utf8');

console.log(`Promoted: ${sourcePath}`);
console.log(`Created:  ${path.relative(process.cwd(), outPath)} (draft: true)`);

if (warnings.length > 0) {
  console.warn('\nSanitisation warnings — review before setting draft: false:');
  for (const w of warnings) console.warn(w);
} else {
  console.log('\nSanitisation check: no obvious private paths, emails, or tenant URLs found.');
}
