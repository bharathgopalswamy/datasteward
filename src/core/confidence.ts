import { NOT_CONFLICTS, sameValueKey, type FieldChoice } from './merge';
import { canonicalFirstName, jaroWinkler, nameKey } from './similarity';
import { FIELD_LABELS, type ContactField, type ContactRecord } from './types';

/**
 * How sure the survivorship rules are about one merged value:
 * - high: nothing to decide (all records agree, only one has a value, or the
 *   field is "newest wins" by definition, like Last updated);
 * - medium: the records disagree, but the kept value is backed by more than
 *   half of them, or it is the only valid value;
 * - low: the records disagree and the kept value won only because it is the
 *   newest; half or fewer of the records hold it;
 * - reviewed: a person picked the value in the merge editor.
 * Confidence never changes which value is kept. It tells the reviewer where to look.
 */
export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'reviewed';

export interface FieldConfidence {
  field: ContactField;
  level: ConfidenceLevel;
  /** Records whose value means the same as the kept value (see `sameValueKey`). */
  agreeing: number;
  /** Records with a value in this field. */
  filled: number;
  /** One short sentence for the reviewer and the audit log. */
  reason: string;
  /**
   * For medium and low confidence: what kind of disagreement it looks like,
   * when it can be told ("First and last name look swapped in R0032").
   * A hint never changes the kept value; the reviewer decides.
   */
  hint?: string;
}

export interface MergeConfidence {
  /** The lowest level among the fields the rules decided (reviewed fields don't lower it). */
  overall: Exclude<ConfidenceLevel, 'reviewed'>;
  fields: FieldConfidence[];
  /** Fields with medium or low confidence, lowest first, in field order within a level. */
  toCheck: FieldConfidence[];
}

const RANK: Record<Exclude<ConfidenceLevel, 'reviewed'>, number> = { low: 0, medium: 1, high: 2 };

/** Text values closer than this (Jaro–Winkler on letters only) look like the same word with a typo. */
export const TYPO_SIMILARITY = 0.9;

const TEXT_FIELDS: ReadonlySet<ContactField> = new Set<ContactField>(['firstName', 'lastName', 'city', 'program']);

/**
 * Names the kind of disagreement behind a medium or low field, from the values
 * that were not kept: a first/last name swap, a nickname, or a likely typo.
 */
export function disagreementHint(field: ContactField, kept: string, records: ContactRecord[]): string | undefined {
  const keptKey = sameValueKey(field, kept);
  const others = records.filter((r) => r[field].trim() !== '' && sameValueKey(field, r[field]) !== keptKey);
  if (!others.length) return undefined;

  if (field === 'firstName' || field === 'lastName') {
    const swapped = records.some((r) =>
      records.some(
        (o) =>
          o !== r &&
          nameKey(r.firstName) !== nameKey(r.lastName) &&
          nameKey(r.firstName) === nameKey(o.lastName) &&
          nameKey(r.lastName) === nameKey(o.firstName)
      )
    );
    if (swapped) return 'First and last name look swapped in one of the records; check both fields.';
  }
  if (field === 'firstName') {
    const nick = others.find((o) => nameKey(o.firstName) !== nameKey(kept) && canonicalFirstName(o.firstName) === canonicalFirstName(kept));
    if (nick) return `${nick.firstName.trim()} and ${kept.trim()} are forms of the same first name.`;
  }
  if (TEXT_FIELDS.has(field)) {
    const close = others.find((o) => jaroWinkler(nameKey(o[field]), nameKey(kept)) >= TYPO_SIMILARITY);
    if (close) return `${close[field].trim()} and ${kept.trim()} are spelled almost the same: one may be a typo.`;
  }
  return undefined;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Level, support and reason of one field, before any hint is added. */
function baseConfidence(choice: FieldChoice, records: ContactRecord[]): FieldConfidence {
  const { field } = choice;
  const filled = records.filter((r) => r[field].trim() !== '');
  const key = sameValueKey(field, choice.value);
  const agreeing = choice.value.trim() === '' ? 0 : filled.filter((r) => sameValueKey(field, r[field]) === key).length;
  const base = { field, agreeing, filled: filled.length };
  const share = `${agreeing} of ${plural(filled.length, 'record')} hold this value`;

  if (choice.rule === 'reviewer choice') return { ...base, level: 'reviewed', reason: `Chosen by the reviewer; ${share}.` };
  if (filled.length === 0) return { ...base, level: 'high', reason: 'Empty in every record.' };
  if (choice.rule === 'only value') return { ...base, level: 'high', reason: `Only ${choice.fromRecordId} has a value.` };
  if (agreeing === filled.length) return { ...base, level: 'high', reason: `All ${plural(filled.length, 'record')} agree.` };
  if (NOT_CONFLICTS.has(field)) return { ...base, level: 'high', reason: `The newest value is right by definition for ${FIELD_LABELS[field]}.` };
  // The valid values agree; the rest are not valid emails, phone numbers or dates.
  if (choice.rule === 'only valid value' || choice.rule === 'all agree')
    return { ...base, level: 'medium', reason: `The other values are not valid; ${share}.` };
  if (agreeing * 2 > filled.length) return { ...base, level: 'medium', reason: `The records disagree; ${share}.` };
  return { ...base, level: 'low', reason: `The records disagree and the newest value was kept; ${share}.` };
}

/** The confidence of one field of a proposed (or reviewer-edited) merge. */
export function fieldConfidence(choice: FieldChoice, records: ContactRecord[]): FieldConfidence {
  const result = baseConfidence(choice, records);
  if (result.level !== 'medium' && result.level !== 'low') return result;
  const hint = disagreementHint(choice.field, choice.value, records);
  return hint ? { ...result, hint } : result;
}

/** Confidence for every field of a merge, its overall level and the fields worth checking. */
export function mergeConfidence(choices: FieldChoice[], records: ContactRecord[]): MergeConfidence {
  const fields = choices.map((c) => fieldConfidence(c, records));
  const decided = fields.filter((f): f is FieldConfidence & { level: keyof typeof RANK } => f.level !== 'reviewed');
  const overall = decided.reduce<keyof typeof RANK>((low, f) => (RANK[f.level] < RANK[low] ? f.level : low), 'high');
  const toCheck = decided
    .filter((f) => f.level !== 'high')
    .map((f, i) => ({ f, i }))
    .sort((a, b) => RANK[a.f.level] - RANK[b.f.level] || a.i - b.i)
    .map(({ f }) => f);
  return { overall, fields, toCheck };
}

/**
 * The note the audit log adds to a merged value: empty for high confidence (the
 * rule says it all), otherwise e.g. "low confidence: 1 of 2 records".
 */
export function confidenceNote(c: FieldConfidence): string {
  if (c.level === 'high' || c.level === 'reviewed') return '';
  return `${c.level} confidence: ${c.agreeing} of ${plural(c.filled, 'record')}`;
}
