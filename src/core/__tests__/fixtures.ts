import type { ContactRecord } from '../types';

/** A clean, fictional record; override what each test needs. */
export function makeRecord(overrides: Partial<ContactRecord> = {}): ContactRecord {
  return {
    id: 'R0001',
    firstName: 'Ava',
    lastName: 'MacDonald',
    email: 'ava.macdonald@example.ca',
    phone: '(902) 555-0123',
    dateOfBirth: '2003-05-14',
    city: 'Antigonish',
    province: 'NS',
    postalCode: 'B2G 2W5',
    program: 'Computer Science',
    intakeTerm: 'Fall 2027',
    source: 'Web form',
    updatedAt: '2026-10-01T10:00:00Z',
    ...overrides,
  };
}

export const REFERENCE_DATE = new Date('2026-12-01T00:00:00Z');
