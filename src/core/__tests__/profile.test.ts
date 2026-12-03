import { describe, expect, it } from 'vitest';
import { findDuplicatePairs, scorePair } from '../duplicates';
import {
  DEFAULT_PROFILE,
  diffProfiles,
  nicknameLines,
  parseNicknameLines,
  parseProfile,
  profileErrors,
  serializeProfile,
  type RuleProfile,
} from '../profile';
import { recordScore, validateRecord } from '../rules';
import { makeRecord, REFERENCE_DATE } from './fixtures';

const withProfile = (patch: Partial<RuleProfile>): RuleProfile => ({ ...structuredClone(DEFAULT_PROFILE), ...patch });
const withRule = (id: keyof RuleProfile['rules'], enabled: boolean, severity: 'error' | 'warning' = DEFAULT_PROFILE.rules[id].severity) =>
  withProfile({ rules: { ...DEFAULT_PROFILE.rules, [id]: { enabled, severity } } });

describe('validation with a rule profile', () => {
  const messy = makeRecord({ phone: '555-01', city: 'Antigonish  ' });

  it('the default profile gives the same results as before profiles existed', () => {
    expect(validateRecord(messy, REFERENCE_DATE, DEFAULT_PROFILE)).toEqual(validateRecord(messy, REFERENCE_DATE));
  });

  it('skips disabled rules', () => {
    const rules = validateRecord(messy, REFERENCE_DATE, withRule('whitespace', false)).map((i) => i.rule);
    expect(rules).toEqual(['phone-invalid']);
  });

  it('uses the severity from the profile, which changes the score', () => {
    const issues = validateRecord(messy, REFERENCE_DATE, withRule('phone-invalid', true, 'warning'));
    expect(issues.find((i) => i.rule === 'phone-invalid')?.severity).toBe('warning');
    expect(recordScore(issues)).toBe(90); // two warnings instead of an error and a warning (70)
  });

  it('uses the profile list of required fields', () => {
    const record = makeRecord({ phone: '', email: '' });
    const required = (p: RuleProfile) => validateRecord(record, REFERENCE_DATE, p).filter((i) => i.rule === 'required').map((i) => i.field);
    expect(required(DEFAULT_PROFILE)).toEqual(['email']);
    expect(required(withProfile({ requiredFields: ['firstName', 'lastName', 'phone'] }))).toEqual(['phone']);
  });

  it('uses the profile age range for implausible dates of birth', () => {
    const fifteen = makeRecord({ dateOfBirth: '2011-06-01' });
    expect(validateRecord(fifteen, REFERENCE_DATE)).toEqual([]);
    expect(validateRecord(fifteen, REFERENCE_DATE, withProfile({ minAge: 16 })).map((i) => i.rule)).toEqual(['dob-implausible']);
  });
});

describe('duplicate matching with a rule profile', () => {
  const a = makeRecord({ id: 'R1', firstName: 'Sasha', lastName: 'Ivanova' });
  const b = makeRecord({ id: 'R2', firstName: 'Aleksandra', lastName: 'Ivanova' });

  it('a team nickname makes two spellings of one person match', () => {
    expect(findDuplicatePairs([a, b])).toEqual([]);
    const pairs = findDuplicatePairs([a, b], new Set(), withProfile({ nicknames: { sasha: 'aleksandra' } }));
    expect(pairs).toHaveLength(1);
    expect(pairs[0].level).toBe('likely');
    expect(pairs[0].reasons).toContain('nickname of the same first name');
  });

  it('thresholds decide which pairs are shown and how they are labelled', () => {
    const c = makeRecord({ id: 'R3', email: 'other@example.ca', phone: '' });
    const score = scorePair(makeRecord({ id: 'R1' }), c).score;
    expect(score).toBeCloseTo(0.786, 3); // same name, DOB and postal code; different email
    const records = [makeRecord({ id: 'R1' }), c];
    expect(findDuplicatePairs(records)[0].level).toBe('possible');
    expect(findDuplicatePairs(records, new Set(), withProfile({ likelyThreshold: 0.78 }))[0].level).toBe('likely');
    expect(findDuplicatePairs(records, new Set(), withProfile({ possibleThreshold: 0.95, likelyThreshold: 0.97 }))).toEqual([]);
  });
});

