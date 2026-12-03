import { toCsv } from './csv';
import { CONTACT_FIELDS, FIELD_LABELS, type AuditEntry, type ContactRecord } from './types';

export function recordsToCsv(records: ContactRecord[]): string {
  return toCsv(
    ['Record ID', ...CONTACT_FIELDS.map((f) => FIELD_LABELS[f])],
    records.map((r) => [r.id, ...CONTACT_FIELDS.map((f) => r[f])])
  );
}

/** One row per field change (or one row for actions without changes), ready for a spreadsheet. */
export function auditToCsv(audit: AuditEntry[]): string {
  const rows: unknown[][] = [];
  for (const entry of audit) {
    for (const c of entry.settings ?? []) {
      rows.push([entry.id, entry.at, entry.action, '', entry.summary, c.setting, c.from, c.to, 'rule profile']);
    }
    if (!entry.changes.length && !entry.settings?.length) {
      rows.push([entry.id, entry.at, entry.action, entry.recordIds.join('; '), entry.summary, '', '', '', '']);
    }
    for (const c of entry.changes) {
      rows.push([entry.id, entry.at, entry.action, entry.recordIds.join('; '), entry.summary, c.field, c.from, c.to, c.source]);
    }
  }
  return toCsv(['Entry', 'Time', 'Action', 'Records', 'Summary', 'Field', 'From', 'To', 'Source'], rows);
}
