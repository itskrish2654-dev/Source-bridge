# SourceBridge website

SourceBridge presents AI security, compliance readiness and DevOps engineering. The website keeps its original editorial specification design and includes a conceptual three-state topology plus a preliminary, three-mode security check.

## Production deployment

`source-bridge.in` is currently connected to **Cloudflare Workers Builds**. It serves static files from `dist/` and routes `/api/scan` through `src/worker.ts`. `wrangler.jsonc` declares both. The browser bundle `dist/scanner.js` is checked in because the current Cloudflare build configuration has previously deployed committed `dist/` files without running a frontend build. Run `npm run build` before committing changes to the scanner.

The requested Cloudflare Pages Function is also available at `functions/api/scan.ts`; it uses the same `src/lib/urlScanner.ts` handler. For a separate Pages Git deployment, use repository root, build command `npm run build`, and output directory `dist`. Cloudflare dashboard Direct Upload does not deploy Pages Functions.

## Local development and verification

```sh
npm ci
npm run build
npm test
npx wrangler dev
```

`wrangler dev` serves the **current Workers deployment shape**, including `/api/scan`. To test the Pages-compatible function instead, stop that server and run:

```sh
npx wrangler pages dev dist
```

The site is plain HTML and CSS with a small bundled TypeScript scanner. `src/lib/localScanner.ts` is a deterministic browser-only analyzer. Local files, ZIP contents, pasted text and public GitHub file contents are analyzed in the visitor's browser; SourceBridge does not receive those files. The URL mode sends a URL and permission confirmation to `/api/scan`, which performs a passive public-page check with an 8-second timeout and 500KB HTML cap. It validates URL and redirect hosts, checks public DNS answers, rejects private address ranges, and never returns full credential matches. DNS can change between the preflight and the fetch, so this check is a protective layer rather than a guarantee against every DNS rebinding scenario. On the current Worker, a same-domain scan reads the deployed static asset binding to avoid a Worker self-fetch loop; its header results may therefore differ from edge response headers.

The result is a preliminary triage signal, not a penetration test, legal opinion, or SOC 2, HIPAA or EU AI Act certification. OWASP and framework tags show related topics. The fictional sample reports and topology states are labelled as such.

The sitemap is at `https://source-bridge.in/sitemap.xml` and is listed in `robots.txt`. Font licences are in `dist/assets/fonts/`. Confirm the mailbox before changing `CONTACT_EMAIL` in `dist/script.js`; static HTML mail links should be updated at the same time.

## Standalone scanner

The focused scanner is served at `https://source-bridge.in/scan`; `/scan/` redirects to that canonical path. `scripts/build-scan-page.mjs` takes the existing scanner markup from `dist/index.html` and inserts it into `src/scan-page.template.html`, producing `dist/scan/index.html` during `npm run build`. Both pages load the same `dist/scanner.js` bundle and call `/api/scan`. The report follow-up panel selects a next step from the grade and finding severity; its email draft includes only the scan domain or mode, grade, score, and sanitized finding titles. The live deployment remains Workers Builds; `functions/api/scan.ts` supports the same endpoint for a Pages Git deployment.

## Optional gateway walkthrough video

Place the 60-second clip at `public/demos/gateway-budget-cap.mp4`, then run `npm run build`. The build copies it to `dist/demos/gateway-budget-cap.mp4` and marks it available in `dist/demos/manifest.json`. Commit the generated `dist/` files for the current Workers Builds deployment. Until a clip is present, the video tab shows a written fallback and makes no video request. The player loads its source only after the tab opens and uses `dist/assets/gateway-budget-cap-poster.svg` as its poster.
