import { describe, expect, it } from 'vitest';
import { autoMapColumns, rowsToRecords } from '../mapping';

describe('autoMapColumns', () => {
  it('recognises common CRM header names regardless of case and punctuation', () => {
    const mapping = autoMapColumns(['First Name', 'SURNAME', 'E-mail', 'Mobile Phone', 'DOB', 'Zip', 'Lead_Source', 'Notes']);
    expect(mapping).toMatchObject({ firstName: 0, lastName: 1, email: 2, phone: 3, dateOfBirth: 4, postalCode: 5, source: 6 });
  });
});

describe('rowsToRecords', () => {
  it('maps rows to records with stable IDs and reports unmapped / missing columns', () => {
    const result = rowsToRecords([
      ['First Name', 'Last Name', 'Email', 'Favourite Colour'],
      ['Ava', 'Smith', 'ava@example.com', 'blue'],
      ['Liam', 'Chen'],
    ]);
    expect(result.records).toHaveLength(2);
    expect(result.records[0]).toMatchObject({ id: 'R0001', firstName: 'Ava', email: 'ava@example.com', phone: '' });
    expect(result.records[1]).toMatchObject({ id: 'R0002', email: '' });
    expect(result.unmappedHeaders).toEqual(['Favourite Colour']);
    expect(result.missingFields).toContain('phone');
  });

  it('refuses a file without name or email columns', () => {
    expect(() => rowsToRecords([['a', 'b'], ['1', '2']])).toThrow(/No name or email column/);
  });

  it('refuses an empty file', () => {
    expect(() => rowsToRecords([])).toThrow(/empty/);
  });
});
