const BUSINESS_EMAIL = 'vaibhav.patil@source-bridge.in';
const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`SourceBridge UI missing ${selector}`);
  return element;
};

const menuButton = $<HTMLButtonElement>('.menu-toggle');
const navigation = $<HTMLElement>('#primary-nav');
function closeMenu(): void {
  menuButton.setAttribute('aria-expanded', 'false');
  menuButton.setAttribute('aria-label', 'Open navigation');
  navigation.classList.remove('is-open');
}
menuButton.addEventListener('click', () => {
  const open = menuButton.getAttribute('aria-expanded') !== 'true';
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  navigation.classList.toggle('is-open', open);
});
navigation.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });

type Cloud = 'AWS' | 'GCP' | 'Azure' | 'Multi-cloud';
type Stage = 'bootstrap' | 'seed' | 'agency';
const stageRates: Record<Stage, [number, number]> = {
  bootstrap: [0.28, 0.35], seed: [0.25, 0.32], agency: [0.25, 0.30],
};
const leakSources: Record<Cloud, [string, string, string]> = {
  AWS: ['NAT Gateway data processing and avoidable cross-zone transfer', 'Over-provisioned EC2 and RDS capacity', 'Unattached EBS volumes and old snapshots'],
  GCP: ['Idle Cloud SQL instances and GKE nodes', 'Cross-region network egress', 'Unattached persistent disks and stale snapshots'],
  Azure: ['Unattached managed disks and snapshots', 'Oversized App Service plans and VMs', 'Idle staging and development environments'],
  'Multi-cloud': ['Idle capacity spread across accounts and providers', 'Cross-region or inter-cloud data transfer', 'Unowned storage, snapshots and staging environments'],
};
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const spendSlider = $<HTMLInputElement>('#monthly-spend');
const stageSelect = $<HTMLSelectElement>('#company-stage');
function updateCalculator(): void {
  const spend = Number(spendSlider.value);
  const stage = stageSelect.value as Stage;
  const cloud = ($<HTMLInputElement>('input[name="cloud"]:checked').value) as Cloud;
  const [low, high] = stageRates[stage];
  $('#spend-display').textContent = `${currency.format(spend)} / mo`;
  $('#monthly-waste').textContent = `${currency.format(Math.round(spend * low))}–${currency.format(Math.round(spend * high))}`;
  $('#annual-savings').textContent = `${currency.format(Math.round(spend * low * 12))}–${currency.format(Math.round(spend * high * 12))}`;
  $('#waste-rate').textContent = `${Math.round(low * 100)}–${Math.round(high * 100)}% planning range`;
  const list = $<HTMLOListElement>('#likely-leaks');
  list.replaceChildren(...leakSources[cloud].map((source) => {
    const item = document.createElement('li');
    item.textContent = source;
    return item;
  }));
}
spendSlider.addEventListener('input', updateCalculator);
stageSelect.addEventListener('change', updateCalculator);
document.querySelectorAll<HTMLInputElement>('input[name="cloud"]').forEach((input) => input.addEventListener('change', updateCalculator));
updateCalculator();
$('#calculator-cta').addEventListener('click', () => {
  $<HTMLSelectElement>('#audit-form [name="provider"]').value = $<HTMLInputElement>('input[name="cloud"]:checked').value;
  $<HTMLInputElement>('#audit-form [name="spend"]').value = spendSlider.value;
});

interface InquiryResponse {
  ok?: boolean;
  emailAccepted?: boolean;
  telegramDelivered?: boolean;
  error?: string;
}
type Inquiry = { kind: 'audit'; name: string; email: string; provider: Cloud; spend: number | null; headache: string; honeypot: string; pageUrl: string }
  | { kind: 'waitlist'; email: string; honeypot: string; pageUrl: string };

