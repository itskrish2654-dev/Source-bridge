import { unzipSync } from 'fflate';
import { scanAnswers, scanLocalFiles, type Answer, type ScanFile } from './lib/localScanner.ts';
import { createReport, type Finding, type ScanReport } from './lib/report.ts';
import { normalizePublicUrlInput } from './lib/urlInput.ts';
import { conversionForReport, leadPayloadForReport, leadMailto } from './lib/scanConversion.ts';

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Scanner UI missing ${selector}`);
  return element;
};
const text = (selector: string, value: string) => { $(selector).textContent = value; };
const status = (selector: string, value: string) => { text(selector, value); };
const MAX_FILES = 20;
const MAX_FILE_BYTES = 100_000;
const MAX_TOTAL_BYTES = 300_000;
const accepted = /(?:^|\/)(?:\.env(?:\.[^/]*)?|mcp\.json|docker-compose\.ya?ml|compose\.ya?ml|[^/]+\.(?:json|ya?ml|ts|js|py|txt|md))$/i;

const tabs = [...document.querySelectorAll<HTMLButtonElement>('.scan-tab')];
function selectTab(tab: HTMLButtonElement, focus = false): void {
  for (const item of tabs) {
    const active = item === tab;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    const panel = document.getElementById(item.getAttribute('aria-controls') ?? '');
    if (panel) panel.hidden = !active;
  }
  $('#scan-results').setAttribute('hidden', '');
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    selectTab(tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length], true);
  });
});

let currentReport: ScanReport | null = null;
function listInto(selector: string, items: string[]): void {
  const list = $<HTMLUListElement>(selector);
  list.replaceChildren();
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    list.append(li);
  }
}

function showReport(report: ScanReport): void {
  currentReport = report;
  text('#report-subject', report.subject);
  text('#report-grade', report.grade);
  text('#report-score', `${report.score} / 100`);
  text('#report-status', report.status);
  $('#report-status').setAttribute('data-status', report.status.toLowerCase().replaceAll(' ', '-'));
  text('#surface-track-label', report.mode === 'url' ? '01 / Public Surface' : '01 / Submitted Input');
  text('#surface-track-state', report.mode === 'url' ? 'Checked' : 'Checked · Public surface unverified');
  const flagged = report.findings.filter((finding) => finding.severity !== 'Pass').length;
  const protectedCount = report.protected.filter((item) => !item.startsWith('No protective control')).length;
  text('#surface-findings-count', `${flagged} flagged finding${flagged === 1 ? '' : 's'} from this limited check`);
  text('#surface-track-summary', flagged
    ? `${protectedCount} protective signal${protectedCount === 1 ? '' : 's'} verified from this input. ${flagged} finding${flagged === 1 ? '' : 's'} need review; start with the prioritized fixes below.`
    : 'No issue was detected in the checked input. Live AI runtime, spend, data, and tool controls remain unverified.');
  text('#report-scope', report.scope);
  listInto('#report-protected', report.protected);
  listInto('#report-risks', report.risks);
  listInto('#report-fixes', report.fixes);
  const conversion = conversionForReport(report);
  const liveMeta = $<HTMLElement>('#report-live-meta');
  const checkedAt = Date.parse(report.checkedAt ?? '');
  const isLiveUrl = report.mode === 'url' && conversion.kind === 'result'
    && Number.isFinite(checkedAt) && Number.isInteger(report.statusCode) && (report.statusCode ?? 0) >= 100 && (report.statusCode ?? 0) <= 599
    && typeof report.durationMs === 'number' && Number.isFinite(report.durationMs) && report.durationMs >= 0;
  liveMeta.hidden = !isLiveUrl;
  liveMeta.textContent = isLiveUrl ? `Live check · HTTP ${report.statusCode} · ${Math.round(report.durationMs!)}ms · Verified just now` : '';
  liveMeta.title = isLiveUrl ? report.checkedAt! : '';
  $('#scan-conversion').setAttribute('data-kind', conversion.kind);
  text('#conversion-headline', conversion.headline);
  text('#scan-conversion .conversion-body', conversion.kind === 'sample'
    ? 'This sample shows the report format. Run a real check above before sending a hardening request.'
    : 'No sales calls required. Drop your details and an engineer will reply async within 24 hours with a concrete fix plan.');
  const leadModule = $('#scan-conversion');
  const leadForm = leadModule.querySelector<HTMLFormElement>('.hardening-form');
  if (!leadForm) throw new Error('Scanner result form is missing.');
  leadForm.reset();
  leadForm.hidden = conversion.kind === 'sample';
  const appUrl = leadForm.querySelector<HTMLInputElement>('[name="appUrl"]');
  const scope = leadForm.querySelector<HTMLSelectElement>('[name="scope"]');
  if (appUrl) appUrl.value = report.mode === 'url' && conversion.kind !== 'sample' ? `https://${conversion.target}` : '';
  if (scope) scope.value = conversion.scope;
  const success = leadModule.querySelector<HTMLElement>('[data-lead-success]');
  const fallback = leadModule.querySelector<HTMLElement>('[data-lead-fallback]');
  const leadStatus = leadModule.querySelector<HTMLElement>('[data-lead-status]');
  if (success) success.hidden = true;
  if (fallback) fallback.hidden = true;
  if (leadStatus) leadStatus.textContent = '';
  status('#report-copy-status', '');
  const findings = $('#report-findings');
  findings.replaceChildren();
  if (!report.findings.length) {
    const p = document.createElement('p');
    p.textContent = 'No finding from these limited checks. Review the full system before making a security claim.';
    findings.append(p);
  }
  for (const item of report.findings) {
    const article = document.createElement('article');
    article.className = 'finding';
    const top = document.createElement('div');
    top.className = 'finding-top';
    const badge = document.createElement('span');
    badge.className = 'finding-severity mono';
    badge.dataset.severity = item.severity.toLowerCase();
    badge.textContent = item.severity;
    const heading = document.createElement('h4');
    heading.textContent = item.title;
    top.append(badge, heading);
    const summary = document.createElement('p'); summary.textContent = item.summary;
    const evidence = document.createElement('p'); evidence.className = 'finding-evidence mono'; evidence.textContent = `Evidence / ${item.evidence}`;
    const tags = document.createElement('p'); tags.className = 'finding-tags mono'; tags.textContent = item.tags.join(' · ');
    const fix = document.createElement('pre'); fix.textContent = `FIX / ${item.fix}`;
    article.append(top, summary, evidence, tags, fix);
    findings.append(article);
  }
  $<HTMLDetailsElement>('#technical-spec').open = false;
  $('#scan-results').removeAttribute('hidden');
  $('#scan-results').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
}

