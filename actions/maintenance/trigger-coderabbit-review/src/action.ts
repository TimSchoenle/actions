import { parsePullRequestUrl, quoteForLog, runAction } from 'actions-util';
import * as core from 'actions-util/core';

import { ActionInput, ActionOutput, getBooleanInput, getInput, setOutput } from './generated/action-io.js';
import { createTriggerApi } from './github-api.js';
import { sweepRateLimited } from './sweep.js';
import { parseCommand, parseLogins, triggerReview } from './trigger.js';
import { readEventPayload, resolveWorkflowRun } from './workflow-run.js';

import type { TriggerApi } from './github-api.js';
import type { SweepEntry, SweepOptions, SweepSkipReason } from './sweep.js';
import type { SkipReason } from './trigger.js';
import type { WorkflowRunSkipReason } from './workflow-run.js';
import type { PullRequestCoordinates } from 'actions-util';

/** ` (waits for #N)` for a skip that names the pull request it waits for, otherwise empty. */
function waitingSuffix(waitingFor: number | undefined): string {
  return waitingFor === undefined ? '' : ` (waits for #${waitingFor})`;
}

/** Human-readable explanation of each skip reason, for the run log. */
const SKIP_MESSAGES: Record<SkipReason | WorkflowRunSkipReason, string> = {
  'bot-author': 'the pull request was opened by a bot account',
  closed: 'the pull request is not open',
  draft: 'the pull request is a draft',
  fork: 'the head branch lives in a fork',
  'no-pull-request': 'the triggering run belongs to no pull request into the base branch or stacked on it',
  'not-pull-request': 'the triggering run was not started by a pull_request event',
  'other-base': 'the pull request targets another base branch and is not stacked on it',
  outdated: 'the head of the pull request moved after the triggering run; the run for the new head asks again',
  'skipped-author': 'the pull request author is listed in skip_authors',
  'already-reviewed': 'CodeRabbit already reviewed the head commit',
  'already-requested': 'a review of the head commit was already requested and has not failed',
  'parent-pending': 'a pull request below it in its stack is not reviewed on its head yet; the retry sweep asks later',
};

/** Why the retry sweep left a pull request alone, beyond the single-pull-request reasons. */
const SWEEP_SKIP_MESSAGES: Record<Exclude<SweepSkipReason, SkipReason>, string> = {
  'cooling-down': 'the CodeRabbit cooldown has not ended',
  'incomplete-data': 'GitHub listed it without its author or a repository, so the skip rules cannot be applied',
  'not-rate-limited': 'CodeRabbit has no rate-limit notice standing on it',
  'retry-limit': 'max_retries pull requests whose cooldown ended earlier were asked first',
  'unknown-cooldown': 'the CodeRabbit rate-limit notice names no cooldown this action can read',
  'workflow-pending': 'none of required_workflows has succeeded on its head yet',
};

const POSITIVE_INTEGER = /^[1-9]\d{0,5}$/;

/**
 * Parses `max_retries`.
 *
 * @throws if it is not a positive integer.
 */
function parseMaxRetries(value: string): number {
  const trimmed = value.trim();

  if (!POSITIVE_INTEGER.test(trimmed)) {
    throw new Error(`max_retries must be a positive integer, got ${quoteForLog(value)}.`);
  }

  return Number(trimmed);
}

/** Parses `required_workflows`: one workflow name per line, since a name may contain a comma. */
function parseWorkflowNames(value: string): string[] {
  return value
    .split('\n')
    .map((name) => name.trim())
    .filter((name) => name !== '');
}

/**
 * The repository the job runs in.
 *
 * @throws if `GITHUB_REPOSITORY` is not `owner/repo`.
 */
function currentRepository(env: NodeJS.ProcessEnv): SweepOptions['repository'] {
  const repository = env['GITHUB_REPOSITORY'] ?? '';
  const [owner = '', repo = '', ...rest] = repository.split('/');

  if (owner === '' || repo === '' || rest.length > 0) {
    throw new Error(`GITHUB_REPOSITORY must be owner/repo, got ${JSON.stringify(repository)}.`);
  }

  return { owner, repo };
}

/** A pull request to act on, with the head commit the review was asked for when that is known. */
interface ResolvedPullRequest {
  /** Base branch the pull request must target, or empty for any. */
  baseBranch: string;
  pullRequest: PullRequestCoordinates;
  headSha?: string;
}

