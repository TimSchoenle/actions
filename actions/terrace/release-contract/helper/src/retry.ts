/**
 * One retry rule for every registry, cosign and release call: a fixed number of attempts with a pause
 * that grows by five seconds each time.
 */

/** Waits `ms` milliseconds; injected so tests do not. */
export type Sleep = (ms: number) => Promise<void>;

/** The pause after attempt `n`, counted from 1. */
export const PAUSE_STEP_MS = 5000;

export const realSleep: Sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** What a failed attempt is reported with, so the log says what is being retried. */
export type OnRetry = (attempt: number, attempts: number, error: unknown) => void;

/**
 * Runs `operation` up to `attempts` times, until it resolves or `retryable` says a failure is final.
 *
 * @returns what the first successful attempt resolved to.
 * @throws the last failure, or the first one `retryable` refuses.
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  attempts: number,
  options: { retryable?: (error: unknown) => boolean; sleep?: Sleep; onRetry?: OnRetry } = {},
): Promise<T> {
  const { retryable = () => true, sleep = realSleep, onRetry } = options;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= attempts || !retryable(error)) {
        throw error;
      }
      onRetry?.(attempt, attempts, error);
      await sleep(attempt * PAUSE_STEP_MS);
    }
  }
}
