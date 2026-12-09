import type { ScanReport } from './report.ts';

const EMAIL = 'vaibhav.patil@source-bridge.in';
const SECRET_SHAPES = /(?:sk-(?:ant-)?[A-Za-z0-9_-]{8,}|sk_live_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|(?:postgres|mongodb(?:\+srv)?|redis):\/\/[^\s]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;

export interface ScanConversion {
  kind: 'remediation' | 'audit';
  label: string;
  headline: string;
  body: string;
  points: string[];
  cta: string;
  mailto: string;
}

function safeLine(value: string): string {
  return value.replace(SECRET_SHAPES, '[REDACTED]').replace(/[\r\n\t]/g, ' ').trim().slice(0, 140);
}

function scanTarget(report: ScanReport): string {
  if (report.mode === 'questions') return 'Six-question readiness check';
  if (report.mode === 'code') return 'Local code / configuration check';
  const host = report.subject.trim();
  return /^[a-z0-9.-]{1,253}$/i.test(host) ? safeLine(host) : 'Public website check';
}

export function conversionForReport(report: ScanReport): ScanConversion {
  const needsRemediation = ['C', 'D', 'F'].includes(report.grade) || report.findings.some((finding) => finding.severity === 'Critical' || finding.severity === 'High');
  const target = scanTarget(report);
  const grade = `Grade ${report.grade} — ${report.score}/100`;
  const titles = report.findings.filter((finding) => finding.severity !== 'Pass').slice(0, 3).map((finding) => safeLine(finding.title));
  const subject = needsRemediation ? `SourceBridge | Free 15-Min Fix Plan | ${grade}` : `SourceBridge | Scoped Private Audit | ${grade}`;
  const body = [
    'Hello SourceBridge,',
    '',
    `Target scanned: ${target}`,
    `Preliminary result: ${grade}`,
    ...(needsRemediation ? ['', 'Top detected findings:', ...(titles.length ? titles.map((title, index) => `${index + 1}. ${title}`) : ['No individual finding title available.']), '', 'Interested in a quick walkthrough / 72-Hour AI Gateway Hardening.'] : ['', 'The surface check was clean. I would like a scoped private audit of my private repo and runtime boundaries.']),
    '',
    'This is a preliminary scan, not a security or compliance certification.',
  ].join('\r\n');
  const mailto = `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (needsRemediation) return {
    kind: 'remediation',
    label: 'RECOMMENDED NEXT STEP // REMEDIATION',
    headline: 'You have exposed surfaces that slow down enterprise deals.',
    body: 'A scanner finds surface leaks; fixing the request path stops them in production. In a scoped 72-hour sprint we deploy a self-hosted AI gateway, enforce per-tenant spend caps, fix header and key exposure, and leave verifiable controls.',
    points: [],
    cta: 'Send This Report for a Free 15-Min Fix Plan ↗',
    mailto,
  };
  return {
    kind: 'audit',
    label: 'BEYOND PASSIVE SCANNING // RUNTIME BLIND SPOTS',
    headline: 'Clean surface. Now test what a passive scan cannot see.',
    body: 'A good surface score does not verify the private request path. A scoped audit checks:',
    points: [
      'Runtime Token & Loop Caps — can one abusive tenant or agent loop burn $500+ overnight?',
      'Live Prompt Injection & MCP Tool Boundaries — can untrusted input redirect tool calls or move data out?',
      'Upstream PII & Audit Evidence — is customer data masked before leaving your VPC or trust boundary, with logs ready for SOC 2 / EU AI Act review?',
    ],
    cta: 'Request a Scoped Private Audit ↗',
    mailto,
  };
}