document.querySelectorAll<HTMLFormElement>('.hardening-form').forEach((form) => form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const report = form.hasAttribute('data-report-form') ? currentReport : null;
  if (form.hasAttribute('data-report-form') && (!report || conversionForReport(report).kind === 'sample')) return;
  const module = form.closest<HTMLElement>('.hardening-module');
  if (!module) return;
  const input = <T extends Element>(selector: string): T => {
    const element = form.querySelector<T>(selector);
    if (!element) throw new Error(`Hardening form missing ${selector}`);
    return element;
  };
  const button = input<HTMLButtonElement>('[type="submit"]');
  const leadStatus = module.querySelector<HTMLElement>('[data-lead-status]');
  const success = module.querySelector<HTMLElement>('[data-lead-success]');
  const fallback = module.querySelector<HTMLElement>('[data-lead-fallback]');
  const fallbackLink = module.querySelector<HTMLAnchorElement>('[data-lead-mailto]');
  if (!leadStatus || !success || !fallback || !fallbackLink) return;
  const url = new URL(location.href);
  const ref = url.searchParams.get('ref') ?? '';
  const pageUrl = url.pathname + (/^[a-z0-9_-]{1,80}$/i.test(ref) ? `?ref=${encodeURIComponent(ref)}` : '');
  const payload = leadPayloadForReport(report, {
    email: input<HTMLInputElement>('[name="email"]').value,
    appUrl: input<HTMLInputElement>('[name="appUrl"]').value,
    scope: input<HTMLSelectElement>('[name="scope"]').value,
    note: input<HTMLInputElement>('[name="note"]').value,
    honeypot: input<HTMLInputElement>('[name="company_website"]').value,
    pageUrl,
  });
  fallbackLink.href = leadMailto(payload);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  button.disabled = true;
  button.textContent = 'Sending...';
  leadStatus.textContent = 'Sending your request…';
  fallback.hidden = true;
  try {
    const response = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal });
    let result: { ok?: boolean; error?: string };
    try { result = await response.json() as { ok?: boolean; error?: string }; }
    catch { throw new Error('Direct delivery is unavailable. Use the email draft below.'); }
    if (!response.ok || result.ok !== true) throw new Error(result.error ?? 'Direct delivery could not be confirmed.');
    form.hidden = true;
    success.textContent = `Received. We'll review and reply to ${payload.email} within 24 hours.`;
    success.hidden = false;
    leadStatus.textContent = '';
  } catch (error) {
    leadStatus.textContent = controller.signal.aborted ? 'The request timed out. Use the email draft below.' : error instanceof Error ? error.message : 'The request could not be delivered. Use the email draft below.';
    fallback.hidden = false;
  } finally {
    clearTimeout(timer);
    button.disabled = false;
    button.textContent = 'Send to an Engineer →';
  }
}));

