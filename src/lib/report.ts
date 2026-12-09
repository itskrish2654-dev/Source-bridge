export type ScanMode = 'url' | 'questions' | 'code';
export type Severity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Pass';

export interface Finding {
  id: string;
  title: string;
  severity: Severity;
  summary: string;
  evidence: string;
  tags: string[];
  fix: string;
  weight: number;
}

export interface ScanReport {
  mode: ScanMode;
  subject: string;
  checkedAt?: string;
  statusCode?: number;
  durationMs?: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  status: 'Limited Check Clear' | 'Needs Attention' | 'High Risk';
  protected: string[];
  risks: string[];
  fixes: string[];
  findings: Finding[];
  scope: string;
}

export const SEVERITY_ORDER: Record<Severity, number> = {
  Critical: 0, High: 1, Medium: 2, Low: 3, Pass: 4,
};

export function createReport(
  mode: ScanMode,
  subject: string,
  findings: Finding[],
  protectedItems: string[],
  scope: string,
): ScanReport {
  const ordered = [...findings].sort((a, b) =>
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.weight - a.weight,
  );
  const score = Math.max(0, 100 - ordered.reduce((total, item) => total + item.weight, 0));
  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
  const status = score >= 90 ? 'Limited Check Clear' : score >= 60 ? 'Needs Attention' : 'High Risk';
  const fixes = [...new Set(ordered.map((item) => item.fix))].slice(0, 3);
  return {
    mode, subject, score, grade, status,
    protected: protectedItems.length ? protectedItems : ['No protective control could be verified from this input.'],
    risks: ordered.length ? ordered.slice(0, 3).map((item) => item.summary) : ['No issue was detected by these limited checks.'],
    fixes: fixes.length ? fixes : ['Review the full request and data path with an engineer.'],
    findings: ordered,
    scope,
  };
}

export function maskSecret(value: string): string {
  const prefix = value.slice(0, Math.min(4, value.indexOf('-') + 1 || 3));
  return `${prefix}****${value.slice(-4)}`;
}
