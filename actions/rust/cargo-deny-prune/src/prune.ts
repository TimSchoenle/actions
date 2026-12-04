/**
 * Removes stale entries from the `[bans] skip` array of a cargo-deny configuration, as text.
 *
 * The file is edited line by line, never parsed and re-serialised: the comments in a skip list are
 * the reason each entry exists, and a TOML round trip would drop every one of them.
 */
import { quoteForLog } from 'actions-util';

import { SkipListError } from './errors.js';

import type { StaleSkip } from './report.js';

/** The configuration after pruning, and what was taken out of it. */
export interface PruneResult {
  readonly text: string;
  /** The deleted entries as written in the file, `syn@1.0.109` included, in file order. */
  readonly removed: readonly string[];
}

/** A line split from its own terminator, so a file with mixed endings is written back as it was. */
interface Line {
  readonly content: string;
  readonly terminator: string;
}

function terminatorOf(chunk: string): string {
  if (chunk.endsWith('\r\n')) {
    return '\r\n';
  }

  return chunk.endsWith('\n') ? '\n' : '';
}

function splitLines(text: string): Line[] {
  return text
    .split(/(?<=\n)/)
    .filter((chunk) => chunk !== '')
    .map((chunk) => {
      const terminator = terminatorOf(chunk);

      return { content: chunk.slice(0, chunk.length - terminator.length), terminator };
    });
}

/**
 * The index just past a TOML basic or literal string opening at `start`, or -1 if it never closes.
 *
 * A multi-line string's `"""` opener returns -1, so the line is refused: read as a run of ordinary
 * strings, a reason like `"""", crate = "a" """"` would look like it names a crate.
 */
function stringEnd(text: string, start: number): number {
  const quote = text[start];

  if (text[start + 1] === quote && text[start + 2] === quote) {
    return -1;
  }

  for (let index = start + 1; index < text.length; index += 1) {
    if (quote === '"' && text[index] === '\\') {
      index += 1;
    } else if (text[index] === quote) {
      return index + 1;
    }
  }

  return -1;
}

function isQuote(char: string | undefined): boolean {
  return char === '"' || char === "'";
}

/** Drops a trailing `# comment`, ignoring any `#` inside a string. */
function withoutComment(text: string): string {
  let index = 0;

  while (index < text.length) {
    if (isQuote(text[index])) {
      const end = stringEnd(text, index);
      if (end === -1) {
        return text;
      }
      index = end;
    } else if (text[index] === '#') {
      return text.slice(0, index);
    } else {
      index += 1;
    }
  }

  return text;
}

/** The index just past the inline table opening at 0, skipping strings, or -1 if it never closes. */
function inlineTableEnd(text: string): number {
  let index = 1;

  while (index < text.length) {
    const char = text[index];

    if (isQuote(char)) {
      index = stringEnd(text, index);
      if (index === -1) {
        return -1;
      }
    } else if (char === '{') {
      return -1;
    } else if (char === '}') {
      return index + 1;
    } else {
      index += 1;
    }
  }

  return -1;
}

/**
 * Whether a line holds exactly one entry: an inline table or a string, then optionally a comma and
 * a comment. Scanned by hand, so a `}` or `#` inside a `reason` is read as text.
 */
function isSingleEntry(content: string): boolean {
  const trimmed = withoutComment(content).trim();
  let end = -1;

  if (trimmed.startsWith('{')) {
    end = inlineTableEnd(trimmed);
  } else if (isQuote(trimmed[0])) {
    end = stringEnd(trimmed, 0);
  }

  if (end === -1) {
    return false;
  }

  const rest = trimmed.slice(end).trim();

  return rest === '' || rest === ',';
}

/** The line's content with any comment and surrounding whitespace removed. */
function bare(line: Line): string {
  return withoutComment(line.content).trim();
}

function isProse(line: Line): boolean {
  return bare(line) === '';
}

function opensSkipArray(line: Line): boolean {
  const content = bare(line);
  const equals = content.indexOf('=');

  return equals !== -1 && content.slice(0, equals).trim() === 'skip' && content.slice(equals + 1).trim() === '[';
}

/** The 0-based lines of `skip = [` and its closing `]` inside the `[bans]` table. */
function skipArray(lines: readonly Line[]): { open: number; close: number } {
  const bans = lines.findIndex((line) => bare(line) === '[bans]');

  if (bans === -1) {
    throw new SkipListError('The configuration has no [bans] table.');
  }

  let open = -1;

  for (let index = bans + 1; index < lines.length && !bare(lines[index]).startsWith('['); index += 1) {
    if (opensSkipArray(lines[index])) {
      open = index;
      break;
    }
  }

  if (open === -1) {
    throw new SkipListError('The [bans] table has no multi-line skip array.');
  }

  const close = lines.findIndex((line, index) => index > open && bare(line) === ']');

  if (close === -1) {
    throw new SkipListError('The [bans] skip array is never closed.');
  }

  return { open, close };
}

/** The text inside the string opening at `start`, which `end` closes. */
function stringValue(text: string, start: number, end: number): string {
  return text.slice(start + 1, end - 1);
}

