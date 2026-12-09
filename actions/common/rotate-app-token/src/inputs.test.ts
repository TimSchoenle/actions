import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  pairCredentials,
  parseAppIds,
  parseOwner,
  parsePermissions,
  parsePrivateKeys,
  parseRepositories,
} from './inputs.js';
import { testKeyPair } from './test-keys.js';

const KEY_A = testKeyPair().privateKey;
const KEY_B = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { format: 'pem', type: 'pkcs1' },
  publicKeyEncoding: { format: 'pem', type: 'spki' },
}).privateKey;

describe('parseAppIds', () => {
  it('reads App IDs and client IDs, one per line or comma-separated', () => {
    expect(parseAppIds('12345\nIv23liAbC.x, 678\n\n')).toEqual(['12345', 'Iv23liAbC.x', '678']);
  });

  it.each([
    ['', /at least one/],
    [' \n , ', /at least one/],
    ['12 34', /App IDs or client IDs/],
    ['../app', /App IDs or client IDs/],
    ['1\n1', /same App more than once/],
  ])('rejects %j', (value, message) => {
    expect(() => parseAppIds(value)).toThrow(message);
  });
});

describe('parsePrivateKeys', () => {
  it('splits concatenated PKCS#8 and PKCS#1 keys', () => {
    expect(parsePrivateKeys(`${KEY_A}\n${KEY_B}`)).toEqual([KEY_A.trim(), KEY_B.trim()]);
  });

  it('reads escaped line breaks', () => {
    expect(parsePrivateKeys(KEY_A.trim().replaceAll('\n', '\\n'))).toEqual([KEY_A.trim()]);
  });

  it('rejects input without a key', () => {
    expect(() => parsePrivateKeys('not a key')).toThrow(/at least one PEM private key/);
  });

  it('rejects text outside the keys without quoting it', () => {
    const run = (): string[] => parsePrivateKeys(`secret-ish\n${KEY_A}`);

    expect(run).toThrow(/text outside its PEM blocks/);
    expect(run).not.toThrow(/secret-ish/);
  });

  it('rejects a block that is not a usable key, naming its position', () => {
    const broken = '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----';

    expect(() => parsePrivateKeys(`${KEY_A}\n${broken}`)).toThrow(/private key 2 in private_keys is not a valid/);
  });

  it('rejects a block whose end label does not match its start', () => {
    expect(() => parsePrivateKeys(KEY_A.replace('END PRIVATE KEY', 'END RSA PRIVATE KEY'))).toThrow(
      /at least one PEM private key/,
    );
  });
});

describe('pairCredentials', () => {
  it('pairs by position', () => {
    expect(pairCredentials(['1', '2'], ['a', 'b'])).toEqual([
      { appId: '1', privateKey: 'a' },
      { appId: '2', privateKey: 'b' },
    ]);
  });

  it('rejects a count mismatch', () => {
    expect(() => pairCredentials(['1', '2'], ['a'])).toThrow(/names 2 App\(s\) but private_keys holds 1 key/);
  });
});

describe('parseOwner', () => {
  it('trims a valid account name', () => {
    expect(parseOwner(' Tim-Schoenle ')).toBe('Tim-Schoenle');
  });

  it.each(['', 'a/b', '-lead', 'x'.repeat(40)])('rejects %j', (value) => {
    expect(() => parseOwner(value)).toThrow(/owner must be a GitHub account name/);
  });
});

describe('parseRepositories', () => {
  it('reads names, dropping duplicates and blanks', () => {
    expect(parseRepositories('a, b.c\nd_e\n\na')).toEqual(['a', 'b.c', 'd_e']);
  });

  it('accepts an empty value', () => {
    expect(parseRepositories('')).toEqual([]);
  });

  it.each(['owner/repo', '..', 'a b'])('rejects %j', (value) => {
    expect(() => parseRepositories(value)).toThrow(/repository names without the owner/);
  });

  it('rejects more repositories than GitHub allows', () => {
    expect(() => parseRepositories(Array.from({ length: 501 }, (_, i) => `r${i}`).join(','))).toThrow(/at most 500/);
  });
});

describe('parsePermissions', () => {
  it('reads name: access pairs and normalizes hyphens', () => {
    expect(parsePermissions('contents: write\n  pull-requests:read\n\nadministration: admin')).toEqual({
      administration: 'admin',
      contents: 'write',
      pull_requests: 'read',
    });
  });

  it('accepts an empty value', () => {
    expect(parsePermissions(' \n')).toEqual({});
  });

  it.each(['contents', 'contents: none', 'Contents: write', ': write', 'contents: write: x'])('rejects %j', (value) => {
    expect(() => parsePermissions(value)).toThrow(/one name: access pair per line/);
  });

  it('rejects a permission named twice, in either spelling', () => {
    expect(() => parsePermissions('pull_requests: read\npull-requests: write')).toThrow(/more than once/);
  });
});
