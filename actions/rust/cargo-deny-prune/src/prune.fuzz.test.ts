import { fc, test } from '@fast-check/vitest';
import { describe, expect } from 'vitest';

import { pruneSkips } from './prune.js';

/** One paragraph of a skip list: an optional blank separator, comment lines, then entries. */
const paragraph = fc.record({
  blank: fc.boolean(),
  comments: fc.array(fc.stringMatching(/^[a-z ]{1,20}$/), { maxLength: 3 }),
  entries: fc.integer({ min: 1, max: 4 }),
});

/** Builds a configuration with uniquely named entries, and the line of each entry. */
function render(paragraphs: { blank: boolean; comments: string[]; entries: number }[]): {
  text: string;
  entries: { line: number; crate: string }[];
} {
  const lines = ['[bans]', 'multiple-versions = "deny"', 'skip = ['];
  const entries: { line: number; crate: string }[] = [];

  for (const [index, { blank, comments, entries: count }] of paragraphs.entries()) {
    if (blank) {
      lines.push('');
    }
    lines.push(...comments.map((comment) => `    # ${comment}`));
    for (let entry = 0; entry < count; entry += 1) {
      const crate = `crate-${index}-${entry}`;
      lines.push(`    { crate = "${crate}" },`);
      entries.push({ line: lines.length, crate });
    }
  }

  lines.push(']', '', '[sources]', '');

  return { text: lines.join('\n'), entries };
}

describe('pruneSkips over generated skip lists', () => {
  test.prop([
    fc.array(paragraph, { minLength: 1, maxLength: 6 }).chain((paragraphs) => {
      const { text, entries } = render(paragraphs);

      return fc.record({ text: fc.constant(text), entries: fc.constant(entries), stale: fc.subarray(entries) });
    }),
  ])('removes exactly the reported entries and nothing outside the array', ({ text, entries, stale }) => {
    const { removed, text: pruned } = pruneSkips(text, stale);
    const staleCrates = new Set(stale.map((skip) => skip.crate));

    for (const { crate } of entries) {
      expect(pruned.includes(`"${crate}"`)).toBe(!staleCrates.has(crate));
    }
    expect(removed).toEqual(stale.map((skip) => skip.crate));
    expect(pruned.startsWith('[bans]\nmultiple-versions = "deny"\nskip = [\n')).toBe(true);
    expect(pruned.endsWith(']\n\n[sources]\n')).toBe(true);
    // The generator never writes two blank lines in a row, so pruning must not produce them.
    expect(pruned).not.toMatch(/\n\n\n/);
    expect(pruned).not.toMatch(/\n\n\]/);
  });
});
