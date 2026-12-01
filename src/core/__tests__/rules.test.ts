import { describe, expect, it } from 'vitest';
import { buildQualityReport } from '../quality';
import { recordScore, validateAll, validateRecord } from '../rules';
import { makeRecord, REFERENCE_DATE } from './fixtures';

const rulesFor = (overrides: Parameters<typeof makeRecord>[0]) =>
  validateRecord(makeRecord(overrides), REFERENCE_DATE).map((i) => i.rule);

describe('validateRecord', () => {
  it('finds nothing wrong with a clean record', () => {
    expect(validateRecord(makeRecord(), REFERENCE_DATE)).toEqual([]);
  });

  it('flags empty required fields as errors', () => {
    const issues = validateRecord(makeRecord({ firstName: ' ', email: '' }), REFERENCE_DATE);
    expect(issues.filter((i) => i.rule === 'required').map((i) => i.field)).toEqual(['firstName', 'email']);
    expect(issues.every((i) => i.severity === 'error')).toBe(true);
  });

  it('offers a safe fix for formatting problems', () => {
    const issues = validateRecord(
      makeRecord({ firstName: 'AVA', email: ' Ava@Example.ca', phone: '9025550123', postalCode: 'b2g2w5', province: 'Nova Scotia', city: 'Antigonish ' }),
      REFERENCE_DATE
    );
    const fixes = Object.fromEntries(issues.map((i) => [i.field, i.suggestedValue]));
    expect(fixes).toEqual({
      firstName: 'Ava',
      email: 'ava@example.ca',
      phone: '(902) 555-0123',
      postalCode: 'B2G 2W5',
      province: 'NS',
      city: 'Antigonish',
    });
    expect(issues.every((i) => i.severity === 'warning')).toBe(true);
  });

  it('never offers an automatic fix for problems a person must decide', () => {
    const issues = validateRecord(
      makeRecord({ email: 'ava at example.ca', phone: '555-0199', postalCode: 'B2G 2W', province: 'Cape Breton', dateOfBirth: '03/04/2001' }),
      REFERENCE_DATE
    );
    expect(issues.map((i) => i.rule).sort()).toEqual(['dob-ambiguous', 'email-invalid', 'phone-invalid', 'postal-invalid', 'province-unknown']);
    expect(issues.every((i) => i.suggestedValue === undefined)).toBe(true);
  });

  it('flags a postal code from another province', () => {
    expect(rulesFor({ postalCode: 'M5V 2T6' })).toEqual(['postal-province-mismatch']);
  });

  it('rejects future or implausible birth dates and converts unambiguous ones', () => {
    expect(rulesFor({ dateOfBirth: '2031-02-11' })).toEqual(['dob-implausible']);
    expect(rulesFor({ dateOfBirth: '1900-01-01' })).toEqual(['dob-implausible']);
    const [issue] = validateRecord(makeRecord({ dateOfBirth: '14/05/2003' }), REFERENCE_DATE);
    expect(issue).toMatchObject({ rule: 'dob-format', suggestedValue: '2003-05-14' });
  });
});

describe('scores and quality report', () => {
  it('scores 100 minus 25 per error and 5 per warning, never below 0', () => {
    const issues = validateRecord(makeRecord({ email: '', phone: '9025550123' }), REFERENCE_DATE);
    expect(recordScore(issues)).toBe(70);
    expect(recordScore(Array(5).fill(issues[0]))).toBe(0);
  });

  it('summarises a dataset: clean records, errors, fixable issues, completeness', () => {
    const records = [
      makeRecord(),
      makeRecord({ id: 'R0002', email: '' }),
      makeRecord({ id: 'R0003', phone: '9025550123', program: '' }),
    ];
    const report = buildQualityReport(records, validateAll(records, REFERENCE_DATE));
    expect(report).toMatchObject({ totalRecords: 3, cleanRecords: 1, recordsWithErrors: 1, errorCount: 1, warningCount: 1, fixableCount: 1, averageScore: 90 });
    expect(report.byRule[0].rule).toBe('required'); // errors listed first
    expect(report.completeness.find((c) => c.field === 'program')).toEqual({ field: 'program', filled: 2, percent: 67 });
  });
});
