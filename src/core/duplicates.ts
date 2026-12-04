import { normalizeEmail, normalizePhone, normalizePostalCode, parseDate } from './normalize';
import { canonicalFirstName, jaroWinkler, nameKey, soundex } from './similarity';
import { DEFAULT_PROFILE, type RuleProfile } from './profile';
import { compareIds } from './merge';
import type { ContactRecord } from './types';

export type MatchLevel = 'likely' | 'possible';

export interface DuplicatePair {
  key: string;
  a: string;
  b: string;
  score: number;
  level: MatchLevel;
  reasons: string[];
}

export interface DuplicateGroup {
  id: string;
  recordIds: string[];
  pairs: DuplicatePair[];
  level: MatchLevel;
  bestScore: number;
}

/** Default thresholds; a rule profile can change them. */
export const LIKELY_THRESHOLD = DEFAULT_PROFILE.likelyThreshold;
export const POSSIBLE_THRESHOLD = DEFAULT_PROFILE.possibleThreshold;

/** The parts of a rule profile that duplicate detection uses. */
export type MatchSettings = Pick<RuleProfile, 'likelyThreshold' | 'possibleThreshold' | 'nicknames'>;
/** Blocks bigger than this (e.g. 300 people sharing a shared office phone) are skipped. */
export const MAX_BLOCK_SIZE = 50;
/** How many blocks are compared between progress reports. */
const PROGRESS_EVERY = 250;

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

interface Prepared {
  id: string;
  first: string;
  firstCanonical: string;
  last: string;
  email: string;
  phone: string;
  dob: string;
  postal: string;
}

function prepare(r: ContactRecord, nicknames: MatchSettings['nicknames']): Prepared {
  const dob = parseDate(r.dateOfBirth);
  return {
    id: r.id,
    first: nameKey(r.firstName),
    firstCanonical: canonicalFirstName(r.firstName, nicknames),
    last: nameKey(r.lastName),
    email: r.email.trim() ? normalizeEmail(r.email) : '',
    phone: normalizePhone(r.phone) ?? '',
    dob: dob.kind === 'iso' ? dob.value : '',
    postal: normalizePostalCode(r.postalCode) ?? '',
  };
}

/**
 * Blocking: only records that share at least one key are compared, so the
 * work grows with the number of real candidates, not with n².
 */
function blockingKeys(p: Prepared): string[] {
  const keys: string[] = [];
  const last = soundex(p.last);
  if (p.email) keys.push(`email:${p.email}`);
  if (p.phone) keys.push(`phone:${p.phone}`);
  if (last && p.dob) keys.push(`last+dob:${last}|${p.dob}`);
  if (last && p.postal) keys.push(`last+postal:${last}|${p.postal}`);
  if (last && p.firstCanonical) keys.push(`last+first:${last}|${p.firstCanonical[0]}`);
  return keys;
}

function nameSimilarity(a: Prepared, b: Prepared): { score: number; first: number; note?: string } {
  const first =
    a.firstCanonical && a.firstCanonical === b.firstCanonical ? 1 : jaroWinkler(a.first, b.first);
  const straight = 0.4 * first + 0.6 * jaroWinkler(a.last, b.last);
  // First and last name typed in the wrong boxes.
  const swapped = 0.4 * jaroWinkler(a.first, b.last) + 0.6 * jaroWinkler(a.last, b.first);
  if (swapped > straight + 0.05 && swapped >= 0.9) return { score: swapped, first: swapped, note: 'first and last names swapped' };
  const nickname = a.first !== b.first && a.firstCanonical === b.firstCanonical && !!a.firstCanonical;
  return { score: straight, first, note: nickname ? 'nickname of the same first name' : undefined };
}

/**
 * Scores how likely two records are the same person (0–1).
 * Weights apply only to fields both records have, so a missing phone
 * neither helps nor hurts. A conflicting date of birth caps the score:
 * same name + different birthday is usually two people.
 */
