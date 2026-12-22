/**
 * Content digests: SHA-256 for the bundle manifest, and git's object ids for the Git Data API.
 *
 * @packageDocumentation
 */
import { createHash } from 'node:crypto';

/** Lowercase hexadecimal SHA-256 of `content`. */
export function sha256Hex(content: Uint8Array | string): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Whether `value` is a lowercase hexadecimal SHA-256 digest. */
export function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

/** A repository's object format: the hash its object ids are computed with. */
export type GitObjectFormat = 'sha1' | 'sha256';

/** Hex digits in an object id of each format. */
const OBJECT_ID_LENGTH: Readonly<Record<GitObjectFormat, number>> = { sha1: 40, sha256: 64 };

/**
 * Whether `value` is a full lowercase hexadecimal object id, as git and the GitHub API print one: 40
 * digits in a SHA-1 repository, 64 in a SHA-256 one. With `format`, only that format's length counts.
 */
export function isGitObjectId(value: string, format?: GitObjectFormat): boolean {
  if (!/^[0-9a-f]+$/.test(value)) {
    return false;
  }

  return format === undefined
    ? value.length === OBJECT_ID_LENGTH.sha1 || value.length === OBJECT_ID_LENGTH.sha256
    : value.length === OBJECT_ID_LENGTH[format];
}

/**
 * The object format of the repository a full object id comes from, told by its length.
 *
 * @throws an `Error` when `id` is not a full lowercase object id of either format
 */
export function gitObjectFormatOf(id: string): GitObjectFormat {
  if (!isGitObjectId(id)) {
    throw new Error(`${JSON.stringify(id)} is not a full lowercase git object id.`);
  }

  return id.length === OBJECT_ID_LENGTH.sha256 ? 'sha256' : 'sha1';
}

/** git's object id of `body` stored as an object of `type`: `format`'s hash of `<type> <size>\0<body>`. */
function gitObjectId(format: GitObjectFormat, type: 'blob' | 'tree', body: Uint8Array): string {
  return createHash(format).update(`${type} ${body.byteLength}\0`).update(body).digest('hex');
}

/**
 * git's object id of a file with this content in a repository of `format`: what `git hash-object`
 * prints there and the Git Data API returns.
 */
export function gitBlobId(format: GitObjectFormat, content: Uint8Array): string {
  return gitObjectId(format, 'blob', content);
}

/** File modes git records in a tree. */
export type GitTreeMode = '100644' | '100755' | '120000' | '040000' | '160000';

/** One entry of a git tree object. */
export interface GitTreeEntry {
  readonly name: string;
  readonly mode: GitTreeMode;
  readonly sha: string;
}

/**
 * git's sort key for a tree entry: the name, with a `/` appended for a subtree, compared by bytes.
 * Without the `/` a directory `a` and a file `a.txt` would sort the wrong way round.
 */
function treeSortKey(entry: GitTreeEntry): Buffer {
  return Buffer.from(entry.mode === '040000' ? `${entry.name}/` : entry.name, 'utf8');
}

/**
 * git's object id of a tree with these entries in a repository of `format`, computed locally.
 *
 * Lets a caller know the id of a tree before asking GitHub to create it, and check the id GitHub
 * returns against it. A subtree's mode is written as `40000`, without the leading zero, as git does.
 * Each entry's id is stored as raw bytes, so every one must be a full id of `format`.
 *
 * @throws an `Error` when an entry's id is not a full lowercase object id of `format`
 */
export function gitTreeId(format: GitObjectFormat, entries: readonly GitTreeEntry[]): string {
  const foreign = entries.find((entry) => !isGitObjectId(entry.sha, format));
  if (foreign !== undefined) {
    throw new Error(
      `Tree entry ${JSON.stringify(foreign.name)} has id ${JSON.stringify(foreign.sha)}, not a full ${format} object id.`,
    );
  }

  const sorted = [...entries].sort((a, b) => Buffer.compare(treeSortKey(a), treeSortKey(b)));
  const parts = sorted.map((entry) =>
    Buffer.concat([
      Buffer.from(`${entry.mode === '040000' ? '40000' : entry.mode} ${entry.name}\0`, 'utf8'),
      Buffer.from(entry.sha, 'hex'),
    ]),
  );

  return gitObjectId(format, 'tree', Buffer.concat(parts));
}
