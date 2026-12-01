import { describe, expect, it } from 'vitest';
import { generateDemoRecords } from '../demoData';
import { findDuplicatePairs } from '../duplicates';
import { validateAll } from '../rules';
import { REFERENCE_DATE } from './fixtures';

describe('generateDemoRecords', () => {
  it('is deterministic for the same seed', () => {
    expect(generateDemoRecords({ seed: 7, people: 50 })).toEqual(generateDemoRecords({ seed: 7, people: 50 }));
  });

  it('contains realistic problems: formatting, errors and duplicates', () => {
    const records = generateDemoRecords();
    const issues = validateAll(records, REFERENCE_DATE);
    expect(records.length).toBeGreaterThan(400);
    expect(issues.some((i) => i.severity === 'error')).toBe(true);
    expect(issues.some((i) => i.suggestedValue !== undefined)).toBe(true);
    expect(findDuplicatePairs(records).length).toBeGreaterThan(20);
  });

  it('uses only reserved example email domains and fictional 555-01xx numbers', () => {
    for (const r of generateDemoRecords()) {
      if (r.email.includes('@')) expect(r.email).toMatch(/@example\.(com|ca)$/);
      if (r.phone) expect(r.phone.replace(/\D/g, '')).toMatch(/5550[01]\d{2}$|5550199$/);
    }
  });
});