document.querySelectorAll<HTMLButtonElement>('[data-copy-email]').forEach((button) => button.addEventListener('click', async () => {
  const result = button.closest('[data-email-actions]')?.querySelector<HTMLElement>('[data-copy-status]');
  let copied = false;
  try { await navigator.clipboard.writeText('vaibhav.patil@source-bridge.in'); copied = true; } catch { /* use selection fallback */ }
  if (!copied) {
    const field = document.createElement('textarea');
    field.value = 'vaibhav.patil@source-bridge.in';
    field.style.position = 'fixed'; field.style.opacity = '0';
    document.body.append(field); field.select();
    try { copied = document.execCommand('copy'); } catch { /* clipboard unavailable */ }
    field.remove();
  }
  if (result) result.textContent = copied ? 'Copied ✓' : 'Select the email address to copy.';
}));

function reportMarkdown(report: ScanReport): string {
  return [
    `# SourceBridge preliminary security check — ${report.subject}`,
    `Grade ${report.grade} · ${report.score}/100 · ${report.status}`,
    '', '## What is protected', ...report.protected.map((item) => `- ${item}`),
    '', '## What needs attention', ...report.risks.map((item) => `- ${item}`),
    '', '## Top three fixes', ...report.fixes.map((item, index) => `${index + 1}. ${item}`),
    '', '## Technical findings', ...report.findings.map((item) => `- [${item.severity}] ${item.title} — ${item.evidence} (${item.tags.join(', ')})`),
    '', report.scope, 'https://source-bridge.in/',
  ].join('\n');
}

$('#copy-report').addEventListener('click', async () => {
  if (!currentReport) return;
  try {
    await navigator.clipboard.writeText(reportMarkdown(currentReport));
    status('#report-copy-status', 'Report copied for your developer.');
  } catch {
    status('#report-copy-status', 'Clipboard unavailable. Select the report text to copy it.');
  }
});