/** The pull request to act on: from `pr_url` when it is set, otherwise from a `workflow_run` event. */
type Target = { kind: 'pull-request'; target: ResolvedPullRequest } | { kind: 'skip'; reason: WorkflowRunSkipReason };

/**
 * Resolves the pull request from `pr_url`, or, when it is empty, from the event of the
 * `workflow_run` that started this job.
 *
 * @throws when `pr_url` is empty outside a `workflow_run` job, or the event cannot be read.
 */
function resolveTarget(prUrl: string, baseBranch: string, stacked: boolean, env: NodeJS.ProcessEnv): Target {
  if (prUrl !== '') {
    return { kind: 'pull-request', target: { baseBranch, pullRequest: parsePullRequestUrl(prUrl) } };
  }

  const eventPath = env['GITHUB_EVENT_PATH'] ?? '';
  if (env['GITHUB_EVENT_NAME'] !== 'workflow_run' || eventPath === '') {
    throw new Error('pr_url is required outside a workflow_run job.');
  }

  return resolveWorkflowRun(readEventPayload(eventPath), env['GITHUB_REPOSITORY'] ?? '', baseBranch, stacked);
}

/** Publishes a skip with its reason. */
function reportSkip(target: string, reason: SkipReason | WorkflowRunSkipReason, waitingFor?: number): void {
  core.info(`Skipping ${target}: ${SKIP_MESSAGES[reason]}${waitingSuffix(waitingFor)}.`);
  setOutput(ActionOutput.triggered, 'false');
  setOutput(ActionOutput.skip_reason, reason);
  setOutput(ActionOutput.comment_url, '');
  setOutput(ActionOutput.collapsed_comments, '0');
  setOutput(ActionOutput.retried_pull_requests, '[]');
}

/** Logs why the sweep left a pull request alone, as a warning where someone has to look. */
function reportSweepSkip(target: string, entry: Extract<SweepEntry, { retried: false }>): void {
  const message =
    entry.skipReason in SWEEP_SKIP_MESSAGES
      ? SWEEP_SKIP_MESSAGES[entry.skipReason as keyof typeof SWEEP_SKIP_MESSAGES]
      : SKIP_MESSAGES[entry.skipReason as SkipReason];
  const until = entry.availableAt === undefined ? '' : ` (until ${entry.availableAt})`;

  core.info(`Skipping ${target}: ${message}${until}${waitingSuffix(entry.waitingFor)}.`);
  if (entry.skipReason === 'incomplete-data') {
    core.warning(`${target}: GitHub listed it without its author or a repository; it is not retried.`);
  }
  if (entry.skipReason === 'unknown-cooldown') {
    core.warning(
      `${target}: CodeRabbit's rate-limit notice names no cooldown this action can read; it is not retried.`,
    );
  }
}

/** Runs the retry sweep and publishes its outcome. */
async function runSweep(api: TriggerApi, options: SweepOptions): Promise<void> {
  const { actor, baseBranch, entries } = await sweepRateLimited(api, options);
  const { owner, repo } = options.repository;
  const retried: number[] = [];
  const urls: string[] = [];
  let collapsed = 0;

  const scope = options.stacked ? 'into or stacked on' : 'into';

  core.info(
    `Checked ${entries.length} open pull request(s) ${scope} ${quoteForLog(baseBranch)} as ${quoteForLog(actor)}.`,
  );

  for (const entry of entries) {
    const target = `${owner}/${repo}#${entry.number}`;

    if (!entry.retried) {
      reportSweepSkip(target, entry);
      continue;
    }

    const why = entry.reason === 'stacked' ? 'now that the pull requests below it are settled' : 'again';

    core.info(`Posted ${quoteForLog(`@coderabbitai ${options.command}`)} on ${target} ${why}: ${entry.comment.url}`);
    retried.push(entry.number);
    urls.push(entry.comment.url);
    collapsed += entry.collapse.collapsed;
    for (const failure of entry.collapse.failures) {
      core.warning(`Could not collapse an outdated comment on ${target}: ${failure}`);
    }
  }

  setOutput(ActionOutput.triggered, retried.length > 0 ? 'true' : 'false');
  setOutput(ActionOutput.skip_reason, '');
  setOutput(ActionOutput.comment_url, urls.join('\n'));
  setOutput(ActionOutput.collapsed_comments, String(collapsed));
  setOutput(ActionOutput.retried_pull_requests, JSON.stringify(retried));
}

