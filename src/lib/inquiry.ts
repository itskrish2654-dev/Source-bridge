const BUSINESS_EMAIL = 'vaibhav.patil@source-bridge.in';
const SENDER_EMAIL = 'notifications@notify.source-bridge.in';
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[a-z]{2,}$/i;
const SECRET = /(?:sk-(?:ant-)?[A-Za-z0-9_-]{8,}|sk_live_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|(?:postgres|mongodb(?:\+srv)?|redis):\/\/[^\s]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;
const PROVIDERS = new Set(['AWS', 'GCP', 'Azure', 'Multi-cloud']);

export interface EmailBinding {
  send(message: { from: string; to: string; replyTo: string; subject: string; text: string }): Promise<{ messageId: string }>;
}
export interface InquiryEnv {
  EMAIL?: EmailBinding;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}
export interface RateLimiter {
  limit(input: { key: string }): Promise<{ success: boolean }>;
}
type Inquiry = { kind: 'waitlist'; email: string; pageUrl: string }
  | { kind: 'audit'; name: string; email: string; provider: string; spend: number | null; headache: string; pageUrl: string };

function respond(data: object, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
async function readSmallBody(request: Request): Promise<string | null> {
  if (!request.body || Number(request.headers.get('content-length') ?? 0) > 4_096) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4_096) return null;
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}
function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length > max) return null;
  return value.replace(SECRET, '[REDACTED]').replace(/[\r\n\t\u0000-\u001f\u007f]/g, ' ').trim();
}
function parseInquiry(input: unknown): Inquiry | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const email = clean(raw.email, 254);
  const pageUrl = clean(raw.pageUrl, 300);
  if (!email || !EMAIL.test(email) || !pageUrl || pageUrl !== '/') return null;
  if (raw.kind === 'waitlist') return { kind: 'waitlist', email, pageUrl };
  if (raw.kind !== 'audit') return null;
  const name = clean(raw.name, 100);
  const headache = clean(raw.headache ?? '', 500);
  if (!name || headache === null || !PROVIDERS.has(String(raw.provider))) return null;
  const spend = raw.spend === null || raw.spend === undefined ? null : raw.spend;
  if (spend !== null && (typeof spend !== 'number' || !Number.isFinite(spend) || spend < 0 || spend > 10_000_000)) return null;
  return { kind: 'audit', name, email, provider: String(raw.provider), spend: spend as number | null, headache, pageUrl };
}
function message(inquiry: Inquiry): string {
  const lines = [inquiry.kind === 'audit' ? 'SourceBridge · Read-only cloud audit request' : 'SourceBridge · Cloud Guard early access', `Email: ${inquiry.email}`];
  if (inquiry.kind === 'audit') lines.push(
    `Name: ${inquiry.name}`, `Cloud provider: ${inquiry.provider}`,
    `Approximate monthly spend (USD): ${inquiry.spend === null ? 'Not provided' : inquiry.spend}`,
    `Cloud headache: ${inquiry.headache || 'Not provided'}`,
  );
  lines.push(`Page: ${inquiry.pageUrl}`);
  return lines.join('\n');
}
async function sendTelegram(inquiry: Inquiry, env: InquiryEnv, fetcher: typeof fetch): Promise<boolean> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    console.warn('Inquiry Telegram delivery: missing configuration');
    return false;
  }
  if (!/^[0-9]+:[A-Za-z0-9_-]{20,}$/.test(token)) {
    console.warn('Inquiry Telegram delivery: invalid bot token format');
    return false;
  }
  if (!/^-?\d+$/.test(chatId)) {
    console.warn('Inquiry Telegram delivery: invalid chat ID format');
    return false;
  }
  try {
    const response = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'manual',
      signal: AbortSignal.timeout(5_000), body: JSON.stringify({ chat_id: chatId, text: message(inquiry) }),
    });
    if (!response.ok) {
      console.warn('Inquiry Telegram delivery: HTTP', response.status);
      return false;
    }
    const result = await response.json() as { ok?: boolean };
    if (result.ok !== true) console.warn('Inquiry Telegram delivery: rejected response');
    return result.ok === true;
  } catch (error) {
    console.warn('Inquiry Telegram delivery: request failed', error instanceof Error ? error.name : 'UnknownError');
    return false;
  }
}
async function sendEmail(inquiry: Inquiry, env: InquiryEnv): Promise<boolean> {
  if (!env.EMAIL) {
    console.warn('Inquiry email delivery: missing binding');
    return false;
  }
  try {
    const result = await env.EMAIL.send({
      from: SENDER_EMAIL, to: BUSINESS_EMAIL, replyTo: inquiry.email,
      subject: inquiry.kind === 'audit' ? 'SourceBridge | Read-only cloud audit request' : 'SourceBridge | Cloud Guard early access',
      text: message(inquiry),
    });
    if (!result.messageId) console.warn('Inquiry email delivery: no message ID');
    return Boolean(result.messageId);
  } catch (error) {
    console.warn('Inquiry email delivery: send failed', error instanceof Error ? error.name : 'UnknownError');
    return false;
  }
}

export async function handleInquiryRequest(request: Request, env: InquiryEnv = {}, fetcher: typeof fetch = fetch, limiter?: RateLimiter): Promise<Response> {
  if (request.method !== 'POST') return respond({ ok: false, error: 'Use POST for enquiries.' }, 405);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return respond({ ok: false, error: 'Send JSON.' }, 415);
  const origin = request.headers.get('origin');
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return respond({ ok: false, error: 'Cross-origin enquiries are not accepted.' }, 403);
  let raw: unknown;
  try {
    const body = await readSmallBody(request);
    if (body === null) return respond({ ok: false, error: 'Enquiry is too large.' }, 413);
    raw = JSON.parse(body);
  } catch { return respond({ ok: false, error: 'Invalid JSON request.' }, 400); }
  if (raw && typeof raw === 'object' && typeof (raw as { honeypot?: unknown }).honeypot === 'string' && (raw as { honeypot: string }).honeypot.trim()) return respond({ ok: true });
  if (limiter) {
    try {
      const key = `inquiry:${request.headers.get('cf-connecting-ip') ?? 'unknown'}`;
      if (!(await limiter.limit({ key })).success) return respond({ ok: false, error: 'Too many enquiries. Please try again in a minute.' }, 429);
    } catch { return respond({ ok: false, error: 'Enquiry service is temporarily unavailable.' }, 503); }
  }
  const inquiry = parseInquiry(raw);
  if (!inquiry) return respond({ ok: false, error: 'Check the form details, then try again.' }, 400);
  const [emailAccepted, telegramDelivered] = await Promise.all([sendEmail(inquiry, env), sendTelegram(inquiry, env, fetcher)]);
  if (emailAccepted && telegramDelivered) return respond({ ok: true, emailAccepted, telegramDelivered });
  return respond({ ok: false, emailAccepted, telegramDelivered,
    error: emailAccepted || telegramDelivered ? 'One delivery channel is unavailable.' : 'Automatic delivery is unavailable.', fallback: 'mailto' },
    emailAccepted || telegramDelivered ? 207 : 503);
}