export function scorePair(
  ra: ContactRecord,
  rb: ContactRecord,
  nicknames: MatchSettings['nicknames'] = DEFAULT_PROFILE.nicknames
): Omit<DuplicatePair, 'level' | 'key'> {
  const a = prepare(ra, nicknames);
  const b = prepare(rb, nicknames);
  const reasons: string[] = [];
  let weighted = 0;
  let weightTotal = 0;

  const name = nameSimilarity(a, b);
  weighted += 0.35 * name.score;
  weightTotal += 0.35;
  const exactName = a.first === b.first && a.last === b.last;
  if (exactName) reasons.push('same name');
  else if (name.score >= 0.85) reasons.push('similar name');
  if (name.note) reasons.push(name.note);

  // A match adds the full weight. A mismatch counts against the pair, but
  // for email and phone only half as much: people often have a personal and
  // a work address, or a new number, so a different email is weak evidence.
  const compare = (x: string, y: string, weight: number, label: string, mismatchWeight = weight) => {
    if (!x || !y) return;
    if (x === y) {
      weighted += weight;
      weightTotal += weight;
      reasons.push(`same ${label}`);
    } else {
      weightTotal += mismatchWeight;
      reasons.push(`different ${label}`);
    }
  };
  compare(a.email, b.email, 0.3, 'email', 0.15);
  compare(a.phone, b.phone, 0.2, 'phone', 0.1);
  compare(a.dob, b.dob, 0.15, 'date of birth');
  compare(a.postal, b.postal, 0.05, 'postal code');

  let score = weightTotal ? weighted / weightTotal : 0;

  const dobConflict = a.dob && b.dob && a.dob !== b.dob;
  if (dobConflict) {
    score = Math.min(score, 0.6);
  }
  // Names that are not close are not the same person, even with a shared
  // family email or phone (parent and child, siblings). The first name must
  // be close on its own: same surname + same household is a family, not a duplicate.
  if (name.score < 0.75 || name.first < 0.8) {
    score = Math.min(score, 0.6);
    reasons.push('names differ');
  }

  return { a: ra.id, b: rb.id, score: Math.round(score * 1000) / 1000, reasons };
}

/**
 * Finds duplicate pairs, skipping pairs a person already marked "not a duplicate".
 * `onProgress` is called as blocks are compared (and once at the end with done === total),
 * so a long run in a Web Worker can show how far it has got.
 */
export function findDuplicatePairs(
  records: ContactRecord[],
  dismissed: ReadonlySet<string> = new Set(),
  settings: MatchSettings = DEFAULT_PROFILE,
  onProgress?: (done: number, total: number) => void
): DuplicatePair[] {
  const prepared = records.map((r) => prepare(r, settings.nicknames));
  const byId = new Map(records.map((r) => [r.id, r]));
  const blocks = new Map<string, string[]>();
  for (const p of prepared) {
    for (const key of blockingKeys(p)) {
      const ids = blocks.get(key) ?? [];
      ids.push(p.id);
      blocks.set(key, ids);
    }
  }

  const comparable = [...blocks.values()].filter((ids) => ids.length >= 2 && ids.length <= MAX_BLOCK_SIZE);
  const seen = new Set<string>();
  const pairs: DuplicatePair[] = [];
  let done = 0;
  for (const ids of comparable) {
    if (onProgress && done % PROGRESS_EVERY === 0) onProgress(done, comparable.length);
    done++;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = pairKey(ids[i], ids[j]);
        if (seen.has(key) || dismissed.has(key)) continue;
        seen.add(key);
        const result = scorePair(byId.get(ids[i])!, byId.get(ids[j])!, settings.nicknames);
        if (result.score >= settings.possibleThreshold) {
          pairs.push({ ...result, key, level: result.score >= settings.likelyThreshold ? 'likely' : 'possible' });
        }
      }
    }
  }
  onProgress?.(comparable.length, comparable.length);
  return pairs.sort((x, y) => y.score - x.score);
}

/** Joins overlapping pairs (A~B, B~C) into one group using union–find. */
export function groupPairs(pairs: DuplicatePair[]): DuplicateGroup[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  for (const { a, b } of pairs) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  }

  const groups = new Map<string, DuplicateGroup>();
  for (const pair of pairs) {
    const root = find(pair.a);
    const group = groups.get(root) ?? { id: root, recordIds: [], pairs: [], level: 'possible', bestScore: 0 };
    group.pairs.push(pair);
    for (const id of [pair.a, pair.b]) if (!group.recordIds.includes(id)) group.recordIds.push(id);
    if (pair.score > group.bestScore) group.bestScore = pair.score;
    if (pair.level === 'likely') group.level = 'likely';
    groups.set(root, group);
  }
  for (const g of groups.values()) g.recordIds.sort(compareIds);
  return [...groups.values()].sort((x, y) => y.bestScore - x.bestScore);
}
