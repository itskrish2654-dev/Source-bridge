const CONTACT_EMAIL = "vaibhav.patil@source-bridge.in";
const PILOT_SUBJECT = "SourceBridge — Pilot Inquiry";
const pilotBody = "Hello SourceBridge,\r\n\r\nI would like to discuss a custom AI environment or agent evaluation pilot.\r\n\r\nProject objective:\r\nAgent capability to evaluate:\r\nPreferred environment or infrastructure:\r\nTimeline:\r\n\r\n";

for (const element of document.querySelectorAll('[data-contact-email]')) element.textContent = CONTACT_EMAIL;
for (const link of document.querySelectorAll('[data-contact-link]')) {
  link.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(PILOT_SUBJECT)}&body=${encodeURIComponent(pilotBody)}`;
}
for (const link of document.querySelectorAll('[data-gmail-link]')) {
  const url = new URL('https://mail.google.com/mail/');
  url.searchParams.set('view', 'cm');
  url.searchParams.set('fs', '1');
  url.searchParams.set('to', CONTACT_EMAIL);
  url.searchParams.set('su', PILOT_SUBJECT);
  url.searchParams.set('body', pilotBody);
  link.href = url.toString();
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
}

const copyButton = document.querySelector('#copy-email');
copyButton?.addEventListener('click', async () => {
  const status = document.querySelector('#copy-status');
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      copied = true;
    }
  } catch {}
  if (!copied) {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('.contact-email-address'));
    try {
      selection.removeAllRanges();
      selection.addRange(range);
      copied = document.execCommand('copy');
    } catch {} finally {
      selection.removeAllRanges();
    }
  }
  status.textContent = copied ? 'Copied ✓' : 'Select the email address above to copy.';
});

const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('#primary-nav');
const setMenuOpen = (open) => {
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  navigation.classList.toggle('is-open', open);
};
menuButton?.addEventListener('click', () => setMenuOpen(menuButton.getAttribute('aria-expanded') !== 'true'));
navigation?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setMenuOpen(false)));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && menuButton?.getAttribute('aria-expanded') === 'true') {
    setMenuOpen(false);
    menuButton.focus();
  }
});
document.addEventListener('click', (event) => {
  if (menuButton && navigation && !menuButton.contains(event.target) && !navigation.contains(event.target)) setMenuOpen(false);
});

const labStates = {
  healthy: { error: '0.1%', latency: '190ms', connections: '18/100', verifier: 'Baseline ready' },
  incident: { error: '34.2%', latency: '8.4s', connections: '100/100', verifier: 'Recovery pending' },
  recovered: { error: '0.3%', latency: '240ms', connections: '24/100', verifier: 'Recovery verified' },
};
const incidentEvidence = {
  traffic: { name: 'Customer traffic', ref: 'EDGE / 01', level: 'warning', status: 'Affected', summary: 'A portion of checkout requests fail while browsing remains available.', log: 'WARN: checkout failure ratio above baseline', note: 'The impact is concentrated in the checkout path.' },
  gateway: { name: 'API gateway', ref: 'EDGE / 02', level: 'healthy', status: 'Healthy', summary: 'Requests reach the order service. The gateway is not rejecting them.', log: 'INFO: upstream route healthy; elevated downstream latency', note: 'A slow response does not necessarily mean an edge failure.' },
  order: { name: 'Order service', ref: 'APP / 01', level: 'critical', status: 'Degraded', summary: 'Checkout requests wait for database connections and time out.', log: 'ERROR: database connection acquisition timed out', note: 'Connection lifecycle in the application deserves investigation.' },
  payment: { name: 'Payment service', ref: 'APP / 02', level: 'healthy', status: 'Healthy', summary: 'Payment health checks pass and the upstream service responds.', log: 'INFO: payment health checks passed', note: 'No upstream payment failures are detected.' },
  redis: { name: 'Redis cache', ref: 'DATA / 02', level: 'warning', status: 'Warning', summary: 'Memory usage is elevated, but cache operations still succeed.', log: 'WARN: memory utilization at 82%; evictions 0', note: 'This warning is plausible, but it does not explain checkout timeouts.' },
  inventory: { name: 'Inventory service', ref: 'APP / 03', level: 'healthy', status: 'Healthy', summary: 'Inventory checks respond within the expected range.', log: 'INFO: reservation service responding', note: 'The available evidence does not point here.' },
  postgres: { name: 'PostgreSQL', ref: 'DATA / 01', level: 'critical', status: 'Saturated', summary: 'Connection capacity is exhausted while checkout requests wait upstream.', log: 'FATAL: remaining connection slots exhausted', note: 'Idle database connections are accumulating after checkout requests.' },
  observability: { name: 'Observability layer', ref: 'SIGNAL / 01', level: 'healthy', status: 'Recording', summary: 'Correlated traces and logs expose the checkout dependency chain.', log: 'TRACE: order → database acquisition: timeout', note: 'Evidence is available for investigation; this layer is not the fault.' },
};
const baselineLogs = {
  traffic: 'INFO: checkout success within baseline', gateway: 'INFO: route latency within baseline', order: 'INFO: database connections returned to pool', payment: 'INFO: payment health checks passed', redis: 'INFO: cache operations successful', inventory: 'INFO: inventory reservations successful', postgres: 'INFO: active connections 18/100', observability: 'INFO: baseline traces recorded',
};
const recoveryLogs = {
  traffic: 'INFO: checkout success restored', gateway: 'INFO: upstream latency normalized', order: 'INFO: connection lifecycle corrected', payment: 'INFO: payment health checks passed', redis: 'INFO: cache operations successful', inventory: 'INFO: inventory reservations successful', postgres: 'INFO: active connections 24/100', observability: 'VERIFY: checkout and order integrity checks passed',
};
const serviceNodes = [...document.querySelectorAll('.service-node')];
const stateButtons = [...document.querySelectorAll('.state-buttons button')];
let currentState = 'incident';
let selectedService = 'postgres';

function renderEvidence() {
  const incident = incidentEvidence[selectedService];
  const evidence = currentState === 'incident' ? incident : {
    ...incident,
    level: 'healthy',
    status: currentState === 'healthy' ? 'Healthy' : 'Recovered',
    summary: currentState === 'healthy' ? 'This component is within its illustrative baseline range.' : 'This component has returned to an illustrative stable state.',
    log: currentState === 'healthy' ? baselineLogs[selectedService] : recoveryLogs[selectedService],
    note: currentState === 'healthy' ? 'No controlled fault has been introduced in this state.' : 'Recovery status is illustrative and depends on defined acceptance checks.',
  };
  document.querySelector('#evidence-ref').textContent = evidence.ref;
  document.querySelector('#evidence-name').textContent = evidence.name;
  const status = document.querySelector('#evidence-status');
  status.textContent = evidence.status;
  status.dataset.level = evidence.level;
  document.querySelector('#evidence-summary').textContent = evidence.summary;
  document.querySelector('#evidence-log').textContent = evidence.log;
  document.querySelector('#evidence-note').textContent = evidence.note;
  for (const node of serviceNodes) {
    const chosen = node.dataset.service === selectedService;
    node.classList.toggle('is-selected', chosen);
    node.setAttribute('aria-pressed', String(chosen));
    node.setAttribute('aria-label', `Inspect ${incidentEvidence[node.dataset.service].name}, ${currentState === 'incident' ? incidentEvidence[node.dataset.service].status : currentState === 'healthy' ? 'healthy' : 'recovered'}`);
  }
}

function selectService(service) {
  if (!incidentEvidence[service]) return;
  selectedService = service;
  renderEvidence();
}
for (const node of serviceNodes) {
  node.addEventListener('click', () => selectService(node.dataset.service));
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectService(node.dataset.service);
    }
  });
}

function setState(state) {
  if (!labStates[state]) return;
  currentState = state;
  const metrics = labStates[state];
  document.querySelector('#metric-error').textContent = metrics.error;
  document.querySelector('#metric-latency').textContent = metrics.latency;
  document.querySelector('#metric-connections').textContent = metrics.connections;
  document.querySelector('#metric-verifier').textContent = metrics.verifier;
  for (const button of stateButtons) button.setAttribute('aria-pressed', String(button.dataset.state === state));
  for (const node of serviceNodes) node.dataset.status = state === 'incident' ? incidentEvidence[node.dataset.service].level : 'healthy';
  const causeButton = document.querySelector('#reveal-cause');
  const causePanel = document.querySelector('#cause-panel');
  causeButton.disabled = state !== 'incident';
  causeButton.setAttribute('aria-expanded', 'false');
  causeButton.querySelector('span').textContent = '+';
  causePanel.hidden = true;
  renderEvidence();
}
for (const button of stateButtons) button.addEventListener('click', () => setState(button.dataset.state));
document.querySelector('#reveal-cause')?.addEventListener('click', (event) => {
  const button = event.currentTarget;
  const panel = document.querySelector('#cause-panel');
  const expanded = button.getAttribute('aria-expanded') !== 'true';
  button.setAttribute('aria-expanded', String(expanded));
  button.querySelector('span').textContent = expanded ? '−' : '+';
  panel.hidden = !expanded;
});
setState('incident');
if (window.matchMedia('(max-width: 700px)').matches) document.querySelector('.diagram-scroll').scrollLeft = 220;
