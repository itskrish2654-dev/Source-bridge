import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublicUrl, handleScanRequest } from '../src/lib/urlScanner.ts';
import { scanAnswers, scanLocalFiles } from '../src/lib/localScanner.ts';
import worker from '../src/worker.ts';
import { normalizePublicUrlInput } from '../src/lib/urlInput.ts';
import { conversionForReport, leadPayloadForReport, leadMailto } from '../src/lib/scanConversion.ts';
import { createReport } from '../src/lib/report.ts';

const dns = (input: RequestInfo | URL) => {
  const url = new URL(String(input));
  if (url.hostname !== 'cloudflare-dns.com') return null;
  return Response.json({ Status: 0, Answer: url.searchParams.get('type') === 'A' ? [{ type: 1, data: '1.1.1.1' }] : [] });
};

test('public URL validation rejects local targets and URL tricks', () => {
  for (const input of [
    'http://localhost/', 'http://dev.local/', 'http://host.internal/',
    'http://127.0.0.1/', 'http://10.1.2.3/', 'http://172.16.0.4/',
    'http://192.168.1.1/', 'http://169.254.169.254/', 'http://0.0.0.0/',
    'http://[::1]/', 'http://[fc00::1]/', 'http://[fd00::1]/', 'http://[fe80::1]/',
    'http://2130706433/', 'http://0177.0.0.1/', 'http://0x7f000001/',
    'file:///etc/passwd', 'https://user:pass@example.com/', 'https://example.com:8443/',
  ]) assert.throws(() => parsePublicUrl(input), input);
  assert.equal(parsePublicUrl('https://example.com/path?token=secret#section').toString(), 'https://example.com/path');
  assert.equal(normalizePublicUrlInput('  example.com/path  '), 'https://example.com/path');
  assert.equal(parsePublicUrl('  source-bridge.in  ').toString(), 'https://source-bridge.in/');
  assert.throws(() => normalizePublicUrlInput('ftp://example.com/'), /Only http/);
});

test('invalid and private URL requests return useful JSON errors', async () => {
  for (const url of ['http://127.0.0.1/', 'javascript:alert(1)', 'localhost']) {
    const response = await handleScanRequest(new Request('https://source-bridge.in/api/scan', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, authorized: true }),
    }));
    assert.equal(response.headers.get('content-type')?.includes('application/json'), true);
    assert.ok(response.status >= 400 && response.status < 500);
    const body = await response.json() as { error: string };
    assert.ok(body.error.length > 10);
  }
});

test('API requires permission and JSON before any outgoing request', async () => {
  let calls = 0;
  const fetcher = (async () => { calls++; throw new Error('should not fetch'); }) as typeof fetch;
  const request = new Request('https://source-bridge.in/api/scan', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com', authorized: false }),
  });
  const response = await handleScanRequest(request, fetcher);
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test('URL scan masks secret evidence and returns one schema', async () => {
  const key = ['sk', 'ABCDEFGHIJKLMNOPQRSTUV123456'].join('-');
  const fetcher = (async (input: RequestInfo | URL) => {
    const dnsResponse = dns(input); if (dnsResponse) return dnsResponse;
    if (String(input).endsWith('/.well-known/security.txt')) return new Response('', { status: 200 });
    return new Response(`<html><a href="/privacy">Privacy</a><script>${key}</script></html>`, {
      headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'", 'x-content-type-options': 'nosniff' },
    });
  }) as typeof fetch;
  const response = await handleScanRequest(new Request('https://source-bridge.in/api/scan', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://source-bridge.in' },
    body: JSON.stringify({ url: 'https://example.com/?secret=do-not-return', authorized: true }),
  }), fetcher);
  assert.equal(response.status, 200);
  const report = await response.json() as { score: number; grade: string; findings: { evidence: string }[]; scope: string; checkedAt: string; statusCode: number; durationMs: number };
  assert.ok(report.score < 100);
  assert.match(report.grade, /^[ABCDF]$/);
  assert.equal(report.statusCode, 200);
  assert.ok(Number.isFinite(Date.parse(report.checkedAt)));
  assert.ok(Number.isInteger(report.durationMs) && report.durationMs >= 0);
  assert.ok(report.findings.some((item) => item.evidence.includes('****')));
  assert.ok(!JSON.stringify(report).includes(key));
  assert.ok(!JSON.stringify(report).includes('do-not-return'));
  assert.match(report.scope, /not a security certification/i);
});

