import { generateKeyPairSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  commandInjectionPayload,
  expectCleanRejection,
  expectNoInjection,
  expectSecretNotLeaked,
  runAction,
} from 'actions-e2e';
import { describe, expect, it } from 'vitest';

import type { ActionInput, ActionOutput } from '../src/generated/action-io.js';
import type { ActionRunResult, ExpectedOutcome, ProvidedInputs } from 'actions-e2e';

/**
 * End-to-end cases for `actions/common/rotate-app-token`.
 *
 * The suite holds no App key, so these cases cover input validation and an App that produces no
 * token: a throwaway key signs a JWT for an App that does not exist. Where the job's allowlist lets
 * the request through GitHub refuses it; in Verify's tokenless group it fails at the connection.
 * Either way no installation's budget is spent. Minting from real Apps and choosing between them is the extra job in
 * `.github/verify/common-rotate-app-token.yaml`, which holds the test Apps' keys.
 *
 * `owner` defaults to a `${{ }}` expression only the runner resolves, so every case passes it.
 */

const ACTION_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

const THROWAWAY_KEY = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
  publicKeyEncoding: { format: 'pem', type: 'spki' },
}).privateKey;

/** A client ID no App has. */
const UNKNOWN_APP = 'Iv23liNoSuchAppExists0';

function run(inputs: ProvidedInputs<ActionInput>, expected: ExpectedOutcome): Promise<ActionRunResult<ActionOutput>> {
  return runAction<ActionInput, ActionOutput>({
    actionDirectory: ACTION_DIRECTORY,
    inputs: {
      app_ids: UNKNOWN_APP,
      private_keys: THROWAWAY_KEY,
      owner: 'TimSchoenle',
      repositories: 'actions-testing',
      permissions: 'metadata: read',
      ...inputs,
    },
    expect: expected,
  });
}

describe('rotate-app-token', () => {
  it('fails, naming each App, when no App produces a token', async () => {
    const result = await run({}, 'failure');

    expectCleanRejection(result, /None of the 1 App\(s\) produced a token for TimSchoenle/);
    expect(result.warnings.join('\n')).toContain(`App 1 (${UNKNOWN_APP}) produced no token:`);
    expect(result.outputs).toEqual({});
  });

  it('rejects a key count that does not match the Apps, before any request', async () => {
    const result = await run({ app_ids: `${UNKNOWN_APP}\n12345` }, 'failure');

    expectCleanRejection(result, /names 2 App\(s\) but private_keys holds 1 key/);
    expect(result.warnings).toEqual([]);
  });

  it('rejects text that is not a private key', async () => {
    const result = await run({ private_keys: 'ghp_not_a_key' }, 'failure');

    expectCleanRejection(result, /at least one PEM private key/);
  });

  it('rejects an owner/name pair in repositories', async () => {
    const result = await run({ repositories: 'TimSchoenle/actions-testing' }, 'failure');

    expectCleanRejection(result, /repository names without the owner/);
  });

  describe('under hostile input', () => {
    it('rejects an owner that forges workflow commands, without any taking effect', async () => {
      const result = await run({ owner: commandInjectionPayload() }, 'failure');

      expectCleanRejection(result, /owner must be a GitHub account name/);
      expectNoInjection(result);
    });

    it('never echoes the private key and masks the JWT it signs', async () => {
      const result = await run({}, 'failure');
      const keyLine = THROWAWAY_KEY.split('\n')[1];

      expectSecretNotLeaked(result, keyLine);
      expect(result.masks.some((mask) => mask.split('.').length === 3)).toBe(true);
    });
  });
});
