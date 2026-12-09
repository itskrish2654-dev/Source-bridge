import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLeadRequest } from '../src/lib/lead.ts';

const endpoint = 'https://source-bridge.in/api/lead';
const valid = {
  email: ' founder@example.com ', scanMode: 'url', target: 'example.com', grade: 'B', score: 82,
  topFindings: [{ title: 'Missing Content-Security-Policy', severity: 'Medium' }],
  pageUrl: '/scan?ref=launch', honeypot: '',
};
function request(payload: object, headers: Record<string, string> = {}): Request {
  return new Request(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://source-bridge.in', ...headers }, body: JSON.stringify(payload) });
}

test('lead handler rejects cross-origin, invalid inputs, oversized payloads, and missing delivery', async () => {
  assert.equal((await handleLeadRequest(request(valid, { origin: 'https://attacker.test' }))).status, 403);
  assert.equal((await handleLeadRequest(request({ ...valid, email: 'bad' }))).status, 400);
  assert.equal((await handleLeadRequest(request({ ...valid, target: '127.0.0.1' }))).status, 400);
  assert.equal((await handleLeadRequest(request({ ...valid, topFindings: Array(6).fill(valid.topFindings[0]) }))).status, 400);
  assert.equal((await handleLeadRequest(request({ ...valid, pageUrl: 'https://attacker.test/' }))).status, 400);
  assert.equal((await handleLeadRequest(request({ ...valid, padding: 'x'.repeat(5_000) }))).status, 413);
  const unconfigured = await handleLeadRequest(request(valid));
  assert.equal(unconfigured.status, 503);
  assert.match((await unconfigured.json() as { error: string }).error, /email draft/);
});

test('honeypot accepts without forwarding and rate limiting fails closed', async () => {
  let calls = 0;
  const fetcher = (async () => { calls++; return new Response('ok'); }) as typeof fetch;
  const bot = await handleLeadRequest(request({ ...valid, honeypot: 'spam' }), { LEAD_WEBHOOK_URL: 'https://hooks.slack.com/services/example' }, fetcher);
  assert.equal(bot.status, 200);
  assert.equal(calls, 0);
  const limited = await handleLeadRequest(request(valid), {}, fetcher, { async limit() { return { success: false }; } });
  assert.equal(limited.status, 429);
});

test('lead adapters scrub secrets, allow one delivery to succeed, and never report false success', async () => {
  const secret = 'sk-ABCDEFGHIJKLMNOPQRSTUV123456';
  const sent: { url: string; body: string }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), body: String(init?.body) });
    if (String(input).includes('resend.com')) return new Response('failed', { status: 500 });
    return new Response('ok');
  }) as typeof fetch;
  const response = await handleLeadRequest(request({ ...valid, topFindings: [{ title: `Key ${secret} exposed`, severity: 'Critical' }] }), {
    RESEND_API_KEY: 'test-only', LEAD_WEBHOOK_URL: 'https://hooks.slack.com/services/test-only',
  }, fetcher);
  assert.equal(response.status, 200);
  assert.equal(sent.length, 2);
  assert.ok(sent.every((item) => !item.body.includes(secret)));
  assert.ok(sent.every((item) => item.body.includes('[REDACTED]')));
  const failed = await handleLeadRequest(request(valid), { RESEND_API_KEY: 'test-only' }, fetcher);
  assert.equal(failed.status, 503);
});
