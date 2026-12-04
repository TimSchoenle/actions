/**
 * Reads the `[bans] skip` array of a cargo-deny configuration as lines, for the code that prunes it
 * and the code that checks a pruned copy.
 *
 * Scanned by hand rather than parsed as TOML: the edits keep every other byte of the file, and
 * both sides must agree on which lines are entries, so they share this one reading.
 */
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

/** The 0-based lines of `skip = [` and its closing `]` inside the `[bans]` table. */
export function skipArray(lines: readonly Line[]): { open: number; close: number } {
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
export function entryName(content: string): string | undefined {
  const trimmed = withoutComment(content).trim();

  const end = isQuote(trimmed[0]) ? stringEnd(trimmed, 0) : inlineTableEnd(trimmed);

  if (end === -1) {
    return undefined;
  }

  return isQuote(trimmed[0]) ? stringValue(trimmed, 0, end) : tableName(trimmed.slice(0, end));
}
