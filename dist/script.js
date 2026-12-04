const CONTACT_EMAIL = "vaibhav.patil@source-bridge.in";
const REVIEW_SUBJECT = "SourceBridge — AI Infrastructure Review";
const reviewBody = "Hello SourceBridge,\r\n\r\nI would like to discuss an AI infrastructure review.\r\n\r\nApp and hosting stack:\r\nModel provider(s):\r\nMain concern (spend, access, or visibility):\r\nPreferred timeline:\r\n\r\n";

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
  open: { attempted: '48', forwarded: '48 / 48', attribution: 'Shared key', policy: 'None' },
  guarded: { attempted: '12', forwarded: '12 / 12', attribution: 'Workspace 07', policy: 'Within limit' },
  tripped: { attempted: '48', forwarded: '18 / 48', attribution: 'Workspace 07', policy: 'Limit hit' },
};

const components = {
  workspace07: {
    name: 'Workspace 07', ref: 'IDENTITY / 01',
    open: { level: 'warning', status: 'Unscoped', summary: 'The retrying workspace reaches the app through a key shared with other customers.', log: 'REQUEST 48 · workspace=unknown', note: 'The application knows the workspace, but the upstream request path does not carry that identity.' },
    guarded: { level: 'healthy', status: 'Identified', summary: 'Requests from this workspace carry a scoped identity into the gateway.', log: 'REQUEST 12 · workspace=07', note: 'A budget and access policy can now be evaluated for this workspace.' },
    tripped: { level: 'warning', status: 'Limited', summary: 'The workspace keeps retrying after its illustrative budget is reached.', log: 'ATTEMPT 48 · workspace=07', note: 'Later requests are declined in this conceptual flow instead of being forwarded.' },
  },
  workspace12: {
    name: 'Workspace 12', ref: 'IDENTITY / 02',
    open: { level: 'warning', status: 'Unscoped', summary: 'Normal traffic shares the same upstream key as the retrying workspace.', log: 'REQUEST · workspace=unknown', note: 'Without separate identities, attribution and limits are difficult to isolate.' },
    guarded: { level: 'healthy', status: 'Separate', summary: 'This workspace has its own identity and policy scope.', log: 'ALLOW · workspace=12', note: 'A problem in workspace 07 need not consume workspace 12’s allowance.' },
    tripped: { level: 'healthy', status: 'Unaffected', summary: 'The illustrative limit applies to workspace 07, while this workspace remains within its own policy.', log: 'ALLOW · workspace=12', note: 'The isolation shown here is an intended design target to verify in staging.' },
  },
  app: {
    name: 'Client application', ref: 'APP / 01',
    open: { level: 'warning', status: 'Shared path', summary: 'The app forwards retries using one provider credential.', log: 'FORWARD · credential=shared', note: 'Application behavior can look normal while its cost exposure is hard to attribute.' },
    guarded: { level: 'healthy', status: 'Scoped path', summary: 'The app passes a workspace identity to a gateway policy before the provider call.', log: 'FORWARD · workspace=07', note: 'The change is narrow, but failure behavior must still be tested.' },
    tripped: { level: 'warning', status: 'Limit response', summary: 'The app receives a policy response for later requests and must handle it deliberately.', log: 'POLICY_LIMIT · workspace=07', note: 'A useful implementation avoids a blind retry loop after a limit response.' },
  },
  gateway: {
    name: 'AI gateway', ref: 'CONTROL / 01',
    open: { level: 'warning', status: 'Pass-through', summary: 'Requests are forwarded under one shared key without a workspace policy.', log: 'FORWARD 48/48 · scope=shared', note: 'The provider may answer normally while the app has little control over who is generating spend.' },
    guarded: { level: 'healthy', status: 'Policy active', summary: 'A scoped key is checked against configured model access and usage policy before forwarding.', log: 'ALLOW 12/12 · scope=workspace-07', note: 'The policy is only useful when its identity and limit behavior are tested.' },
    tripped: { level: 'critical', status: 'Limit reached', summary: 'The illustrative budget check declines later requests from workspace 07.', log: 'DECLINE 30/48 · scope=workspace-07', note: 'Exact enforcement and final cost depend on the chosen tool, pricing data and concurrent requests.' },
  },
  provider: {
    name: 'Model provider', ref: 'UPSTREAM / 01',
    open: { level: 'healthy', status: 'Responding', summary: 'All 48 synthetic requests reach the upstream provider.', log: 'RECEIVE 48 · shared credential', note: 'The provider is working; the missing boundary is in the request path before it.' },
    guarded: { level: 'healthy', status: 'Responding', summary: 'Requests that pass policy reach the provider.', log: 'RECEIVE 12 · scoped traffic', note: 'Model responses are separate from the gateway’s access and budget checks.' },
    tripped: { level: 'healthy', status: 'Responding', summary: 'Only forwarded requests reach the provider in this illustrative state.', log: 'RECEIVE 18 · later calls declined', note: 'The provider remains healthy; the control point declines additional traffic.' },
  },
  ledger: {
    name: 'Usage ledger', ref: 'SIGNAL / 01',
    open: { level: 'warning', status: 'Unattributed', summary: 'Spend appears under a shared credential rather than a named workspace.', log: 'USAGE · owner=unknown', note: 'A bill alone is not enough to identify which product path generated it.' },
    guarded: { level: 'healthy', status: 'Attributed', summary: 'Allowed requests are associated with workspace 07 in the usage record.', log: 'USAGE · owner=workspace-07', note: 'Cost calculation and provider invoices should be reconciled for the actual stack.' },
    tripped: { level: 'warning', status: 'Event recorded', summary: 'The illustrative ledger records usage and a limit event for workspace 07.', log: 'LIMIT_EVENT · owner=workspace-07', note: 'A useful record links the event to the owner, policy and time.' },
  },
  operator: {
    name: 'Operator view', ref: 'SIGNAL / 02',
    open: { level: 'warning', status: 'Low signal', summary: 'An operator sees overall usage but cannot quickly isolate the retrying workspace.', log: 'ALERT · no scoped owner', note: 'The missing context delays a targeted response.' },
    guarded: { level: 'healthy', status: 'Visible', summary: 'Workspace attribution and policy state are available to inspect.', log: 'POLICY_OK · workspace=07', note: 'Alerts should be tuned to what a real operator can act on.' },
    tripped: { level: 'warning', status: 'Attention', summary: 'The limit event gives the operator a specific workspace and policy to investigate.', log: 'ALERT · limit reached · workspace=07', note: 'This page simulates an event; real alert delivery is defined and tested per project.' },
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
if (window.matchMedia('(max-width: 700px)').matches) document.querySelector('.diagram-scroll').scrollLeft = 210;
