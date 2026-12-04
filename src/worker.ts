import { handleScanRequest } from './lib/urlScanner.ts';

interface Env { ASSETS: { fetch(request: Request): Promise<Response> } }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/scan') {
      const fetcher: typeof fetch = (input, init) => {
        const target = new URL(input instanceof Request ? input.url : String(input));
        // A global fetch back to this Worker would loop. The assets binding reads
        // the same public page without another Worker invocation.
        if (target.hostname === url.hostname) return env.ASSETS.fetch(new Request(target.toString(), init));
        return fetch(input, init);
      };
      return handleScanRequest(request, fetcher);
    }
    if (url.pathname.startsWith('/api/')) return Response.json({ error: 'Not found.' }, { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
