import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { gitBlobId, gitObjectFormatOf, gitTreeId, isGitObjectId, isSha256Hex, sha256Hex } from './hash.js';

import type { GitObjectFormat } from './hash.js';

/** Runs git in `cwd` and returns trimmed stdout. */
function git(cwd: string, args: string[], input?: string): string {
  return execFileSync('git', args, { cwd, input, encoding: 'utf8' }).trim();
}

describe('sha256Hex', () => {
  it('matches the known digest of the empty string', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('validates digests and object ids', () => {
    expect(isSha256Hex('a'.repeat(64))).toBe(true);
    expect(isSha256Hex('A'.repeat(64))).toBe(false);
    expect(isGitObjectId('0'.repeat(40))).toBe(true);
    expect(isGitObjectId('0'.repeat(64))).toBe(true);
    expect(isGitObjectId('0'.repeat(39))).toBe(false);
    expect(isGitObjectId('0'.repeat(41))).toBe(false);
    expect(isGitObjectId('0'.repeat(65))).toBe(false);
    expect(isGitObjectId('A'.repeat(40))).toBe(false);
    expect(isGitObjectId('0'.repeat(40), 'sha1')).toBe(true);
    expect(isGitObjectId('0'.repeat(64), 'sha1')).toBe(false);
    expect(isGitObjectId('0'.repeat(64), 'sha256')).toBe(true);
    expect(isGitObjectId('0'.repeat(40), 'sha256')).toBe(false);
  });
});

describe('gitObjectFormatOf', () => {
  it('tells the format by the length of a full id', () => {
    expect(gitObjectFormatOf('a'.repeat(40))).toBe('sha1');
    expect(gitObjectFormatOf('a'.repeat(64))).toBe('sha256');
  });

  it.each(['', 'a'.repeat(39), 'a'.repeat(63), 'A'.repeat(40), `${'a'.repeat(40)}\n`])('refuses %j', (id) => {
    expect(() => gitObjectFormatOf(id)).toThrow(/not a full lowercase git object id/);
  });
});

describe.each<GitObjectFormat>(['sha1', 'sha256'])('git object ids in a %s repository', (format) => {
  it('agree with git for a blob and for a tree with a subtree that sorts after a same-prefix file', () => {
    const repo = fs.mkdtempSync(path.join(tmpdir(), 'action-graph-hash-'));
    try {
      git(repo, ['init', '--quiet', `--object-format=${format}`]);
      const content = Buffer.from('console.log(1);\n');
      const blob = git(repo, ['hash-object', '-w', '--stdin'], content.toString());
      expect(gitBlobId(format, content)).toBe(blob);

      const inner = git(repo, ['mktree'], `100644 blob ${blob}\tindex.js\n`);
      const outer = git(
        repo,
        ['mktree'],
        `100644 blob ${blob}\tdist.js\n040000 tree ${inner}\tdist\n100755 blob ${blob}\tz\n`,
      );

      expect(gitTreeId(format, [{ name: 'index.js', mode: '100644', sha: blob }])).toBe(inner);
      expect(
        gitTreeId(format, [
          { name: 'z', mode: '100755', sha: blob },
          { name: 'dist', mode: '040000', sha: inner },
          { name: 'dist.js', mode: '100644', sha: blob },
        ]),
      ).toBe(outer);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  });

  it('refuses an entry whose id belongs to the other format', () => {
    const foreign = format === 'sha1' ? 'a'.repeat(64) : 'a'.repeat(40);

    expect(() => gitTreeId(format, [{ name: 'index.js', mode: '100644', sha: foreign }])).toThrow(
      new RegExp(`not a full ${format} object id`),
    );
  });
});
