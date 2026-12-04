import { nameKey } from './similarity';
import { CONTACT_FIELDS, FIELD_LABELS, type ContactField, type SettingChange, type Severity } from './types';

/**
 * A rule profile is the part of DataSteward a team would want to agree on
 * and share: which checks run, how serious each one is, which fields are
 * required, how sure a duplicate match must be, and extra nicknames.
 *
 * It is plain JSON so it can be exported, reviewed in a pull request or an
 * email, and imported on another machine. Everything that reads it treats it
 * as untrusted input (see `parseProfile`).
 */

/** Every rule the validator can raise. Order is the order shown in the UI. */
export const RULE_IDS = [
  'required',
  'email-invalid',
  'email-format',
  'phone-invalid',
  'phone-format',
  'postal-invalid',
  'postal-format',
  'postal-province-mismatch',
  'province-unknown',
  'province-format',
  'dob-invalid',
  'dob-ambiguous',
  'dob-format',
  'dob-implausible',
  'name-format',
  'whitespace',
] as const;

export type RuleId = (typeof RULE_IDS)[number];

export interface RuleSetting {
  enabled: boolean;
  severity: Severity;
}

export interface RuleProfile {
  /** Format version, so a future change can migrate old files instead of misreading them. */
  version: 1;
  name: string;
  rules: Record<RuleId, RuleSetting>;
  requiredFields: ContactField[];
  /** Plausible age range for a date of birth, in whole years. */
  minAge: number;
  maxAge: number;
  /** Pairs scoring at or above this are "likely" duplicates. */
  likelyThreshold: number;
  /** Pairs below this are not shown at all. */
  possibleThreshold: number;
  /** Extra nickname → formal first name, added to the built-in list. Keys and values are name keys (lower-case letters). */
  nicknames: Record<string, string>;
}

/** Severity each rule has when nobody has changed it. */
export const DEFAULT_SEVERITY: Record<RuleId, Severity> = {
  required: 'error',
  'email-invalid': 'error',
  'email-format': 'warning',
  'phone-invalid': 'error',
  'phone-format': 'warning',
  'postal-invalid': 'error',
  'postal-format': 'warning',
  'postal-province-mismatch': 'warning',
  'province-unknown': 'error',
  'province-format': 'warning',
  'dob-invalid': 'error',
  'dob-ambiguous': 'warning',
  'dob-format': 'warning',
  'dob-implausible': 'error',
  'name-format': 'warning',
  whitespace: 'warning',
};

export const DEFAULT_PROFILE: RuleProfile = {
  version: 1,
  name: 'Default',
  rules: Object.fromEntries(RULE_IDS.map((id) => [id, { enabled: true, severity: DEFAULT_SEVERITY[id] }])) as Record<RuleId, RuleSetting>,
  requiredFields: ['firstName', 'lastName', 'email'],
  minAge: 14,
  maxAge: 100,
  likelyThreshold: 0.9,
  possibleThreshold: 0.75,
  nicknames: {},
};

/** Limits that keep a profile sensible. The UI and `parseProfile` both use them. */
export const PROFILE_LIMITS = {
  /** Below this, almost every pair sharing a surname would be shown. */
  minPossibleThreshold: 0.5,
  maxThreshold: 1,
  minAge: 0,
  maxAge: 130,
  maxNicknames: 500,
  maxNameLength: 60,
} as const;

export interface ParseResult {
  profile?: RuleProfile;
  errors: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Checks a profile and returns the problems in plain language, or none.
 * Used for both imported files and the editor, so the two can never disagree.
 */
export function profileErrors(p: RuleProfile): string[] {
  const errors: string[] = [];
  const L = PROFILE_LIMITS;
  if (!p.name.trim()) errors.push('Profile name is empty.');
  if (!(p.possibleThreshold >= L.minPossibleThreshold && p.possibleThreshold <= L.maxThreshold))
    errors.push(`"Possible" threshold must be between ${L.minPossibleThreshold} and ${L.maxThreshold}.`);
  if (!(p.likelyThreshold >= L.minPossibleThreshold && p.likelyThreshold <= L.maxThreshold))
    errors.push(`"Likely" threshold must be between ${L.minPossibleThreshold} and ${L.maxThreshold}.`);
  if (p.likelyThreshold < p.possibleThreshold) errors.push('"Likely" threshold cannot be lower than "possible".');
  if (!Number.isInteger(p.minAge) || !Number.isInteger(p.maxAge) || p.minAge < L.minAge || p.maxAge > L.maxAge)
    errors.push(`Ages must be whole numbers between ${L.minAge} and ${L.maxAge}.`);
  else if (p.minAge >= p.maxAge) errors.push('Minimum age must be lower than maximum age.');
  if (Object.keys(p.nicknames).length > L.maxNicknames) errors.push(`At most ${L.maxNicknames} nicknames.`);
  for (const [nick, formal] of Object.entries(p.nicknames)) {
    if (!nick || !formal || nick !== nameKey(nick) || formal !== nameKey(formal) || nick.length > L.maxNameLength || formal.length > L.maxNameLength)
      errors.push(`Nickname "${nick} = ${formal}" must be letters only.`);
    else if (nick === formal) errors.push(`Nickname "${nick}" maps to itself.`);
  }
  return errors;
}

/**
 * Reads a profile from JSON text. Unknown keys are ignored, missing keys keep
 * their defaults (so an older or hand-written file still loads), and anything
 * of the wrong type is reported instead of silently used.
 */
export function parseProfile(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { errors: ['The file is not valid JSON.'] };
  }
  if (!isObject(raw)) return { errors: ['The file does not contain a rule profile.'] };
  if (raw.version !== undefined && raw.version !== 1) return { errors: [`Unsupported profile version: ${String(raw.version)}.`] };

