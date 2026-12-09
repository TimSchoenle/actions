/**
 * Tells the request recorder which test file this vitest worker is running, so a job's report can
 * attribute the harness's own requests to a suite. Loaded as a vitest `setupFiles` entry, which runs
 * again for every test file before its cases; a worker runs its files one at a time, so the value is
 * the file whose cases are making requests. Requests from a spawned action carry the action instead,
 * set through `GITHUB_API_USAGE_SOURCE` by `run-action.ts`.
 *
 * Kept apart from `api-usage-recorder.mjs`, which must stay free of vitest because it is also loaded
 * into every spawned action.
 */
import path from 'node:path';
import process from 'node:process';

import { expect } from 'vitest';

const SOURCE = Symbol.for('actions-e2e.api-usage-source');

const testPath = expect.getState().testPath;

(globalThis as Record<symbol, unknown>)[SOURCE] =
  testPath === undefined || testPath === '' ? undefined : `harness:${path.relative(process.cwd(), testPath)}`;
