import type { ScanReport } from './report.ts';

const EMAIL = 'vaibhav.patil@source-bridge.in';
const SECRET_SHAPES = /(?:sk-(?:ant-)?[A-Za-z0-9_-]{8,}|sk_live_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|(?:postgres|mongodb(?:\+srv)?|redis):\/\/[^\s]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;

export interface ScanConversion {
  kind: 'remediation' | 'audit' | 'sample';
  label: string;
  headline: string;
  body: string;
  cta: string;
  target: string;
  mailto: string;
}

function safeLine(value: string, max = 140): string {
  return value.replace(SECRET_SHAPES, '[REDACTED]').replace(/[\r\n\t\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function scanTarget(report: ScanReport): string {
  if (/fictional|sample/i.test(report.subject)) return 'fictional sample report';
  if (report.mode !== 'url') return 'your setup';
  const host = report.subject.trim();
  return /^[a-z0-9.-]{1,160}$/i.test(host) ? safeLine(host) : 'your setup';
}

export function conversionForReport(report: ScanReport): ScanConversion {
  if (/fictional|sample/i.test(report.subject)) return {
    kind: 'sample',
    label: 'FICTIONAL SAMPLE // NOT A LIVE RESULT',
    headline: 'Run a real check for an exact fix plan.',
    body: 'This sample illustrates the report format. Check your own public URL, answer the six questions, or scan local code to request a plan for your setup.',
    cta: '', target: 'fictional sample report', mailto: `mailto:${EMAIL}`,
  };
  const needsRemediation = ['C', 'D', 'F'].includes(report.grade) || report.findings.some((finding) => finding.severity === 'Critical' || finding.severity === 'High');
  const target = scanTarget(report);
  const titles = report.findings.filter((finding) => finding.severity !== 'Pass').slice(0, 3).map((finding) => safeLine(finding.title));
  const body = [
    'Hello SourceBridge,', '', `Target: ${target}`, `Preliminary result: Grade ${report.grade} · ${report.score}/100`,
    'Top findings:', ...(titles.length ? titles.map((title, index) => `${index + 1}. ${title}`) : ['None from this limited check.']),
    '', 'Please send the async fix plan or runtime checklist. This scan is not a security certification.',
  ].join('\r\n');
  const subject = `SourceBridge scanner enquiry · Grade ${report.grade} · ${target}`;
  return {
    kind: needsRemediation ? 'remediation' : 'audit',
    label: needsRemediation ? 'ASYNC FIX PLAN // NO CALL REQUIRED' : 'VERIFY RUNTIME BLIND SPOTS // NO CALL REQUIRED',
    headline: needsRemediation ? `Want the exact fix plan for ${target}?` : 'Clean surface. Want to check the 3 runtime blind spots?',
    body: needsRemediation
      ? "Drop your work email. We'll review these findings and send prioritized fix snippets plus an optional 72-hour hardening scope within 24 hours."
      : "Drop your work email. We'll send a tailored runtime hardening checklist and how we test private repos without slowing down releases.",
    cta: needsRemediation ? 'Send Me the Fix Plan →' : 'Send Runtime Checklist →',
    target,
    mailto: `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  };
}

export function leadPayloadForReport(report: ScanReport, email: string, pageUrl: string): object {
  return {
    email: email.trim(),
    scanMode: report.mode === 'questions' ? 'questionnaire' : report.mode,
    target: scanTarget(report),
    grade: report.grade,
    score: report.score,
    topFindings: report.findings.filter((finding) => finding.severity !== 'Pass').slice(0, 5)
      .map((finding) => ({ title: safeLine(finding.title), severity: finding.severity })),
    pageUrl,
  };
}
