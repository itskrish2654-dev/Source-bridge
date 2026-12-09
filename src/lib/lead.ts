type Severity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Pass';
type ScanMode = 'url' | 'questionnaire' | 'code';

export const LEAD_SCOPES = ['Fix scan findings', '72-Hr AI Gateway', '2-Week Security Sprint', 'Private Repo Audit'] as const;
type LeadScope = typeof LEAD_SCOPES[number];

export interface LeadEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface RateLimiter {
  limit(input: { key: string }): Promise<{ success: boolean }>;
}

interface Lead {
  email: string;
  appUrl: string;
  scope: LeadScope;
  note: string;
  target: string;
  scanMode?: ScanMode;
  grade?: 'A' | 'B' | 'C' | 'D' | 'F';
  score?: number;
  topFindings: { title: string; severity: Severity }[];
  pageUrl: string;
}

const SECRET = /(?:sk-(?:ant-)?[A-Za-z0-9_-]{8,}|sk_live_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|(?:postgres|mongodb(?:\+srv)?|redis):\/\/[^\s]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[a-z]{2,}$/i;
const SEVERITIES = new Set<Severity>(['Critical', 'High', 'Medium', 'Low', 'Pass']);
const MODES = new Set<ScanMode>(['url', 'questionnaire', 'code']);
const GRADES = new Set(['A', 'B', 'C', 'D', 'F']);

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

function parseLead(input: unknown): Lead | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const email = clean(raw.email, 254);
  const appUrl = clean(raw.appUrl ?? '', 260);
  const note = clean(raw.note ?? '', 280);
  const target = clean(raw.target ?? '', 160);
  const pageUrl = clean(raw.pageUrl, 300);
  if (!email || !EMAIL.test(email) || appUrl === null || note === null || target === null || !pageUrl) return null;
  if (!LEAD_SCOPES.includes(raw.scope as LeadScope)) return null;
  if (appUrl && /^(?:javascript|data|file|ftp):/i.test(appUrl)) return null;
  let page: URL;
  try { page = new URL(pageUrl, 'https://source-bridge.in'); } catch { return null; }
  if (page.origin !== 'https://source-bridge.in' || !['/', '/scan', '/scan/'].includes(page.pathname)) return null;
  const ref = clean(page.searchParams.get('ref') ?? '', 80) ?? '';
  const safePage = page.pathname + (ref && /^[a-z0-9_-]+$/i.test(ref) ? `?ref=${encodeURIComponent(ref)}` : '');

  if (raw.scanMode === undefined || raw.scanMode === null || raw.scanMode === '') {
    if (raw.grade !== undefined || raw.score !== undefined || raw.topFindings !== undefined || target) return null;
    return { email, appUrl, scope: raw.scope as LeadScope, note, target: '', topFindings: [], pageUrl: safePage };
  }
  if (!MODES.has(raw.scanMode as ScanMode) || !GRADES.has(raw.grade as string) || typeof raw.score !== 'number' || !Number.isInteger(raw.score) || raw.score < 0 || raw.score > 100) return null;
  if (!Array.isArray(raw.topFindings) || raw.topFindings.length > 5) return null;
  if (!target || (raw.scanMode === 'url' && target !== 'fictional sample report' && !/^(?![\d.]+$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(target))) return null;
  const topFindings: Lead['topFindings'] = [];
  for (const item of raw.topFindings) {
    if (!item || typeof item !== 'object') return null;
    const finding = item as Record<string, unknown>;
    const title = clean(finding.title, 140);
    if (!title || !SEVERITIES.has(finding.severity as Severity)) return null;
    topFindings.push({ title, severity: finding.severity as Severity });
  }
  return { email, appUrl, scope: raw.scope as LeadScope, note, target, scanMode: raw.scanMode as ScanMode,
    grade: raw.grade as Lead['grade'], score: raw.score, topFindings, pageUrl: safePage };
}

function telegramMessage(lead: Lead): string {
  const lines = [
    'SourceBridge · Security hardening request',
    `Email: ${lead.email}`,
    `URL / target: ${lead.appUrl || lead.target || 'Not provided'}`,
    `Scope: ${lead.scope}`,
    `Note: ${lead.note || 'None'}`,
  ];
  if (lead.scanMode) {
    lines.push(`Scan: ${lead.scanMode} · Grade ${lead.grade} · ${lead.score}/100`);
    lines.push(`Top findings: ${lead.topFindings.length ? lead.topFindings.map(({ severity, title }) => `[${severity}] ${title}`).join('; ') : 'None from this limited check'}`);
  }
  lines.push(`Page: ${lead.pageUrl}`);
  return lines.join('\n');
}

export async function handleLeadRequest(request: Request, env: LeadEnv = {}, fetcher: typeof fetch = fetch, limiter?: RateLimiter): Promise<Response> {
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
      const key = `lead:${request.headers.get('cf-connecting-ip') ?? 'unknown'}`;
      if (!(await limiter.limit({ key })).success) return respond({ ok: false, error: 'Too many enquiries. Please try again in a minute.' }, 429);
    } catch { return respond({ ok: false, fallback: 'mailto' }, 503); }
  }
  const lead = parseLead(raw);
  if (!lead) return respond({ ok: false, error: 'Check your email and form details, then try again.' }, 400);
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token || !chatId || !/^[0-9]+:[A-Za-z0-9_-]{20,}$/.test(token) || !/^-?\d+$/.test(chatId)) return respond({ ok: false, fallback: 'mailto' }, 503);
  try {
    const response = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(5_000),
      body: JSON.stringify({ chat_id: chatId, text: telegramMessage(lead) }),
    });
    if (!response.ok || (await response.json() as { ok?: boolean }).ok !== true) return respond({ ok: false, fallback: 'mailto' }, 503);
    return respond({ ok: true });
  } catch { return respond({ ok: false, fallback: 'mailto' }, 503); }
}
