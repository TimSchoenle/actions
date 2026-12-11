import { describe, expect, it, vi } from 'vitest';

import { PAUSE_STEP_MS, withRetry } from './retry.js';

describe('withRetry', () => {
  it('returns the first success, pausing longer after each failure', async () => {
    const sleep = vi.fn(() => Promise.resolve());
    const onRetry = vi.fn();
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('one'))
      .mockRejectedValueOnce(new Error('two'))
      .mockResolvedValue('done');

    await expect(withRetry(operation, 3, { sleep, onRetry })).resolves.toBe('done');
    expect(sleep.mock.calls).toEqual([[PAUSE_STEP_MS], [2 * PAUSE_STEP_MS]]);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('throws the last failure once the attempts are spent', async () => {
    const operation = vi.fn(() => Promise.reject(new Error('down')));

    await expect(withRetry(operation, 2, { sleep: () => Promise.resolve() })).rejects.toThrow('down');
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('stops at once on a failure the rule refuses to retry', async () => {
    const operation = vi.fn(() => Promise.reject(new Error('final')));

    await expect(withRetry(operation, 5, { retryable: () => false, sleep: () => Promise.resolve() })).rejects.toThrow(
      'final',
    );
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('runs once with one attempt', async () => {
    const operation = vi.fn(() => Promise.reject(new Error('x')));

    await expect(withRetry(operation, 1)).rejects.toThrow('x');
    expect(operation).toHaveBeenCalledTimes(1);
  });
});
