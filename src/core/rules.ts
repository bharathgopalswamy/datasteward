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
import { DEFAULT_PROFILE, type RuleId, type RuleProfile } from './profile';
import type { ContactField, ContactRecord, Issue } from './types';

/** Fields every record must have to be usable for outreach (the default profile's list). */
export const REQUIRED_FIELDS: readonly ContactField[] = DEFAULT_PROFILE.requiredFields;

/** Human-readable description of each rule, shown in the dashboard. */
export const RULES: Readonly<Record<string, string>> = {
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
} satisfies Record<RuleId, string>;

const TRIM_ONLY_FIELDS: ContactField[] = ['city', 'program', 'intakeTerm', 'source'];

/**
 * Checks one record against a rule profile. Issues with a `suggestedValue`
 * are safe to fix automatically (formatting only); the rest need a person.
 * Disabled rules are skipped and each rule takes its severity from the profile.
 */
export function validateRecord(record: ContactRecord, referenceDate: Date, profile: RuleProfile = DEFAULT_PROFILE): Issue[] {
  const issues: Issue[] = [];
  // Severity comes from the profile (defaults in DEFAULT_SEVERITY), not from the check itself.
  const add = (field: ContactField, rule: RuleId, suggestedValue?: string) => {
    const setting = profile.rules[rule];
    if (setting.enabled) issues.push({ recordId: record.id, field, rule, severity: setting.severity, message: RULES[rule], suggestedValue });
  };

  for (const field of profile.requiredFields) {
    if (!record[field].trim()) add(field, 'required');
  }

  for (const field of ['firstName', 'lastName'] as const) {
    const value = record[field];
    if (value.trim() && normalizeName(value) !== value) add(field, 'name-format', normalizeName(value));
  }

  if (record.email.trim()) {
    const email = normalizeEmail(record.email);
    if (!isValidEmail(email)) add('email', 'email-invalid');
    else if (email !== record.email) add('email', 'email-format', email);
  }

  if (record.phone.trim()) {
    const phone = normalizePhone(record.phone);
    if (phone === null) add('phone', 'phone-invalid');
    else if (phone !== record.phone) add('phone', 'phone-format', phone);
  }

  const province = record.province.trim() ? normalizeProvince(record.province) : null;
  if (record.province.trim()) {
    if (province === null) add('province', 'province-unknown');
    else if (province !== record.province) add('province', 'province-format', province);
  }

  if (record.postalCode.trim()) {
    const postal = normalizePostalCode(record.postalCode);
    if (postal === null) add('postalCode', 'postal-invalid');
    else {
      if (postal !== record.postalCode) add('postalCode', 'postal-format', postal);
      if (province && !postalMatchesProvince(postal, province)) add('postalCode', 'postal-province-mismatch');
    }
  }

  if (record.dateOfBirth.trim()) {
    const parsed = parseDate(record.dateOfBirth);
    if (parsed.kind === 'invalid') add('dateOfBirth', 'dob-invalid');
    else if (parsed.kind === 'ambiguous') add('dateOfBirth', 'dob-ambiguous');
    else {
      const age = ageOn(parsed.value, referenceDate);
      if (age < profile.minAge || age > profile.maxAge) add('dateOfBirth', 'dob-implausible');
      else if (parsed.value !== record.dateOfBirth) add('dateOfBirth', 'dob-format', parsed.value);
    }
  }

  for (const field of TRIM_ONLY_FIELDS) {
    const value = record[field];
    if (collapseSpaces(value) !== value) add(field, 'whitespace', collapseSpaces(value));
  }

  return issues;
}

export function validateAll(records: ContactRecord[], referenceDate: Date, profile: RuleProfile = DEFAULT_PROFILE): Issue[] {
  return records.flatMap((r) => validateRecord(r, referenceDate, profile));
}

/**
 * Record quality score, 0–100: errors cost 25 points, warnings 5.
 * Simple on purpose, so a business user can predict it.
 */
export function recordScore(issues: Issue[]): number {
  const penalty = issues.reduce((sum, i) => sum + (i.severity === 'error' ? 25 : 5), 0);
  return Math.max(0, 100 - penalty);
}
