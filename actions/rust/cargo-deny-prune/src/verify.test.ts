import { describe, expect, it } from 'vitest';

import { SkipListError } from './errors.js';
import { pruneSkips } from './prune.js';
import { decodeConfig, verifyPrune } from './verify.js';

const CONFIG = [
  '[bans]', //                              1
  'deny = [', //                            2
  '    { crate = "openssl" },', //          3
  ']', //                                   4
  'skip = [', //                            5
  '    # The rand cluster.', //             6
  '    { crate = "rand" },', //             7
  '    { crate = "rand_core" },', //        8
  '', //                                    9
  '    # Shims.', //                        10
  '    "windows-sys@0.52",', //             11
  '    { crate = "nom", reason = "x" },', // 12
  ']', //                                   13
  '',
].join('\n');

function without(...lineNumbers: number[]): string {
  return CONFIG.split('\n')
    .filter((_, index) => !lineNumbers.includes(index + 1))
    .join('\n');
}

describe('verifyPrune', () => {
  it('accepts an unchanged configuration', () => {
    expect(verifyPrune(CONFIG, CONFIG)).toEqual({ removed: [] });
  });

  it('accepts deleted entries and the comments and blank lines among them, naming the entries', () => {
    expect(verifyPrune(CONFIG, without(6, 7, 8, 9))).toEqual({ removed: ['rand', 'rand_core'] });
  });

  it.each([
    ['a string spec', 11, 'windows-sys@0.52'],
    ['an entry with a reason', 12, 'nom'],
  ])('accepts deleting %s', (_, line, name) => {
    expect(verifyPrune(CONFIG, without(line))).toEqual({ removed: [name] });
  });

  // The two halves must agree: whatever pruning writes, verification accepts.
  it('accepts what pruneSkips writes', () => {
    const { text, removed } = pruneSkips(CONFIG, [
      { line: 7, crate: 'rand' },
      { line: 8, crate: 'rand_core' },
    ]);

    expect(verifyPrune(CONFIG, text)).toEqual({ removed });
  });

  it('keeps CRLF endings in step', () => {
    const crlf = CONFIG.replaceAll('\n', '\r\n');

    expect(verifyPrune(crlf, crlf.replace('    { crate = "rand_core" },\r\n', '')).removed).toEqual(['rand_core']);
  });

  // Deleting a `deny` entry loosens policy, which is the edit this check exists to stop.
  it.each([
    ['a deny entry', without(3)],
    ['the bans header', without(1)],
    ['the skip opener', without(5)],
    ['the closing bracket', without(13)],
    ['the final newline', CONFIG.trimEnd()],
  ])('refuses deleting %s', (_, after) => {
    expect(() => verifyPrune(CONFIG, after)).toThrow(SkipListError);
  });

  it.each([
    [
      'an added entry',
      CONFIG.replace('    { crate = "rand" },\n', '    { crate = "rand" },\n    { crate = "evil" },\n'),
    ],
    ['a renamed entry', CONFIG.replace('"rand"', '"randx"')],
    ['reordered entries', CONFIG.replace('rand" },\n    { crate = "rand_core', 'rand_core" },\n    { crate = "rand')],
    ['a changed line ending', CONFIG.replace('    { crate = "rand" },\n', '    { crate = "rand" },\r\n')],
    ['a trailing space', CONFIG.replace('"rand" },', '"rand" }, ')],
  ])('refuses %s', (_, after) => {
    expect(() => verifyPrune(CONFIG, after)).toThrow(SkipListError);
  });

  it('refuses a committed array holding a line with two entries', () => {
    const config = ['[bans]', 'skip = [', '    { crate = "a" }, { crate = "b" },', '    "c",', ']', ''].join('\n');

    expect(() => verifyPrune(config, config.replace('    { crate = "a" }, { crate = "b" },\n', ''))).toThrow(
      /skip array is not a single entry/,
    );
  });

  // Inside a multi-line string, a line can read as an entry, and deleting its closer would change
  // how the rest of the file parses.
  it.each([
    ['a basic', '"""'],
    ['a literal', "'''"],
  ])('refuses a skip array holding %s multi-line string', (_, quote) => {
    const config = [
      '[bans]',
      'skip = [',
      `    { crate = "a", reason = ${quote}`,
      '    { crate = "b" },',
      `    ${quote} },`,
      ']',
      '',
    ].join('\n');

    expect(() => verifyPrune(config, config.replace('    { crate = "b" },\n', ''))).toThrow(/multi-line string/);
  });

  // The range ends at the first line that is only `]`; an array closed on its last entry's line once
  // stretched it over the `deny` list below, so deleting a deny entry passed as a skip entry.
  it('refuses a committed skip array whose closing bracket shares a line', () => {
    const config = ['[bans]', 'skip = [', '    "a",', '    "b" ]', 'deny = [', '    "openssl",', ']', ''].join('\n');

    expect(() => verifyPrune(config, config.replace('    "openssl",\n', ''))).toThrow(
      /skip array is not a single entry/,
    );
  });

  // A `skip = [` inside a multi-line `reason` was once taken for the real array, so deleting a line
  // of that string passed as a skip deletion while the real array was untouched.
  it('ignores a skip array written inside a multi-line string', () => {
    const config = [
      '[bans]',
      'deny = [',
      "  { crate = \"openssl\", reason = '''",
      'skip = [',
      '"not-a-skip",',
      ']',
      "''' },",
      ']',
      'skip = [',
      '  "real-skip",',
      '  "other",',
      ']',
      '',
    ].join('\n');

    expect(() => verifyPrune(config, config.replace('"not-a-skip",\n', ''))).toThrow(/outside the \[bans\] skip array/);
    expect(verifyPrune(config, config.replace('  "real-skip",\n', ''))).toEqual({ removed: ['real-skip'] });
  });

  // Prune keeps a comment its siblings still need; verify must accept that comment whatever it says.
  it("accepts what pruneSkips writes when a kept comment mentions '''", () => {
    const config = [
      '[bans]',
      'skip = [',
      "    # Literal ''' marker",
      '    { crate = "rand" },',
      '    "nom",',
      ']',
      '',
    ].join('\n');
    const { text, removed } = pruneSkips(config, [{ line: 4, crate: 'rand' }]);

    expect(verifyPrune(config, text)).toEqual({ removed });
  });

  it('refuses a byte-order mark the committed copy did not have', () => {
    const committed = decodeConfig(Buffer.from(CONFIG), 'committed');
    const changed = decodeConfig(Buffer.from(`﻿${CONFIG}`), 'changed');

    expect(() => verifyPrune(committed, changed)).toThrow(SkipListError);
  });

  it('refuses a committed configuration without a skip array', () => {
    expect(() => verifyPrune('[bans]\n', '')).toThrow(/no \[bans\] table|skip array/);
  });
});

describe('decodeConfig', () => {
  it('decodes UTF-8', () => {
    expect(decodeConfig(Buffer.from('# déjà\n'), 'changed')).toBe('# déjà\n');
  });

  it.each([
    ['a NUL byte', Buffer.from('# a\0b\n'), /NUL/],
    ['invalid UTF-8', Buffer.from([0x23, 0xff, 0x0a]), /not UTF-8/],
  ])('refuses %s', (_, bytes, message) => {
    expect(() => decodeConfig(bytes, 'changed')).toThrow(message);
  });
});
