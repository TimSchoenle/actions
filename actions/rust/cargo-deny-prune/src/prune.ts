/**
 * Removes stale entries from the `[bans] skip` array of a cargo-deny configuration, as text.
 *
 * The file is edited line by line, never parsed and re-serialised: the comments in a skip list are
 * the reason each entry exists, and a TOML round trip would drop every one of them.
 */
import { quoteForLog } from 'actions-util';

import { SkipListError } from './errors.js';
import { entryName, isProse, isSingleEntry, skipArray, splitLines } from './skip-list.js';

import type { StaleSkip } from './report.js';
import type { Line } from './skip-list.js';

/** The configuration after pruning, and what was taken out of it. */
export interface PruneResult {
  readonly text: string;
  /** The deleted entries as written in the file, `syn@1.0.109` included, in file order. */
  readonly removed: readonly string[];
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

function isBlank(line: Line): boolean {
  return line.content.trim() === '';
}

/**
 * Where a removed paragraph's comment starts: just below the last blank line above its entries, so a
 * heading set off by that line stays, or at the paragraph's start when there is none. The blank line
 * itself is returned as `separator`, for {@link markLoneSeparators} to decide on once every
 * paragraph has been marked.
 */
function commentStart(lines: readonly Line[], start: number, firstEntry: number): { from: number; separator?: number } {
  for (let index = firstEntry - 1; index >= start; index -= 1) {
    if (isBlank(lines[index])) {
      return { from: index + 1, separator: index };
    }
  }

  return { from: start };
}

/**
 * Drops the comment of every paragraph whose entries were all removed, and returns the blank lines
 * that set those paragraphs apart.
 *
 * A paragraph is the comment lines directly above a run of entries. A comment separated from them by
 * a blank line is a heading over several paragraphs, and stays.
 */
function markOrphanedComments(lines: readonly Line[], open: number, close: number, remove: boolean[]): number[] {
  const separators: number[] = [];
  let start = open + 1;

  while (start < close) {
    const firstEntry = scan(lines, start, close, true);
    const end = scan(lines, firstEntry, close, false);
    const entries = remove.slice(firstEntry, end);

    if (entries.length > 0 && entries.every(Boolean)) {
      const { from, separator } = commentStart(lines, start, firstEntry);

      remove.fill(true, from, firstEntry);
      if (separator !== undefined) {
        separators.push(separator);
      }
    }

    start = end;
  }

  return separators;
}

/**
 * The nearest kept line from `index` in the `step` direction. The array's own brackets are never
 * removed, so the scan stops at them at the latest.
 */
function nearestKept(remove: readonly boolean[], index: number, step: 1 | -1): number {
  let next = index + step;

  while (remove[next]) {
    next += step;
  }

  return next;
}

/**
 * Drops each separator of a removed paragraph that no longer separates two kept lines.
 *
 * A separator stays while kept text lies on both sides of it: dropping it would join the heading
 * above to the next paragraph's comment, and a later prune of that paragraph would take the heading
 * with it. It goes when it would be left first or last in the array, or beside another blank line.
 * Only these separators are judged here; every other blank line is left as it was.
 */
function markLoneSeparators(
  lines: readonly Line[],
  open: number,
  close: number,
  remove: boolean[],
  separators: readonly number[],
): void {
  for (const separator of separators) {
    const above = nearestKept(remove, separator, -1);
    const below = nearestKept(remove, separator, 1);

    if (above <= open || below >= close || isBlank(lines[above]) || isBlank(lines[below])) {
      remove[separator] = true;
    }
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

  markLoneSeparators(lines, open, close, remove, markOrphanedComments(lines, open, close, remove));

  return {
    text: lines
      .filter((_, index) => !remove[index])
      .map((line) => line.content + line.terminator)
      .join(''),
    removed,
  };
}