/** The key a value opening after `segment` is assigned to, or undefined if it is not a value. */
function keyOf(segment: string): string | undefined {
  const trimmed = segment.trim();

  if (!trimmed.endsWith('=')) {
    return undefined;
  }

  const key = trimmed.slice(0, -1).trim();
  const quote = key[0];

  return key.length >= 2 && isQuote(quote) && key.endsWith(quote) ? key.slice(1, -1) : key;
}

/** The `crate` or `name` value of an inline table, skipping every other key and its value. */
function tableName(table: string): string | undefined {
  let segmentStart = 1;
  let index = 1;

  while (index < table.length) {
    const char = table[index];

    if (isQuote(char)) {
      const end = stringEnd(table, index);
      const key = keyOf(table.slice(segmentStart, index));

      if (end === -1) {
        return undefined;
      }

      if (key === 'crate' || key === 'name') {
        return stringValue(table, index, end);
      }
      index = end;
    } else {
      if (char === ',') {
        segmentStart = index + 1;
      }
      index += 1;
    }
  }

  return undefined;
}

/**
 * The crate spec a single-entry line names: the string itself, or the inline table's `crate` or
 * `name` value. A `reason` or a comment never counts, so a reason quoting another crate cannot make
 * a stale report delete the wrong entry.
 */
function entryName(content: string): string | undefined {
  const trimmed = withoutComment(content).trim();

  const end = isQuote(trimmed[0]) ? stringEnd(trimmed, 0) : inlineTableEnd(trimmed);

  if (end === -1) {
    return undefined;
  }

  return isQuote(trimmed[0]) ? stringValue(trimmed, 0, end) : tableName(trimmed.slice(0, end));
}

/** Marks the reported entries, refusing any report that does not point at the entry it names. */
function markStale(lines: readonly Line[], open: number, close: number, stale: readonly StaleSkip[]): boolean[] {
  const remove = lines.map(() => false);

  for (const skip of stale) {
    const index = skip.line - 1;
    const line = lines[index];

    if (index <= open || index >= close || line === undefined) {
      throw new SkipListError(
        `cargo-deny reported line ${skip.line} for ${quoteForLog(skip.crate)}, which is outside the [bans] skip array.`,
      );
    }

    if (!isSingleEntry(line.content) || entryName(line.content) !== skip.crate) {
      throw new SkipListError(
        `Line ${skip.line} is not a single skip entry for ${quoteForLog(skip.crate)}: ${quoteForLog(line.content.trim())}`,
      );
    }

    remove[index] = true;
  }

  return remove;
}

/** The first index from `from` below `close` whose line is, or is not, prose. */
function scan(lines: readonly Line[], from: number, close: number, prose: boolean): number {
  let index = from;

  while (index < close && isProse(lines[index]) === prose) {
    index += 1;
  }

  return index;
}

/**
 * Where a removed paragraph's comment starts: at the last blank line above its entries, so a heading
 * set off by that line stays, or at the paragraph's start when there is none.
 */
function commentStart(lines: readonly Line[], start: number, firstEntry: number): number {
  for (let index = firstEntry - 1; index >= start; index -= 1) {
    if (lines[index].content.trim() === '') {
      return index;
    }
  }

  return start;
}

/**
 * Drops the comment of every paragraph whose entries were all removed.
 *
 * A paragraph is the comment lines directly above a run of entries. A comment separated from them by
 * a blank line is a heading over several paragraphs, and stays.
 */
function markOrphanedComments(lines: readonly Line[], open: number, close: number, remove: boolean[]): void {
  let start = open + 1;

  while (start < close) {
    const firstEntry = scan(lines, start, close, true);
    const end = scan(lines, firstEntry, close, false);
    const entries = remove.slice(firstEntry, end);

    if (entries.length > 0 && entries.every(Boolean)) {
      remove.fill(true, commentStart(lines, start, firstEntry), firstEntry);
    }

    start = end;
  }
}

/**
 * Returns the configuration without the stale skip entries and the comments that only explained them.
 *
 * @remarks
 * Every reported line is checked against the crate it names before anything is removed, so a report
 * from a different revision of the file stops the edit instead of deleting a neighbour. Each kept
 * line is written back with the terminator it had, so mixed line endings survive.
 *
 * @throws {@link SkipListError} if the file has no `[bans] skip` array, or a reported line is not a
 * single entry for the crate cargo-deny named.
 */
export function pruneSkips(text: string, stale: readonly StaleSkip[]): PruneResult {
  if (stale.length === 0) {
    return { text, removed: [] };
  }

  const lines = splitLines(text);
  const { open, close } = skipArray(lines);
  const remove = markStale(lines, open, close, stale);
  const byLine = new Map(stale.map((skip) => [skip.line, skip.crate]));
  const removed = [...byLine.entries()].sort(([left], [right]) => left - right).map(([, crate]) => crate);

  markOrphanedComments(lines, open, close, remove);

  return {
    text: lines
      .filter((_, index) => !remove[index])
      .map((line) => line.content + line.terminator)
      .join(''),
    removed,
  };
}