/**
 * Reads the action inputs, posts the CodeRabbit command when no skip rule applies and publishes the
 * outcome.
 *
 * Every input is validated before the first API call, so a typo in `command` fails the step without
 * touching the pull request.
 *
 * With `retry_rate_limited`, every open pull request into the base branch, and with
 * `stacked_pull_requests` every one stacked on it, is checked instead, and the command is posted
 * again where CodeRabbit's rate-limit cooldown has passed, or for the first time on a stacked pull
 * request whose pull requests below are settled.
 *
 * @param api - injection seam for tests; defaults to the GitHub REST API bound to `token`.
 * @param now - injection seam for tests; the current time in epoch milliseconds.
 */
export function run(api?: TriggerApi, now: () => number = Date.now): Promise<void> {
  return runAction(async () => {
    const token = getInput(ActionInput.token, { required: true });
    const command = parseCommand(getInput(ActionInput.command, { required: true }));
    const prUrl = getInput(ActionInput.pr_url);
    const baseBranchInput = getInput(ActionInput.base_branch);
    const stacked = getBooleanInput(ActionInput.stacked_pull_requests);
    const skipDrafts = getBooleanInput(ActionInput.skip_drafts);
    const skipBots = getBooleanInput(ActionInput.skip_bots);
    const rejectForks = getBooleanInput(ActionInput.reject_forks);
    const skipAuthors = parseLogins(getInput(ActionInput.skip_authors));
    const skipDuplicates = getBooleanInput(ActionInput.skip_duplicates);
    const collapseOutdated = getBooleanInput(ActionInput.collapse_outdated);
    const retryRateLimited = getBooleanInput(ActionInput.retry_rate_limited);
    const maxRetries = parseMaxRetries(getInput(ActionInput.max_retries, { required: true }));
    const requiredWorkflows = parseWorkflowNames(getInput(ActionInput.required_workflows));

    if (retryRateLimited) {
      // Silently sweeping every pull request when one was named would post where nobody asked.
      if (prUrl !== '') {
        throw new Error('pr_url must be empty with retry_rate_limited: the sweep checks every open pull request.');
      }

      await runSweep(api ?? createTriggerApi(token), {
        baseBranch: baseBranchInput,
        collapseOutdated,
        command,
        maxRetries,
        now: now(),
        rejectForks,
        repository: currentRepository(process.env),
        requiredWorkflows,
        skipAuthors,
        skipBots,
        skipDrafts,
        skipDuplicates,
        stacked,
      });
      return;
    }

    const resolved = resolveTarget(prUrl, baseBranchInput, stacked, process.env);

    if (resolved.kind === 'skip') {
      reportSkip('the triggering run', resolved.reason);
      return;
    }

    const { baseBranch, headSha, pullRequest } = resolved.target;
    const outcome = await triggerReview(api ?? createTriggerApi(token), {
      baseBranch,
      collapseOutdated,
      command,
      expectedHeadSha: headSha,
      pullRequest,
      rejectForks,
      skipAuthors,
      skipBots,
      skipDrafts,
      skipDuplicates,
      stacked,
    });

    const target = `${pullRequest.owner}/${pullRequest.repo}#${pullRequest.number}`;

    if (!outcome.triggered) {
      reportSkip(target, outcome.skipReason, outcome.waitingFor);
      return;
    }

    core.info(
      `Posted ${quoteForLog(`@coderabbitai ${command}`)} on ${target} as ${quoteForLog(outcome.actor)}: ${outcome.comment.url}`,
    );
    setOutput(ActionOutput.triggered, 'true');
    setOutput(ActionOutput.skip_reason, '');
    setOutput(ActionOutput.comment_url, outcome.comment.url);

    const { collapsed, failures } = outcome.collapse;
    if (collapsed > 0) {
      core.info(`Collapsed ${collapsed} outdated comment(s).`);
    }
    for (const failure of failures) {
      core.warning(`Could not collapse an outdated comment: ${failure}`);
    }
    setOutput(ActionOutput.collapsed_comments, String(collapsed));
    setOutput(ActionOutput.retried_pull_requests, '[]');
  });
}
