# SourceBridge website

SourceBridge is an independent AI infrastructure engineering business. This repository contains its single-page website and a clearly labelled conceptual request-path demonstration.

The site is plain HTML, CSS, SVG, and JavaScript. Its complete production output is in [`dist/`](dist/); no package install, type check, or framework build is required. The site has no backend, database, or paid runtime dependency.

## Cloudflare Pages Git deployment

Connect this repository to Cloudflare Pages using these settings:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Root directory | Repository root |
| Build command | `exit 0` |
| Build output directory | `dist` |

The `dist/` directory includes `index.html`, original SVG graphics, an Open Graph image, locally hosted fonts, CSS, JavaScript, `robots.txt`, and `sitemap.xml`. Keep the build output directory set to `dist` so `index.html` is served from the site root.

The single-page sitemap is at `https://source-bridge.in/sitemap.xml` and is advertised in `robots.txt`. Update its `<lastmod>` date only when the page's main content or structured data changes substantially.

Font license texts are in `dist/assets/fonts/`. Change the contact address in the single `CONTACT_EMAIL` constant in `dist/script.js` after confirming the mailbox is operational. The review CTA uses `mailto:` and there is a copy-email fallback.
