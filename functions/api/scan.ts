import { handleScanRequest } from '../../src/lib/urlScanner.ts';
import type { RateLimiter } from '../../src/lib/lead.ts';

// Pages-compatible route. The shared scanner returns live fetch metadata and inspects the first 512 KiB of HTML;
// the current production deployment uses the same handler through src/worker.ts.
export async function onRequestPost(context: { request: Request; env: { SCAN_RATE_LIMITER?: RateLimiter } }): Promise<Response> {
  if (context.env.SCAN_RATE_LIMITER) {
    try {
      const key = `scan:${context.request.headers.get('cf-connecting-ip') ?? 'unknown'}`;
      if (!(await context.env.SCAN_RATE_LIMITER.limit({ key })).success) return Response.json({ error: 'Too many scans. Please try again in a minute.' }, { status: 429, headers: { 'Cache-Control': 'no-store' } });
    } catch { return Response.json({ error: 'Scanner is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
  }
  return handleScanRequest(context.request);
}
