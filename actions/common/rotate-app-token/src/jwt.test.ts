import { createVerify } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createAppJwt } from './jwt.js';
import { testKeyPair } from './test-keys.js';

describe('createAppJwt', () => {
  it('signs a backdated nine-minute RS256 token issued by the App', () => {
    const { privateKey, publicKey } = testKeyPair();
    const jwt = createAppJwt('12345', privateKey, new Date('2026-12-09T08:00:00Z'));
    const [header, payload, signature] = jwt.split('.');

    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toEqual({
      exp: 1_796_803_680,
      iat: 1_796_803_140,
      iss: '12345',
    });
    expect(createVerify('RSA-SHA256').update(`${header}.${payload}`).verify(publicKey, signature, 'base64url')).toBe(
      true,
    );
  });
});
