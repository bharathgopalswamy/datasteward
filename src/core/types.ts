/** The fields DataSteward understands. Every imported row is mapped onto these. */
export const CONTACT_FIELDS = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'dateOfBirth',
  'city',
  'province',
  'postalCode',
  'program',
  'intakeTerm',
  'source',
  'updatedAt',
] as const;

export type ContactField = (typeof CONTACT_FIELDS)[number];

export type ContactRecord = { id: string } & Record<ContactField, string>;

export const FIELD_LABELS: Record<ContactField, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
  dateOfBirth: 'Date of birth',
  city: 'City',
  province: 'Province',
  postalCode: 'Postal code',
  program: 'Program',
  intakeTerm: 'Intake term',
  source: 'Source',
  updatedAt: 'Last updated',
};

export type Severity = 'error' | 'warning';

export interface Issue {
  recordId: string;
  field: ContactField;
  rule: string;
  severity: Severity;
  message: string;
  /** Value a safe, automatic fix would write. Undefined when a person must decide. */
  suggestedValue?: string;
}

export interface FieldChange {
  field: ContactField;
  from: string;
  to: string;
  /** Record the value came from (merges) or the rule that produced it (fixes). */
  source: string;
}

/** One rule-profile setting that changed (audit log of a 'profile' entry). */
export interface SettingChange {
  setting: string;
  from: string;
  to: string;
}

export interface AuditEntry {
  id: number;
  at: string;
  action: 'import' | 'auto-fix' | 'merge' | 'batch-merge' | 'dismiss-duplicate' | 'edit' | 'profile' | 'undo' | 'redo';
  recordIds: string[];
  summary: string;
  changes: FieldChange[];
  /** Set on 'undo' entries: the entry that was reversed. The log itself is never edited. */
  undoes?: number;
  /** Set on 'redo' entries: the entry that was applied again after being undone. */
  redoes?: number;
  /** Set on 'profile' entries (and undos of them): each rule-profile setting that changed. */
  settings?: SettingChange[];
}