  const errors: string[] = [];
  const profile: RuleProfile = structuredClone(DEFAULT_PROFILE);

  if (raw.name !== undefined) {
    if (typeof raw.name === 'string') profile.name = raw.name.trim().slice(0, 80);
    else errors.push('"name" must be text.');
  }

  if (raw.rules !== undefined) {
    if (!isObject(raw.rules)) errors.push('"rules" must be an object.');
    else
      for (const [id, setting] of Object.entries(raw.rules)) {
        if (!(RULE_IDS as readonly string[]).includes(id)) {
          errors.push(`Unknown rule "${id}".`);
          continue;
        }
        const current = profile.rules[id as RuleId];
        if (!isObject(setting)) {
          errors.push(`Rule "${id}" must be an object.`);
          continue;
        }
        if (setting.enabled !== undefined) {
          if (typeof setting.enabled === 'boolean') current.enabled = setting.enabled;
          else errors.push(`Rule "${id}": "enabled" must be true or false.`);
        }
        if (setting.severity !== undefined) {
          if (setting.severity === 'error' || setting.severity === 'warning') current.severity = setting.severity;
          else errors.push(`Rule "${id}": severity must be "error" or "warning".`);
        }
      }
  }

  if (raw.requiredFields !== undefined) {
    if (!Array.isArray(raw.requiredFields)) errors.push('"requiredFields" must be a list.');
    else {
      const unknown = raw.requiredFields.filter((f) => !(CONTACT_FIELDS as readonly unknown[]).includes(f));
      if (unknown.length) errors.push(`Unknown required field(s): ${unknown.map(String).join(', ')}.`);
      // Keep the standard field order so two equal profiles compare equal.
      profile.requiredFields = CONTACT_FIELDS.filter((f) => (raw.requiredFields as unknown[]).includes(f));
    }
  }

  for (const key of ['minAge', 'maxAge', 'likelyThreshold', 'possibleThreshold'] as const) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] === 'number' && Number.isFinite(raw[key])) profile[key] = raw[key];
    else errors.push(`"${key}" must be a number.`);
  }

  if (raw.nicknames !== undefined) {
    if (!isObject(raw.nicknames)) errors.push('"nicknames" must be an object like {"raj": "rajesh"}.');
    else {
      const nicknames: Record<string, string> = {};
      for (const [nick, formal] of Object.entries(raw.nicknames)) {
        if (typeof formal !== 'string') {
          errors.push(`Nickname "${nick}" must map to text.`);
          continue;
        }
        nicknames[nameKey(nick)] = nameKey(formal);
      }
      profile.nicknames = nicknames;
    }
  }

  errors.push(...profileErrors(profile));
  return errors.length ? { errors } : { profile, errors };
}

/** Pretty JSON, stable key order, ready to save or diff. */
export function serializeProfile(p: RuleProfile): string {
  const sortedNicknames = Object.fromEntries(Object.entries(p.nicknames).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ ...p, nicknames: sortedNicknames }, null, 2) + '\n';
}

/**
 * Reads "nick = formal" lines (the editor's text box). Blank lines and lines
 * starting with # are skipped. Returns the problems line by line.
 */
export function parseNicknameLines(text: string): { nicknames: Record<string, string>; errors: string[] } {
  const nicknames: Record<string, string> = {};
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const parts = trimmed.split('=');
    const nick = nameKey(parts[0] ?? '');
    const formal = nameKey(parts[1] ?? '');
    if (parts.length !== 2 || !nick || !formal) errors.push(`Line ${index + 1}: write it as "nickname = formal name".`);
    else nicknames[nick] = formal;
  });
  return { nicknames, errors };
}

export const nicknameLines = (nicknames: Record<string, string>) =>
  Object.entries(nicknames)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([nick, formal]) => `${nick} = ${formal}`)
    .join('\n');

const onOff = (s: RuleSetting) => (s.enabled ? `on, ${s.severity}` : 'off');

/** Lists what changed between two profiles, in words a reviewer can read in the audit log. */
export function diffProfiles(before: RuleProfile, after: RuleProfile): SettingChange[] {
  const changes: SettingChange[] = [];
  if (before.name !== after.name) changes.push({ setting: 'Profile name', from: before.name, to: after.name });
  for (const id of RULE_IDS) {
    const a = before.rules[id];
    const b = after.rules[id];
    if (a.enabled !== b.enabled || (b.enabled && a.severity !== b.severity))
      changes.push({ setting: `Rule: ${id}`, from: onOff(a), to: onOff(b) });
  }
  const fields = (list: ContactField[]) => list.map((f) => FIELD_LABELS[f]).join(', ') || '(none)';
  if (fields(before.requiredFields) !== fields(after.requiredFields))
    changes.push({ setting: 'Required fields', from: fields(before.requiredFields), to: fields(after.requiredFields) });
  for (const [key, label] of [
    ['minAge', 'Minimum age'],
    ['maxAge', 'Maximum age'],
    ['likelyThreshold', '"Likely" threshold'],
    ['possibleThreshold', '"Possible" threshold'],
  ] as const) {
    if (before[key] !== after[key]) changes.push({ setting: label, from: String(before[key]), to: String(after[key]) });
  }
  const nicks = new Set([...Object.keys(before.nicknames), ...Object.keys(after.nicknames)]);
  for (const nick of [...nicks].sort()) {
    const a = before.nicknames[nick];
    const b = after.nicknames[nick];
    if (a !== b) changes.push({ setting: `Nickname: ${nick}`, from: a ?? '—', to: b ?? '—' });
  }
  return changes;
}
