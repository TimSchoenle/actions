import { generateKeyPairSync } from 'node:crypto';

/** A fresh RSA key pair per test run; small, since nothing it signs leaves the test. */
export function testKeyPair(): { privateKey: string; publicKey: string } {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
    publicKeyEncoding: { format: 'pem', type: 'spki' },
  });
}
