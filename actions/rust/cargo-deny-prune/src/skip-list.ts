/**
 * Reads the `[bans] skip` array of a cargo-deny configuration as lines, for the code that prunes it
 * and the code that checks a pruned copy.
 *
 * Scanned by hand rather than parsed as TOML: the edits keep every other byte of the file, and
 * both sides must agree on which lines are entries, so they share this one reading.
 */
import { quoteForLog } from 'actions-util';

import { SkipListError } from './errors.js';

/** A line split from its own terminator, so a file with mixed endings is written back as it was. */
export interface Line {
  readonly content: string;
  readonly terminator: string;
}

function terminatorOf(chunk: string): string {
  if (chunk.endsWith('\r\n')) {
    return '\r\n';
  }

  return chunk.endsWith('\n') ? '\n' : '';
}

export function splitLines(text: string): Line[] {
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
export function stringEnd(text: string, start: number): number {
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

export function isQuote(char: string | undefined): boolean {
  return char === '"' || char === "'";
}

/** Drops a trailing `# comment`, ignoring any `#` inside a string. */
export function withoutComment(text: string): string {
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
export function isSingleEntry(content: string): boolean {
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
export function bare(line: Line): string {
  return withoutComment(line.content).trim();
}

export function isProse(line: Line): boolean {
  return bare(line) === '';
}

function opensSkipArray(line: Line): boolean {
  const content = bare(line);
  const equals = content.indexOf('=');

  return equals !== -1 && content.slice(0, equals).trim() === 'skip' && content.slice(equals + 1).trim() === '[';
}

/** Where a scan of one line ends: inside a multi-line string with this delimiter, or outside any. */
type StringState = '"""' | "'''" | undefined;

/** The index just past the `delimiter` closing a multi-line string from `start`, or -1 if none does. */
function multiLineEnd(text: string, start: number, delimiter: '"""' | "'''"): number {
  for (let index = start; index < text.length; index += 1) {
    if (delimiter === '"""' && text[index] === '\\') {
      index += 1;
    } else if (text.startsWith(delimiter, index)) {
      return index + 3;
    }
  }

  return -1;
}

/**
 * Scans `text` from `start`, outside any string, up to the first multi-line string it opens. Returns
 * that string's delimiter and the index after it, or `undefined` once the line ends, a comment
 * starts, or a single-line string never closes.
 */
function nextMultiLineOpener(text: string, start: number): { delimiter: '"""' | "'''"; index: number } | undefined {
  let index = start;

  while (index < text.length && text[index] !== '#') {
    if (text.startsWith('"""', index) || text.startsWith("'''", index)) {
      return { delimiter: text[index] === '"' ? '"""' : "'''", index: index + 3 };
    }

    if (isQuote(text[index])) {
      index = stringEnd(text, index);
      if (index === -1) {
        return undefined;
      }
    } else {
      index += 1;
    }
  }

  return undefined;
}

/** The state after `text`, starting in `state`. */
function scanLine(text: string, state: StringState): StringState {
  let current = state;
  let index = 0;

  for (;;) {
    if (current !== undefined) {
      const end = multiLineEnd(text, index, current);

      if (end === -1) {
        return current;
      }
      index = end;
    }

    const opener = nextMultiLineOpener(text, index);

    if (opener === undefined) {
      return undefined;
    }
    current = opener.delimiter;
    index = opener.index;
  }
}

/**
 * Which lines begin inside a multi-line string. Their text is a value, not TOML, so a `[bans]` or
 * `skip = [` written in a `reason` must not be taken for the real one.
 */
function linesInsideStrings(lines: readonly Line[]): boolean[] {
  let state: StringState;

  return lines.map((line) => {
    const inside = state !== undefined;
    state = scanLine(line.content, state);
    return inside;
  });
}

/** Whether the line, outside its comment, opens or closes a multi-line string. */
function holdsMultiLineString(line: Line): boolean {
  const code = withoutComment(line.content);

  return code.includes('"""') || code.includes("'''");
}

/**
 * Refuses an array holding anything but one entry, a comment or a blank line per line. Pruning and
 * verification both read the array through here, so they accept the same files: an entry sharing a
 * line, or a multi-line string whose lines can read as entries, would make one of them guess.
 */
function refuseIrregularLines(lines: readonly Line[], open: number, close: number): void {
  for (let index = open + 1; index < close; index += 1) {
    const line = lines[index];

    if (holdsMultiLineString(line)) {
      throw new SkipListError(`Line ${index + 1} of the [bans] skip array holds a multi-line string.`);
    }

    if (!isProse(line) && !isSingleEntry(line.content)) {
      throw new SkipListError(
        `Line ${index + 1} of the [bans] skip array is not a single entry, a comment or a blank line: ${quoteForLog(line.content.trim())}`,
      );
    }
  }
}

/**
 * The 0-based lines of `skip = [` and its closing `]` inside the `[bans]` table.
 *
 * @throws {@link SkipListError} if there is no such array, or it holds a line that is not one entry,
 * a comment or a blank line.
 */
export function skipArray(lines: readonly Line[]): { open: number; close: number } {
  const inString = linesInsideStrings(lines);
  const code = (index: number): string => (inString[index] ? '' : bare(lines[index]));
  const bans = lines.findIndex((_, index) => code(index) === '[bans]');

  if (bans === -1) {
    throw new SkipListError('The configuration has no [bans] table.');
  }

  let open = -1;

  for (let index = bans + 1; index < lines.length && !code(index).startsWith('['); index += 1) {
    if (!inString[index] && opensSkipArray(lines[index])) {
      open = index;
      break;
    }
  }

  if (open === -1) {
    throw new SkipListError('The [bans] table has no multi-line skip array.');
  }

  const close = lines.findIndex((_, index) => index > open && code(index) === ']');

  if (close === -1) {
    throw new SkipListError('The [bans] skip array is never closed.');
  }

  refuseIrregularLines(lines, open, close);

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
export function entryName(content: string): string | undefined {
  const trimmed = withoutComment(content).trim();

  const end = isQuote(trimmed[0]) ? stringEnd(trimmed, 0) : inlineTableEnd(trimmed);

  if (end === -1) {
    return undefined;
  }

  return isQuote(trimmed[0]) ? stringValue(trimmed, 0, end) : tableName(trimmed.slice(0, end));
}
