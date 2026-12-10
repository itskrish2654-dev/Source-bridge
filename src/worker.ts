import { handleInquiryRequest, type InquiryEnv, type RateLimiter } from './lib/inquiry.ts';

interface Env extends InquiryEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  INQUIRY_RATE_LIMITER?: RateLimiter;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/scan' || url.pathname === '/scan/') return Response.redirect(new URL('/#calculator', request.url), 301);
    if (url.pathname === '/api/inquiry') return handleInquiryRequest(request, env, fetch, env.INQUIRY_RATE_LIMITER);
    if (url.pathname.startsWith('/api/')) return Response.json({ error: 'Not found.' }, { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
