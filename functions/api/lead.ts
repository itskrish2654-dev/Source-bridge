import { handleLeadRequest, type LeadEnv, type RateLimiter } from '../../src/lib/lead.ts';

// Pages-compatible route. Production currently runs the same handler in src/worker.ts.
export async function onRequestPost(context: { request: Request; env: LeadEnv & { LEAD_RATE_LIMITER?: RateLimiter } }): Promise<Response> {
  return handleLeadRequest(context.request, context.env, fetch, context.env.LEAD_RATE_LIMITER);
}
