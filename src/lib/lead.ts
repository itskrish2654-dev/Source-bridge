type FindingSeverity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Pass';
type ScanMode = 'url' | 'questionnaire' | 'code';

export interface LeadEnv {
  RESEND_API_KEY?: string;
  LEAD_TO_EMAIL?: string;
  LEAD_FROM_EMAIL?: string;
  LEAD_WEBHOOK_URL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface RateLimiter {
  limit(input: { key: string }): Promise<{ success: boolean }>;
}

const SECRET = /(?:sk-(?:ant-)?[A-Za-z0-9_-]{8,}|sk_live_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|(?:postgres|mongodb(?:\+srv)?|redis):\/\/[^\s]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[a-z]{2,}$/i;
const SEVERITIES = new Set<FindingSeverity>(['Critical', 'High', 'Medium', 'Low', 'Pass']);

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

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length > max) return null;
  return value.replace(SECRET, '[REDACTED]').replace(/[\r\n\t\u0000-\u001f\u007f]/g, ' ').trim();
}

function parseLead(input: unknown): { email: string; scanMode: ScanMode; target: string; grade: string; score: number; topFindings: { title: string; severity: FindingSeverity }[]; pageUrl: string } | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const email = typeof raw.email === 'string' ? raw.email.trim() : '';
  if (email.length > 254 || !EMAIL.test(email)) return null;
  if (!['url', 'questionnaire', 'code'].includes(String(raw.scanMode))) return null;
  const scanMode = raw.scanMode as ScanMode;
  const submittedTarget = cleanText(raw.target, 160);
  if (submittedTarget === null) return null;
  const target = scanMode === 'url'
    ? (submittedTarget === 'fictional sample report' || /^(?=.{1,160}$)(?![\d.]+$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(submittedTarget) ? submittedTarget.toLowerCase() : '')
    : 'your setup';
  if (!target || !['A', 'B', 'C', 'D', 'F'].includes(String(raw.grade))) return null;
  if (typeof raw.score !== 'number' || !Number.isInteger(raw.score) || raw.score < 0 || raw.score > 100) return null;
  if (!Array.isArray(raw.topFindings) || raw.topFindings.length > 5) return null;
  const topFindings: { title: string; severity: FindingSeverity }[] = [];
  for (const item of raw.topFindings) {
    if (!item || typeof item !== 'object') return null;
    const finding = item as Record<string, unknown>;
    const title = cleanText(finding.title, 140);
    if (!title || !SEVERITIES.has(finding.severity as FindingSeverity)) return null;
    topFindings.push({ title, severity: finding.severity as FindingSeverity });
  }
  const pageUrl = cleanText(raw.pageUrl, 300);
  if (!pageUrl) return null;
  let page: URL;
  try { page = new URL(pageUrl, 'https://source-bridge.in'); } catch { return null; }
  if (page.origin !== 'https://source-bridge.in' || !['/', '/scan', '/scan/'].includes(page.pathname)) return null;
  const ref = cleanText(page.searchParams.get('ref') ?? '', 80) ?? '';
  return { email, scanMode, target, grade: raw.grade as string, score: raw.score, topFindings,
    pageUrl: page.pathname + (ref && /^[a-z0-9_-]+$/i.test(ref) ? `?ref=${encodeURIComponent(ref)}` : '') };
}

async function deliver(url: string, init: RequestInit, fetcher: typeof fetch): Promise<boolean> {
  try {
    const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(5_000), redirect: 'manual' });
    if (!response.ok) return false;
    if (url.startsWith('https://api.telegram.org/')) {
      const result = await response.json() as { ok?: boolean };
      return result.ok === true;
    }
    if (url.startsWith('https://hooks.slack.com/')) return (await response.text()).trim() === 'ok';
    return true;
  } catch { return false; }
}

export async function handleLeadRequest(request: Request, env: LeadEnv = {}, fetcher: typeof fetch = fetch, limiter?: RateLimiter): Promise<Response> {
  if (request.method !== 'POST') return respond({ error: 'Use POST for enquiries.' }, 405);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return respond({ error: 'Send JSON.' }, 415);
  const origin = request.headers.get('origin');
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return respond({ error: 'Cross-origin enquiries are not accepted.' }, 403);
  if (limiter) {
    try {
      const key = `lead:${request.headers.get('cf-connecting-ip') ?? 'unknown'}`;
      if (!(await limiter.limit({ key })).success) return respond({ error: 'Too many enquiries. Please try again in a minute.' }, 429);
    } catch { return respond({ error: 'Enquiry service is temporarily unavailable.' }, 503); }
  }
  let raw: unknown;
  try {
    const body = await readSmallBody(request);
    if (body === null) return respond({ error: 'Enquiry is too large.' }, 413);
    raw = JSON.parse(body);
  } catch { return respond({ error: 'Invalid JSON request.' }, 400); }
  if (raw && typeof raw === 'object' && typeof (raw as { honeypot?: unknown }).honeypot === 'string' && (raw as { honeypot: string }).honeypot.trim()) return respond({ ok: true });
  const lead = parseLead(raw);
  if (!lead) return respond({ error: 'Check the email and scan details, then try again.' }, 400);

  const message = [
    'SourceBridge scanner enquiry', `Email: ${lead.email}`, `Target: ${lead.target}`,
    `Mode: ${lead.scanMode}`, `Result: ${lead.grade} · ${lead.score}/100`,
    `Findings: ${lead.topFindings.length ? lead.topFindings.map(({ severity, title }) => `[${severity}] ${title}`).join('; ') : 'None from limited check'}`,
    `Page: ${lead.pageUrl}`,
  ].join('\n');
  const jobs: Promise<boolean>[] = [];
  if (env.RESEND_API_KEY) {
    jobs.push(deliver('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.LEAD_FROM_EMAIL || 'SourceBridge Scanner <onboarding@resend.dev>', to: [env.LEAD_TO_EMAIL || 'vaibhav.patil@source-bridge.in'], subject: `Scanner enquiry · ${lead.grade}/${lead.score} · ${lead.target}`, text: message }) }, fetcher));
  }
  if (env.LEAD_WEBHOOK_URL) {
    let webhook: URL | null = null;
    try { webhook = new URL(env.LEAD_WEBHOOK_URL); } catch { /* invalid configuration */ }
    if (webhook?.protocol === 'https:' && !webhook.username && !webhook.password && (
      (webhook.hostname === 'hooks.slack.com' && webhook.pathname.startsWith('/services/')) ||
      (['discord.com', 'discordapp.com'].includes(webhook.hostname) && webhook.pathname.startsWith('/api/webhooks/'))
    )) jobs.push(deliver(webhook.toString(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(webhook.hostname.startsWith('discord') ? { content: message } : { text: message }) }, fetcher));
  }
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID && /^[0-9]+:[A-Za-z0-9_-]{20,}$/.test(env.TELEGRAM_BOT_TOKEN) && /^-?\d+$/.test(env.TELEGRAM_CHAT_ID)) {
    jobs.push(deliver(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: message }) }, fetcher));
  }
  if (!jobs.length) return respond({ error: 'Direct delivery is not configured yet. Use the email draft below.' }, 503);
  const results = await Promise.all(jobs);
  return results.some(Boolean) ? respond({ ok: true }) : respond({ error: 'Delivery could not be confirmed. Use the email draft below.' }, 503);
}
