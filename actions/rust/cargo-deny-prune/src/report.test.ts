import { describe, expect, it } from 'vitest';

import { CargoDenyReportError } from './errors.js';
import { parseStaleSkips } from './report.js';

const SUMMARY = '{"fields":{"bans":{"errors":0,"helps":0,"notes":3,"warnings":1}},"type":"summary"}';

/** An `unnecessary-skip` diagnostic in the shape cargo-deny 0.18 and later writes. */
function unnecessarySkip(line: number, crate: string): string {
  return JSON.stringify({
    fields: {
      code: 'unnecessary-skip',
      graphs: [],
      labels: [{ column: 16, line, message: 'unnecessary skip configuration', span: crate }],
      message: `skip '${crate}' applied to a crate with only one version`,
      severity: 'warning',
    },
    type: 'diagnostic',
  });
}

describe('parseStaleSkips', () => {
  it('returns every unnecessary-skip diagnostic and ignores the rest', () => {
    const duplicate = JSON.stringify({
      fields: { code: 'duplicate', labels: [{ line: 3, span: 'syn' }], message: 'found 2 duplicate entries' },
      type: 'diagnostic',
    });
    const report = [duplicate, unnecessarySkip(131, 'serde'), unnecessarySkip(140, 'nom'), SUMMARY, ''].join('\n');

    expect(parseStaleSkips(report)).toEqual([
      { line: 131, crate: 'serde' },
      { line: 140, crate: 'nom' },
    ]);
  });

  it('skips lines that are not JSON, such as cargo progress before the report', () => {
    const report = ['    Updating crates.io index', unnecessarySkip(9, 'rand'), SUMMARY].join('\r\n');

    expect(parseStaleSkips(report)).toEqual([{ line: 9, crate: 'rand' }]);
  });

  it.each([
    ['a literal string', "'rand'"],
    ['a basic string', '"rand"'],
  ])('strips the quotes of a span cargo-deny kept for %s', (_, span) => {
    expect(parseStaleSkips([unnecessarySkip(9, span), SUMMARY].join('\n'))).toEqual([{ line: 9, crate: 'rand' }]);
  });

  it('keeps a lone quote that does not enclose the span', () => {
    expect(parseStaleSkips([unnecessarySkip(9, "'"), SUMMARY].join('\n'))).toEqual([{ line: 9, crate: "'" }]);
  });

  it('returns nothing for a clean run', () => {
    expect(parseStaleSkips(SUMMARY)).toEqual([]);
  });

  // No summary means the check never ran, and "nothing stale" would hide why the gate is red.
  it('refuses a report with no summary', () => {
    expect(() => parseStaleSkips('error: failed to load config\n')).toThrow(CargoDenyReportError);
  });

  it('refuses a line that opens like JSON and does not parse', () => {
    expect(() => parseStaleSkips(`{"type":\n${SUMMARY}`)).toThrow(/not JSON/);
  });

  it.each([
    ['no labels', { code: 'unnecessary-skip', labels: [] }],
    ['a label without a line', { code: 'unnecessary-skip', labels: [{ span: 'rand' }] }],
    ['a fractional line', { code: 'unnecessary-skip', labels: [{ line: 1.5, span: 'rand' }] }],
    ['a label without a crate', { code: 'unnecessary-skip', labels: [{ line: 4 }] }],
  ])('refuses an unnecessary-skip diagnostic with %s', (_, fields) => {
    const report = [JSON.stringify({ fields, type: 'diagnostic' }), SUMMARY].join('\n');

    expect(() => parseStaleSkips(report)).toThrow(CargoDenyReportError);
  });
});