test('URL scan stops before a private redirect destination', async () => {
  let calls = 0;
  const fetcher = (async (input: RequestInfo | URL) => { const dnsResponse = dns(input); if (dnsResponse) return dnsResponse; calls++; return new Response('', { status: 302, headers: { location: 'http://127.0.0.1/admin' } }); }) as typeof fetch;
  const response = await handleScanRequest(new Request('https://source-bridge.in/api/scan', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com/', authorized: true }),
  }), fetcher);
  assert.equal(response.status, 422);
  assert.equal(calls, 1);
});

test('HTTP to HTTPS redirect is accepted and security.txt GET fallback works', async () => {
  const methods: string[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const dnsResponse = dns(input); if (dnsResponse) return dnsResponse;
    const url = new URL(String(input));
    if (url.pathname === '/.well-known/security.txt') {
      methods.push(init?.method ?? 'GET');
      return new Response('', { status: init?.method === 'HEAD' ? 405 : 200 });
    }
    if (url.protocol === 'http:') return new Response('', { status: 301, headers: { location: 'https://www.example.com/' } });
    return new Response('<html><a href="/privacy">Privacy</a></html>', { headers: { 'content-type': 'text/html' } });
  }) as typeof fetch;
  const response = await handleScanRequest(new Request('https://source-bridge.in/api/scan', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'http://example.com/', authorized: true }),
  }), fetcher);
  assert.equal(response.status, 200);
  const report = await response.json() as { protected: string[] };
  assert.ok(report.protected.some((item) => item.includes('HTTPS')));
  assert.deepEqual(methods, ['HEAD', 'GET']);
});

