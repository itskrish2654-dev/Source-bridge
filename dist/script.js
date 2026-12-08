const CONTACT_EMAIL = "vaibhav.patil@source-bridge.in";
const REVIEW_SUBJECT = "SourceBridge — AI Security Audit";
const reviewBody = "Hello SourceBridge,\r\n\r\nI would like to discuss an AI security audit or a 15-minute fix walkthrough.\r\n\r\nApp and hosting stack:\r\nModel provider(s):\r\nMain concern (security, compliance evidence, tools, or spend):\r\nPreferred timeline:\r\n\r\n";

for (const element of document.querySelectorAll('[data-contact-email]')) element.textContent = CONTACT_EMAIL;
for (const link of document.querySelectorAll('[data-contact-link]')) {
  link.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(REVIEW_SUBJECT)}&body=${encodeURIComponent(reviewBody)}`;
}
for (const link of document.querySelectorAll('[data-gmail-link]')) {
  const url = new URL('https://mail.google.com/mail/');
  url.searchParams.set('view', 'cm');
  url.searchParams.set('fs', '1');
  url.searchParams.set('to', CONTACT_EMAIL);
  url.searchParams.set('su', REVIEW_SUBJECT);
  url.searchParams.set('body', reviewBody);
  link.href = url.toString();
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
}

document.querySelector('#copy-email')?.addEventListener('click', async () => {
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

const proofTabs = [...document.querySelectorAll('.proof-tabs [role="tab"]')];
let demoChecked = false;
async function loadGatewayDemo() {
  if (demoChecked) return;
  demoChecked = true;
  const stage = document.querySelector('#proof-video-stage');
  try {
    const response = await fetch('/demos/manifest.json');
    if (!response.ok || !(await response.json()).available) return;
    const video = document.createElement('video');
    video.controls = true;
    video.preload = 'none';
    video.playsInline = true;
    video.poster = '/assets/gateway-budget-cap-poster.svg';
    video.src = '/demos/gateway-budget-cap.mp4';
    video.setAttribute('aria-label', 'LiteLLM gateway budget cap walkthrough');
    stage.replaceChildren(video);
  } catch {
    // Keep the written fallback when the optional demo is unavailable.
  }
}
function selectProofTab(tab) {
  for (const button of proofTabs) {
    const selected = button === tab;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    document.querySelector(`#${button.getAttribute('aria-controls')}`).hidden = !selected;
  }
  if (tab.id === 'proof-tab-video') void loadGatewayDemo();
}
for (const [index, tab] of proofTabs.entries()) {
  tab.addEventListener('click', () => selectProofTab(tab));
  tab.addEventListener('keydown', (event) => {
    const next = event.key === 'ArrowRight' ? (index + 1) % proofTabs.length :
      event.key === 'ArrowLeft' ? (index + proofTabs.length - 1) % proofTabs.length :
      event.key === 'Home' ? 0 : event.key === 'End' ? proofTabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    selectProofTab(proofTabs[next]);
    proofTabs[next].focus();
  });
}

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
  open: { attempted: 'Shared', forwarded: 'Raw', attribution: 'Broad', policy: 'None' },
  threat: { attempted: 'Exposed', forwarded: 'At risk', attribution: 'Misused', policy: 'Draining' },
  hardened: { attempted: 'Scoped', forwarded: 'Reviewed', attribution: 'Approved', policy: 'Capped' },
};

