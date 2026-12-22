import { describe, expect, it } from 'vitest';

import './api-usage-source.js';

describe('api-usage-source', () => {
  it('names the importing test file, relative to the working directory, as the harness source', () => {
    expect((globalThis as Record<symbol, unknown>)[Symbol.for('actions-e2e.api-usage-source')]).toBe(
      'harness:packages/e2e/src/api-usage-source.test.ts',
    );
  });
});