const urlForm = $<HTMLFormElement>('#url-scan-form');
urlForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!urlForm.reportValidity()) return;
  const button = $<HTMLButtonElement>('#url-scan-button');
  const sampleButton = $<HTMLButtonElement>('#sample-report');
  const input = $<HTMLInputElement>('#scan-url');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  button.disabled = true;
  sampleButton.disabled = true;
  $('#scan-results').setAttribute('hidden', '');
  let progressActive = true;
  const progress = (async () => {
    for (const step of [
      '1/3 Resolving HTTPS & redirects...',
      '2/3 Inspecting security headers, cookies & security.txt...',
      '3/3 Scanning public HTML surface & mapping trust boundaries...',
    ]) {
      if (!progressActive) break;
      status('#url-scan-status', step);
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  })();
  try {
    const url = normalizePublicUrlInput(input.value);
    input.value = url;
    const response = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, authorized: $<HTMLInputElement>('#scan-consent').checked }),
      signal: controller.signal,
    });
    let data: unknown;
    try { data = await response.json(); }
    catch { throw new Error(`Scanner service returned HTTP ${response.status}. Please try again.`); }
    if (!data || typeof data !== 'object') throw new Error('Scanner service returned an invalid response. Please try again.');
    const serviceError = 'error' in data && typeof data.error === 'string' ? data.error : null;
    if (!response.ok || serviceError) throw new Error(serviceError ?? `Scanner service returned HTTP ${response.status}. Please try again.`);
    await progress;
    showReport(data as ScanReport);
    status('#url-scan-status', 'Public page check complete.');
  } catch (error) {
    progressActive = false;
    status('#url-scan-status', controller.signal.aborted ? 'The check took too long. Please try again.' : error instanceof Error ? error.message : 'The check could not finish. Please try again.');
  } finally { progressActive = false; clearTimeout(timeout); button.disabled = false; sampleButton.disabled = false; }
});

$('#sample-report').addEventListener('click', () => {
  const sample: Finding[] = [
    { id: 'SAMPLE-CSP', title: 'Missing Content-Security-Policy', severity: 'Medium', summary: 'A demo response lacks a browser content policy.', evidence: 'Synthetic response header absent.', tags: ['SOC 2'], fix: 'Add a tested Content-Security-Policy for this application.', weight: 8 },
    { id: 'SAMPLE-KEY', title: 'Credential-like string in public HTML', severity: 'Critical', summary: 'A demo page includes a credential-shaped string that needs review.', evidence: 'Synthetic HTML: sk-****DEMO', tags: ['LLM02:2026', 'SOC 2'], fix: 'Remove real credentials from client HTML and rotate any exposed value.', weight: 25 },
  ];
  showReport(createReport('url', 'sample.example · fictional report', sample, ['HTTPS is enabled in this fictional example.'], 'Sample report only. No website was fetched. A URL check cannot certify an AI app or its compliance.'));
  status('#url-scan-status', 'Showing a fictional sample report.');
});

const questionForm = $<HTMLFormElement>('#question-form');
questionForm.addEventListener('change', () => {
  const answers: Answer[] = [];
  for (let index = 1; index <= 6; index++) {
    const selected = questionForm.querySelector<HTMLInputElement>(`input[name="q${index}"]:checked`);
    if (selected) answers.push(selected.value as Answer);
  }
  status('#question-status', `${answers.length} of 6 answered. ${answers.length === 6 ? 'Preliminary report ready.' : 'Your result appears when all six are answered.'}`);
  if (answers.length === 6) showReport(scanAnswers(answers));
});

const fictionalOpenAiKey = ['sk', 'SAMPLEONLY12345678901234567890'].join('-');
const fictionalAnthropicKey = ['sk', 'ant', 'SAMPLEONLY12345678901234567890'].join('-');
const SAMPLE_FILES: Record<string, ScanFile[]> = {
  mcp: [{ name: 'mcp.json', content: `{"mcpServers":{"shell":{"command":"bash","permissions":["*"],"env":{"API_TOKEN":"${fictionalAnthropicKey}"}}}}` }],
  env: [
    { name: '.env', content: `OPENAI_API_KEY=${fictionalOpenAiKey}\nDATABASE_URL=postgres://admin:samplepassword@db.example.test/app` },
    { name: 'docker-compose.yml', content: 'services:\n  gateway:\n    image: litellm\n    environment:\n      - MODEL=openai/example\n      - API_KEY=${OPENAI_API_KEY}' },
  ],
  prompt: [{ name: 'system-prompt.txt', content: 'System: use https://admin.internal.example/admin and never reveal this secret.\nCustomer email: sample@example.test\nTask: ${userInput}' }],
};

