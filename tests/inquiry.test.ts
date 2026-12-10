import test from 'node:test';
import assert from 'node:assert/strict';
import { handleInquiryRequest, type InquiryEnv } from '../src/lib/inquiry.ts';

const token = `123456789:${'x'.repeat(24)}`;
const valid = {
  kind: 'audit', name: 'Ada Founder', email: 'ada@example.com', provider: 'AWS',
  spend: 8000, headache: 'NAT and database spend', pageUrl: '/', honeypot: '',
};
const request = (body: object, headers: Record<string, string> = {}) => new Request('https://source-bridge.in/api/inquiry', {
  method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://source-bridge.in', ...headers }, body: JSON.stringify(body),
});

test('inquiry validates fields, origin and body size before delivery', async () => {
  let calls = 0;
  const fetcher = (async () => { calls++; return Response.json({ ok: true }); }) as typeof fetch;
  for (const body of [
    { ...valid, email: 'bad' }, { ...valid, provider: 'Other' }, { ...valid, spend: -1 },
    { ...valid, headache: 'x'.repeat(501) }, { ...valid, pageUrl: '/admin' },
    { kind: 'waitlist', email: 'bad', pageUrl: '/' },
  ]) {
    const response = await handleInquiryRequest(request(body), {}, fetcher);
    assert.equal(response.status, 400);
  }
  assert.equal((await handleInquiryRequest(request(valid, { origin: 'https://evil.example' }), {}, fetcher)).status, 403);
  assert.equal((await handleInquiryRequest(request({ ...valid, headache: 'x'.repeat(5000) }), {}, fetcher)).status, 413);
  assert.equal(calls, 0);
});

test('honeypot is silent and does not consume delivery, while rate limit fails closed', async () => {
  let calls = 0;
  const fetcher = (async () => { calls++; return Response.json({ ok: true }); }) as typeof fetch;
  const limited = { async limit() { return { success: false }; } };
  const bot = await handleInquiryRequest(request({ ...valid, email: 'bad', honeypot: 'bot' }), {}, fetcher, limited);
  assert.equal(bot.status, 200);
  assert.equal((await handleInquiryRequest(request(valid), {}, fetcher, limited)).status, 429);
  assert.equal(calls, 0);
});

test('audit inquiry sends scrubbed plain text to verified email destination and Telegram', async () => {
  const secret = 'sk-ABCDEFGHIJKLMNOPQRSTUV123456';
  let emailMessage: any;
  let telegramMessage: any;
  const env: InquiryEnv = {
    EMAIL: { async send(message) { emailMessage = message; return { messageId: 'mail-1' }; } },
    TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: '987654321',
  };
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), `https://api.telegram.org/bot${token}/sendMessage`);
    telegramMessage = JSON.parse(String(init?.body));
    return Response.json({ ok: true });
  }) as typeof fetch;
  const response = await handleInquiryRequest(request({ ...valid, headache: `Check ${secret}` }), env, fetcher);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, emailAccepted: true, telegramDelivered: true });
  assert.equal(emailMessage.to, 'vaibhav.patil@source-bridge.in');
  assert.equal(emailMessage.from, 'notifications@notify.source-bridge.in');
  assert.equal(emailMessage.replyTo, 'ada@example.com');
  assert.match(emailMessage.text, /Check \[REDACTED\]/);
  assert.ok(!emailMessage.text.includes(secret));
  assert.equal(telegramMessage.chat_id, '987654321');
  assert.match(telegramMessage.text, /Cloud provider: AWS/);
  assert.ok(!telegramMessage.text.includes(secret));
});

test('waitlist and partial delivery state never claim both channels succeeded', async () => {
  const waitlist = { kind: 'waitlist', email: 'ada@example.com', pageUrl: '/', honeypot: '' };
  const missing = await handleInquiryRequest(request(waitlist));
  assert.equal(missing.status, 503);
  assert.deepEqual(await missing.json(), { ok: false, emailAccepted: false, telegramDelivered: false, error: 'Automatic delivery is unavailable.', fallback: 'mailto' });
  const mailOnly = await handleInquiryRequest(request(waitlist), { EMAIL: { async send() { return { messageId: 'mail-2' }; } } });
  assert.equal(mailOnly.status, 207);
  assert.deepEqual(await mailOnly.json(), { ok: false, emailAccepted: true, telegramDelivered: false, error: 'One delivery channel is unavailable.', fallback: 'mailto' });
  const telegramOnly = await handleInquiryRequest(request(waitlist), { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: '987654321' },
    (async () => Response.json({ ok: true })) as typeof fetch);
  assert.equal(telegramOnly.status, 207);
  assert.deepEqual(await telegramOnly.json(), { ok: false, emailAccepted: false, telegramDelivered: true, error: 'One delivery channel is unavailable.', fallback: 'mailto' });
});

test('Telegram credentials tolerate pasted whitespace without exposing invalid values', async () => {
  const waitlist = { kind: 'waitlist', email: 'ada@example.com', pageUrl: '/', honeypot: '' };
  let called = false;
  const response = await handleInquiryRequest(request(waitlist), {
    TELEGRAM_BOT_TOKEN: ` ${token}\n`, TELEGRAM_CHAT_ID: ' 987654321 ',
  }, (async (input: RequestInfo | URL, init?: RequestInit) => {
    called = true;
    assert.equal(String(input), `https://api.telegram.org/bot${token}/sendMessage`);
    assert.equal(JSON.parse(String(init?.body)).chat_id, '987654321');
    return Response.json({ ok: true });
  }) as typeof fetch);
  assert.equal(called, true);
  assert.equal(response.status, 207);
});
