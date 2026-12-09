import type { ScanReport } from './report.ts';

const EMAIL = 'vaibhav.patil@source-bridge.in';
const SECRET = /(?:sk-(?:ant-)?[A-Za-z0-9_-]{8,}|sk_live_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|(?:postgres|mongodb(?:\+srv)?|redis):\/\/[^\s]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;

export interface LeadFields {
  email: string;
  appUrl: string;
  scope: string;
  note: string;
  pageUrl: string;
  honeypot: string;
}

export interface LeadPayload extends LeadFields {
  target?: string;
  scanMode?: 'url' | 'questionnaire' | 'code';
  grade?: ScanReport['grade'];
  score?: number;
  topFindings?: { title: string; severity: string }[];
}

function safeLine(value: string, max = 140): string {
  return value.replace(SECRET, '[REDACTED]').replace(/[\r\n\t\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function scanTarget(report: ScanReport): string {
  if (/fictional|sample/i.test(report.subject)) return 'fictional sample report';
  if (report.mode !== 'url') return 'your setup';
  return /^[a-z0-9.-]{1,160}$/i.test(report.subject.trim()) ? safeLine(report.subject.trim()) : 'your setup';
}

export function conversionForReport(report: ScanReport): { kind: 'sample' | 'result'; headline: string; target: string; scope: string } {
  if (/fictional|sample/i.test(report.subject)) return {
    kind: 'sample', headline: 'Run a real check to request hardening.', target: 'fictional sample report', scope: 'Fix scan findings',
  };
  const target = scanTarget(report);
  const needsFix = ['C', 'D', 'F'].includes(report.grade) || report.findings.some((finding) => ['Critical', 'High'].includes(finding.severity));
  return { kind: 'result', headline: `Want us to harden ${target}?`, target, scope: needsFix ? 'Fix scan findings' : 'Private Repo Audit' };
}

export function leadPayloadForReport(report: ScanReport | null, fields: LeadFields): LeadPayload {
  const payload: LeadPayload = {
    email: safeLine(fields.email.trim(), 254), appUrl: safeLine(fields.appUrl, 260),
    scope: fields.scope, note: safeLine(fields.note, 280), pageUrl: fields.pageUrl, honeypot: fields.honeypot,
  };
  if (report) {
    payload.scanMode = report.mode === 'questions' ? 'questionnaire' : report.mode;
    payload.target = scanTarget(report);
    payload.grade = report.grade;
    payload.score = report.score;
    payload.topFindings = report.findings.filter((finding) => finding.severity !== 'Pass').slice(0, 5)
      .map((finding) => ({ title: safeLine(finding.title), severity: finding.severity }));
  }
  return payload;
}

export function leadMailto(payload: LeadPayload): string {
  const subject = `SourceBridge | Request Security Hardening | ${safeLine(payload.scope, 40)}`;
  const body = [
    'Hello SourceBridge,', '', `My email: ${safeLine(payload.email, 254)}`,
    `App or website: ${safeLine(payload.appUrl || payload.target || 'Not provided', 260)}`,
    `Scope: ${safeLine(payload.scope, 40)}`, `Note: ${safeLine(payload.note || 'None', 280)}`,
    ...(payload.scanMode ? [
      `Scan: ${payload.scanMode} · Grade ${payload.grade} · ${payload.score}/100`,
      'Top findings:', ...(payload.topFindings?.slice(0, 3).map(({ title, severity }) => `- [${severity}] ${safeLine(title)}`) ?? []),
    ] : []),
  ].join('\r\n');
  return `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
