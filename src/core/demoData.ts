// Deterministic, entirely fictional demo data: an admissions "inquiries"
// export with the kinds of problems real CRM data has. No real people.
// Emails use reserved example domains; phones use the 555-01xx fictional range.

import { CONTACT_FIELDS, type ContactRecord } from './types';

/** Small seeded random generator (mulberry32) so the demo is the same every time. */
export function seededRandom(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Olivia', 'Liam', 'Emma', 'Noah', 'Ava', 'William', 'Sophia', 'James', 'Amelia', 'Benjamin', 'Chloe', 'Lucas', 'Maya', 'Ethan', 'Priya', 'Arjun', 'Fatima', 'Omar', 'Mei', 'Wei', 'Aisha', 'Daniel', 'Elizabeth', 'Robert', 'Katherine', 'Michael', 'Zoë', 'Mateo', 'Hannah', 'Samuel', 'Grace', 'Isaac', 'Nadia', 'Kofi', 'Leah', 'Thomas', 'Sara', 'Rohan', 'Ella', 'Jacob'];
const LAST = ['MacDonald', 'Smith', 'Campbell', 'Fraser', 'Chisholm', 'MacLean', 'Nguyen', 'Patel', 'Singh', 'Chen', 'Wong', 'Martin', 'Leblanc', 'Gallant', 'Arsenault', 'Murphy', 'Walsh', 'Kelly', 'Brown', 'Wilson', 'Thompson', 'Roy', 'Gagnon', 'Haddad', 'Okafor', 'Mensah', 'Kumar', 'Ahmed', 'Rossi', 'Kowalski', "O'Brien", 'Doucette', 'Boudreau', 'Landry', 'Sullivan', 'Power', 'Pottie', 'Gillis', 'MacIsaac', 'Beaton'];
const PLACES: [string, string, string][] = [
  ['Antigonish', 'NS', 'B2G'], ['Halifax', 'NS', 'B3H'], ['Sydney', 'NS', 'B1P'], ['Truro', 'NS', 'B2N'],
  ['Charlottetown', 'PE', 'C1A'], ['Summerside', 'PE', 'C1N'], ['Moncton', 'NB', 'E1C'], ['Fredericton', 'NB', 'E3B'],
  ["St. John's", 'NL', 'A1C'], ['Toronto', 'ON', 'M5V'], ['Ottawa', 'ON', 'K1P'], ['Calgary', 'AB', 'T2P'],
  ['Vancouver', 'BC', 'V6B'], ['Montréal', 'QC', 'H3A'], ['Winnipeg', 'MB', 'R3C'],
];
const PROGRAMS = ['Computer Science', 'Business Administration', 'Nursing', 'Engineering', 'Human Kinetics', 'Applied Computer Science (MSc)', 'Psychology', 'Education'];
const TERMS = ['Fall 2027', 'Winter 2028', 'Fall 2028'];
const SOURCES = ['Web form', 'Campus tour', 'Education fair', 'Counsellor referral', 'Phone inquiry'];
const POSTAL_LETTERS = 'ABCEGHJKLMNPRSTVWXYZ'.split('');

export interface DemoOptions {
  seed?: number;
  people?: number;
}

/** Builds the demo dataset: clean people, then copies and mistakes layered on top. */
export function generateDemoRecords({ seed = 2026, people = 400 }: DemoOptions = {}): ContactRecord[] {
  const rand = seededRandom(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');

  const base: Omit<ContactRecord, 'id'>[] = [];
  for (let i = 0; i < people; i++) {
    const firstName = pick(FIRST);
    const lastName = pick(LAST);
    const [city, province, fsa] = rand() < 0.7 ? pick(PLACES.slice(0, 9)) : pick(PLACES);
    const year = int(1996, 2009);
    base.push({
      firstName,
      lastName,
      email: `${firstName}.${lastName}${int(1, 999)}@example.${rand() < 0.5 ? 'com' : 'ca'}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ']/g, ''),
      phone: `(${pick(['902', '782', '506', '709', '416', '613', '604'])}) 555-01${pad(int(0, 99))}`,
      dateOfBirth: `${year}-${pad(int(1, 12))}-${pad(int(1, 28))}`,
      city,
      province,
      postalCode: `${fsa} ${int(0, 9)}${pick(POSTAL_LETTERS)}${int(0, 9)}`,
      program: pick(PROGRAMS),
      intakeTerm: pick(TERMS),
      source: pick(SOURCES),
      updatedAt: `2026-${pad(int(1, 11))}-${pad(int(1, 28))}T${pad(int(8, 17))}:${pad(int(0, 59))}:00Z`,
    });
  }

  // Formatting problems a safe fix can clean up.
  const messy = (r: Omit<ContactRecord, 'id'>) => {
    const roll = rand();
    if (roll < 0.06) r.firstName = r.firstName.toUpperCase();
    else if (roll < 0.1) r.lastName = `  ${r.lastName.toLowerCase()}`;
    else if (roll < 0.16) r.phone = r.phone.replace(/\D/g, '');
    else if (roll < 0.2) r.phone = `+1 ${r.phone.replace(/[()]/g, '').replace(' ', '-')}`;
    else if (roll < 0.25) r.postalCode = r.postalCode.replace(' ', '').toLowerCase();
    else if (roll < 0.3) r.province = { NS: 'Nova Scotia', PE: 'PEI', NB: 'New Brunswick', NL: 'Newfoundland', ON: 'Ontario' }[r.province] ?? r.province;
    else if (roll < 0.34) r.email = ` ${r.email.replace(/^./, (c) => c.toUpperCase())}`;
    else if (roll < 0.37) {
      const [y, m, d] = r.dateOfBirth.split('-');
      r.dateOfBirth = `${m}/${d}/${y}`; // ambiguous when the day is 12 or less
    } else if (roll < 0.4) r.city = `${r.city} `;
  };
  base.forEach(messy);

  // Problems a person has to resolve.
  const broken = (r: Omit<ContactRecord, 'id'>) => {
    const roll = rand();
    if (roll < 0.015) r.email = r.email.replace('@', ' at ');
    else if (roll < 0.03) r.email = '';
    else if (roll < 0.042) r.phone = '555-0199';
    else if (roll < 0.054) r.postalCode = 'B2G 2W';
    else if (roll < 0.064) r.postalCode = 'M5V 2T6'; // Ontario code on an Atlantic address
    else if (roll < 0.072) r.dateOfBirth = '2031-02-11';
    else if (roll < 0.08) r.province = 'Cape Breton';
  };
  base.forEach(broken);

  // Duplicates: the same person entering the funnel again, slightly differently.
  const NICK: Record<string, string> = { William: 'Will', Elizabeth: 'Liz', Robert: 'Bob', Katherine: 'Kate', Michael: 'Mike', James: 'Jim', Daniel: 'Dan', Samuel: 'Sam', Thomas: 'Tom', Benjamin: 'Ben', Jacob: 'Jake' };
  const typo = (s: string) => {
    if (s.length < 4) return s;
    const i = int(1, s.length - 2);
    return s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2);
  };
  const copies: Omit<ContactRecord, 'id'>[] = [];
  const duplicateCount = Math.round(people * 0.12);
  for (let i = 0; i < duplicateCount; i++) {
    const original = base[int(0, base.length - 1)];
    const copy = { ...original };
    const kind = i % 6;
    if (kind === 0) copy.firstName = NICK[original.firstName.trim()] ?? typo(original.firstName);
    else if (kind === 1) copy.lastName = typo(original.lastName.trim());
    else if (kind === 2) [copy.firstName, copy.lastName] = [original.lastName, original.firstName];
    else if (kind === 3) {
      copy.email = original.email.replace('@example.', '.work@example.');
      copy.phone = '';
    } else if (kind === 4) {
      copy.phone = '';
      copy.dateOfBirth = '';
      copy.lastName = typo(original.lastName.trim());
    }
    else copy.firstName = original.firstName.toUpperCase();
    copy.source = pick(SOURCES);
    copy.program = rand() < 0.5 ? original.program : pick(PROGRAMS);
    copy.updatedAt = `2026-${pad(int(1, 11))}-${pad(int(1, 28))}T${pad(int(8, 17))}:${pad(int(0, 59))}:00Z`;
    copies.push(copy);
  }

  // Look-alikes that are NOT duplicates: same name, different person.
  for (let i = 0; i < 6; i++) {
    const original = base[int(0, base.length - 1)];
    copies.push({
      ...original,
      email: `${original.firstName[0]}${original.lastName}${int(1000, 9999)}@example.ca`.toLowerCase().replace(/[^a-z0-9@.]/g, ''),
      phone: `(902) 555-01${pad(int(0, 99))}`,
      dateOfBirth: `${int(1996, 2009)}-${pad(int(1, 12))}-${pad(int(1, 28))}`,
    });
  }

  // Shuffle so duplicates are not next to their originals.
  const all = [...base, ...copies];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.map((r, i) => ({ id: `R${String(i + 1).padStart(4, '0')}`, ...r }));
}

export function demoCsvHeaders(): string[] {
  return ['First Name', 'Last Name', 'Email Address', 'Mobile', 'Birthdate', 'City', 'Province', 'Postal Code', 'Program of Interest', 'Intake Term', 'Lead Source', 'Last Modified'];
}

export function demoRows(records: ContactRecord[]): string[][] {
  return records.map((r) => CONTACT_FIELDS.map((f) => r[f]));
}
