import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildDocsIndex, readAtxHeading, replaceLinks, summarise } from './docs.js';

describe('summarise', () => {
  it('takes the first heading as the title and the first paragraph as the summary', () => {
    expect(summarise('# Deployment\n\nContainer, Helm and reproducible builds.\n', 'fallback')).toEqual({
      title: 'Deployment',
      summary: 'Container, Helm and reproducible builds.',
    });
  });

  it('falls back to the given title when the document has no heading', () => {
    expect(summarise('Just prose.\n', 'docs/notes.md')).toEqual({
      title: 'docs/notes.md',
      summary: 'Just prose.',
    });
  });

  it('keeps looking for prose past a section heading', () => {
    expect(summarise('# Title\n\n## Section\n\nThe prose.\n', 'x').summary).toBe('The prose.');
  });

  // Every generated file in the estate opens with a banner naming its template.
  it('skips an HTML comment banner', () => {
    expect(summarise('<!--\nGenerated from a template.\nDo not edit.\n-->\n# Title\n\nReal prose.\n', 'x')).toEqual({
      title: 'Title',
      summary: 'Real prose.',
    });
  });

  it('skips YAML front matter', () => {
    expect(summarise('---\ntitle: meta\n---\n\n# Real\n\nProse.\n', 'x')).toEqual({ title: 'Real', summary: 'Prose.' });
  });

  it.each([
    ['a backtick fence', '# T\n\n```\n# not a heading\n```\n\nProse.\n'],
    ['a tilde fence', '# T\n\n~~~\n# not a heading\n~~~\n\nProse.\n'],
  ])('does not read %s as prose or as a heading', (_label, source) => {
    expect(summarise(source, 'x')).toEqual({ title: 'T', summary: 'Prose.' });
  });

  it('strips inline markup, which carries no meaning inside a table cell', () => {
    expect(
      summarise('# T\n\nSee [the chart](https://example.test) and `just verify` and *emphasis*.\n', 'x').summary,
    ).toBe('See the chart and just verify and emphasis.');
  });

  it('keeps the characters of a code span and of a word, stripping only the delimiters', () => {
    expect(
      summarise('# T\n\nEvery `TANKOVAULT_*` key, migration `0055_chapter_storage` and snake_case.\n', 'x').summary,
    ).toBe('Every TANKOVAULT_* key, migration 0055_chapter_storage and snake_case.');
  });

  it('strips underscore emphasis and a backtick run that opens no code span', () => {
    expect(summarise('# T\n\nAn _emphasised_ word and a stray ` tick.\n', 'x').summary).toBe(
      'An emphasised word and a stray tick.',
    );
  });

  it('matches a code span by the length of its backtick run', () => {
    expect(summarise('# T\n\nRun ``a ` b`` now.\n', 'x').summary).toBe('Run a ` b now.');
  });

  it('keeps a run of underscores inside a word', () => {
    expect(summarise('# T\n\nThe snake__case and __bold__ forms.\n', 'x').summary).toBe(
      'The snake__case and bold forms.',
    );
  });

  it('strips emphasis that opens or closes the paragraph', () => {
    expect(summarise('# T\n\n_Every_ form, _emphasised_\n', 'x').summary).toBe('Every form, emphasised');
  });

  it('treats an escaped backtick as a literal one that opens no code span', () => {
    expect(summarise('# T\n\nA \\` tick, then `TANKOVAULT_*` keys.\n', 'x').summary).toBe(
      'A ` tick, then TANKOVAULT_* keys.',
    );
  });

  it('strips the padding that lets a code span hold a backtick', () => {
    expect(summarise('# T\n\nUse `` `cmd` ``.\n', 'x').summary).toBe('Use `cmd`.');
  });

  it('does not let text resembling a span marker reach the output', () => {
    expect(summarise('# T\n\nA \u{E000}0\u{E001} b.\n', 'x').summary).toBe('A 0 b.');
  });

  it('closes an ATX heading that carries trailing hashes', () => {
    expect(summarise('## Title ##\n', 'x').title).toBe('Title');
  });

  it('joins a paragraph hard-wrapped across lines', () => {
    expect(
      summarise(
        '# T\n\nWhat a README contains, in what order, and how CI keeps it true. Prose style is\ncovered elsewhere,\n  and so is layout.\n\nNot this.\n',
        'x',
      ).summary,
    ).toBe(
      'What a README contains, in what order, and how CI keeps it true. Prose style is covered elsewhere, and so is layout.',
    );
  });

  it.each([
    ['a heading', 'First line\nsecond line.\n## Section\n'],
    ['a fence', 'First line\nsecond line.\n```\ncode\n```\n'],
    ['an HTML comment', 'First line\nsecond line.\n<!-- note -->\n'],
    ['a bulleted list', 'First line\nsecond line.\n- item\n'],
    ['a starred list', 'First line\nsecond line.\n* item\n'],
    ['an ordered list', 'First line\nsecond line.\n1. item\n'],
    ['a closing ordered list', 'First line\nsecond line.\n1) item\n'],
    ['a table', 'First line\nsecond line.\n| a | b |\n| --- | :-: |\n'],
    ['a table without outer pipes', 'First line\nsecond line.\nName | Value\n--- | ---\nA | B\n'],
    ['a one-column table with only an aligned delimiter', 'First line\nsecond line.\nHeader\n:---\nValue\n'],
    ['a one-column table', 'First line\nsecond line.\nHeader\n| --- |\nValue\n'],
    ['a table with an escaped pipe', 'First line\nsecond line.\n| a \\| b | c |\n| --- | --- |\n'],
    ['a blockquote', 'First line\nsecond line.\n> quoted\n'],
    ['a thematic break', 'First line\nsecond line.\n***\n'],
    ['a block HTML tag', 'First line\nsecond line.\n<div>\nOther content\n</div>\n'],
    ['a closing block HTML tag', 'First line\nsecond line.\n</details>\n'],
    ['a raw HTML tag', 'First line\nsecond line.\n<pre>\ncode\n</pre>\n'],
  ])('ends a paragraph at %s that follows it directly', (_label, body) => {
    expect(summarise(`# T\n\n${body}`, 'x').summary).toBe('First line second line.');
  });

  it.each([
    ['emphasis', 'The action is\n*not* a linter.\n', 'The action is not a linter.'],
    ['a number other than 1', 'There are\n14. The next count is 6.\n', 'There are 14. The next count is 6.'],
    ['a pipe with no delimiter row', 'The regex uses\n| for alternation.\n', 'The regex uses | for alternation.'],
    ['a pipe whose delimiter row has another cell count', 'One\n| a | b |\n| --- |\n', 'One | a | b | | --- |'],
    [
      'a pipe whose delimiter row is indented code',
      'First\nName | Value\n    --- | ---\nMore\n',
      'First Name | Value --- | --- More',
    ],
    [
      'a pipe and is itself indented four columns',
      'First\n    Name | Value\n--- | ---\nA | B\n',
      'First Name | Value --- | --- A | B',
    ],
    ['an inline HTML tag', 'Press\n<kbd>Enter</kbd> to go.\n', 'Press <kbd>Enter</kbd> to go.'],
  ])('keeps a wrapped line that opens with %s as part of the paragraph', (_label, body, summary) => {
    expect(summarise(`# T\n\n${body}`, 'x').summary).toBe(summary);
  });

  it('handles CRLF line endings', () => {
    expect(summarise('# T\r\n\r\nFirst line\r\nsecond line.\r\n\r\nNot this.\r\n', 'x').summary).toBe(
      'First line second line.',
    );
  });

  it('truncates a long paragraph at a word boundary', () => {
    const summary = summarise(`# T\n\n${'word '.repeat(120)}\n`, 'x').summary;

    expect(summary.length).toBeLessThanOrEqual(201);
    expect(summary.endsWith('…')).toBe(true);
    expect(summary).not.toMatch(/wor…$/);
  });

  it('truncates a paragraph whose length comes from several wrapped lines', () => {
    const line = 'word '.repeat(19).trim();
    const summary = summarise(`# T\n\n${[line, line, line].join('\n')}\n\nNext.\n`, 'x').summary;

    // Each line is 94 characters, so the limit is crossed only on the third line.
    expect(summary.length).toBeLessThanOrEqual(201);
    expect(summary.endsWith('…')).toBe(true);
    expect(summary).toMatch(/^word(?: word)*…$/);
    expect(summary.length).toBeGreaterThan(2 * line.length);
  });

  it('reports an empty summary for a document with no prose', () => {
    expect(summarise('# Title\n', 'x')).toEqual({ title: 'Title', summary: '' });
  });
});

