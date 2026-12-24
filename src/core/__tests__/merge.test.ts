import { describe, expect, it } from 'vitest';
import { planBatchMerge } from '../batchMerge';
import { generateDemoRecords } from '../demoData';
import { findDuplicatePairs, groupPairs } from '../duplicates';
import { isStandardFormat, proposeMerge, sameValueKey, type FieldChoice } from '../merge';
import { initialState, reducer } from '../store';
import { validateAll } from '../rules';
import { CONTACT_FIELDS, type ContactField, type ContactRecord } from '../types';
import { makeRecord, REFERENCE_DATE } from './fixtures';

const choicesFor = (records: ContactRecord[]) =>
  Object.fromEntries(proposeMerge(records).map((c) => [c.field, c])) as Record<ContactField, FieldChoice>;

const OLDER = '2026-01-01T00:00:00Z';
const NEWER = '2026-11-01T00:00:00Z';
const NEWEST = '2026-12-01T00:00:00Z';

describe('sameValueKey', () => {
  it('treats different spellings of the same value as one value', () => {
    expect(sameValueKey('firstName', 'NOAH')).toBe(sameValueKey('firstName', ' Noah '));
    expect(sameValueKey('lastName', 'Mac  Donald')).toBe(sameValueKey('lastName', 'mac donald'));
    expect(sameValueKey('phone', '902.555.0123')).toBe(sameValueKey('phone', '(902) 555-0123'));
    expect(sameValueKey('phone', '+1 902 555 0123')).toBe(sameValueKey('phone', '9025550123'));
    expect(sameValueKey('province', 'Nova Scotia')).toBe(sameValueKey('province', 'NS'));
    expect(sameValueKey('postalCode', 'b2g2w5')).toBe(sameValueKey('postalCode', 'B2G 2W5'));
    expect(sameValueKey('dateOfBirth', '2003/5/14')).toBe(sameValueKey('dateOfBirth', '2003-05-14'));
    expect(sameValueKey('email', 'Ava.M@Example.ca')).toBe(sameValueKey('email', 'ava.m@example.ca'));
  });

  it('keeps genuinely different values apart', () => {
    expect(sameValueKey('firstName', 'Noah')).not.toBe(sameValueKey('firstName', 'Noam'));
    expect(sameValueKey('phone', '(902) 555-0123')).not.toBe(sameValueKey('phone', '(902) 555-0124'));
    expect(sameValueKey('province', 'NS')).not.toBe(sameValueKey('province', 'NB'));
    // An ambiguous date is not turned into either reading.
    expect(sameValueKey('dateOfBirth', '03/04/2001')).not.toBe(sameValueKey('dateOfBirth', '2001-04-03'));
  });
});

describe('isStandardFormat', () => {
  it.each([
    ['firstName', 'Noah', true],
    ['firstName', 'NOAH', false],
    ['lastName', "O'Brien", true],
    ['lastName', 'macdonald', false],
    ['lastName', 'Mac  Donald', false],
    ['email', 'ava@example.ca', true],
    ['email', 'Ava@Example.ca', false],
    ['phone', '(902) 555-0123', true],
    ['phone', '9025550123', false],
    ['province', 'NS', true],
    ['province', 'Nova Scotia', false],
    ['postalCode', 'B2G 2W5', true],
    ['postalCode', 'b2g2w5', false],
    ['dateOfBirth', '2003-05-14', true],
    ['dateOfBirth', '14/05/2003', false],
    ['city', 'Antigonish', true],
    ['city', ' Antigonish', false],
  ] as const)('%s "%s" → %s', (field, value, expected) => {
    expect(isStandardFormat(field, value)).toBe(expected);
  });

  it('agrees with the validation rules: a standard value raises no formatting issue', () => {
    const record = makeRecord({ firstName: 'NOAH', phone: '9025550123', province: 'Nova Scotia', postalCode: 'b2g2w5' });
    const flagged = new Set(validateAll([record], REFERENCE_DATE).map((i) => i.field));
    for (const field of CONTACT_FIELDS) {
      if (field === 'updatedAt') continue;
      expect(flagged.has(field)).toBe(!isStandardFormat(field, record[field]));
    }
  });
});

