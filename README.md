# Tobydev365

Independent engineering notebook and build log built with Astro, Tailwind CSS, Expressive Code, Excalidraw plates, Pagefind search, RSS, and Giscus comments. Hosted on GitHub Pages.

## Commands

```bash
npm install
npm run dev          # Local dev server (includes draft: true entries)
npm run build        # Typecheck + static build + Pagefind search index
npm run preview      # Preview dist/ locally with live Pagefind search
npm run promote -- "Blog/My Idea.md"   # Promote a note from ~/Brain to a draft
```

## Content layout

- `src/content/articles/*.{md,mdx}` — Articles & deep dives
- `src/content/builds/*.{md,mdx}` — Builds & project showcase plates
- `public/diagrams/` — Exported Excalidraw `.svg` files alongside `.excalidraw` sources
- `src/site.config.ts` — Site metadata, links, and Giscus comment IDs

## Publishing to GitHub Pages

1. Push this repo to GitHub (`main` branch).
2. In GitHub repo **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` builds and deploys automatically, setting `SITE_URL` and `BASE_PATH` for either a project page (`https://<user>.github.io/<repo>/`) or a custom domain.
4. Optional comments: enable GitHub Discussions on the repo, generate your IDs at [giscus.app](https://giscus.app), and paste them into `src/site.config.ts`.