describe('buildDocsIndex', () => {
  let workspace: string;

  beforeEach(async () => {
    workspace = await mkdtemp(path.join(os.tmpdir(), 'readme-docs-'));
  });

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true });
  });

  async function write(relative: string, contents: string): Promise<void> {
    const target = path.join(workspace, relative);

    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents, 'utf8');
  }

  it.each([
    ['a directory that does not exist', 'docs'],
    ['an empty docs-dir, which means no index was asked for', ''],
  ])('returns an empty index for %s', async (_label, docsDir) => {
    await expect(buildDocsIndex(workspace, docsDir)).resolves.toEqual([]);
  });

  it('returns an empty index when docs-dir names a file', async () => {
    await write('docs', 'not a directory');

    await expect(buildDocsIndex(workspace, 'docs')).resolves.toEqual([]);
  });

  it('indexes Markdown by its own heading and first paragraph', async () => {
    await write('docs/DEPLOYMENT.md', '# Deployment\n\nContainer, Helm and reproducible builds.\n');

    await expect(buildDocsIndex(workspace, 'docs')).resolves.toEqual([
      { path: 'docs/DEPLOYMENT.md', title: 'Deployment', summary: 'Container, Helm and reproducible builds.' },
    ]);
  });

  // P14l: a pull request controls what is under docs/, and the whole file was read into memory.
  it('indexes a Markdown file over the size limit by path, without reading it', async () => {
    await write('docs/HUGE.md', `# Huge\n\n${'word '.repeat(220_000)}\n`);

    await expect(buildDocsIndex(workspace, 'docs')).resolves.toEqual([
      { path: 'docs/HUGE.md', title: 'docs/HUGE.md', summary: '' },
    ]);
  });

  // A contract a reader follows a link to is part of what the directory holds.
  it('indexes a non-Markdown document by path, with no summary', async () => {
    await write('docs/config.contract.json', '{"terrace_contract":1}');

    await expect(buildDocsIndex(workspace, 'docs')).resolves.toEqual([
      { path: 'docs/config.contract.json', title: 'docs/config.contract.json', summary: '' },
    ]);
  });

  it('descends into subdirectories', async () => {
    await write('docs/contracts/api.json', '{}');
    await write('docs/ARCHITECTURE.md', '# Architecture\n');

    const index = await buildDocsIndex(workspace, 'docs');

    expect(index.map((entry) => entry.path)).toEqual(['docs/ARCHITECTURE.md', 'docs/contracts/api.json']);
  });

  // readdir order differs between platforms; an unsorted index re-renders the same rows reordered.
  it('orders entries deterministically', async () => {
    for (const name of ['zebra', 'alpha', 'middle']) {
      await write(`docs/${name}.md`, `# ${name}\n`);
    }

    const index = await buildDocsIndex(workspace, 'docs');

    expect(index.map((entry) => entry.title)).toEqual(['alpha', 'middle', 'zebra']);
  });

  it('reports POSIX paths, so the same value renders on either OS', async () => {
    await write('docs/nested/deep/NOTE.md', '# Note\n');

    const [entry] = await buildDocsIndex(workspace, 'docs');

    expect(entry.path).toBe('docs/nested/deep/NOTE.md');
  });

  it('honours a docs-dir other than the default', async () => {
    await write('documentation/GUIDE.md', '# Guide\n\nHow to.\n');

    await expect(buildDocsIndex(workspace, 'documentation')).resolves.toEqual([
      { path: 'documentation/GUIDE.md', title: 'Guide', summary: 'How to.' },
    ]);
  });
});

