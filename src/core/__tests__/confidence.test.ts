import { describe, expect, it } from 'vitest';
import { confidenceNote, disagreementHint, fieldConfidence, mergeConfidence } from '../confidence';
import { generateDemoRecords } from '../demoData';
import { findDuplicatePairs, groupPairs } from '../duplicates';
import { NOT_CONFLICTS, proposeMerge, type FieldChoice } from '../merge';
import { CONTACT_FIELDS, type ContactField, type ContactRecord } from '../types';
import { makeRecord } from './fixtures';

const OLD = '2026-01-01T00:00:00Z';
const MID = '2026-06-01T00:00:00Z';
const NEW = '2026-11-01T00:00:00Z';

const confidenceOf = (records: ContactRecord[], field: ContactField) => {
  const choice = proposeMerge(records).find((c) => c.field === field)!;
  return fieldConfidence(choice, records);
};

describe('fieldConfidence', () => {
  it('is high when every record holds the same value, even written differently', () => {
    const records = [
      makeRecord({ id: 'R1', phone: '902-555-0123', updatedAt: OLD }),
      makeRecord({ id: 'R2', phone: '(902) 555-0123', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'phone')).toEqual({ field: 'phone', level: 'high', agreeing: 2, filled: 2, reason: 'All 2 records agree.' });
  });

  it('is high when only one record has a value', () => {
    const records = [makeRecord({ id: 'R1', city: '', updatedAt: NEW }), makeRecord({ id: 'R2', city: 'Halifax', updatedAt: OLD })];
    expect(confidenceOf(records, 'city')).toMatchObject({ level: 'high', agreeing: 1, filled: 1, reason: 'Only R2 has a value.' });
  });

  it('is high for a field that is empty in every record', () => {
    const records = [makeRecord({ id: 'R1', city: '' }), makeRecord({ id: 'R2', city: '  ' })];
    expect(confidenceOf(records, 'city')).toMatchObject({ level: 'high', agreeing: 0, filled: 0, reason: 'Empty in every record.' });
  });

  it('is high for fields where the newest value is right by definition', () => {
    const records = [
      makeRecord({ id: 'R1', source: 'Web form', updatedAt: OLD }),
      makeRecord({ id: 'R2', source: 'Phone inquiry', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'source')).toMatchObject({ level: 'high', agreeing: 1, filled: 2 });
    expect(confidenceOf(records, 'updatedAt')).toMatchObject({ level: 'high', agreeing: 1, filled: 2 });
  });

  it('is low when two records disagree and the newest wins alone', () => {
    const records = [
      makeRecord({ id: 'R1', program: 'Computer Science', updatedAt: OLD }),
      makeRecord({ id: 'R2', program: 'Nursing', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'program')).toEqual({
      field: 'program',
      level: 'low',
      agreeing: 1,
      filled: 2,
      reason: 'The records disagree and the newest value was kept; 1 of 2 records hold this value.',
    });
  });

  it('is low when the newest record outvotes an older majority', () => {
    // Two older records say Computer Science; the newest says Nursing and wins by the newest-wins rule.
    const records = [
      makeRecord({ id: 'R1', program: 'Computer Science', updatedAt: OLD }),
      makeRecord({ id: 'R2', program: 'computer science', updatedAt: MID }),
      makeRecord({ id: 'R3', program: 'Nursing', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'program')).toMatchObject({ level: 'low', agreeing: 1, filled: 3 });
  });

  it('is medium when most records back the kept value (by meaning, not spelling)', () => {
    const records = [
      makeRecord({ id: 'R1', program: 'Computer Science', updatedAt: OLD }),
      makeRecord({ id: 'R2', program: 'NURSING', updatedAt: MID }),
      makeRecord({ id: 'R3', program: 'Nursing', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'program')).toMatchObject({
      level: 'medium',
      agreeing: 2,
      filled: 3,
      reason: 'The records disagree; 2 of 3 records hold this value.',
    });
  });

  it('is low at exactly half: a tie is not a majority', () => {
    const records = [
      makeRecord({ id: 'R1', program: 'Computer Science', updatedAt: OLD }),
      makeRecord({ id: 'R2', program: 'Computer Science', updatedAt: OLD }),
      makeRecord({ id: 'R3', program: 'Nursing', updatedAt: MID }),
      makeRecord({ id: 'R4', program: 'Nursing', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'program')).toMatchObject({ level: 'low', agreeing: 2, filled: 4 });
  });

  it('is medium for the only valid value', () => {
    const records = [
      makeRecord({ id: 'R1', email: 'ava.macdonald@example.ca', updatedAt: OLD }),
      makeRecord({ id: 'R2', email: 'ava.macdonald@', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'email')).toMatchObject({
      level: 'medium',
      agreeing: 1,
      filled: 2,
      reason: 'The other values are not valid; 1 of 2 records hold this value.',
    });
  });

  it('is medium, not low, when the valid values agree and the others are invalid', () => {
    const records = [
      makeRecord({ id: 'R1', email: 'ava@example.ca', updatedAt: OLD }),
      makeRecord({ id: 'R2', email: 'AVA@example.ca', updatedAt: OLD }),
      makeRecord({ id: 'R3', email: 'ava@', updatedAt: MID }),
      makeRecord({ id: 'R4', email: 'ava@@example', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'email')).toMatchObject({ level: 'medium', agreeing: 2, filled: 4 });
  });

  it('marks a value the reviewer picked as reviewed, and still counts its support', () => {
    const records = [
      makeRecord({ id: 'R1', program: 'Computer Science', updatedAt: OLD }),
      makeRecord({ id: 'R2', program: 'Nursing', updatedAt: NEW }),
    ];
    const choice: FieldChoice = { field: 'program', value: 'Computer Science', fromRecordId: 'R1', rule: 'reviewer choice' };
    expect(fieldConfidence(choice, records)).toMatchObject({
      level: 'reviewed',
      agreeing: 1,
      filled: 2,
      reason: 'Chosen by the reviewer; 1 of 2 records hold this value.',
    });
  });
});

describe('mergeConfidence', () => {
  const records = [
    makeRecord({ id: 'R1', lastName: 'MacDonald', program: 'Computer Science', email: 'ava@example.ca', updatedAt: OLD }),
    makeRecord({ id: 'R2', lastName: 'MacDonald', program: 'Nursing', email: 'ava@', updatedAt: MID }),
    makeRecord({ id: 'R3', lastName: 'MacDonlad', program: 'Nursing', email: 'ava@example.ca', updatedAt: NEW }),
  ];

  it('takes the lowest field level and lists the fields to check, lowest first', () => {
    const result = mergeConfidence(proposeMerge(records), records);
    expect(result.overall).toBe('low');
    // Last name: the newest typo wins alone (low). Email: valid values agree, one invalid (medium). Program: 2 of 3 (medium).
    expect(result.toCheck.map((f) => [f.field, f.level])).toEqual([
      ['lastName', 'low'],
      ['email', 'medium'],
      ['program', 'medium'],
    ]);
    expect(result.fields).toHaveLength(CONTACT_FIELDS.length);
  });

  it('does not let a reviewed field lower the overall level', () => {
    const choices = proposeMerge(records).map((c): FieldChoice =>
      c.field === 'lastName' ? { field: 'lastName', value: 'MacDonald', fromRecordId: 'R1', rule: 'reviewer choice' } : c
    );
    const result = mergeConfidence(choices, records);
    expect(result.overall).toBe('medium');
    expect(result.toCheck.map((f) => f.field)).toEqual(['email', 'program']);
  });

  it('is high for records that only differ in how they are written', () => {
    const same = [
      makeRecord({ id: 'R1', firstName: 'NOAH', phone: '9025550123', updatedAt: OLD }),
      makeRecord({ id: 'R2', firstName: 'Noah', phone: '(902) 555-0123', updatedAt: NEW }),
    ];
    expect(mergeConfidence(proposeMerge(same), same)).toMatchObject({ overall: 'high', toCheck: [] });
  });

  it('holds its invariants on every duplicate group in the demo data', () => {
    const demo = generateDemoRecords();
    const byId = new Map(demo.map((r) => [r.id, r]));
    const groups = groupPairs(findDuplicatePairs(demo));
    expect(groups.length).toBeGreaterThan(20);
    const overall = new Set<string>();
    const levels = new Set<string>();
    let hinted = 0;
    for (const g of groups) {
      const rs = g.recordIds.map((id) => byId.get(id)!);
      const choices = proposeMerge(rs);
      const result = mergeConfidence(choices, rs);
      overall.add(result.overall);
      for (const [i, f] of result.fields.entries()) {
        const c = choices[i];
        levels.add(f.level);
        if (f.hint) hinted++;
        if (f.hint) expect(['medium', 'low']).toContain(f.level);
        expect(f.agreeing).toBeLessThanOrEqual(f.filled);
        expect(f.filled).toBeLessThanOrEqual(rs.length);
        // A value picked only because it is the newest is never reported as certain.
        if (c.rule === 'most recently updated' && !NOT_CONFLICTS.has(c.field)) expect(f.level).not.toBe('high');
        // Everything is backed by every record → high.
        if (f.filled > 0 && f.agreeing === f.filled) expect(f.level).toBe('high');
      }
      expect(result.toCheck.every((f) => f.level === 'low' || f.level === 'medium')).toBe(true);
      expect(result.overall === 'high').toBe(result.toCheck.length === 0);
    }
    // Most demo duplicates are pairs, so a disagreement there can't have a majority: low.
    expect([...overall].sort()).toEqual(['high', 'low']);
    expect([...levels].sort()).toEqual(['high', 'low', 'medium']);
    // The demo's typos, nicknames and swapped names are recognised.
    expect(hinted).toBeGreaterThan(20);
  });
});

describe('disagreementHint', () => {
  it('spots a first/last name swap in either name field', () => {
    const records = [
      makeRecord({ id: 'R1', firstName: 'Sara', lastName: 'Landry', updatedAt: OLD }),
      makeRecord({ id: 'R2', firstName: 'Landry', lastName: 'Sara', updatedAt: NEW }),
    ];
    const hint = 'First and last name look swapped in one of the records; check both fields.';
    expect(confidenceOf(records, 'firstName')).toMatchObject({ level: 'low', hint });
    expect(confidenceOf(records, 'lastName')).toMatchObject({ level: 'low', hint });
  });

  it('spots a nickname of the same first name', () => {
    const records = [makeRecord({ id: 'R1', firstName: 'Daniel', updatedAt: OLD }), makeRecord({ id: 'R2', firstName: 'Dan', updatedAt: NEW })];
    expect(confidenceOf(records, 'firstName')).toMatchObject({ level: 'low', hint: 'Daniel and Dan are forms of the same first name.' });
  });

  it('spots a likely typo, including when the newest value is the typo', () => {
    const records = [
      makeRecord({ id: 'R1', lastName: 'MacDonald', updatedAt: OLD }),
      makeRecord({ id: 'R2', lastName: 'MacDonlad', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'lastName')).toMatchObject({
      level: 'low',
      hint: 'MacDonald and MacDonlad are spelled almost the same: one may be a typo.',
    });
  });

  it('gives no hint for values that are simply different', () => {
    const records = [
      makeRecord({ id: 'R1', program: 'Engineering', updatedAt: OLD }),
      makeRecord({ id: 'R2', program: 'Human Kinetics', updatedAt: NEW }),
    ];
    expect(confidenceOf(records, 'program').hint).toBeUndefined();
    // Typo hints are for text fields only: two different email addresses are not "a typo".
    expect(disagreementHint('email', 'ava.m@example.ca', [makeRecord({ email: 'ava.n@example.ca' }), makeRecord({ email: 'ava.m@example.ca' })])).toBeUndefined();
  });

  it('gives no hint when nothing disagrees with the kept value', () => {
    expect(disagreementHint('lastName', 'MacDonald', [makeRecord(), makeRecord({ lastName: 'MACDONALD' })])).toBeUndefined();
  });

  it('never adds a hint to a high-confidence or reviewed field', () => {
    const records = [makeRecord({ id: 'R1', firstName: 'Daniel', updatedAt: OLD }), makeRecord({ id: 'R2', firstName: 'Dan', updatedAt: NEW })];
    const reviewed: FieldChoice = { field: 'firstName', value: 'Daniel', fromRecordId: 'R1', rule: 'reviewer choice' };
    expect(fieldConfidence(reviewed, records).hint).toBeUndefined();
  });
});

describe('confidenceNote', () => {
  it('says nothing for high or reviewed, and the level and support otherwise', () => {
    const base = { field: 'program' as const, agreeing: 1, filled: 2, reason: '' };
    expect(confidenceNote({ ...base, level: 'high' })).toBe('');
    expect(confidenceNote({ ...base, level: 'reviewed' })).toBe('');
    expect(confidenceNote({ ...base, level: 'low' })).toBe('low confidence: 1 of 2 records');
    expect(confidenceNote({ ...base, level: 'medium', agreeing: 2, filled: 3 })).toBe('medium confidence: 2 of 3 records');
  });
});
