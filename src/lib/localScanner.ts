import { createReport, maskSecret, type Finding, type ScanReport } from './report.ts';

export interface ScanFile { name: string; content: string }
export type Answer = 'yes' | 'no' | 'unsure';

const SECRET_PATTERNS = [
  { name: 'OpenAI-style key', re: /sk-[A-Za-z0-9_-]{20,}/g },
  { name: 'Anthropic-style key', re: /sk-ant-[A-Za-z0-9_-]{16,}/g },
  { name: 'AWS access key ID', re: /AKIA[0-9A-Z]{16}/g },
  { name: 'GitHub token', re: /(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g },
  { name: 'Google API key', re: /AIza[0-9A-Za-z_-]{35}/g },
  { name: 'Stripe live key', re: /sk_live_[A-Za-z0-9]{16,}/g },
  { name: 'Database URL with password', re: /(?:postgres(?:ql)?|mongodb\+srv|redis):\/\/[^\s:@/]+:[^\s@/]+@[^\s"'`]+/g },
];

const localScope = 'Local pattern check only. Files remain in this browser. No tool can establish security or compliance from a few files; verify every finding against the running system.';

function fileName(name: string): string { return name.replace(/[\r\n\t]/g, ' ').slice(0, 120); }
function lineNumber(content: string, index: number): number { return 1 + (content.slice(0, index).match(/\n/g) ?? []).length; }

function finding(
  id: string, title: string, severity: Finding['severity'], summary: string,
  evidence: string, tags: string[], fix: string, weight: number,
): Finding { return { id, title, severity, summary, evidence, tags, fix, weight }; }

export function scanLocalFiles(files: ScanFile[], subject = 'Selected code and configuration'): ScanReport {
  const findings: Finding[] = [];
  const protectedItems: string[] = [];
  const foundSecret = new Set<string>();
  for (const [fileIndex, file] of files.entries()) {
    const name = fileName(file.name);
    const content = file.content.slice(0, 100_000);
    for (const pattern of SECRET_PATTERNS) {
      for (const match of content.matchAll(pattern.re)) {
        const value = match[0];
        if (foundSecret.has(value)) continue;
        foundSecret.add(value);
        findings.push(finding(`CODE-SECRET-${fileIndex}-${findings.length}`, `${pattern.name} in a file`, 'Critical', 'A credential-like value may be exposed in source or configuration.', `${name}:${lineNumber(content, match.index)} · ${maskSecret(value)}`, ['LLM02:2026', 'SOC 2', 'HIPAA'], 'Rotate the value if genuine, remove it from source, and load it from a managed secret store.', 25));
        if (foundSecret.size >= 12) break;
      }
      if (foundSecret.size >= 12) break;
    }

    const isMcp = /(?:^|\/)mcp(?:\.json|\.ya?ml)$|(?:^|\/)claude_desktop_config\.json$/i.test(name) || /["']mcpServers["']/.test(content);
    if (isMcp) {
      const broadTool = /(?:shell|bash|exec|filesystem[-_ ]?write|write_file|run_command|dangerously_skip_permissions)/i.test(content);
      const wildcard = /(?:allowedTools|permissions|tools)["']?\s*[:=]\s*(?:\[\s*)?["']\*\b|["']\*["']\s*\]/i.test(content);
      const allowlist = /(?:allowlist|allowedPaths|allowedCommands|allowedDirectories|approvalRequired|requireApproval)/i.test(content);
      if ((broadTool || wildcard) && !allowlist) findings.push(finding(`CODE-MCP-${fileIndex}`, 'Agent tool access looks broad', wildcard ? 'Critical' : 'High', 'A tool configuration appears to permit shell, write, or wildcard actions without a visible allowlist.', `${name} · tool/permission configuration; values withheld.`, ['LLM03:2026', 'ASI02:2026', 'ASI03:2026'], 'Allow only required tools and paths; put destructive actions behind explicit approval.', wildcard ? 25 : 15));
      if (/["'](?:API_KEY|TOKEN|SECRET|PASSWORD|AUTH)["']\s*:\s*["'](?!\$\{|<|\*|redacted)[^"'\r\n]{8,}["']/i.test(content)) {
        findings.push(finding(`CODE-MCP-ENV-${fileIndex}`, 'Plaintext MCP environment value', 'Critical', 'A credential-like value appears directly in an MCP tool environment block.', `${name} · env field; value withheld.`, ['LLM02:2026', 'ASI03:2026', 'SOC 2'], 'Move tool credentials to a managed secret store and rotate any value committed to source.', 25));
      }
    }

    const callsModel = /(?:chat\.completions\.create|responses\.create|messages\.create|litellm\.completion|generate_content|model\.generate)/i.test(content);
    const gatewayConfig = /(?:litellm|gateway|model_list)/i.test(`${name}\n${content}`) && /(?:model|api_key)/i.test(content);
    const missingBounds = [
      ['token cap', /(?:max_tokens|max_output_tokens)/i],
      ['timeout', /timeout/i],
      ['budget', /budget/i],
      ['rate limit', /(?:rate_limit|rpm_limit|tpm_limit)/i],
    ].filter(([, pattern]) => !(pattern as RegExp).test(content)).map(([label]) => label as string);
    if ((callsModel || gatewayConfig) && missingBounds.length) {
      findings.push(finding(`CODE-COST-${fileIndex}`, 'Model usage controls need review', 'High', 'A model call or gateway configuration lacks some visible usage controls in this file.', `${name} · not found here: ${missingBounds.join(', ')}.`, ['LLM06:2026'], 'Add per-request limits and a tested per-tenant usage policy at the gateway.', 15));
    }

    const isPrompt = /(?:prompt|system|instruction)/i.test(name) || /(?:systemPrompt|system_prompt|role\s*[:=]\s*["']system)/i.test(content);
    if (isPrompt) {
      if (/(?:https?:\/\/(?:[^\s"']*\.)?internal\b|https?:\/\/localhost\b|\/(?:admin|internal)\b|(?:never reveal|do not reveal).{0,30}(?:password|secret)|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b\d{3}-\d{2}-\d{4}\b|\b(?:\+?\d[\d -]{8,}\d)\b)/i.test(content)) {
        findings.push(finding(`CODE-CONTEXT-${fileIndex}`, 'Prompt may contain hidden context or personal data', 'High', 'The prompt contains an internal path, secret instruction, or personal-data pattern.', `${name} · prompt content signal; matched value withheld.`, ['LLM02:2026', 'LLM08:2026', 'HIPAA'], 'Remove secrets and personal data from prompts; review what the model can reveal to users.', 15));
      }
      if (/(?:\$\{\s*(?:user|input|message)|\{\{\s*(?:user|input|message))/i.test(content) && !/(?:delimiter|untrusted|refus|separate|boundary|<user_input>)/i.test(content)) {
        findings.push(finding(`CODE-INJECTION-${fileIndex}`, 'Raw user text appears inside a system prompt', 'Medium', 'User-controlled text may be interpolated into higher-trust instructions without a visible boundary.', `${name} · prompt interpolation signal; text withheld.`, ['LLM01:2026', 'ASI01:2026'], 'Separate system and user roles; mark untrusted text and test prompt-injection cases.', 8));
      }
    }
  }
  if (!foundSecret.size) protectedItems.push('No listed credential pattern was found in the selected text.');
  if (!findings.some((item) => item.id.startsWith('CODE-MCP'))) protectedItems.push('No broad MCP tool permission was flagged in the selected files.');
  if (!files.length) protectedItems.push('Add a file, paste text, or load a sample to inspect.');
  return createReport('code', subject, findings, protectedItems, localScope);
}

const QUESTION_RISKS = [
  { title: 'Shared master key or missing customer limits', summary: 'One shared provider key can hide who generated spend and make customer-level limits difficult.', fix: 'Give each tenant a scoped identity and test budget and rate behavior.', tags: ['LLM06:2026', 'SOC 2'], weight: 15 },
  { title: 'Personal data may enter prompts unmasked', summary: 'Customer details can reach a model before a privacy boundary is applied.', fix: 'Map prompt data and redact or minimize sensitive fields before provider calls.', tags: ['LLM02:2026', 'HIPAA', 'EU AI Act'], weight: 15 },
  { title: 'Agents can act without approval', summary: 'An agent may send messages, change records, or call tools without a human checkpoint.', fix: 'Limit tools and permissions; require approval for consequential actions.', tags: ['LLM03:2026', 'ASI02:2026', 'ASI03:2026'], weight: 20 },
  { title: 'User text may blend with system instructions', summary: 'Untrusted input can be treated like trusted instructions.', fix: 'Separate instruction roles and add prompt-injection tests around untrusted input.', tags: ['LLM01:2026', 'ASI01:2026'], weight: 8 },
  { title: 'No security checks before AI changes ship', summary: 'Prompt or agent updates may go live without repeatable abuse-case testing.', fix: 'Add a small automated red-team suite to the release gate.', tags: ['LLM01:2026', 'SOC 2'], weight: 10 },
  { title: 'Audit evidence is not ready', summary: 'An enterprise buyer may ask for a request/data-flow map and recent AI activity evidence.', fix: 'Document the data path and retain useful, access-controlled AI audit events.', tags: ['SOC 2', 'EU AI Act', 'HIPAA'], weight: 12 },
];

export function scanAnswers(answers: Answer[]): ScanReport {
  const findings: Finding[] = [];
  const protectedItems: string[] = [];
  QUESTION_RISKS.forEach((risk, index) => {
    const answer = answers[index] ?? 'unsure';
    const risky = index === 5 ? answer === 'no' : answer === 'yes';
    const safe = index === 5 ? answer === 'yes' : answer === 'no';
    if (safe) protectedItems.push(`Question ${index + 1}: reported control in place.`);
    if (risky || answer === 'unsure') findings.push(finding(`Q-${index + 1}`, answer === 'unsure' ? `Needs verification: ${risk.title}` : risk.title, answer === 'unsure' ? 'Medium' : risk.weight >= 20 ? 'Critical' : 'High', answer === 'unsure' ? `You marked question ${index + 1} “Not sure”; this needs verification.` : risk.summary, `Self-reported answer to question ${index + 1}: ${answer}.`, risk.tags, risk.fix, answer === 'unsure' ? Math.ceil(risk.weight / 2) : risk.weight));
  });
  return createReport('questions', 'Six-question readiness check', findings, protectedItems, 'Self-reported answers only. This is a triage aid, not an audit, security test, legal advice, or compliance certification.');
}