const components = {
  workspace07: {
    name: 'User input', ref: 'INPUT / 01',
    open: { level: 'warning', status: 'Untrusted', summary: 'Customer text reaches the AI app without a clearly defined instruction boundary.', log: 'INPUT · trust=unclassified', note: 'The app needs a separate path for user content and system instructions.' },
    threat: { level: 'critical', status: 'Prompt injection', summary: 'An attacker places instructions in lower-trust input and tries to redirect the agent.', log: 'ATTEMPT · override system intent', note: 'This is an illustrative attack path, not a live exploit.' },
    hardened: { level: 'healthy', status: 'Separated', summary: 'The app keeps user text in its own role and tests adversarial cases before release.', log: 'CHECK · untrusted input boundary', note: 'No prompt boundary is perfect; monitor and test the actual workflow.' },
  },
  workspace12: {
    name: 'MCP tool', ref: 'TOOL / 02',
    open: { level: 'warning', status: 'Overpowered', summary: 'A tool can run shell or write operations beyond what the task requires.', log: 'TOOL · shell/write enabled', note: 'Capabilities should be explicit, narrow and reviewable.' },
    threat: { level: 'critical', status: 'Tool misuse', summary: 'A redirected agent attempts to use a legitimate tool for an unintended action.', log: 'ATTEMPT · tool action outside scope', note: 'Tool misuse can amplify a prompt-injection attempt.' },
    hardened: { level: 'healthy', status: 'Least privilege', summary: 'Tools are allowlisted by action and resource; consequential operations require approval.', log: 'DENY · action outside allowlist', note: 'Enforce permission at the tool boundary, not only in a prompt.' },
  },
  app: {
    name: 'AI application', ref: 'APP / 01',
    open: { level: 'warning', status: 'Direct path', summary: 'The application sends prompts and tool calls with limited separation or ownership.', log: 'REQUEST · key=shared', note: 'A working feature can still lack operating controls.' },
    threat: { level: 'critical', status: 'Trust crossed', summary: 'Prompt injection, unmasked data and tool invocation converge in one request path.', log: 'ALERT · prompt/data/tool boundary', note: 'Trace the full path before deciding where to intervene.' },
    hardened: { level: 'healthy', status: 'Bounded path', summary: 'The app sends scoped identity, separates roles and handles policy denials deliberately.', log: 'REQUEST · tenant=scoped', note: 'Application behavior should be verified in staging.' },
  },
  gateway: {
    name: 'AI gateway', ref: 'CONTROL / 01',
    open: { level: 'warning', status: 'No policy', summary: 'Requests reach the model through a shared provider key without tenant policy.', log: 'FORWARD · tenant=unknown', note: 'A working model response does not establish a safe request boundary.' },
    threat: { level: 'critical', status: 'Spend unbounded', summary: 'Repeated or abusive calls can accumulate cost without a tenant-level limit.', log: 'BURST · owner=unknown', note: 'Provider billing may continue even while application traffic looks healthy.' },
    hardened: { level: 'healthy', status: 'Policy active', summary: 'A self-hosted gateway checks virtual key scope, model access, rate and budget policy before forwarding.', log: 'POLICY · tenant scoped', note: 'Spend caps and fallback behavior must be tested; no tool guarantees an exact final bill.' },
  },
  provider: {
    name: 'Model provider', ref: 'UPSTREAM / 01',
    open: { level: 'healthy', status: 'Responding', summary: 'The provider answers requests, including calls the app has not attributed to a tenant.', log: 'MODEL · request accepted', note: 'Upstream health says little about request authorization.' },
    threat: { level: 'warning', status: 'Drained', summary: 'The model processes the illustrative burst and cost rises.', log: 'USAGE · burst continued', note: 'This state is synthetic and carries no savings estimate.' },
    hardened: { level: 'healthy', status: 'Scoped calls', summary: 'Only requests that pass policy reach the selected model route.', log: 'MODEL · allowed route', note: 'Provider behavior and invoices still need reconciliation.' },
  },
  ledger: {
    name: 'PII boundary', ref: 'DATA / 01',
    open: { level: 'warning', status: 'Unmasked', summary: 'Personal data may be included in prompts before the model call.', log: 'DATA · pre-call review absent', note: 'Identify fields and lawful handling requirements for the actual app.' },
    threat: { level: 'critical', status: 'Data leak path', summary: 'A prompt or tool response can carry sensitive information across an unintended boundary.', log: 'RISK · sensitive field in context', note: 'A regex scan alone cannot determine whether data was disclosed.' },
    hardened: { level: 'healthy', status: 'Reviewed', summary: 'A configured pre-call filter minimizes or redacts selected fields, with test cases for misses.', log: 'FILTER · pre-call decision', note: 'Presidio and similar tools require tuning; human review remains important.' },
  },
  operator: {
    name: 'Audit evidence', ref: 'SIGNAL / 01',
    open: { level: 'warning', status: 'Thin record', summary: 'The team has little evidence of who called what, when, and under which policy.', log: 'EVENT · owner unknown', note: 'Store only necessary audit fields and restrict access.' },
    threat: { level: 'warning', status: 'Hard to explain', summary: 'A buyer asks for a data path and recent events, but the system cannot reconstruct the sequence.', log: 'REVIEW · evidence incomplete', note: 'The gap is operational as well as commercial.' },
    hardened: { level: 'healthy', status: 'Traceable', summary: 'Scoped events, release-test results and architecture notes support a security review.', log: 'EVENT · policy + owner + time', note: 'Evidence supports review; it is not proof of SOC 2, HIPAA or EU AI Act compliance.' },
  },
};

const serviceNodes = [...document.querySelectorAll('.service-node')];
const stateButtons = [...document.querySelectorAll('.state-buttons button')];
let currentState = 'open';
let selectedService = 'gateway';

function renderEvidence() {
  const component = components[selectedService];
  const evidence = component[currentState];
  document.querySelector('#evidence-ref').textContent = component.ref;
  document.querySelector('#evidence-name').textContent = component.name;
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
    node.setAttribute('aria-label', `Inspect ${components[node.dataset.service].name}, ${components[node.dataset.service][currentState].status}`);
  }
}

for (const node of serviceNodes) {
  const select = () => {
    selectedService = node.dataset.service;
    renderEvidence();
  };
  node.addEventListener('click', select);
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select();
    }
  });
}

function setState(state) {
  if (!labStates[state]) return;
  currentState = state;
  const metrics = labStates[state];
  document.querySelector('#metric-attempted').textContent = metrics.attempted;
  document.querySelector('#metric-forwarded').textContent = metrics.forwarded;
  document.querySelector('#metric-attribution').textContent = metrics.attribution;
  document.querySelector('#metric-policy').textContent = metrics.policy;
  for (const button of stateButtons) button.setAttribute('aria-pressed', String(button.dataset.state === state));
  for (const node of serviceNodes) node.dataset.status = components[node.dataset.service][state].level;
  const causeButton = document.querySelector('#reveal-cause');
  causeButton.setAttribute('aria-expanded', 'false');
  causeButton.querySelector('span').textContent = '+';
  document.querySelector('#cause-panel').hidden = true;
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
setState('open');