describe('proposeMerge: same value written differently', () => {
  it('keeps the standard spelling even when the newest record has another one', () => {
    const older = makeRecord({ id: 'R0226', firstName: 'Noah', updatedAt: OLDER });
    const newer = makeRecord({ id: 'R0300', firstName: 'NOAH', updatedAt: NEWER });
    expect(choicesFor([older, newer]).firstName).toEqual({
      field: 'firstName',
      value: 'Noah',
      fromRecordId: 'R0226',
      rule: 'all agree',
      standardFormat: true,
    });
  });

  it('formats phone, province and postal code the standard way when they mean the same thing', () => {
    const older = makeRecord({ id: 'R1', updatedAt: OLDER });
    const newer = makeRecord({ id: 'R2', phone: '902.555.0123', province: 'Nova Scotia', postalCode: 'b2g2w5', updatedAt: NEWER });
    const c = choicesFor([older, newer]);
    expect(c.phone).toMatchObject({ value: '(902) 555-0123', fromRecordId: 'R1', rule: 'all agree', standardFormat: true });
    expect(c.province).toMatchObject({ value: 'NS', fromRecordId: 'R1', rule: 'all agree', standardFormat: true });
    expect(c.postalCode).toMatchObject({ value: 'B2G 2W5', fromRecordId: 'R1', rule: 'all agree', standardFormat: true });
  });

  it('still lets the newest record decide which value wins, then picks its best spelling', () => {
    // Newest says NOAH, an older record says Noam, the oldest says Noah: the value is Noah (newest), spelled "Noah".
    const records = [
      makeRecord({ id: 'R1', firstName: 'Noah', updatedAt: OLDER }),
      makeRecord({ id: 'R2', firstName: 'Noam', updatedAt: NEWER }),
      makeRecord({ id: 'R3', firstName: 'NOAH', updatedAt: NEWEST }),
    ];
    expect(choicesFor(records).firstName).toMatchObject({ value: 'Noah', fromRecordId: 'R1', rule: 'most recently updated', standardFormat: true });
  });

  it('never prefers formatting over a newer, different value', () => {
    const records = [
      makeRecord({ id: 'R1', program: 'Computer Science', updatedAt: OLDER }),
      makeRecord({ id: 'R2', program: 'NURSING', updatedAt: NEWER }),
    ];
    const program = choicesFor(records).program;
    expect(program).toMatchObject({ value: 'NURSING', fromRecordId: 'R2', rule: 'most recently updated' });
    expect(program.standardFormat).toBeUndefined();
  });

  it('keeps the newest spelling when none is in the standard format', () => {
    const records = [makeRecord({ id: 'R1', firstName: 'noah', updatedAt: OLDER }), makeRecord({ id: 'R2', firstName: 'NOAH', updatedAt: NEWER })];
    const first = choicesFor(records).firstName;
    expect(first).toMatchObject({ value: 'NOAH', fromRecordId: 'R2', rule: 'all agree' });
    expect(first.standardFormat).toBeUndefined();
  });

  it('prefers the newest of several standard spellings', () => {
    const records = [
      makeRecord({ id: 'R1', email: 'ava@example.ca', updatedAt: OLDER }),
      makeRecord({ id: 'R2', email: 'AVA@example.ca', updatedAt: NEWEST }),
      makeRecord({ id: 'R3', email: 'ava@example.ca', updatedAt: NEWER }),
    ];
    expect(choicesFor(records).email).toMatchObject({ value: 'ava@example.ca', fromRecordId: 'R3' });
  });

  it('does not mark a choice when every spelling is identical', () => {
    const c = choicesFor([makeRecord({ id: 'R1', updatedAt: OLDER }), makeRecord({ id: 'R2', updatedAt: NEWER })]);
    expect(Object.values(c).some((choice) => choice.standardFormat)).toBe(false);
  });

  it('only ever keeps a value that is in one of the records, with the meaning of the newest valid one', () => {
    // 300 generated merges with random spellings of a few values.
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const SPELLINGS: Partial<Record<ContactField, string[]>> = {
      firstName: ['Noah', 'NOAH', 'noah', ' Noah', 'Noam', ''],
      phone: ['(902) 555-0123', '9025550123', '902.555.0123', '(902) 555-0124', '555-01', ''],
      province: ['NS', 'Nova Scotia', 'ns', 'NB', 'Atlantis', ''],
      postalCode: ['B2G 2W5', 'b2g2w5', 'B2G-2W5', 'E1C 4B2', ''],
    };
    for (let run = 0; run < 300; run++) {
      const count = 2 + rand(3);
      const records = Array.from({ length: count }, (_, i) => {
        const overrides: Partial<ContactRecord> = { id: `R${i + 1}`, updatedAt: `2026-${String(1 + rand(12)).padStart(2, '0')}-01T00:00:00Z` };
        for (const [field, options] of Object.entries(SPELLINGS)) overrides[field as ContactField] = options[rand(options.length)];
        return makeRecord(overrides);
      });
      const before = proposeMerge(records.map((r) => r)); // same input order
      for (const choice of before) {
        const source = records.find((r) => r.id === choice.fromRecordId)!;
        expect(source[choice.field]).toBe(choice.value);
        if (choice.standardFormat) expect(isStandardFormat(choice.field, choice.value)).toBe(true);
      }
      // The order records arrive in never changes the proposal.
      expect(proposeMerge([...records].reverse())).toEqual(before);
    }
  });
});

