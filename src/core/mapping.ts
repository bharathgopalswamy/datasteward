import { CONTACT_FIELDS, type ContactField, type ContactRecord } from './types';

// Header names seen in CRM / SIS exports, compared after removing case,
// spaces, underscores and punctuation.
const SYNONYMS: Record<ContactField, string[]> = {
  firstName: ['firstname', 'first', 'givenname', 'fname', 'preferredfirstname'],
  lastName: ['lastname', 'last', 'surname', 'familyname', 'lname'],
  email: ['email', 'emailaddress', 'personalemail', 'mail'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilephone', 'cell', 'telephone'],
  dateOfBirth: ['dateofbirth', 'dob', 'birthdate', 'birthday'],
  city: ['city', 'town', 'mailingcity'],
  province: ['province', 'state', 'provincestate', 'region', 'mailingstate'],
  postalCode: ['postalcode', 'postal', 'zip', 'zipcode', 'postcode', 'mailingpostalcode'],
  program: ['program', 'programofinterest', 'academicprogram', 'major'],
  intakeTerm: ['intaketerm', 'term', 'entryterm', 'startterm', 'intake'],
  source: ['source', 'leadsource', 'origin', 'inquirysource'],
  updatedAt: ['updatedat', 'lastmodified', 'lastmodifieddate', 'modified', 'lastupdated'],
};

const squash = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, '');

export type ColumnMapping = Partial<Record<ContactField, number>>;

/** Guesses which column holds each field. Unknown columns are ignored. */
export function autoMapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  headers.forEach((header, index) => {
    const key = squash(header);
    for (const field of CONTACT_FIELDS) {
      if (mapping[field] === undefined && SYNONYMS[field].includes(key)) {
        mapping[field] = index;
        return;
      }
    }
  });
  return mapping;
}

export interface ImportResult {
  records: ContactRecord[];
  mapping: ColumnMapping;
  unmappedHeaders: string[];
  missingFields: ContactField[];
}

/** Turns parsed CSV rows (first row = headers) into contact records. */
export function rowsToRecords(rows: string[][], idPrefix = 'R'): ImportResult {
  if (rows.length === 0) throw new Error('The file is empty.');
  const [headers, ...data] = rows;
  const mapping = autoMapColumns(headers);
  const mappedIndexes = new Set(Object.values(mapping));

  if (mapping.firstName === undefined && mapping.lastName === undefined && mapping.email === undefined) {
    throw new Error('No name or email column was found. Check that the first row contains column headers.');
  }

  const records = data.map((row, i) => {
    const record = { id: `${idPrefix}${String(i + 1).padStart(4, '0')}` } as ContactRecord;
    for (const field of CONTACT_FIELDS) {
      const index = mapping[field];
      record[field] = index === undefined ? '' : (row[index] ?? '');
    }
    return record;
  });

  return {
    records,
    mapping,
    unmappedHeaders: headers.filter((_, i) => !mappedIndexes.has(i)),
    missingFields: CONTACT_FIELDS.filter((f) => mapping[f] === undefined),
  };
}
