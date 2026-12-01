// Pure normalisation helpers. Each returns the cleaned value, or null when
// the input cannot be cleaned safely and a person has to look at it.

export const collapseSpaces = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Title-cases names typed in ALL CAPS or all lower case ("o'BRIEN" stays for review). */
export function normalizeName(value: string): string {
  const text = collapseSpaces(value);
  const hasLetters = /[a-z]/i.test(text);
  const isSingleCase = text === text.toUpperCase() || text === text.toLowerCase();
  if (!hasLetters || !isSingleCase) return text;
  return text.toLowerCase().replace(/(^|[\s\-'’])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

// Practical check (not the full RFC 5322 grammar): one @, a dot in the
// domain, no spaces, no consecutive dots.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
export const isValidEmail = (value: string) => EMAIL_PATTERN.test(value) && !value.includes('..');

/**
 * North American (NANP) phone numbers, formatted "(902) 555-0123".
 * Accepts any punctuation and an optional leading 1 / +1.
 * Area code and exchange cannot start with 0 or 1.
 */
export function normalizePhone(value: string): string | null {
  let digits = value.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/**
 * Canadian postal codes, formatted "B2G 2W5". Letters D, F, I, O, Q and U are
 * never used; W and Z never appear first.
 */
export function normalizePostalCode(value: string): string | null {
  const compact = value.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(compact)) return null;
  return `${compact.slice(0, 3)} ${compact.slice(3)}`;
}

export const PROVINCES: Record<string, string> = {
  AB: 'Alberta',
  BC: 'British Columbia',
  MB: 'Manitoba',
  NB: 'New Brunswick',
  NL: 'Newfoundland and Labrador',
  NS: 'Nova Scotia',
  NT: 'Northwest Territories',
  NU: 'Nunavut',
  ON: 'Ontario',
  PE: 'Prince Edward Island',
  QC: 'Quebec',
  SK: 'Saskatchewan',
  YT: 'Yukon',
};

const PROVINCE_ALIASES: Record<string, string> = {
  pei: 'PE',
  'p.e.i.': 'PE',
  nfld: 'NL',
  newfoundland: 'NL',
  'québec': 'QC',
  que: 'QC',
  'b.c.': 'BC',
  'n.s.': 'NS',
  yukon: 'YT',
  'yukon territory': 'YT',
};

/** Two-letter province/territory code from a code, a full name or a common alias. */
export function normalizeProvince(value: string): string | null {
  const text = collapseSpaces(value);
  if (!text) return null;
  const upper = text.toUpperCase();
  if (PROVINCES[upper]) return upper;
  const lower = text.toLowerCase();
  const byName = Object.entries(PROVINCES).find(([, name]) => name.toLowerCase() === lower);
  if (byName) return byName[0];
  return PROVINCE_ALIASES[lower] ?? null;
}

// First letter of a postal code → province/territory (Canada Post's FSA regions).
const POSTAL_REGION: Record<string, string[]> = {
  A: ['NL'], B: ['NS'], C: ['PE'], E: ['NB'],
  G: ['QC'], H: ['QC'], J: ['QC'],
  K: ['ON'], L: ['ON'], M: ['ON'], N: ['ON'], P: ['ON'],
  R: ['MB'], S: ['SK'], T: ['AB'], V: ['BC'],
  X: ['NT', 'NU'], Y: ['YT'],
};

export function postalMatchesProvince(postalCode: string, province: string): boolean {
  return POSTAL_REGION[postalCode[0]]?.includes(province) ?? false;
}

export type DateResult =
  | { kind: 'iso'; value: string }
  | { kind: 'ambiguous'; options: string[] }
  | { kind: 'invalid' };

const pad = (n: number) => String(n).padStart(2, '0');

function isoIfReal(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Converts a date to ISO 8601 (YYYY-MM-DD) only when it is unambiguous.
 * "03/04/2001" could be 3 April or 4 March, so it is reported as ambiguous
 * and left for a person instead of guessed.
 */
export function parseDate(value: string): DateResult {
  const text = value.trim();

  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (match) {
    const iso = isoIfReal(+match[1], +match[2], +match[3]);
    return iso ? { kind: 'iso', value: iso } : { kind: 'invalid' };
  }

  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  if (match) {
    const [a, b, y] = [+match[1], +match[2], +match[3]];
    const monthFirst = isoIfReal(y, a, b);
    const dayFirst = isoIfReal(y, b, a);
    const options = [...new Set([monthFirst, dayFirst].filter((x): x is string => x !== null))];
    if (options.length === 1) return { kind: 'iso', value: options[0] };
    if (options.length === 2) return { kind: 'ambiguous', options };
  }

  return { kind: 'invalid' };
}

/** Whole years between an ISO birth date and a reference date. */
export function ageOn(isoBirthDate: string, reference: Date): number {
  const [y, m, d] = isoBirthDate.split('-').map(Number);
  let age = reference.getUTCFullYear() - y;
  const beforeBirthday =
    reference.getUTCMonth() + 1 < m || (reference.getUTCMonth() + 1 === m && reference.getUTCDate() < d);
  if (beforeBirthday) age--;
  return age;
}
