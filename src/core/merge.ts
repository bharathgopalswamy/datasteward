import {
  collapseSpaces,
  isValidEmail,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  normalizePostalCode,
  normalizeProvince,
  parseDate,
} from './normalize';
import { CONTACT_FIELDS, type ContactField, type ContactRecord } from './types';

export interface FieldChoice {
  field: ContactField;
  value: string;
  fromRecordId: string;
  /** Why this value was proposed, shown to the reviewer. */
  rule: 'only value' | 'all agree' | 'most recently updated' | 'only valid value' | 'reviewer choice';
  /**
   * Set when the records hold the same value written differently ("NOAH" and
   * "Noah", "9025550123" and "(902) 555-0123") and the value in the standard
   * format was kept instead of the newest spelling. `fromRecordId` then names
   * the record the text came from.
   */
  standardFormat?: true;
}

/**
 * Fields where "take the newest" is the right answer by definition, so a
 * difference is not worth a reviewer's attention: the last-updated time, and
 * the source of the most recent inquiry.
 */
export const NOT_CONFLICTS: ReadonlySet<ContactField> = new Set<ContactField>(['updatedAt', 'source']);

const timestamp = (r: ContactRecord) => {
  const parsed = Date.parse(r.updatedAt);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const isUsable: Partial<Record<ContactField, (v: string) => boolean>> = {
  email: (v) => isValidEmail(normalizeEmail(v)),
  phone: (v) => normalizePhone(v) !== null,
  dateOfBirth: (v) => parseDate(v).kind === 'iso',
};

const dateKey = (v: string) => {
  const parsed = parseDate(v);
  return parsed.kind === 'iso' ? parsed.value : null;
};

/** The cleaned form of a value, for fields that have one (null when it can't be cleaned). */
const CANONICAL: Partial<Record<ContactField, (v: string) => string | null>> = {
  email: normalizeEmail,
  phone: normalizePhone,
  postalCode: normalizePostalCode,
  province: normalizeProvince,
  dateOfBirth: dateKey,
};

/**
 * What a value means, ignoring how it is written: two values with the same key
 * are the same value. Phone numbers compare by their digits ("902-555-0123" =
 * "(902) 555-0123"), provinces by their code ("Nova Scotia" = "NS"), dates by
 * the day they name; everything else ignores letter case and extra spaces.
 */
export function sameValueKey(field: ContactField, value: string): string {
  return CANONICAL[field]?.(value) ?? collapseSpaces(value).toLowerCase();
}

/**
 * True when a value is already in the format the validation rules expect, so
 * the rules would not flag it: names not in ALL CAPS / all lower case, email in
 * lower case, phone "(902) 555-0123", postal code "B2G 2W5", province "NS",
 * date YYYY-MM-DD, and no extra spaces anywhere.
 */
export function isStandardFormat(field: ContactField, value: string): boolean {
  if (field === 'firstName' || field === 'lastName') return normalizeName(value) === value;
  const canonical = CANONICAL[field];
  if (canonical) return canonical(value) === value;
  return collapseSpaces(value) === value;
}

/**
 * Survivorship rules — which value the merged record keeps for each field:
 * 1. ignore empty values (and, for email/phone/date of birth, invalid ones when a valid one exists);
 * 2. if all remaining values are the same value (see `sameValueKey`), keep it;
 * 3. otherwise keep the value of the most recently updated record;
 * 4. when that value is written in several ways, keep the spelling in the
 *    standard format (`isStandardFormat`), newest first; if none is, the newest.
 * Rule 4 only chooses between spellings that are already in the data; it never
 * invents a value. The reviewer can override any field before merging.
 */
export function proposeMerge(records: ContactRecord[]): FieldChoice[] {
  if (records.length < 2) throw new Error('A merge needs at least two records.');
  const newestFirst = [...records].sort((a, b) => timestamp(b) - timestamp(a) || compareIds(a.id, b.id));

  return CONTACT_FIELDS.map((field): FieldChoice => {
    const filled = newestFirst.filter((r) => r[field].trim() !== '');
    if (filled.length === 0) return { field, value: '', fromRecordId: newestFirst[0].id, rule: 'all agree' };

    const check = isUsable[field];
    const valid = check ? filled.filter((r) => check(r[field])) : filled;
    const pool = valid.length ? valid : filled;
    const keyOf = (r: ContactRecord) => sameValueKey(field, r[field]);
    const distinct = new Set(pool.map(keyOf));

    let rule: FieldChoice['rule'];
    if (filled.length === 1) rule = 'only value';
    else if (valid.length === 1 && filled.length > 1) rule = 'only valid value';
    else if (distinct.size === 1) rule = 'all agree';
    else rule = 'most recently updated';

    // Rule 4: among the records holding the winning value, prefer the standard spelling.
    const winningKey = keyOf(pool[0]);
    const spellings = pool.filter((r) => keyOf(r) === winningKey);
    const chosen = spellings.find((r) => isStandardFormat(field, r[field])) ?? pool[0];
    const choice: FieldChoice = { field, value: chosen[field], fromRecordId: chosen.id, rule };
    if (chosen[field] !== pool[0][field]) choice.standardFormat = true;
    return choice;
  });
}

/**
 * Orders record IDs by their number, not as text: R9999 comes before R10000.
 * (A plain sort puts "R10000" first, which picked the wrong survivor in files
 * with 10,000 or more rows.)
 */
export const compareIds = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** The record that keeps its ID after a merge: the oldest (first imported) one. */
export const survivorId = (ids: string[]) => [...ids].sort(compareIds)[0];

export function buildMergedRecord(ids: string[], choices: FieldChoice[]): ContactRecord {
  const merged = { id: survivorId(ids) } as ContactRecord;
  for (const choice of choices) merged[choice.field] = choice.value;
  return merged;
}
