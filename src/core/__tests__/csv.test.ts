import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv, toCsvCell } from '../csv';

describe('parseCsv', () => {
  it('reads simple rows with CRLF or LF line endings', () => {
    expect(parseCsv('a,b\r\n1,2\n3,4')).toEqual([['a', 'b'], ['1', '2'], ['3', '4']]);
  });

  it('keeps commas, quotes and line breaks inside quoted cells', () => {
    expect(parseCsv('name,note\r\n"Smith, Ava","said ""hi""\nthen left"')).toEqual([
      ['name', 'note'],
      ['Smith, Ava', 'said "hi"\nthen left'],
    ]);
  });

  it("strips Excel's byte-order mark and ignores blank lines", () => {
    expect(parseCsv('﻿a,b\r\n\r\n1,2\r\n\r\n')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('keeps empty cells', () => {
    expect(parseCsv('a,,c\n,,x')).toEqual([['a', '', 'c'], ['', '', 'x']]);
  });

  it('rejects a file with an unclosed quote instead of guessing', () => {
    expect(() => parseCsv('a,b\n"broken,2')).toThrow(/unclosed quote/);
  });
});

describe('toCsvCell / toCsv', () => {
  it('quotes cells with commas, quotes or line breaks', () => {
    expect(toCsvCell('Halifax, NS')).toBe('"Halifax, NS"');
    expect(toCsvCell('a "b"')).toBe('"a ""b"""');
  });

  it('neutralises values a spreadsheet would run as formulas', () => {
    expect(toCsvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(toCsvCell('+1 902')).toBe("'+1 902");
    expect(toCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('round-trips through the parser', () => {
    const rows = [['Ava', 'Smith, Jr.', 'line1\nline2', '"quoted"']];
    expect(parseCsv(toCsv(['a', 'b', 'c', 'd'], rows))).toEqual([['a', 'b', 'c', 'd'], ...rows]);
  });
});
