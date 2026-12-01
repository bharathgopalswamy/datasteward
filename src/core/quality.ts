import { RULES, recordScore } from './rules';
import { CONTACT_FIELDS, type ContactField, type ContactRecord, type Issue } from './types';

export interface RuleCount {
  rule: string;
  description: string;
  severity: Issue['severity'];
  count: number;
  fixable: number;
}

export interface QualityReport {
  totalRecords: number;
  averageScore: number;
  cleanRecords: number;
  recordsWithErrors: number;
  errorCount: number;
  warningCount: number;
  fixableCount: number;
  byRule: RuleCount[];
  completeness: { field: ContactField; filled: number; percent: number }[];
  scores: Map<string, number>;
}

/** Dataset-level numbers for the dashboard. */
export function buildQualityReport(records: ContactRecord[], issues: Issue[]): QualityReport {
  const issuesByRecord = new Map<string, Issue[]>();
  for (const issue of issues) {
    const list = issuesByRecord.get(issue.recordId) ?? [];
    list.push(issue);
    issuesByRecord.set(issue.recordId, list);
  }

  const scores = new Map(records.map((r) => [r.id, recordScore(issuesByRecord.get(r.id) ?? [])]));
  const total = records.length;

  const ruleMap = new Map<string, RuleCount>();
  for (const issue of issues) {
    const entry = ruleMap.get(issue.rule) ?? {
      rule: issue.rule,
      description: RULES[issue.rule] ?? issue.rule,
      severity: issue.severity,
      count: 0,
      fixable: 0,
    };
    entry.count++;
    if (issue.suggestedValue !== undefined) entry.fixable++;
    ruleMap.set(issue.rule, entry);
  }

  const byRule = [...ruleMap.values()].sort(
    (a, b) => (a.severity === b.severity ? b.count - a.count : a.severity === 'error' ? -1 : 1)
  );

  return {
    totalRecords: total,
    averageScore: total ? Math.round([...scores.values()].reduce((a, b) => a + b, 0) / total) : 0,
    cleanRecords: records.filter((r) => !issuesByRecord.has(r.id)).length,
    recordsWithErrors: records.filter((r) => issuesByRecord.get(r.id)?.some((i) => i.severity === 'error')).length,
    errorCount: issues.filter((i) => i.severity === 'error').length,
    warningCount: issues.filter((i) => i.severity === 'warning').length,
    fixableCount: issues.filter((i) => i.suggestedValue !== undefined).length,
    byRule,
    completeness: CONTACT_FIELDS.map((field) => {
      const filled = records.filter((r) => r[field].trim() !== '').length;
      return { field, filled, percent: total ? Math.round((filled / total) * 100) : 0 };
    }),
    scores,
  };
}
