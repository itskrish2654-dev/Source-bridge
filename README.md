# SourceBridge website

SourceBridge is a multi-cloud architecture and cost optimization consultancy for startups and software agencies. This repository keeps the existing editorial specification design and runs a plain HTML, CSS and TypeScript website. It does not use Next.js or paid frontend dependencies.

## Deployment

`source-bridge.in` is connected to Cloudflare Workers Builds. `wrangler.jsonc` serves static files from `dist/` and routes `/api/inquiry` through `src/worker.ts`. The built `dist/` files are committed because the current deployment has previously used committed assets without running a frontend build. The old `/scan` and `/scan/` URLs redirect to the cloud cost calculator. `functions/api/inquiry.ts` shares the same handler for a future Cloudflare Pages Git deployment; Pages Direct Upload alone does not deploy this function.

```sh
npm ci
npm run build
npm test
npx wrangler dev
```

The cloud waste calculator is a client-side illustrative planning model. Its percentage ranges and sample teardown are clearly labelled as assumptions and examples. No visitor data or cloud credentials are used to compute estimates.

## Inquiry delivery

The audit request and Cloud Guard waitlist attempt delivery to both `vaibhav.patil@source-bridge.in` and the SourceBridge Telegram chat via `/api/inquiry`. The form reports full success only after the email service accepts the message and Telegram confirms the post. If one channel is unavailable, it says which one succeeded; if email sending fails, it offers a prefilled email draft. An email draft still requires the visitor to send it from their mail client.

Production requires:

1. `notify.source-bridge.in` is onboarded with [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/) without changing the root domain's Zoho mail records. Verify `vaibhav.patil@source-bridge.in` as a destination; verification was pending at the time of setup. `wrangler.jsonc` declares the `EMAIL` binding, and the Worker sends from `notifications@notify.source-bridge.in`.
2. Set encrypted Worker secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in Cloudflare. The existing Telegram credentials can be reused. Never commit them.
3. Submit one test audit and one waitlist signup on the deployed site, then confirm receipt in both email and Telegram. Until that succeeds, do not describe both-channel delivery as verified.

The handler accepts JSON under 4 KiB, validates required fields and same-origin browser requests, scrubs recognizable credential patterns, uses a honeypot and a per-IP rate limit, and returns non-cached JSON. The website form asks for contact and cloud context only, not cloud credentials. The read-only IAM audit scope is agreed separately.

## SEO and assets

The sitemap is at `https://source-bridge.in/sitemap.xml` and is referenced in `robots.txt`. Open Graph artwork is in `dist/assets/og-sourcebridge.svg` and `dist/assets/og-sourcebridge.png`. Font licenses are in `dist/assets/fonts/`.