describe('parseProfile', () => {
  it('round-trips an exported profile', () => {
    const p = withProfile({ name: 'Admissions NS', minAge: 15, nicknames: { sasha: 'aleksandra', raj: 'rajesh' } });
    expect(parseProfile(serializeProfile(p))).toEqual({ profile: p, errors: [] });
  });

  it('fills missing settings with defaults so a short hand-written file works', () => {
    const { profile } = parseProfile('{"name":"Strict phones","rules":{"phone-format":{"severity":"error"}},"nicknames":{"Raj":"Rajesh"}}');
    expect(profile?.rules['phone-format']).toEqual({ enabled: true, severity: 'error' });
    expect(profile?.rules.whitespace).toEqual(DEFAULT_PROFILE.rules.whitespace);
    expect(profile?.likelyThreshold).toBe(0.9);
    expect(profile?.nicknames).toEqual({ raj: 'rajesh' });
  });

  it('keeps required fields in the standard order', () => {
    expect(parseProfile('{"requiredFields":["email","firstName"]}').profile?.requiredFields).toEqual(['firstName', 'email']);
  });

  it('rejects files it cannot trust, with reasons', () => {
    expect(parseProfile('not json').errors).toEqual(['The file is not valid JSON.']);
    expect(parseProfile('[1,2]').errors).toEqual(['The file does not contain a rule profile.']);
    expect(parseProfile('{"version":2}').errors).toEqual(['Unsupported profile version: 2.']);
    const bad = parseProfile(
      '{"rules":{"made-up":{},"whitespace":{"enabled":"yes","severity":"fatal"}},"requiredFields":["shoeSize"],"likelyThreshold":"high"}'
    );
    expect(bad.profile).toBeUndefined();
    expect(bad.errors).toEqual([
      'Unknown rule "made-up".',
      'Rule "whitespace": "enabled" must be true or false.',
      'Rule "whitespace": severity must be "error" or "warning".',
      'Unknown required field(s): shoeSize.',
      '"likelyThreshold" must be a number.',
    ]);
  });

  it('rejects settings that do not make sense together', () => {
    expect(parseProfile('{"likelyThreshold":0.7,"possibleThreshold":0.8}').errors).toEqual(['"Likely" threshold cannot be lower than "possible".']);
    expect(parseProfile('{"possibleThreshold":0.2}').errors[0]).toMatch(/"Possible" threshold must be between/);
    expect(parseProfile('{"minAge":50,"maxAge":40}').errors).toEqual(['Minimum age must be lower than maximum age.']);
    expect(parseProfile('{"nicknames":{"sam":"Sam"}}').errors).toEqual(['Nickname "sam" maps to itself.']);
  });
});

describe('profile helpers', () => {
  it('profileErrors reports a blank name and non-numbers', () => {
    expect(profileErrors(withProfile({ name: ' ', maxAge: Number.NaN }))).toEqual([
      'Profile name is empty.',
      'Ages must be whole numbers between 0 and 130.',
    ]);
  });

  it('reads and writes the nickname text box format', () => {
    const { nicknames, errors } = parseNicknameLines('# team list\nRaj = Rajesh\n\nsasha=aleksandra\nbroken line\n= x');
    expect(nicknames).toEqual({ raj: 'rajesh', sasha: 'aleksandra' });
    expect(errors).toEqual(['Line 5: write it as "nickname = formal name".', 'Line 6: write it as "nickname = formal name".']);
    expect(nicknameLines(nicknames)).toBe('raj = rajesh\nsasha = aleksandra');
  });

  it('diffProfiles lists each changed setting in plain words', () => {
    const after = withProfile({
      rules: { ...DEFAULT_PROFILE.rules, whitespace: { enabled: false, severity: 'warning' }, 'phone-format': { enabled: true, severity: 'error' } },
      requiredFields: ['firstName', 'lastName', 'email', 'phone'],
      likelyThreshold: 0.85,
      nicknames: { raj: 'rajesh' },
    });
    expect(diffProfiles(DEFAULT_PROFILE, after)).toEqual([
      { setting: 'Rule: phone-format', from: 'on, warning', to: 'on, error' },
      { setting: 'Rule: whitespace', from: 'on, warning', to: 'off' },
      { setting: 'Required fields', from: 'First name, Last name, Email', to: 'First name, Last name, Email, Phone' },
      { setting: '"Likely" threshold', from: '0.9', to: '0.85' },
      { setting: 'Nickname: raj', from: '—', to: 'rajesh' },
    ]);
    expect(diffProfiles(DEFAULT_PROFILE, structuredClone(DEFAULT_PROFILE))).toEqual([]);
  });
});