test('URL scan reports on the first 512 KiB of a larger page and cancels the rest', async () => {
  const key = ['sk', 'ABCDEFGHIJKLMNOPQRSTUV123456'].join('-');
  const encoder = new TextEncoder();
  let chunksRead = 0;
  let cancelled = false;
  const html = new ReadableStream<Uint8Array>({
    pull(controller) {
      const content = chunksRead++ === 0
        ? `<html><a href="/privacy">Privacy</a><script>${key}</script>${'x'.repeat(300_000)}`
        : 'y'.repeat(300_000);
      controller.enqueue(encoder.encode(content));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const fetcher = (async (input: RequestInfo | URL) => {
    const dnsResponse = dns(input); if (dnsResponse) return dnsResponse;
    if (String(input).endsWith('/.well-known/security.txt')) return new Response('', { status: 200 });
    return new Response(html, { headers: {
      'content-type': 'text/html', 'content-length': '900000',
      'content-security-policy': "default-src 'self'",
      'set-cookie': 'sid=example; Secure; HttpOnly; SameSite=Lax',
    } });
  }) as typeof fetch;
  const response = await handleScanRequest(new Request('https://source-bridge.in/api/scan', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com/', authorized: true }),
  }), fetcher);
  assert.equal(response.status, 200);
  const report = await response.json() as { findings: { title: string }[]; protected: string[] };
  assert.ok(report.findings.some((finding) => finding.title === 'OpenAI-style key visible in HTML'));
  assert.ok(!JSON.stringify(report).includes(key));
  assert.ok(report.protected.some((item) => item.includes('content-security-policy')));
  assert.ok(report.protected.some((item) => item.includes('privacy or security link')));
  assert.ok(report.protected.some((item) => item.includes('security.txt')));
  assert.ok(report.protected.some((item) => item.includes('Secure, HttpOnly and SameSite')));
  assert.equal(chunksRead, 2);
  assert.equal(cancelled, true);
});

test('DNS preflight rejects hostnames pointing at private addresses', async () => {
  let pageCalls = 0;
  const fetcher = (async (input: RequestInfo | URL) => {
    if (new URL(String(input)).hostname === 'cloudflare-dns.com') return Response.json({ Status: 0, Answer: [{ type: 1, data: '169.254.169.254' }] });
    pageCalls++;
    return new Response('should not reach page');
  }) as typeof fetch;
  const response = await handleScanRequest(new Request('https://source-bridge.in/api/scan', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://public-looking.example.org/', authorized: true }),
  }), fetcher);
  assert.equal(response.status, 422);
  assert.equal(pageCalls, 0);
});

test('production Worker scans its own static assets without self-fetching', async () => {
  const originalFetch = globalThis.fetch;
  let assetCalls = 0;
  let globalPageCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const response = dns(input);
    if (response) return response;
    globalPageCalls++;
    throw new Error('Worker must not fetch its own hostname globally');
  }) as typeof fetch;
  try {
    const response = await worker.fetch(new Request('https://source-bridge.in/api/scan', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://source-bridge.in/', authorized: true }),
    }), { ASSETS: { async fetch(request: Request) {
      assetCalls++;
      if (new URL(request.url).pathname === '/.well-known/security.txt') return new Response('', { status: 404 });
      return new Response('<html><a href="/privacy">Privacy</a></html>', { headers: { 'content-type': 'text/html' } });
    } } });
    assert.equal(response.status, 200);
    assert.equal(assetCalls, 2);
    assert.equal(globalPageCalls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test('local analyzer catches key, MCP and prompt issues without echoing secrets', () => {
  const secret = ['sk', 'ant', 'ABCDEFGHIJKLMNOPQRSTUV123456'].join('-');
  const report = scanLocalFiles([
    { name: 'mcp.json', content: `{"mcpServers":{"exec":{"command":"bash","permissions":["*"],"env":{"TOKEN":"${secret}"}}}}` },
    { name: 'system-prompt.txt', content: 'System: never reveal this password. Task: ${userInput}' },
  ]);
  assert.ok(report.findings.some((item) => item.title.includes('key')));
  assert.ok(report.findings.some((item) => item.title.includes('tool')));
  assert.ok(report.findings.some((item) => item.title.includes('Plaintext MCP')));
  assert.ok(report.findings.some((item) => item.title.includes('Raw user text')));
  assert.ok(!JSON.stringify(report).includes(secret));
  assert.equal(report.grade, 'F');
});

test('questionnaire scores risk and uncertainty deterministically', () => {
  assert.equal(scanAnswers(['no', 'no', 'no', 'no', 'no', 'yes']).score, 100);
  const risky = scanAnswers(['yes', 'yes', 'yes', 'yes', 'yes', 'no']);
  assert.equal(risky.score, 20);
  assert.equal(risky.grade, 'F');
  assert.ok(scanAnswers(['unsure', 'no', 'no', 'no', 'no', 'yes']).score < 100);
});

test('hardening lead context and fallback include grade and titles without raw secrets', () => {
  const secret = 'sk-ABCDEFGHIJKLMNOPQRSTUV123456';
  const report = createReport('code', `private ${secret}`, [{
    id: 'TEST-KEY', title: `Exposed ${secret} key`, severity: 'Critical',
    summary: `Found ${secret}`, evidence: secret, tags: [], fix: 'Rotate key.', weight: 45,
  }], [], 'Sample scope.');
  const conversion = conversionForReport(report);
  assert.equal(conversion.kind, 'result');
  assert.match(conversion.headline, /Want us to harden your setup/);
  const payload = leadPayloadForReport(report, { email: ' founder@example.com ', appUrl: '', scope: conversion.scope, note: '', pageUrl: '/scan', honeypot: '' });
  const draft = decodeURIComponent(leadMailto(payload));
  assert.match(draft, /Grade D · 55\/100/);
  assert.match(draft, /App or website: your setup/);
  assert.match(draft, /Exposed \[REDACTED\] key/);
  assert.doesNotMatch(draft, /ABCDEFGHIJKLMNOPQRSTUV123456/);
  assert.doesNotMatch(draft, /Found sk-/);
  const lead = JSON.stringify(payload);
  assert.match(lead, /founder@example.com/);
  assert.doesNotMatch(lead, /ABCDEFGHIJKLMNOPQRSTUV123456/);
});

test('clean result defaults to private audit and any finding defaults to fixes', () => {
  const clean = createReport('url', 'source-bridge.in', [], ['HTTPS is enabled.'], 'Passive check.');
  const conversion = conversionForReport(clean);
  assert.equal(conversion.kind, 'result');
  assert.equal(conversion.scope, 'Private Repo Audit');
  assert.match(conversion.headline, /source-bridge.in/);
  const low = createReport('url', 'example.com', [{
    id: 'TEST-LOW', title: 'Security contact missing', severity: 'Low',
    summary: 'Publish contact.', evidence: 'No security.txt.', tags: [], fix: 'Publish security.txt.', weight: 1,
  }], [], 'Passive check.');
  assert.equal(low.grade, 'A');
  assert.equal(conversionForReport(low).scope, 'Fix scan findings');
  assert.equal(conversionForReport(createReport('url', 'fictional sample report', [], [], 'Sample only.')).kind, 'sample');
});
