import { handleScanRequest } from '../../src/lib/urlScanner.ts';

// Pages-compatible route. The current production deployment uses src/worker.ts.
export async function onRequestPost(context: { request: Request }): Promise<Response> {
  return handleScanRequest(context.request);
}
