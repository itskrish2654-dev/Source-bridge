import { handleScanRequest } from './lib/urlScanner.ts';
import { handleLeadRequest, type LeadEnv, type RateLimiter } from './lib/lead.ts';

interface Env extends LeadEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  SCAN_RATE_LIMITER?: RateLimiter;
  LEAD_RATE_LIMITER?: RateLimiter;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/scan') {
      if (env.SCAN_RATE_LIMITER && request.method === 'POST') {
        try {
          const key = `scan:${request.headers.get('cf-connecting-ip') ?? 'unknown'}`;
          if (!(await env.SCAN_RATE_LIMITER.limit({ key })).success) return Response.json({ error: 'Too many scans. Please try again in a minute.' }, { status: 429, headers: { 'Cache-Control': 'no-store' } });
        } catch { return Response.json({ error: 'Scanner is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
      }
      const fetcher: typeof fetch = (input, init) => {
        const target = new URL(input instanceof Request ? input.url : String(input));
        // A global fetch back to this Worker would loop. The assets binding reads
        // the same public page without another Worker invocation.
        if (target.hostname === url.hostname) return env.ASSETS.fetch(new Request(target.toString(), init));
        return fetch(input, init);
      };
      return handleScanRequest(request, fetcher);
    }
    if (url.pathname === '/api/lead') return handleLeadRequest(request, env, fetch, env.LEAD_RATE_LIMITER);
    if (url.pathname.startsWith('/api/')) return Response.json({ error: 'Not found.' }, { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
