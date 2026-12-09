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

The site is plain HTML and CSS with a small bundled TypeScript scanner. `src/lib/localScanner.ts` is a deterministic browser-only analyzer. Local files, ZIP contents, pasted text and public GitHub file contents are analyzed in the visitor's browser; SourceBridge does not receive those files. The URL mode sends a URL and permission confirmation to `/api/scan`, which performs a passive public-page check with an 8-second timeout. It inspects the first 512 KiB (524,288 bytes) of HTML and cancels the remaining response body, so larger pages can still return a report. It validates URL and redirect hosts, checks public DNS answers, rejects private address ranges, and never returns full credential matches. DNS can change between the preflight and the fetch, so this check is a protective layer rather than a guarantee against every DNS rebinding scenario. On the current Worker, a same-domain scan reads the deployed static asset binding to avoid a Worker self-fetch loop; its header results may therefore differ from edge response headers.

The result is a preliminary triage signal, not a penetration test, legal opinion, or SOC 2, HIPAA or EU AI Act certification. OWASP and framework tags show related topics. The fictional sample reports and topology states are labelled as such.

The sitemap is at `https://source-bridge.in/sitemap.xml` and is listed in `robots.txt`. Font licences are in `dist/assets/fonts/`. The business email appears in static HTML and `src/scanner-app.ts`; update both if it changes.

## Standalone scanner

The focused scanner is served at `https://source-bridge.in/scan`; `/scan/` redirects to that canonical path. `scripts/build-scan-page.mjs` takes the existing scanner markup from `dist/index.html` and inserts it into `src/scan-page.template.html`, producing `dist/scan/index.html` during `npm run build`. Both pages load the same `dist/scanner.js` bundle and call `/api/scan`. `/scan` contains the scanner, result form, and a link to the homepage for full service details. The live deployment remains Workers Builds; `functions/api/scan.ts` supports the same endpoint for a Pages Git deployment.

## Scanner leads and delivery

Both `/` and `/scan` use one shared scanner bundle and show a two-track report: the checked public surface or submitted input, plus three unverified AI runtime boundaries. An A grade means only that the limited check found no issue; it is not a security certification. The result form and homepage contact form share one submit handler. The result form sends email, optional app URL and note, selected scope, mode, target, grade, score, up to five redacted finding titles, and a limited page path to `/api/lead`. File contents, prompts, matched tokens, and evidence are not sent. The fictional sample does not expose a lead form.

Production is currently **Workers Builds**, so `src/worker.ts` serves `/api/lead` using `src/lib/lead.ts`. `functions/api/lead.ts` exposes the same Telegram-only handler for a future Cloudflare Pages Git deployment. Pages Direct Upload does not deploy Functions. The handler returns `503` when Telegram is not configured or cannot confirm delivery; the browser then offers a prefilled email draft and does not claim the lead was received.

Configure exactly these two encrypted secrets on the production Worker (or Pages project if deployed there): `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`. No Resend, Discord, Slack, or other delivery variables are read by the code.

The current Worker configuration includes approximate per-IP rate limits: 12 scans and 3 lead attempts per 60 seconds, each enforced per Cloudflare location. The Pages functions use equivalent bindings if supplied in that Pages deployment. Inputs are size-limited, checked and scrubbed; the only outbound lead request goes to Telegram over HTTPS. Rate limits, static security headers and passive scans reduce risk but cannot guarantee resistance to every attack. The URL scanner's DNS check still has a time-of-check/time-of-use window, so it must not be treated as a complete SSRF barrier for arbitrary targets.
