// String similarity used by duplicate detection.

/** Jaro–Winkler similarity, 0 (different) to 1 (identical). Good for short names and typos. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;

  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatched = new Array<boolean>(a.length).fill(false);
  const bMatched = new Array<boolean>(b.length).fill(false);
  let matches = 0;

  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - window);
    const end = Math.min(i + window + 1, b.length);
    for (let j = start; j < end; j++) {
      if (!bMatched[j] && a[i] === b[j]) {
        aMatched[i] = bMatched[j] = true;
        matches++;
        break;
      }
    }
  }
  if (!matches) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatched[i]) continue;
    while (!bMatched[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }

  const jaro = (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;

  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;

  return jaro + prefix * 0.1 * (1 - jaro);
}

/** Lower case, accents removed, letters only: "Zoë-Anne" → "zoeanne". */
export function nameKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

// Common English nicknames → formal name. Small on purpose; a real system
// would load a maintained list.
const NICKNAMES: Record<string, string> = {
  bob: 'robert', rob: 'robert', bobby: 'robert',
  bill: 'william', will: 'william', liam: 'william',
  liz: 'elizabeth', beth: 'elizabeth', eliza: 'elizabeth',
  kate: 'katherine', katie: 'katherine', kathy: 'katherine',
  mike: 'michael', mick: 'michael',
  jim: 'james', jimmy: 'james',
  dan: 'daniel', danny: 'daniel',
  matt: 'matthew',
  chris: 'christopher',
  alex: 'alexander',
  sam: 'samuel',
  tom: 'thomas',
  jen: 'jennifer', jenny: 'jennifer',
  meg: 'margaret', maggie: 'margaret',
  nick: 'nicholas',
  tony: 'anthony',
  abby: 'abigail',
  ben: 'benjamin',
};

/**
 * Formal first name for matching ("Bob" → "robert"). `extra` holds a team's
 * own nicknames from the rule profile; they are checked first, so a team can
 * also override a built-in mapping.
 */
export const canonicalFirstName = (value: string, extra: Readonly<Record<string, string>> = {}) => {
  const key = nameKey(value);
  return extra[key] ?? NICKNAMES[key] ?? key;
};

/** The built-in nickname list, read-only (shown in the rule editor). */
export const BUILT_IN_NICKNAMES: Readonly<Record<string, string>> = NICKNAMES;

/** Soundex code ("Robert" → "R163"): groups names that sound alike. Used for blocking. */
export function soundex(value: string): string {
  const s = nameKey(value);
  if (!s) return '';
  const codes: Record<string, string> = {
    b: '1', f: '1', p: '1', v: '1',
    c: '2', g: '2', j: '2', k: '2', q: '2', s: '2', x: '2', z: '2',
    d: '3', t: '3', l: '4', m: '5', n: '5', r: '6',
  };
  let result = s[0].toUpperCase();
  let previous = codes[s[0]] ?? '';
  for (let i = 1; i < s.length && result.length < 4; i++) {
    const code = codes[s[i]] ?? '';
    if (code && code !== previous) result += code;
    if (s[i] !== 'h' && s[i] !== 'w') previous = code;
  }
  return result.padEnd(4, '0');
}
