import { handleInquiryRequest, type InquiryEnv, type RateLimiter } from '../../src/lib/inquiry.ts';

export async function onRequestPost(context: { request: Request; env: InquiryEnv & { INQUIRY_RATE_LIMITER?: RateLimiter } }): Promise<Response> {
  return handleInquiryRequest(context.request, context.env, fetch, context.env.INQUIRY_RATE_LIMITER);
}
