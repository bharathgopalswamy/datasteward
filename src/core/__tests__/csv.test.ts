import { describe, expect, it } from 'vitest';
import { CsvParser, isDataRow, parseCsv, toCsv, toCsvCell } from '../csv';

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

describe('CsvParser (text in pieces)', () => {
  const tricky = '﻿name,note\r\n"Smith, Ava","said ""hi""\r\nthen left"\r\n\r\nBo,"x"\rCy,""\n"""q"""';

  /** Feeds `text` to a parser in the given pieces and collects every row. */
  function parseInPieces(pieces: string[]) {
    const parser = new CsvParser();
    const rows = pieces.flatMap((p) => parser.push(p));
    return [...rows, ...parser.finish()].filter(isDataRow);
  }

  it('gives the same rows as parseCsv however the text is split in two', () => {
    const expected = parseCsv(tricky);
    expect(expected).toEqual([
      ['name', 'note'],
      ['Smith, Ava', 'said "hi"\r\nthen left'],
      ['Bo', 'x'],
      ['Cy', ''],
      ['"q"'],
    ]);
    for (let cut = 0; cut <= tricky.length; cut++) {
      expect(parseInPieces([tricky.slice(0, cut), tricky.slice(cut)]), `split at ${cut}`).toEqual(expected);
    }
  });

  it('gives the same rows when every character arrives on its own, with empty pieces in between', () => {
    expect(parseInPieces(tricky.split('').flatMap((c) => [c, '']))).toEqual(parseCsv(tricky));
  });

  it('does not treat a CRLF split across pieces as two line breaks', () => {
    // A blank line would be dropped anyway, so check the raw row count.
    const parser = new CsvParser();
    parser.push('a,b\r');
    parser.push('\n1,2\r');
    parser.push('\n');
    parser.finish();
    expect(parser.rowCount).toBe(2);
  });

  it('returns rows as soon as they are complete', () => {
    const parser = new CsvParser();
    expect(parser.push('a,b\n1,')).toEqual([['a', 'b']]);
    expect(parser.push('2\n3')).toEqual([['1', '2']]);
    expect(parser.finish()).toEqual([['3']]);
  });

  it('only strips a byte-order mark at the very start of the file', () => {
    const parser = new CsvParser();
    parser.push('﻿a\n');
    expect(parser.push('﻿b\n')).toEqual([['﻿b']]);
  });

  it('rejects an unclosed quote at the end of the input', () => {
    const parser = new CsvParser();
    parser.push('a\n"open');
    expect(() => parser.finish()).toThrow(/unclosed quote/);
  });

  it('refuses more text after finish()', () => {
    const parser = new CsvParser();
    parser.finish();
    expect(() => parser.push('a')).toThrow(/after finish/);
  });
});
