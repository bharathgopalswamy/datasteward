import { describe, expect, it } from 'vitest';
import { findDuplicatePairs, groupPairs, LIKELY_THRESHOLD, pairKey, scorePair } from '../duplicates';
import { jaroWinkler, soundex } from '../similarity';
import { makeRecord } from './fixtures';

describe('similarity helpers', () => {
  it('scores typos close to 1 and different names low', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 3);
    expect(jaroWinkler('smith', 'smith')).toBe(1);
    expect(jaroWinkler('smith', 'okafor')).toBeLessThan(0.5);
  });

  it('gives sound-alike names the same Soundex code', () => {
    expect(soundex('Robert')).toBe('R163');
    expect(soundex('Rupert')).toBe('R163');
    expect(soundex('Ashcraft')).toBe('A261');
  });
});

describe('scorePair', () => {
  const ava = makeRecord();

  it('rates an identical person as likely', () => {
    const result = scorePair(ava, makeRecord({ id: 'R0002', firstName: 'AVA' }));
    expect(result.score).toBeGreaterThanOrEqual(LIKELY_THRESHOLD);
    expect(result.reasons).toEqual(expect.arrayContaining(['same name', 'same email', 'same phone']));
  });

  it('understands nicknames and swapped first/last names', () => {
    const bob = makeRecord({ firstName: 'Robert', lastName: 'Chisholm' });
    expect(scorePair(bob, { ...bob, id: 'R2', firstName: 'Bob' }).reasons).toContain('nickname of the same first name');
    expect(scorePair(bob, { ...bob, id: 'R3', firstName: 'Chisholm', lastName: 'Robert' }).reasons).toContain('first and last names swapped');
  });

  it('treats a different email as weak evidence (personal vs work address)', () => {
    const result = scorePair(ava, makeRecord({ id: 'R2', email: 'ava.work@example.com', phone: '' }));
    expect(result.score).toBeGreaterThanOrEqual(0.75);
    expect(result.reasons).toContain('different email');
  });

  it('caps the score when birth dates conflict: same name, different person', () => {
    const result = scorePair(ava, makeRecord({ id: 'R2', dateOfBirth: '1999-01-01' }));
    expect(result.score).toBeLessThanOrEqual(0.6);
  });

  it('does not match family members who share an email and phone', () => {
    const result = scorePair(ava, makeRecord({ id: 'R2', firstName: 'Fatima', dateOfBirth: '' }));
    expect(result.score).toBeLessThanOrEqual(0.6);
    expect(result.reasons).toContain('names differ');
  });
});

describe('findDuplicatePairs / groupPairs', () => {
  const records = [
    makeRecord({ id: 'R1' }),
    makeRecord({ id: 'R2', lastName: 'MacDonlad' }),
    makeRecord({ id: 'R3', email: 'ava.m@example.com', phone: '9025550123' }),
    makeRecord({ id: 'R4', firstName: 'Liam', lastName: 'Okafor', email: 'liam@example.com', phone: '(506) 555-0101', dateOfBirth: '2001-01-01', postalCode: 'E1C 4B2', province: 'NB' }),
  ];

  it('finds the copies and ignores the unrelated person', () => {
    const pairs = findDuplicatePairs(records);
    const keys = pairs.map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining([pairKey('R1', 'R2'), pairKey('R1', 'R3')]));
    expect(keys.some((k) => k.includes('R4'))).toBe(false);
  });

  it('skips pairs a reviewer dismissed', () => {
    const pairs = findDuplicatePairs(records, new Set([pairKey('R1', 'R2')]));
    expect(pairs.map((p) => p.key)).not.toContain(pairKey('R1', 'R2'));
  });

  it('joins overlapping pairs into one group', () => {
    const groups = groupPairs(findDuplicatePairs(records));
    expect(groups).toHaveLength(1);
    expect(groups[0].recordIds).toEqual(['R1', 'R2', 'R3']);
    expect(groups[0].level).toBe('likely');
  });

  it('only compares records that share a blocking key', () => {
    // 200 different people with nothing in common: no candidate pairs at all.
    const strangers = Array.from({ length: 200 }, (_, i) =>
      makeRecord({ id: `S${i}`, firstName: `Person${i}`, lastName: `Family${i}`, email: `p${i}@example.com`, phone: '', dateOfBirth: '', postalCode: '' })
    );
    expect(findDuplicatePairs(strangers)).toEqual([]);
  });
});
