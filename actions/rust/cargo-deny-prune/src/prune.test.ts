import { describe, expect, it } from 'vitest';

import { SkipListError } from './errors.js';
import { pruneSkips } from './prune.js';

import type { StaleSkip } from './report.js';

const CONFIG = [
  '[advisories]', //                       1
  'ignore = [', //                         2
  '    "RUSTSEC-0000-0001",', //           3
  ']', //                                  4
  '', //                                   5
  '[bans]', //                             6
  'multiple-versions = "deny"', //         7
  'skip = [', //                           8
  '    # The rand cluster.', //            9
  '    { crate = "rand" },', //            10
  '    { crate = "rand_core" },', //       11
  '    # The argon2 cluster,', //          12
  '    # two lines of it.', //             13
  '    { crate = "argon2" },', //          14
  '    { crate = "blake2" },', //          15
  '', //                                   16
  '    # Windows shims.', //               17
  '    { crate = "windows-sys" },', //     18
  ']', //                                  19
  '', //                                   20
  '[sources]', //                          21
  '',
].join('\n');

function skip(line: number, crate: string): StaleSkip {
  return { line, crate };
}

describe('pruneSkips', () => {
  it('removes a stale entry and keeps the comment its siblings still need', () => {
    const { removed, text } = pruneSkips(CONFIG, [skip(11, 'rand_core')]);

    expect(removed).toEqual(['rand_core']);
    expect(text).not.toContain('rand_core');
    expect(text).toContain('    # The rand cluster.\n    { crate = "rand" },\n    # The argon2');
  });

  // A comment left above nothing explains a duplicate that no longer exists.
  it('drops the comment of a paragraph whose entries all resolved', () => {
    const { text } = pruneSkips(CONFIG, [skip(14, 'argon2'), skip(15, 'blake2')]);

    expect(text).not.toContain('argon2');
    expect(text).not.toContain('two lines of it');
    expect(text).toContain('    { crate = "rand_core" },\n\n    # Windows shims.');
  });

  it('drops the blank line that set a removed paragraph apart', () => {
    const { text } = pruneSkips(CONFIG, [skip(18, 'windows-sys')]);

    expect(text).toContain('    { crate = "blake2" },\n]\n');
  });

  it('keeps a heading set off from the paragraph below it by a blank line, and the blank line', () => {
    const config = [
      '[bans]',
      'skip = [',
      '    # Heading.',
      '',
      '    # Cluster.',
      '    { crate = "a" },',
      '    # Next.',
      '    { crate = "b" },',
      ']',
      '',
    ].join('\n');

    expect(pruneSkips(config, [skip(6, 'a')]).text).toBe(
      ['[bans]', 'skip = [', '    # Heading.', '', '    # Next.', '    { crate = "b" },', ']', ''].join('\n'),
    );
  });

  // The heading used to lose its blank line and join `# Next.`, so pruning `b` later deleted it too.
  it('still keeps the heading when the paragraph that took its place is pruned later', () => {
    const config = [
      '[bans]',
      'skip = [',
      '    # Heading.',
      '',
      '    # Cluster.',
      '    { crate = "a" },',
      '    # Next.',
      '    { crate = "b" },',
      '    # Last.',
      '    { crate = "c" },',
      ']',
      '',
    ].join('\n');
    const first = pruneSkips(config, [skip(6, 'a')]).text;

    expect(pruneSkips(first, [skip(6, 'b')]).text).toBe(
      ['[bans]', 'skip = [', '    # Heading.', '', '    # Last.', '    { crate = "c" },', ']', ''].join('\n'),
    );
  });

  it('keeps the blank line between two sections when the paragraph opening the second is removed', () => {
    const config = [
      '[bans]',
      'skip = [',
      '    { crate = "x" },',
      '',
      '    # A.',
      '    { crate = "a" },',
      '    # B.',
      '    { crate = "b" },',
      ']',
      '',
    ].join('\n');

    expect(pruneSkips(config, [skip(6, 'a')]).text).toBe(
      ['[bans]', 'skip = [', '    { crate = "x" },', '', '    # B.', '    { crate = "b" },', ']', ''].join('\n'),
    );
  });

  it('leaves no doubled blank line when the paragraphs between two separators all go', () => {
    const config = [
      '[bans]',
      'skip = [',
      '    # Heading.',
      '',
      '    # A.',
      '    { crate = "a" },',
      '    # B.',
      '    { crate = "b" },',
      '',
      '    # C.',
      '    { crate = "c" },',
      ']',
      '',
    ].join('\n');

    expect(pruneSkips(config, [skip(6, 'a'), skip(8, 'b')]).text).toBe(
      ['[bans]', 'skip = [', '    # Heading.', '', '    # C.', '    { crate = "c" },', ']', ''].join('\n'),
    );
  });

  it('drops the separator of a removed first paragraph rather than leave the array opening on a blank line', () => {
    const config = ['[bans]', 'skip = [', '', '    # A.', '    { crate = "a" },', '    { crate = "b" },', ']', ''];
    const pruned = pruneSkips(config.join('\n'), [skip(5, 'a'), skip(6, 'b')]).text;

    expect(pruned).toBe(['[bans]', 'skip = [', ']', ''].join('\n'));
  });

  it('keeps a blank line that is not a separator even when the separator beside it goes', () => {
    const config = ['[bans]', 'skip = [', '    # H.', '', '    { crate = "a" },', '', '    { crate = "b" },', ']', ''];

    expect(pruneSkips(config.join('\n'), [skip(5, 'a')]).text).toBe(
      ['[bans]', 'skip = [', '    # H.', '', '    { crate = "b" },', ']', ''].join('\n'),
    );
  });

  it('reports removed crates in file order whatever order cargo-deny reported them in', () => {
    expect(pruneSkips(CONFIG, [skip(15, 'blake2'), skip(10, 'rand')]).removed).toEqual(['rand', 'blake2']);
  });

  it('accepts the string spelling of an entry', () => {
    const config = ['[bans]', 'skip = [', '    "syn@1.0.109",', '    "nom",', ']', ''].join('\n');

    expect(pruneSkips(config, [skip(3, 'syn@1.0.109')]).text).toBe(
      ['[bans]', 'skip = [', '    "nom",', ']', ''].join('\n'),
    );
  });

  it('keeps CRLF line endings and a missing final newline as found', () => {
    const crlf = CONFIG.replaceAll('\n', '\r\n');
    const pruned = pruneSkips(crlf, [skip(11, 'rand_core')]).text;

    expect(pruned.endsWith('[sources]\r\n')).toBe(true);
    expect(pruned.replaceAll('\r\n', '')).not.toContain('\n');
    expect(pruneSkips(CONFIG.trimEnd(), [skip(11, 'rand_core')]).text.endsWith('[sources]')).toBe(true);
  });

  // A CRLF file whose last line ends in a bare LF used to lose a character from that line.
  it('keeps each line ending as it was in a file with mixed endings', () => {
    const mixed = '[bans]\r\nskip = [\r\n    { crate = "a" },\n    # Next.\r\n    { crate = "b" },\r\n]\r\n[sources]\n';

    expect(pruneSkips(mixed, [skip(3, 'a')]).text).toBe(
      '[bans]\r\nskip = [\r\n    # Next.\r\n    { crate = "b" },\r\n]\r\n[sources]\n',
    );
  });

  // Merging an LF line into its CRLF neighbour once made a comment look like part of an entry.
  it('does not merge an LF-terminated entry with the comment below it', () => {
    const mixed = '[bans]\r\nskip = [\r\n    { crate = "a" }, # note\n    # Keep me.\r\n    { crate = "b" },\r\n]\r\n';

    expect(pruneSkips(mixed, [skip(3, 'a')]).text).toContain('    # Keep me.\r\n');
  });

  it.each([
    ['a literal-string table', "    { crate = 'a' },"],
    ['a literal-string spec', "    'a',"],
    ['a reason', '    { crate = "a", reason = "held by jsonwebtoken" },'],
    ['a reason holding braces and a hash', '    { crate = "a", reason = "see {x} #42" },'],
    ['a trailing comment', '    "a", # held by nkeys'],
  ])('removes an entry written with %s', (_, entry) => {
    const config = ['[bans]', 'skip = [', entry, '    { crate = "b" },', ']', ''].join('\n');

    expect(pruneSkips(config, [skip(3, 'a')])).toEqual({
      text: ['[bans]', 'skip = [', '    { crate = "b" },', ']', ''].join('\n'),
      removed: ['a'],
    });
  });

  it('leaves an empty array when every entry goes', () => {
    const config = ['[bans]', 'skip = [', '    # Only.', '    { crate = "a" },', ']', ''].join('\n');

    expect(pruneSkips(config, [skip(4, 'a')]).text).toBe(['[bans]', 'skip = [', ']', ''].join('\n'));
  });

  it('lists a line reported twice once', () => {
    expect(pruneSkips(CONFIG, [skip(10, 'rand'), skip(10, 'rand')]).removed).toEqual(['rand']);
  });

  it('reads a table header and a closing bracket that carry comments', () => {
    const config = [
      '[bans] # duplicates',
      'skip = [ # tolerated',
      '    { crate = "a" },',
      '    { crate = "b" },',
      '] # end',
      'x = []',
      '',
    ].join('\n');

    expect(pruneSkips(config, [skip(3, 'a')]).text).toBe(
      ['[bans] # duplicates', 'skip = [ # tolerated', '    { crate = "b" },', '] # end', 'x = []', ''].join('\n'),
    );
  });

  it('returns the text unchanged when nothing is stale', () => {
    expect(pruneSkips(CONFIG, [])).toEqual({ text: CONFIG, removed: [] });
  });

  // A report from a different revision of the file must stop the edit, not delete a neighbour.
  it('refuses a line that does not hold the crate cargo-deny named', () => {
    expect(() => pruneSkips(CONFIG, [skip(10, 'rand_core')])).toThrow(SkipListError);
  });

  it('refuses a crate name that is only a prefix of the one on the line', () => {
    expect(() => pruneSkips(CONFIG, [skip(11, 'rand')])).toThrow(SkipListError);
  });

  // A reason quoting the reported crate once let a report from another revision delete a different entry.
  it.each([
    ['a reason', '    { crate = "b", reason = \'"a"\' },'],
    ['a reason in the other quote style', '    { crate = "b", reason = "\'a\'" },'],
    ['a trailing comment', '    { crate = "b" }, # "a"'],
    ['a version key', '    { crate = "b", version = "a" },'],
    ['a multi-line basic string', '    { reason = """", crate = "a" """", crate = "b" },'],
    ['a multi-line literal string', "    { reason = '''', crate = 'a' '''', crate = 'b' },"],
  ])('refuses a line naming the reported crate only in %s', (_, entry) => {
    const config = ['[bans]', 'skip = [', entry, ']', ''].join('\n');

    expect(() => pruneSkips(config, [skip(3, 'a')])).toThrow(SkipListError);
  });

  it.each([
    ['a name key', '    { name = "a", version = "=1.0" },'],
    ['the crate key after a reason holding a comma', '    { reason = "x, crate = y", crate = "a" },'],
    ['spaces around the equals sign', '    {crate="a"},'],
    ['a quoted key', '    { "crate" = "a" },'],
  ])('reads the entry from %s', (_, entry) => {
    const config = ['[bans]', 'skip = [', entry, '    "b",', ']', ''].join('\n');

    expect(pruneSkips(config, [skip(3, 'a')]).removed).toEqual(['a']);
  });

  it.each([
    ['outside the array', skip(3, 'RUSTSEC-0000-0001')],
    ['past the end of the file', skip(400, 'rand')],
    ['on line zero', skip(0, 'rand')],
  ])('refuses a reported line %s', (_, stale) => {
    expect(() => pruneSkips(CONFIG, [stale])).toThrow(SkipListError);
  });

  // Deleting the line would take the second entry with it.
  it('refuses a line holding two entries', () => {
    const config = ['[bans]', 'skip = [', '    { crate = "a" }, { crate = "b" },', ']', ''].join('\n');

    expect(() => pruneSkips(config, [skip(3, 'a')])).toThrow(/skip array is not a single entry/);
  });

  it.each([
    ['no [bans] table', '[advisories]\nignore = []\n'],
    ['no skip array', '[bans]\nmultiple-versions = "deny"\n'],
    ['an unclosed skip array', '[bans]\nskip = [\n    { crate = "a" },\n'],
  ])('refuses a configuration with %s', (_, config) => {
    expect(() => pruneSkips(config, [skip(3, 'a')])).toThrow(SkipListError);
  });
});
