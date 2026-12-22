import { fileURLToPath } from 'node:url';

import {
  commandInjectionPayload,
  expectCleanRejection,
  expectNoInjection,
  expectSecretNotLeaked,
  runAction,
  ScratchRepo,
} from 'actions-e2e';
import { afterAll, describe, expect, it } from 'vitest';

import type { ActionInput, ActionOutput } from '../src/generated/action-io.js';
import type { ActionRunResult, ExpectedOutcome, ProvidedInputs } from 'actions-e2e';

/**
 * End-to-end cases for `actions/maintenance/rerun-rate-limited`.
 *
 * The suite's token is scoped to `metadata: read`, which cannot list workflow runs, so these cases
 * cover what holds before the run API is reached: input validation, the budget gate (`GET
 * /rate_limit` needs no permission and is not counted against the budget), and a clean failure when
 * the token may not list runs. Choosing and re-running runs is covered by the unit suite against a
 * fake API; doing it for real needs `actions: write` and `checks: read` on the test app and a scratch
 * workflow that failed on the rate limit, which cannot be produced on demand.
 *
 * `repository` defaults to a `${{ }}` expression only the runner resolves, so every case passes it.
 */

const ACTION_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

/** The largest value `min_remaining` accepts, above any real budget, so the gate always closes. */
const UNREACHABLE_BUDGET = '999999999';

describe('rerun-rate-limited', () => {
  const scratch = ScratchRepo.fromEnvironment('rerun-rate-limited');

  afterAll(async () => {
    await scratch.teardown();
  });

  function run(inputs: ProvidedInputs<ActionInput>, expected: ExpectedOutcome): Promise<ActionRunResult<ActionOutput>> {
    return runAction<ActionInput, ActionOutput>({
      actionDirectory: ACTION_DIRECTORY,
      inputs: { token: scratch.token, repository: scratch.repository, workflow: 'verify.yaml', ...inputs },
      secrets: [scratch.token],
      expect: expected,
    });
  }

  it('skips every run while the budget token has less left than min_remaining', async () => {
    const result = await run({ budget_token: scratch.token, min_remaining: UNREACHABLE_BUDGET }, 'success');

    expect(result.notices.join('\n')).toMatch(/Skipping: the budget token has \d+ of \d+ requests left/);
    expect(result.outputs).toEqual({ rerun_count: '0', rerun_run_ids: '[]', skipped_reason: 'budget' });
  });

  it('fails cleanly when the token may not list the workflow runs', async () => {
    const result = await run({}, 'failure');

    expectCleanRejection(result);
    expect(result.outputs).toEqual({});
  });

  it('rejects a workflow that is neither a file name nor an id', async () => {
    const result = await run({ workflow: '../../../user' }, 'failure');

    expectCleanRejection(result, /workflow must be a workflow file name/);
    expect(result.outputs).toEqual({});
  });

  it('rejects a limit that is not a positive integer', async () => {
    const result = await run({ max_reruns: '0' }, 'failure');

    expectCleanRejection(result, /max_reruns must be a positive integer/);
  });

  describe('under hostile input', () => {
    it('rejects a workflow that forges workflow commands, without any taking effect', async () => {
      const result = await run({ workflow: commandInjectionPayload() }, 'failure');

      expectCleanRejection(result, /workflow must be/);
      expectNoInjection(result);
    });

    it('never echoes either token', async () => {
      const result = await run({ budget_token: scratch.token, min_remaining: UNREACHABLE_BUDGET }, 'success');

      expectSecretNotLeaked(result, scratch.token);
    });
  });
});
