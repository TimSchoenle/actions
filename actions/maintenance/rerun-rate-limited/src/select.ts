import type { Annotation, WorkflowJob, WorkflowRun } from './github-api.js';

/**
 * What makes two runs attempts at the same thing: the same trigger on the same branch of the same
 * repository. A newer run with the same key, such as one for a later push to a pull request,
 * supersedes the older one, and re-running the older one would only spend budget on stale code.
 */
function supersessionKey(run: WorkflowRun): string {
  return JSON.stringify([run.event, run.headRepository, run.headBranch ?? `#${run.id}`]);
}

/** The newest run of each {@link supersessionKey}, keeping the order they came in. */
export function latestRuns(runs: readonly WorkflowRun[]): WorkflowRun[] {
  const newest = new Map<string, WorkflowRun>();

  for (const run of runs) {
    const key = supersessionKey(run);
    const seen = newest.get(key);

    // Run ids grow with creation, so they order runs even where two share a creation second.
    if (seen === undefined || run.id > seen.id) {
      newest.set(key, run);
    }
  }

  const kept = new Set(newest.values());

  return runs.filter((run) => kept.has(run));
}

/** Why a run is not re-run, or `undefined` when it may be. */
export function ineligibility(run: WorkflowRun, maxAttempts: number): string | undefined {
  if (run.status !== 'completed') {
    return `still ${run.status ?? 'running'}`;
  }

  if (run.conclusion !== 'failure') {
    return `concluded ${run.conclusion ?? 'without a conclusion'}`;
  }

  if (run.runAttempt >= maxAttempts) {
    return `already at attempt ${run.runAttempt} of ${maxAttempts}`;
  }

  return undefined;
}

/** The jobs of a run that failed, as opposed to being cancelled or skipped because another failed. */
export function failedJobs(jobs: readonly WorkflowJob[]): WorkflowJob[] {
  return jobs.filter((job) => job.conclusion === 'failure');
}

/** True when any annotation's title or message contains `match`, ignoring case. */
export function mentionsRateLimit(annotations: readonly Annotation[], match: string): boolean {
  const needle = match.toLowerCase();

  return annotations.some(
    (annotation) =>
      annotation.title.toLowerCase().includes(needle) || annotation.message.toLowerCase().includes(needle),
  );
}
