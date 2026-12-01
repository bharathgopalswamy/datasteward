import {
  ageOn,
  collapseSpaces,
  isValidEmail,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  normalizePostalCode,
  normalizeProvince,
  parseDate,
  postalMatchesProvince,
} from './normalize';
import type { ContactField, ContactRecord, Issue } from './types';

/** Fields every record must have to be usable for outreach. */
export const REQUIRED_FIELDS: ContactField[] = ['firstName', 'lastName', 'email'];

/** Human-readable description of each rule, shown in the dashboard. */
export const RULES: Record<string, string> = {
  required: 'Required field is empty',
  'email-invalid': 'Email address is not valid',
  'email-format': 'Email has capitals or spaces',
  'phone-invalid': 'Phone is not a valid North American number',
  'phone-format': 'Phone is not in the standard format',
  'postal-invalid': 'Postal code is not a valid Canadian code',
  'postal-format': 'Postal code is not in the standard format',
  'postal-province-mismatch': "Postal code does not match the province",
  'province-unknown': 'Province is not recognised',
  'province-format': 'Province is not a two-letter code',
  'dob-invalid': 'Date of birth cannot be read',
  'dob-ambiguous': 'Date of birth is ambiguous (day/month order)',
  'dob-format': 'Date of birth is not in YYYY-MM-DD format',
  'dob-implausible': 'Date of birth is in the future or implausible',
  'name-format': 'Name has extra spaces or is in all capitals / lower case',
  whitespace: 'Value has extra spaces',
};

const TRIM_ONLY_FIELDS: ContactField[] = ['city', 'program', 'intakeTerm', 'source'];
const MIN_AGE = 14;
const MAX_AGE = 100;

/**
 * Checks one record. Issues with a `suggestedValue` are safe to fix
 * automatically (formatting only); the rest need a person.
 */
export function validateRecord(record: ContactRecord, referenceDate: Date): Issue[] {
  const issues: Issue[] = [];
  const add = (field: ContactField, rule: string, severity: Issue['severity'], suggestedValue?: string) =>
    issues.push({ recordId: record.id, field, rule, severity, message: RULES[rule], suggestedValue });

  for (const field of REQUIRED_FIELDS) {
    if (!record[field].trim()) add(field, 'required', 'error');
  }

  for (const field of ['firstName', 'lastName'] as const) {
    const value = record[field];
    if (value.trim() && normalizeName(value) !== value) add(field, 'name-format', 'warning', normalizeName(value));
  }

  if (record.email.trim()) {
    const email = normalizeEmail(record.email);
    if (!isValidEmail(email)) add('email', 'email-invalid', 'error');
    else if (email !== record.email) add('email', 'email-format', 'warning', email);
  }

  if (record.phone.trim()) {
    const phone = normalizePhone(record.phone);
    if (phone === null) add('phone', 'phone-invalid', 'error');
    else if (phone !== record.phone) add('phone', 'phone-format', 'warning', phone);
  }

  const province = record.province.trim() ? normalizeProvince(record.province) : null;
  if (record.province.trim()) {
    if (province === null) add('province', 'province-unknown', 'error');
    else if (province !== record.province) add('province', 'province-format', 'warning', province);
  }

  if (record.postalCode.trim()) {
    const postal = normalizePostalCode(record.postalCode);
    if (postal === null) add('postalCode', 'postal-invalid', 'error');
    else {
      if (postal !== record.postalCode) add('postalCode', 'postal-format', 'warning', postal);
      if (province && !postalMatchesProvince(postal, province)) add('postalCode', 'postal-province-mismatch', 'warning');
    }
  }

  if (record.dateOfBirth.trim()) {
    const parsed = parseDate(record.dateOfBirth);
    if (parsed.kind === 'invalid') add('dateOfBirth', 'dob-invalid', 'error');
    else if (parsed.kind === 'ambiguous') add('dateOfBirth', 'dob-ambiguous', 'warning');
    else {
      const age = ageOn(parsed.value, referenceDate);
      if (age < MIN_AGE || age > MAX_AGE) add('dateOfBirth', 'dob-implausible', 'error');
      else if (parsed.value !== record.dateOfBirth) add('dateOfBirth', 'dob-format', 'warning', parsed.value);
    }
  }

  for (const field of TRIM_ONLY_FIELDS) {
    const value = record[field];
    if (collapseSpaces(value) !== value) add(field, 'whitespace', 'warning', collapseSpaces(value));
  }

  return issues;
}

export function validateAll(records: ContactRecord[], referenceDate: Date): Issue[] {
  return records.flatMap((r) => validateRecord(r, referenceDate));
}

/**
 * Record quality score, 0–100: errors cost 25 points, warnings 5.
 * Simple on purpose, so a business user can predict it.
 */
export function recordScore(issues: Issue[]): number {
  const penalty = issues.reduce((sum, i) => sum + (i.severity === 'error' ? 25 : 5), 0);
  return Math.max(0, 100 - penalty);
}
