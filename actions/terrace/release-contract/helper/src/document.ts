/**
 * Settles the one document a release attaches, whatever the number of build legs.
 *
 * Every leg compiles the same source tree with the same arguments, so copies that differ by a byte
 * mean a leg built something else, and which copy would be attached is a choice this refuses to make.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { DocumentError } from './errors.js';

import type { DocumentSource } from './options.js';

/** The file each build leg's directory holds. */
export const LEG_FILE = 'contract.json';

/** The document a release attaches, and the hash every later step holds it to. */
export interface SettledDocument {
  /** Absolute path. */
  readonly path: string;
  readonly sha256: string;
  /** How many build legs agreed on it; 1 for a single file. */
  readonly legs: number;
}

/** Hex SHA-256 of `bytes`. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readDocument(file: string): Promise<Buffer> {
  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch (error) {
    throw new DocumentError(`${file} cannot be read.`, error);
  }
  if (bytes.length === 0) {
    throw new DocumentError(`${file} is empty.`);
  }

  return bytes;
}

async function legFiles(directory: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    throw new DocumentError(`contracts: ${directory} is not a readable directory.`, error);
  }

  const files: string[] = [];
  for (const entry of entries
    .filter((candidate) => candidate.isDirectory())
    .sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const file = path.join(directory, entry.name, LEG_FILE);
    const found = await stat(file).catch(() => undefined);
    if (found?.isFile() === true) {
      files.push(file);
    }
  }

  return files;
}

/**
 * Resolves the source to one document, relative to `cwd`.
 *
 * @throws {DocumentError} when the file is missing or empty, no leg holds a document, or two legs
 * hold different bytes.
 */
export async function settleDocument(source: DocumentSource, cwd: string): Promise<SettledDocument> {
  if (source.kind === 'file') {
    const file = path.resolve(cwd, source.path);
    const bytes = await readDocument(file);

    return { path: file, sha256: sha256Hex(bytes), legs: 1 };
  }

  const directory = path.resolve(cwd, source.directory);
  const files = await legFiles(directory);
  const [first, ...rest] = files;
  if (first === undefined) {
    throw new DocumentError(`contracts: no ${directory}/*/${LEG_FILE}, so no build leg uploaded a document.`);
  }

  const reference = await readDocument(first);
  for (const file of rest) {
    const copy = await readDocument(file);
    if (!copy.equals(reference)) {
      throw new DocumentError(`${first} and ${file} differ: the build legs of one release disagree on the document.`);
    }
  }

  return { path: first, sha256: sha256Hex(reference), legs: files.length };
}

/**
 * Re-reads a document the check phase settled and holds it to the hash recorded then, so nothing can
 * swap the file between the phases.
 *
 * @throws {DocumentError} when the file changed or cannot be read.
 */
export async function reloadDocument(file: string, expectedSha256: string): Promise<Buffer> {
  const bytes = await readDocument(file);
  const actual = sha256Hex(bytes);
  if (actual !== expectedSha256) {
    throw new DocumentError(`${file} changed after it was checked: SHA-256 ${actual}, expected ${expectedSha256}.`);
  }

  return bytes;
}
