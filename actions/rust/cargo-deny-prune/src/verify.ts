/**
 * Checks that a changed cargo-deny configuration differs from its committed copy only by deleted
 * `[bans] skip` entries, which is the one change pruning makes.
 *
 * Meant for the job that commits what a build job produced. Deleting a skip entry can only make the
 * bans check stricter, while any other edit could loosen policy, so a configuration that passes here
 * is safe to commit without review whoever wrote it.
 */
import { quoteForLog } from 'actions-util';

import { SkipListError } from './errors.js';
import { entryName, isProse, isSingleEntry, skipArray, splitLines } from './skip-list.js';

import type { Line } from './skip-list.js';

// `ignoreBOM` keeps a byte-order mark in the text, so adding or dropping one is a change.
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const GAINED = 'The configuration gained or changed a line; only deleting skip entries is allowed.';

/** What the change removed, in the shape pruning reports it. */
export interface VerifyResult {
  /** The deleted entries as written in the file, in file order. Empty when nothing changed. */
  readonly removed: readonly string[];
}

/**
 * Decodes a configuration read as bytes, refusing what a text check could not see.
 *
 * @throws {@link SkipListError} if the bytes hold a NUL or are not UTF-8.
 */
export function decodeConfig(bytes: Uint8Array, which: string): string {
  if (bytes.includes(0)) {
    throw new SkipListError(`The ${which} configuration contains a NUL byte.`);
  }

  try {
    return UTF8.decode(bytes);
  } catch (error) {
    throw new SkipListError(`The ${which} configuration is not UTF-8: ${String(error)}`);
  }
}

function raw(line: Line): string {
  return line.content + line.terminator;
}

/**
 * The committed array must hold nothing but entries, comments and blank lines. The range ends at the
 * first line that is only `]`, so an array closed on its last entry's line (`"b" ]`) would stretch it
 * over whatever follows, a `deny` list included, and let a deletion there pass as a skip entry.
 */
function refuseForeignLines(lines: readonly Line[], open: number, close: number): void {
  for (let index = open + 1; index < close; index += 1) {
    if (!isProse(lines[index]) && !isSingleEntry(lines[index].content)) {
      throw new SkipListError(
        `Line ${index + 1} of the committed [bans] skip array is not a single entry, a comment or a blank line: ${quoteForLog(lines[index].content.trim())}`,
      );
    }
  }
}

/**
 * A multi-line string can hold a line that reads as an entry or a comment, and deleting its closing
 * line would change how the rest of the file parses, so an array holding one is not checked at all.
 */
function refuseMultiLineStrings(lines: readonly Line[], open: number, close: number): void {
  for (let index = open + 1; index < close; index += 1) {
    if (lines[index].content.includes('"""') || lines[index].content.includes("'''")) {
      throw new SkipListError(`Line ${index + 1} opens a multi-line string inside the [bans] skip array.`);
    }
  }
}

/** The entry a removed line held, `undefined` for a comment or blank line, or an error for anything else. */
function removedEntry(line: Line, index: number, open: number, close: number): string | undefined {
  if (index <= open || index >= close) {
    throw new SkipListError(`Line ${index + 1} was removed or changed outside the [bans] skip array.`);
  }

  if (isProse(line)) {
    return undefined;
  }

  const name = isSingleEntry(line.content) ? entryName(line.content) : undefined;

  if (name === undefined) {
    throw new SkipListError(
      `Line ${index + 1} was removed or changed, and is not a single skip entry, a comment or a blank line: ${quoteForLog(line.content.trim())}`,
    );
  }

  return name;
}

/**
 * Returns the skip entries `after` removed from `before`, refusing any other difference.
 *
 * @remarks
 * `after` must be `before` with whole lines deleted, each with its terminator, and every deleted line
 * must lie inside the `[bans] skip` array and be one entry, a comment or a blank line. The lines are
 * matched earliest first: whichever lines a hostile change meant to delete, a match that passes means
 * the result is a file pruning could have written.
 *
 * @throws {@link SkipListError} if `before` has no skip array, or `after` adds, changes or reorders a
 * line, or deletes one these rules do not allow.
 */
export function verifyPrune(before: string, after: string): VerifyResult {
  if (before === after) {
    return { removed: [] };
  }

  const old = splitLines(before);
  const kept = splitLines(after);
  const { open, close } = skipArray(old);
  const removed: string[] = [];
  let matched = 0;

  if (kept.length >= old.length) {
    throw new SkipListError(GAINED);
  }

  refuseMultiLineStrings(old, open, close);
  refuseForeignLines(old, open, close);

  for (const [index, line] of old.entries()) {
    if (matched < kept.length && raw(line) === raw(kept[matched])) {
      matched += 1;
      continue;
    }

    const name = removedEntry(line, index, open, close);

    if (name !== undefined) {
      removed.push(name);
    }
  }

  if (matched !== kept.length) {
    throw new SkipListError(GAINED);
  }

  return { removed };
}