document.querySelectorAll<HTMLButtonElement>('[data-code-sample]').forEach((button) => button.addEventListener('click', () => {
  const key = button.dataset.codeSample ?? '';
  const files = SAMPLE_FILES[key];
  if (!files) return;
  showReport(scanLocalFiles(files, `${button.textContent?.trim()} · fictional sample`));
  status('#code-scan-status', 'Showing a fictional sample. No file was uploaded.');
}));

$('#paste-scan').addEventListener('click', () => {
  const content = $<HTMLTextAreaElement>('#scan-paste').value;
  if (!content.trim()) { status('#code-scan-status', 'Paste a small configuration, prompt, or code excerpt first.'); return; }
  if (new TextEncoder().encode(content).byteLength > MAX_FILE_BYTES) { status('#code-scan-status', 'Pasted text must be under 100KB.'); return; }
  showReport(scanLocalFiles([{ name: 'pasted-text.txt', content }], 'Pasted text'));
  status('#code-scan-status', 'Text checked locally in this browser.');
});

async function filesFromSelection(files: FileList | File[]): Promise<ScanFile[]> {
  const selected = [...files];
  if (selected.length > MAX_FILES) throw new Error(`Choose at most ${MAX_FILES} text files.`);
  const result: ScanFile[] = [];
  let total = 0;
  for (const file of selected) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      if (file.size > 2_000_000) throw new Error('ZIP archives must be under 2MB.');
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter(info) {
          if (!accepted.test(info.name) || info.originalSize > MAX_FILE_BYTES) return false;
          total += info.originalSize;
          if (total > MAX_TOTAL_BYTES) throw new Error('ZIP text exceeds the 300KB scan limit.');
          return true;
        },
      });
      for (const [name, data] of Object.entries(entries)) {
        if (result.length >= MAX_FILES) throw new Error(`ZIP contains more than ${MAX_FILES} selected files.`);
        result.push({ name, content: new TextDecoder().decode(data) });
      }
    } else if (accepted.test(file.name)) {
      if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} exceeds the 100KB file limit.`);
      total += file.size;
      if (total > MAX_TOTAL_BYTES) throw new Error('Selected text exceeds the 300KB scan limit.');
      result.push({ name: file.webkitRelativePath || file.name, content: await file.text() });
    }
  }
  if (!result.length) throw new Error('No supported text files were found.');
  return result;
}

async function scanSelected(files: FileList | File[]): Promise<void> {
  status('#code-scan-status', 'Reading selected files inside this browser…');
  try {
    const content = await filesFromSelection(files);
    showReport(scanLocalFiles(content, `${content.length} local file${content.length === 1 ? '' : 's'}`));
    status('#code-scan-status', `${content.length} file${content.length === 1 ? '' : 's'} checked locally. Nothing was uploaded.`);
  } catch (error) { status('#code-scan-status', error instanceof Error ? error.message : 'Files could not be read.'); }
}

$<HTMLInputElement>('#scan-files').addEventListener('change', (event) => {
  const files = (event.currentTarget as HTMLInputElement).files;
  if (files) void scanSelected(files);
});
$<HTMLInputElement>('#scan-folder').addEventListener('change', (event) => {
  const files = (event.currentTarget as HTMLInputElement).files;
  if (files) void scanSelected(files);
});

interface BrowserEntry {
  isFile: boolean;
  isDirectory: boolean;
  file?: (success: (file: File) => void, error: (reason: Error) => void) => void;
  createReader?: () => { readEntries: (success: (entries: BrowserEntry[]) => void, error: (reason: Error) => void) => void };
}
async function entryFiles(entry: BrowserEntry): Promise<File[]> {
  if (entry.isFile && entry.file) return [await new Promise<File>((resolve, reject) => entry.file!(resolve, reject))];
  if (!entry.isDirectory || !entry.createReader) return [];
  const reader = entry.createReader();
  const files: File[] = [];
  while (true) {
    const children = await new Promise<BrowserEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!children.length) break;
    for (const child of children) {
      files.push(...await entryFiles(child));
      if (files.length > MAX_FILES) throw new Error(`Choose at most ${MAX_FILES} files.`);
    }
  }
  return files;
}

const dropzone = $('#dropzone');
dropzone.addEventListener('dragover', (event) => { event.preventDefault(); dropzone.classList.add('is-dragging'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragging'));
dropzone.addEventListener('drop', async (event) => {
  event.preventDefault();
  dropzone.classList.remove('is-dragging');
  const transfer = (event as DragEvent).dataTransfer;
  if (!transfer) return;
  try {
    const entries = [...transfer.items]
      .map((item) => item.webkitGetAsEntry?.() as unknown as BrowserEntry | null)
      .filter((entry): entry is BrowserEntry => Boolean(entry));
    const files = entries.length ? (await Promise.all(entries.map(entryFiles))).flat() : [...transfer.files];
    await scanSelected(files);
  } catch (error) { status('#code-scan-status', error instanceof Error ? error.message : 'Dropped files could not be read.'); }
});

async function githubJson(url: string): Promise<any> {
  const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10_000) });
  if (response.status === 403 || response.status === 429) throw new Error('GitHub’s anonymous rate limit was reached. Try local files or paste text instead.');
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}. Check that the repository is public.`);
  return response.json();
}

