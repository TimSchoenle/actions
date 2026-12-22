import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { reloadDocument, settleDocument, sha256Hex } from './document.js';
import { DocumentError } from './errors.js';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'release-contract-document-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function leg(name: string, content: string): Promise<void> {
  await mkdir(path.join(root, 'legs', name), { recursive: true });
  await writeFile(path.join(root, 'legs', name, 'contract.json'), content);
}

describe('settleDocument', () => {
  it('resolves one file relative to the working directory and hashes it', async () => {
    await writeFile(path.join(root, 'contract.json'), '{}');

    await expect(settleDocument({ kind: 'file', path: 'contract.json' }, root)).resolves.toEqual({
      path: path.join(root, 'contract.json'),
      sha256: sha256Hex(Buffer.from('{}')),
      legs: 1,
    });
  });

  it('refuses a missing or empty file', async () => {
    await writeFile(path.join(root, 'empty.json'), '');

    await expect(settleDocument({ kind: 'file', path: 'missing.json' }, root)).rejects.toThrow(DocumentError);
    await expect(settleDocument({ kind: 'file', path: 'empty.json' }, root)).rejects.toThrow('is empty');
  });

  it('takes the first leg in name order when every leg agrees', async () => {
    await leg('arm64', '{"a":1}');
    await leg('amd64', '{"a":1}');
    await mkdir(path.join(root, 'legs', 'no-contract'));
    await writeFile(path.join(root, 'legs', 'stray.json'), 'ignored');

    await expect(settleDocument({ kind: 'legs', directory: 'legs' }, root)).resolves.toEqual({
      path: path.join(root, 'legs', 'amd64', 'contract.json'),
      sha256: sha256Hex(Buffer.from('{"a":1}')),
      legs: 2,
    });
  });

  it('refuses legs that differ by one byte', async () => {
    await leg('amd64', '{"a":1}');
    await leg('arm64', '{"a":1}\n');

    await expect(settleDocument({ kind: 'legs', directory: 'legs' }, root)).rejects.toThrow('disagree on the document');
  });

  it('refuses a directory with no leg and one that does not exist', async () => {
    await mkdir(path.join(root, 'legs'));

    await expect(settleDocument({ kind: 'legs', directory: 'legs' }, root)).rejects.toThrow(
      'no build leg uploaded a document',
    );
    await expect(settleDocument({ kind: 'legs', directory: 'nowhere' }, root)).rejects.toThrow(
      'is not a readable directory',
    );
  });
});

describe('reloadDocument', () => {
  it('returns the bytes when the hash still matches, and refuses a changed file', async () => {
    const file = path.join(root, 'contract.json');
    await writeFile(file, '{}');

    await expect(reloadDocument(file, sha256Hex(Buffer.from('{}')))).resolves.toEqual(Buffer.from('{}'));
    await writeFile(file, '{ }');
    await expect(reloadDocument(file, sha256Hex(Buffer.from('{}')))).rejects.toThrow('changed after it was checked');
  });
});
