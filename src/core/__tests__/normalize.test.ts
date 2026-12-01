import { describe, expect, it } from 'vitest';
import {
  ageOn,
  isValidEmail,
  normalizeName,
  normalizePhone,
  normalizePostalCode,
  normalizeProvince,
  parseDate,
  postalMatchesProvince,
} from '../normalize';

describe('normalizeName', () => {
  it('title-cases names typed in one case and collapses spaces', () => {
    expect(normalizeName('  AVA   SMITH ')).toBe('Ava Smith');
    expect(normalizeName("o'brien")).toBe("O'Brien");
    expect(normalizeName('anne-marie')).toBe('Anne-Marie');
  });

  it('leaves mixed-case names alone, so MacDonald is not changed to Macdonald', () => {
    expect(normalizeName('MacDonald')).toBe('MacDonald');
  });
});

describe('isValidEmail', () => {
  it.each(['ava@example.com', 'a.b+tag@mail.example.ca'])('accepts %s', (v) => expect(isValidEmail(v)).toBe(true));
  it.each(['ava at example.com', 'ava@example', 'a..b@example.com', 'ava@@example.com', ''])('rejects %s', (v) =>
    expect(isValidEmail(v)).toBe(false)
  );
});

describe('normalizePhone', () => {
  it.each([
    ['9025550123', '(902) 555-0123'],
    ['+1 902-555-0123', '(902) 555-0123'],
    ['1 (902) 555.0123', '(902) 555-0123'],
  ])('formats %s', (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it('rejects numbers that are too short or have an impossible area code', () => {
    expect(normalizePhone('555-0199')).toBeNull();
    expect(normalizePhone('(102) 555-0123')).toBeNull();
    expect(normalizePhone('(902) 155-0123')).toBeNull();
  });
});

describe('normalizePostalCode', () => {
  it('upper-cases and inserts the space', () => {
    expect(normalizePostalCode('b2g2w5')).toBe('B2G 2W5');
    expect(normalizePostalCode('B2G-2W5')).toBe('B2G 2W5');
  });

  it('rejects letters Canada Post never uses and wrong lengths', () => {
    expect(normalizePostalCode('D2G 2W5')).toBeNull();
    expect(normalizePostalCode('W2G 2W5')).toBeNull();
    expect(normalizePostalCode('B2G 2W')).toBeNull();
    expect(normalizePostalCode('12345')).toBeNull();
  });
});

describe('normalizeProvince / postalMatchesProvince', () => {
  it('accepts codes, full names and common aliases', () => {
    expect(normalizeProvince('ns')).toBe('NS');
    expect(normalizeProvince('Nova Scotia')).toBe('NS');
    expect(normalizeProvince('PEI')).toBe('PE');
    expect(normalizeProvince('Québec')).toBe('QC');
    expect(normalizeProvince('Cape Breton')).toBeNull();
  });

  it('checks the postal code region against the province', () => {
    expect(postalMatchesProvince('B2G 2W5', 'NS')).toBe(true);
    expect(postalMatchesProvince('M5V 2T6', 'NS')).toBe(false);
    expect(postalMatchesProvince('X1A 2P7', 'NU')).toBe(true);
  });
});

describe('parseDate', () => {
  it('accepts ISO dates and rejects impossible ones', () => {
    expect(parseDate('2001-04-03')).toEqual({ kind: 'iso', value: '2001-04-03' });
    expect(parseDate('2001-02-30')).toEqual({ kind: 'invalid' });
  });

  it('converts day/month dates only when the order is certain', () => {
    expect(parseDate('25/12/2001')).toEqual({ kind: 'iso', value: '2001-12-25' });
    expect(parseDate('12/25/2001')).toEqual({ kind: 'iso', value: '2001-12-25' });
  });

  it('reports 03/04/2001 as ambiguous instead of guessing', () => {
    expect(parseDate('03/04/2001')).toEqual({ kind: 'ambiguous', options: ['2001-03-04', '2001-04-03'] });
    expect(parseDate('05/05/2001')).toEqual({ kind: 'iso', value: '2001-05-05' });
  });

  it('rejects text that is not a date', () => {
    expect(parseDate('next spring')).toEqual({ kind: 'invalid' });
  });
});

describe('ageOn', () => {
  it('counts whole years, before and after the birthday', () => {
    const ref = new Date('2026-12-01T00:00:00Z');
    expect(ageOn('2000-12-01', ref)).toBe(26);
    expect(ageOn('2000-12-02', ref)).toBe(25);
  });
});
