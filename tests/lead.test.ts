import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLeadRequest } from '../src/lib/lead.ts';
import { onRequestPost } from '../functions/api/lead.ts';

const endpoint = 'https://source-bridge.in/api/lead';
const token = `12345:${'A'.repeat(24)}`;
const env = { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: '987654321' };
const valid = {
  email: ' founder@example.com ', appUrl: 'https://example.com', scope: 'Fix scan findings',
  note: 'Please check the gateway', scanMode: 'url', target: 'example.com', grade: 'B', score: 82,
  topFindings: [{ title: 'Missing Content-Security-Policy', severity: 'Medium' }],
  pageUrl: '/scan?ref=launch', honeypot: '',
};

function request(payload: object, headers: Record<string, string> = {}): Request {
  return new Request(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://source-bridge.in', ...headers }, body: JSON.stringify(payload) });
}

test('lead validation rejects malformed and oversized data; missing Telegram returns mailto fallback', async () => {
  for (const payload of [
    { ...valid, email: 'bad' }, { ...valid, scope: 'Anything' },
    { ...valid, note: 'x'.repeat(281) }, { ...valid, appUrl: 'javascript:alert(1)' },
    { ...valid, target: '127.0.0.1' }, { ...valid, topFindings: Array(6).fill(valid.topFindings[0]) },
    { ...valid, pageUrl: 'https://outside.example/' },
  ]) assert.equal((await handleLeadRequest(request(payload), env)).status, 400);
  assert.equal((await handleLeadRequest(request({ ...valid, padding: 'x'.repeat(5_000) }), env)).status, 413);
  assert.equal((await handleLeadRequest(request(valid, { origin: 'https://outside.example' }), env)).status, 403);
  const missing = await onRequestPost({ request: request(valid), env: {} });
  assert.equal(missing.status, 503);
  assert.deepEqual(await missing.json(), { ok: false, fallback: 'mailto' });
});

test('honeypot returns success without contacting Telegram; rate limit fails closed', async () => {
  let calls = 0;
  const fetcher = (async () => { calls++; return Response.json({ ok: true }); }) as typeof fetch;
  const bot = await handleLeadRequest(request({ ...valid, email: 'invalid', honeypot: 'bot' }), env, fetcher, { async limit() { return { success: false }; } });
  assert.equal(bot.status, 200);
  assert.deepEqual(await bot.json(), { ok: true });
  assert.equal(calls, 0);
  const limited = await handleLeadRequest(request(valid), env, fetcher, { async limit() { return { success: false }; } });
  assert.equal(limited.status, 429);
  assert.equal(calls, 0);
});

test('Telegram receives a plain-text scan lead with scrubbed fields and no file evidence', async () => {
  const secret = 'sk-ABCDEFGHIJKLMNOPQRSTUV123456';
  const sent: { url: string; body: { chat_id: string; text: string } }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return Response.json({ ok: true });
  }) as typeof fetch;
  const response = await handleLeadRequest(request({
    ...valid, appUrl: `https://example.com/${secret}`, note: `Please check ${secret}`,
    topFindings: [{ title: `Exposed ${secret} key`, severity: 'Critical' }],
  }), env, fetcher);
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, `https://api.telegram.org/bot${token}/sendMessage`);
  assert.equal(sent[0].body.chat_id, '987654321');
  const message = sent[0].body.text;
  for (const part of ['Email: founder@example.com', 'URL / target: https://example.com/[REDACTED]', 'Scope: Fix scan findings', 'Note: Please check [REDACTED]', 'Scan: url · Grade B · 82/100', '[Critical] Exposed [REDACTED] key', 'Page: /scan?ref=launch']) assert.ok(message.includes(part), part);
  assert.ok(!message.includes(secret));
  assert.ok(!message.includes('Evidence:'));
});

test('contact lead omits scan fields; Telegram failure returns mailto fallback', async () => {
  const contact = { email: 'founder@example.com', appUrl: '', scope: '72-Hr AI Gateway', note: '', pageUrl: '/', honeypot: '' };
  let body = '';
  const success = (async (_input: RequestInfo | URL, init?: RequestInit) => { body = String(init?.body); return Response.json({ ok: true }); }) as typeof fetch;
  assert.equal((await handleLeadRequest(request(contact), env, success)).status, 200);
  assert.ok(body.includes('URL / target: Not provided'));
  assert.ok(!body.includes('Scan:'));
  const failure = (async () => Response.json({ ok: false })) as typeof fetch;
  const response = await handleLeadRequest(request(contact), env, failure);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, fallback: 'mailto' });
});