function emailDraft(inquiry: Inquiry): string {
  const subject = inquiry.kind === 'audit' ? 'SourceBridge | Read-only cloud audit request' : 'SourceBridge | Cloud Guard early access';
  const lines = inquiry.kind === 'audit'
    ? [`Name: ${inquiry.name}`, `Work email: ${inquiry.email}`, `Cloud: ${inquiry.provider}`, `Approximate monthly spend: ${inquiry.spend === null ? 'Not provided' : currency.format(inquiry.spend)}`, `Cloud headache: ${inquiry.headache || 'Not provided'}`]
    : [`Work email: ${inquiry.email}`, 'Please add me to the Cloud Guard early access list.'];
  return `mailto:${BUSINESS_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\r\n'))}`;
}

async function sendInquiry(form: HTMLFormElement, inquiry: Inquiry, status: HTMLElement, fallback: HTMLElement, draftLink: HTMLAnchorElement): Promise<void> {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!button) return;
  const originalText = button.innerHTML;
  draftLink.href = emailDraft(inquiry);
  fallback.hidden = true;
  button.disabled = true;
  button.textContent = 'Sending…';
  status.textContent = 'Sending your request…';
  try {
    const response = await fetch('/api/inquiry', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(inquiry), signal: AbortSignal.timeout(9_000),
    });
    const result = await response.json() as InquiryResponse;
    if (result.ok && result.emailAccepted && result.telegramDelivered) {
      form.hidden = true;
      status.textContent = inquiry.kind === 'audit'
        ? `Received. We will reply to ${inquiry.email} with the access scope and a 15-minute triage option.`
        : `Received. We will email ${inquiry.email} when Cloud Guard early access opens.`;
    } else if (result.emailAccepted || result.telegramDelivered) {
      form.hidden = true;
      status.textContent = result.emailAccepted
        ? 'Your request was accepted for email delivery. The Telegram alert could not be confirmed.'
        : 'Your request reached our Telegram chat. Automatic email delivery could not be confirmed.';
      fallback.hidden = result.emailAccepted === true;
    } else {
      status.textContent = result.error ?? 'Automatic delivery is unavailable. Use the email draft below.';
      fallback.hidden = false;
    }
  } catch {
    status.textContent = 'Automatic delivery could not be confirmed. Use the email draft below.';
    fallback.hidden = false;
  } finally {
    button.disabled = false;
    button.innerHTML = originalText;
  }
}

const auditForm = $<HTMLFormElement>('#audit-form');
auditForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!auditForm.reportValidity()) return;
  const fields = new FormData(auditForm);
  const spendValue = String(fields.get('spend') ?? '').trim();
  const inquiry: Inquiry = {
    kind: 'audit', name: String(fields.get('name') ?? '').trim(), email: String(fields.get('email') ?? '').trim(),
    provider: String(fields.get('provider') ?? '') as Cloud, spend: spendValue ? Number(spendValue) : null,
    headache: String(fields.get('headache') ?? '').trim(), honeypot: String(fields.get('company_website') ?? ''), pageUrl: location.pathname,
  };
  void sendInquiry(auditForm, inquiry, $('#audit-status'), $('#audit-fallback'), $<HTMLAnchorElement>('#audit-mailto'));
});

const waitlistForm = $<HTMLFormElement>('#waitlist-form');
waitlistForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!waitlistForm.reportValidity()) return;
  const fields = new FormData(waitlistForm);
  const inquiry: Inquiry = {
    kind: 'waitlist', email: String(fields.get('email') ?? '').trim(),
    honeypot: String(fields.get('company_website') ?? ''), pageUrl: location.pathname,
  };
  void sendInquiry(waitlistForm, inquiry, $('#waitlist-status'), $('#waitlist-fallback'), $<HTMLAnchorElement>('#waitlist-mailto'));
});

$('#copy-email').addEventListener('click', async () => {
  let copied = false;
  try { await navigator.clipboard.writeText(BUSINESS_EMAIL); copied = true; } catch { /* selection fallback */ }
  if (!copied) {
    const field = document.createElement('textarea');
    field.value = BUSINESS_EMAIL;
    field.style.position = 'fixed'; field.style.opacity = '0';
    document.body.append(field); field.select();
    try { copied = document.execCommand('copy'); } catch { /* unsupported */ }
    field.remove();
  }
  $('#copy-status').textContent = copied ? 'Copied ✓' : 'Select the email to copy.';
});