/**
 * P14l: the heading and link patterns these scanners replace, kept as the reference the scanners
 * must agree with. Each backtracks super-linearly on a line a pull request controls, so the
 * comparison runs on short lines only.
 */
const REFERENCE_ATX_HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const REFERENCE_LINK = /!?\[([^\]]*)\]\([^)]*\)/g;

/** Characters that exercise every branch of the heading and link grammars. */
const markupLine = fc.string({
  unit: fc.constantFrom(' ', '\t', '\r', ' ', ' ', '#', 'a', 'b', '[', ']', '(', ')', '!'),
  maxLength: 24,
});

/** How long a scan of one hostile line may take. The patterns it replaced took seconds or longer. */
const LINEAR_BUDGET_MS = 250;

function elapsed(run: () => void): number {
  const start = performance.now();
  run();

  return performance.now() - start;
}

describe('readAtxHeading', () => {
  it('agrees with the heading pattern it replaced', async () => {
    await fc.assert(
      fc.property(markupLine, (line) => {
        expect(readAtxHeading(line)).toBe(REFERENCE_ATX_HEADING.exec(line)?.[1]);
      }),
      { numRuns: 20_000 },
    );
  });

  it.each([
    ['a closing sequence', '## Title ##', 'Title'],
    ['a closing sequence with no space before it', '# Title#', 'Title'],
    ['nothing but hashes after the marker', '# ###', '#'],
    ['indentation of three spaces', '   # Title', 'Title'],
    ['a carriage return at the end', '# Title\r', 'Title'],
  ])('reads a heading with %s', (_label, line, expected) => {
    expect(readAtxHeading(line)).toBe(expected);
  });

  it.each([
    ['indentation of four spaces', '    # Title'],
    ['seven hashes', '####### Title'],
    ['no space after the marker', '#Title'],
    ['a marker and one space', '# '],
  ])('refuses a line with %s', (_label, line) => {
    expect(readAtxHeading(line)).toBeUndefined();
  });

  it('reads a heading padded with a long run of spaces in linear time', () => {
    const line = `# a${' '.repeat(100_000)}b`;

    expect(elapsed(() => expect(readAtxHeading(line)).toBe(`a${' '.repeat(100_000)}b`))).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('replaceLinks', () => {
  it('agrees with the link pattern it replaced', async () => {
    await fc.assert(
      fc.property(markupLine, (text) => {
        expect(replaceLinks(text)).toBe(text.replaceAll(REFERENCE_LINK, '$1'));
      }),
      { numRuns: 20_000 },
    );
  });

  it.each([
    ['a link', 'see [the guide](docs/guide.md) first', 'see the guide first'],
    ['an image', '![logo](logo.svg) Title', 'logo Title'],
    ['an opening bracket inside the text', '[a [b](c)', 'a [b'],
    ['brackets that are not a link', '[a] (b) [c](d)', '[a] (b) c'],
    ['a link with no closing parenthesis', '[a](b [c](d', '[a](b [c](d'],
  ])('reduces %s to its text', (_label, text, expected) => {
    expect(replaceLinks(text)).toBe(expected);
  });

  it.each([
    ['opening brackets', '['.repeat(200_000)],
    ['unclosed link destinations', '[]('.repeat(100_000)],
    ['brackets never followed by a destination', '[a]'.repeat(100_000)],
  ])('scans a line of %s in linear time', (_label, text) => {
    expect(elapsed(() => replaceLinks(text))).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('summarise on hostile input', () => {
  it('summarises a paragraph of unclosed code spans in linear time', () => {
    const runs = Array.from({ length: 1_400 }, (_, index) => '`'.repeat(index + 1)).join('x');
    let result: { title: string; summary: string } | undefined;

    expect(elapsed(() => (result = summarise(`# T\n\n${'word '.repeat(40)}${runs}\n`, 'x')))).toBeLessThan(
      LINEAR_BUDGET_MS,
    );
    expect(result?.summary).toMatch(/^word(?: word)*/);
  });
});