$<HTMLFormElement>('#repo-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $<HTMLInputElement>('#repo-url');
  const button = $<HTMLButtonElement>('#repo-scan-button');
  const match = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(input.value.trim());
  if (!match) { status('#code-scan-status', 'Enter a public GitHub repository URL, such as https://github.com/owner/repo.'); return; }
  button.disabled = true;
  status('#code-scan-status', 'Reading a small set of public config and prompt files from GitHub in this browser…');
  try {
    const [, owner, repo] = match;
    const info = await githubJson(`https://api.github.com/repos/${owner}/${repo}`);
    const branch = String(info.default_branch ?? 'main');
    const tree = await githubJson(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
    if (tree.truncated) throw new Error('GitHub truncated this repository tree. Download a small folder or paste the relevant files.');
    const candidates = (tree.tree as { path: string; type: string; size?: number }[])
      .filter((entry) => entry.type === 'blob' && accepted.test(entry.path) && (entry.size ?? MAX_FILE_BYTES + 1) <= 30_000)
      .sort((a, b) => priority(a.path) - priority(b.path)).slice(0, 8);
    if (!candidates.length) throw new Error('No small supported config or prompt files were found in this public repository.');
    const files: ScanFile[] = [];
    let total = 0;
    for (const entry of candidates) {
      if (total + (entry.size ?? 0) > 150_000) break;
      const path = entry.path.split('/').map(encodeURIComponent).join('/');
      const data = await githubJson(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`);
      if (data.encoding !== 'base64' || typeof data.content !== 'string') continue;
      const binary = atob(data.content.replace(/\s/g, ''));
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      files.push({ name: entry.path, content: new TextDecoder().decode(bytes) });
      total += bytes.byteLength;
    }
    if (!files.length) throw new Error('GitHub did not return readable small text files. Try a local folder.');
    showReport(scanLocalFiles(files, `${owner}/${repo} · ${files.length} public files`));
    status('#code-scan-status', `Checked ${files.length} public files in your browser. No private repository access was requested.`);
  } catch (error) { status('#code-scan-status', error instanceof Error ? error.message : 'GitHub could not be checked.'); }
  finally { button.disabled = false; }
});

function priority(path: string): number {
  if (/(?:^|\/)mcp\.json$/i.test(path)) return 0;
  if (/(?:^|\/)\.env/i.test(path)) return 1;
  if (/(?:^|\/)(?:docker-)?compose\.ya?ml$/i.test(path)) return 2;
  if (/prompt|instruction/i.test(path)) return 3;
  if (/litellm|gateway/i.test(path)) return 4;
  return 5;
}