describe('merging with the standard-format rule', () => {
  it('no longer makes an already clean survivor worse, and says why in the audit log', () => {
    const records = [
      makeRecord({ id: 'R1', updatedAt: OLDER }),
      makeRecord({ id: 'R2', firstName: 'AVA', phone: '9025550123', province: 'Nova Scotia', program: 'Nursing', updatedAt: NEWER }),
    ];
    const state = reducer(initialState, { type: 'import', fileName: 'x.csv', records, at: NEWEST });
    const next = reducer(state, { type: 'merge', recordIds: ['R1', 'R2'], choices: proposeMerge(records), at: NEWEST });
    expect(next.records).toEqual([{ ...records[0], program: 'Nursing', updatedAt: NEWER }]);
    // Only real changes are logged; the clean spellings were already on R1.
    expect(next.audit.at(-1)!.changes.map((c) => c.field)).toEqual(['program', 'updatedAt']);
    expect(validateAll(next.records, REFERENCE_DATE)).toEqual([]);
  });

  it('names the standard-format choice in the audit source when the text comes from another record', () => {
    const records = [
      makeRecord({ id: 'R1', firstName: 'NOAH', updatedAt: NEWER }),
      makeRecord({ id: 'R2', firstName: 'Noah', updatedAt: OLDER }),
    ];
    const state = reducer(initialState, { type: 'import', fileName: 'x.csv', records, at: NEWEST });
    const next = reducer(state, { type: 'merge', recordIds: ['R1', 'R2'], choices: proposeMerge(records), at: NEWEST });
    expect(next.records[0].firstName).toBe('Noah');
    expect(next.audit.at(-1)!.changes).toContainEqual({ field: 'firstName', from: 'NOAH', to: 'Noah', source: 'R2 (all agree, standard format)' });
  });

  it('does not list another spelling of the kept value as a value to check in the batch review', () => {
    const records = [
      makeRecord({ id: 'R1', firstName: 'Noah', program: 'Computer Science', updatedAt: OLDER }),
      makeRecord({ id: 'R2', firstName: 'NOAH', program: 'Nursing', updatedAt: NEWER }),
      makeRecord({ id: 'R3', firstName: 'noah', program: 'NURSING', updatedAt: NEWEST }),
    ];
    const pairs = findDuplicatePairs(records);
    const [candidate] = planBatchMerge(groupPairs(pairs), records).candidates;
    expect(candidate.conflicts).toEqual([
      { field: 'program', kept: 'NURSING', fromRecordId: 'R3', dropped: ['Computer Science'], agreeing: 2, filled: 3 },
    ]);
    // "Nursing" and "NURSING" are the same value, so 2 of the 3 records back it.
    expect(candidate.confidence.overall).toBe('medium');
  });

  it('fixes the demo merges that used to keep NOAH, LEAH and OMAR', () => {
    const records = generateDemoRecords();
    const byId = new Map(records.map((r) => [r.id, r]));
    const groups = groupPairs(findDuplicatePairs(records));
    const kept = Object.fromEntries(
      groups
        .filter((g) => ['R0226', 'R0016', 'R0057'].includes(g.id))
        .map((g) => [g.id, proposeMerge(g.recordIds.map((id) => byId.get(id)!)).find((c) => c.field === 'firstName')!.value])
    );
    expect(kept).toEqual({ R0226: 'Noah', R0016: 'Leah', R0057: 'Omar' });
  });
});
