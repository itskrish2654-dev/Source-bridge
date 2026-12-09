import { createReport, maskSecret, type Finding, type ScanReport } from './report.ts';
import { normalizePublicUrlInput } from './urlInput.ts';

const MAX_HTML_BYTES = 512 * 1024;
const MAX_REQUEST_BYTES = 2_048;
const SCAN_TIMEOUT_MS = 8_000;
const BLOCKED_SUFFIXES = ['.local', '.internal', '.localhost', '.test', '.invalid', '.example', '.onion'];
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

export class ScanError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export function parsePublicUrl(input: unknown): URL {
  let normalized: string;
  try { normalized = normalizePublicUrlInput(input); }
  catch (error) { throw new ScanError(error instanceof Error ? error.message : 'Enter a public website URL.'); }
  let url: URL;
  try { url = new URL(normalized); } catch { throw new ScanError('Enter a valid public website URL.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new ScanError('Only http:// and https:// URLs can be checked.');
  if (url.username || url.password) throw new ScanError('URLs with embedded credentials cannot be checked.');
  if (url.port && !['80', '443'].includes(url.port)) throw new ScanError('Only standard web ports can be checked.');
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host === 'localhost' || host.startsWith('localhost.') || BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new ScanError('Local or private hostnames cannot be checked.');
  }
  // URL normalizes decimal, octal and hexadecimal IPv4 forms before this check.
  // All IP literals are rejected, including private, loopback and link-local ranges.
  if (/^\[.*\]$/.test(host) || /^[\d.]+$/.test(host) || host.includes(':')) throw new ScanError('IP-address URLs cannot be checked. Use a public domain.');
  if (!/^[a-z0-9.-]+$/.test(host) || host.split('.').some((part) => !part || part.startsWith('-') || part.endsWith('-'))) {
    throw new ScanError('Enter a valid public domain.');
  }
  url.search = '';
  url.hash = '';
  return url;
}

function sameSiteRedirect(from: URL, to: URL): boolean {
  const bare = (host: string) => host.replace(/^www\./, '');
  return bare(from.hostname) === bare(to.hostname);
}

function publicAddress(address: string, type: number): boolean {
  if (type === 1) {
    const parts = address.split('.').map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const [a, b, c] = parts;
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  if (type === 28) {
    const value = address.toLowerCase();
    const first = parseInt(value.split(':')[0], 16);
    return first >= 0x2000 && first <= 0x3fff &&
      !/^2001:(?:0:|db8:|10:)/.test(value) && !value.startsWith('2002:');
  }
  return false;
}

async function checkPublicDns(host: string, fetcher: typeof fetch, signal: AbortSignal): Promise<void> {
  let foundAddress = false;
  for (const type of ['A', 'AAAA']) {
    const query = new URL('https://cloudflare-dns.com/dns-query');
    query.searchParams.set('name', host);
    query.searchParams.set('type', type);
    const response = await fetcher(query.toString(), { headers: { Accept: 'application/dns-json' }, redirect: 'manual', signal });
    if (!response.ok) throw new ScanError('The public DNS lookup could not be verified.', 422);
    const result = JSON.parse(await limitedText(response.body, 16_000)) as { Status?: number; Answer?: { type: number; data: string }[] };
    if (result.Status !== 0 && result.Status !== 3) throw new ScanError('The public DNS lookup failed.', 422);
    for (const answer of result.Answer ?? []) {
      if (answer.type !== 1 && answer.type !== 28) continue;
      foundAddress = true;
      if (!publicAddress(answer.data, answer.type)) throw new ScanError('This hostname resolves to a non-public address.', 422);
    }
  }
  if (!foundAddress) throw new ScanError('This hostname has no verifiable public address.', 422);
}

async function limitedText(stream: ReadableStream<Uint8Array> | null, limit: number): Promise<string> {
  if (!stream) return '';
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new ScanError(`Response exceeds the ${Math.round(limit / 1000)}KB scan limit.`, 413);
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function htmlPrefix(stream: ReadableStream<Uint8Array> | null): Promise<string> {
  if (!stream) return '';
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, MAX_HTML_BYTES - size);
      chunks.push(chunk);
      size += chunk.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes, { stream: false });
}

async function fetchPage(start: URL, fetcher: typeof fetch, signal: AbortSignal): Promise<{ response: Response; finalUrl: URL }> {
  let current = start;
  for (let hop = 0; hop <= 3; hop++) {
    await checkPublicDns(current.hostname, fetcher, signal);
    const response = await fetcher(current.toString(), {
      method: 'GET', redirect: 'manual', signal,
      headers: { Accept: 'text/html,application/xhtml+xml' },
    });
    if (!REDIRECT_CODES.has(response.status)) return { response, finalUrl: current };
    if (hop === 3) throw new ScanError('This site has too many redirects.', 422);
    const location = response.headers.get('location');
    if (!location) throw new ScanError('The site returned a redirect without a destination.', 422);
    let next: URL;
    try { next = parsePublicUrl(new URL(location, current).toString()); }
    catch { throw new ScanError('The site redirects to a blocked destination.', 422); }
    if (!sameSiteRedirect(current, next) || (current.protocol === 'https:' && next.protocol !== 'https:')) {
      throw new ScanError('The site redirects outside its public HTTPS host.', 422);
    }
    current = next;
  }
  throw new ScanError('The site has too many redirects.', 422);
}

function add(findings: Finding[], id: string, title: string, severity: Finding['severity'], summary: string, evidence: string, tags: string[], fix: string, weight: number): void {
  findings.push({ id, title, severity, summary, evidence, tags, fix, weight });
}

function secretIndicators(html: string): { label: string; masked: string }[] {
  const patterns = [
    { label: 'OpenAI-style key', re: /sk-[a-zA-Z0-9_-]{20,}/g },
    { label: 'Anthropic-style key', re: /sk-ant-[a-zA-Z0-9_-]{16,}/g },
    { label: 'AWS access key ID', re: /AKIA[0-9A-Z]{16}/g },
    { label: 'GitHub token', re: /(?:ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})/g },
    { label: 'Google API key', re: /AIza[0-9A-Za-z_-]{35}/g },
    { label: 'service_role JWT', re: /service_role.{0,80}?(eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g },
  ];
  const seen = new Set<string>();
  const result: { label: string; masked: string }[] = [];
  for (const { label, re } of patterns) {
    for (const match of html.matchAll(re)) {
      const value = match[1] ?? match[0];
      if (!seen.has(value)) { seen.add(value); result.push({ label, masked: maskSecret(value) }); }
      if (result.length >= 5) return result;
    }
  }
  return result;
}

export async function scanPublicWebsite(input: string, fetcher: typeof fetch = fetch): Promise<ScanReport> {
  const start = parsePublicUrl(input);
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
  try {
    const { response, finalUrl } = await fetchPage(start, fetcher, controller.signal);
    if (!response.ok) throw new ScanError(`The website returned HTTP ${response.status}.`, 422);
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType && !/html|xhtml/i.test(contentType)) throw new ScanError('The URL did not return an HTML page.', 422);
    const html = await htmlPrefix(response.body);
    const findings: Finding[] = [];
    const protectedItems: string[] = [];
    if (finalUrl.protocol === 'https:') protectedItems.push('The page was fetched over HTTPS.');
    else add(findings, 'URL-HTTPS', 'HTTPS is not enforced', 'High', 'Visitors can reach this page over an unencrypted connection.', 'Final page used HTTP.', ['SOC 2', 'HIPAA'], 'Redirect HTTP to HTTPS and enable HSTS after confirming HTTPS works.', 15);

    const headers: { name: string; weight: number; fix: string }[] = [
      { name: 'strict-transport-security', weight: 5, fix: 'Set Strict-Transport-Security on HTTPS responses after validating your HTTPS rollout.' },
      { name: 'content-security-policy', weight: 8, fix: 'Add a Content-Security-Policy tailored to the scripts, frames and origins your app actually needs.' },
      { name: 'x-frame-options', weight: 4, fix: 'Set X-Frame-Options or an equivalent CSP frame-ancestors policy.' },
      { name: 'x-content-type-options', weight: 4, fix: 'Set X-Content-Type-Options: nosniff.' },
      { name: 'referrer-policy', weight: 3, fix: 'Set a Referrer-Policy appropriate for your application.' },
      { name: 'permissions-policy', weight: 3, fix: 'Set a Permissions-Policy for browser features your app does not use.' },
    ];
    for (const header of headers) {
      if (response.headers.has(header.name)) protectedItems.push(`${header.name} is present.`);
      else add(findings, `URL-${header.name}`, `Missing ${header.name}`, header.weight >= 8 ? 'Medium' : 'Low', `The response does not set ${header.name}.`, `Header absent: ${header.name}`, ['SOC 2'], header.fix, header.weight);
    }
    if (response.headers.get('access-control-allow-origin') === '*' && response.headers.get('access-control-allow-credentials')?.toLowerCase() === 'true') {
      add(findings, 'URL-CORS', 'Conflicting permissive CORS settings', 'Medium', 'The response combines a wildcard origin with credentialed CORS; review cross-origin access rules.', 'Headers: access-control-allow-origin=*; credentials=true', ['SOC 2'], 'Use explicit allowed origins and review credentialed cross-origin endpoints.', 8);
    }
    const server = response.headers.get('server') ?? '';
    if (/[/ ]\d+(?:\.\d+)+/.test(server) || response.headers.has('x-powered-by')) {
      add(findings, 'URL-FINGERPRINT', 'Server technology is advertised', 'Low', 'Response headers reveal technology or version details.', 'Server or X-Powered-By header present; value withheld.', ['SOC 2'], 'Remove unnecessary Server version and X-Powered-By details at the edge.', 4);
    }
    const cookies = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')!] : []);
    for (const [index, cookie] of cookies.entries()) {
      const missing = ['Secure', 'HttpOnly', 'SameSite'].filter((flag) => !new RegExp(`(?:^|;)\\s*${flag}(?:=|;|$)`, 'i').test(cookie));
      if (missing.length) add(findings, `URL-COOKIE-${index}`, 'Cookie security flags are missing', 'Medium', `A response cookie is missing ${missing.join(', ')}.`, `Set-Cookie #${index + 1}: flag names only; value withheld.`, ['SOC 2', 'HIPAA'], 'Set Secure, HttpOnly and an appropriate SameSite attribute on sensitive cookies.', 8);
      else protectedItems.push('A response cookie has Secure, HttpOnly and SameSite attributes.');
    }
    if (!/<a\b[^>]*href\s*=\s*["'][^"']*(?:privacy|security\.txt|security-policy)[^"']*["']/i.test(html)) {
      add(findings, 'URL-LINKS', 'Privacy or security link not found', 'Low', 'The fetched HTML did not expose a clear privacy or security link.', 'No matching link in the fetched HTML.', ['SOC 2', 'EU AI Act'], 'Add a visible privacy or security information link where appropriate.', 3);
    } else protectedItems.push('A privacy or security link appears in the HTML.');
    for (const [index, token] of secretIndicators(html).entries()) {
      add(findings, `URL-SECRET-${index}`, `${token.label} visible in HTML`, 'Critical', 'A credential-like value appears in the public page source and needs immediate review.', `Public HTML: ${token.masked}`, ['LLM02:2026', 'SOC 2', 'HIPAA'], 'Rotate the exposed credential if genuine, remove it from client HTML, and use a server-side secret store.', 25);
    }

    const securityUrl = new URL('/.well-known/security.txt', finalUrl);
    const securityController = new AbortController();
    const securityTimeout = setTimeout(() => securityController.abort(), 2_000);
    const abortSecurity = () => securityController.abort();
    controller.signal.addEventListener('abort', abortSecurity, { once: true });
    try {
      let securityResponse = await fetcher(securityUrl.toString(), { method: 'HEAD', redirect: 'manual', signal: securityController.signal });
      if (securityResponse.status === 405) securityResponse = await fetcher(securityUrl.toString(), { method: 'GET', redirect: 'manual', signal: securityController.signal });
      if (securityResponse.ok) protectedItems.push('A security.txt contact file is available.');
      else add(findings, 'URL-SECURITY-TXT', 'security.txt not available', 'Low', 'A standard security contact file was not found.', 'HEAD /.well-known/security.txt did not return 2xx.', ['SOC 2'], 'Publish a current /.well-known/security.txt contact file.', 2);
    } catch {
      add(findings, 'URL-SECURITY-TXT', 'security.txt could not be checked', 'Low', 'The security contact file could not be verified in time.', 'HEAD /.well-known/security.txt failed or timed out.', ['SOC 2'], 'Check that /.well-known/security.txt is reachable.', 2);
    } finally {
      clearTimeout(securityTimeout);
      controller.signal.removeEventListener('abort', abortSecurity);
    }
    const checkedAt = new Date();
    return {
      ...createReport('url', finalUrl.hostname, findings, protectedItems, 'Passive public-page signal only. This does not test an AI app, its backend, or compliance status. A high score is not a security certification.'),
      checkedAt: checkedAt.toISOString(), statusCode: response.status, durationMs: Math.max(0, checkedAt.getTime() - startedAt),
    };
  } catch (error) {
    if (controller.signal.aborted) throw new ScanError('The website did not respond within 8 seconds.', 504);
    if (error instanceof ScanError) throw error;
    throw new ScanError('The public page could not be checked. It may block automated requests.', 502);
  } finally { clearTimeout(timeout); }
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function handleScanRequest(request: Request, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Use POST for the scanner.' }, 405);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return json({ error: 'Send JSON.' }, 415);
  const origin = request.headers.get('origin');
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Cross-origin scans are not accepted.' }, 403);
  let payload: unknown;
  try { payload = JSON.parse(await limitedText(request.body, MAX_REQUEST_BYTES)); }
  catch (error) { return json({ error: error instanceof ScanError ? error.message : 'Invalid JSON request.' }, error instanceof ScanError ? error.status : 400); }
  if (!payload || typeof payload !== 'object' || (payload as { authorized?: unknown }).authorized !== true) return json({ error: 'Permission confirmation is required.' }, 403);
  try { return json(await scanPublicWebsite((payload as { url?: string }).url ?? '', fetcher)); }
  catch (error) { return json({ error: error instanceof ScanError ? error.message : 'Scan failed.' }, error instanceof ScanError ? error.status : 500); }
}
