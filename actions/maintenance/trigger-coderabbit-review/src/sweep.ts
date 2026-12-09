/**
 * Asks CodeRabbit again on every open pull request whose review it turned down on the review
 * allowance, once the cooldown it named has passed.
 *
 * CodeRabbit answers a command it cannot carry out because the allowance is used up with "Review rate
 * limited. More included reviews will be available in N minutes", and holds an automatic review back
 * with "Next included review available in N minutes" in its summary comment. Neither is retried by
 * CodeRabbit itself, and the per-pull-request mode of this action only asks again on the next push.
 * A scheduled job running this sweep closes that gap.
 *
 * @packageDocumentation
 */
import { duplicateReason, standingRateLimit } from './activity.js';
import { postCommand, requireUserLogin, skipReasonFor } from './trigger.js';

import type { ReviewActivity } from './activity.js';
import type { ListedPullRequest, PostedComment, Repository, TriggerApi } from './github-api.js';
import type { CollapseResult, Command, SkipReason } from './trigger.js';

/** Added to the cooldown CodeRabbit names, which it rounds, so a retry does not land just before it ends. */
export const COOLDOWN_GRACE_MS = 60_000;

export interface SweepOptions {
  repository: Repository;
  /** Branch the pull requests must target, or empty for the default branch of the repository. */
  baseBranch: string;
  command: Command;
  skipDrafts: boolean;
  skipBots: boolean;
  /** Lower-cased logins. */
  skipAuthors: ReadonlySet<string>;
  rejectForks: boolean;
  skipDuplicates: boolean;
  collapseOutdated: boolean;
  /** At most this many pull requests are asked again per sweep, those whose cooldown ended first. */
  maxRetries: number;
  /** Current time in epoch milliseconds. */
  now: number;
}

/** Why the sweep left a pull request alone. */
export type SweepSkipReason =
  | SkipReason
  /** GitHub listed it without its author or a repository, so the skip rules cannot be applied. */
  | 'incomplete-data'
  /** CodeRabbit has no rate-limit notice standing on it. */
  | 'not-rate-limited'
  /** The cooldown has not ended yet. */
  | 'cooling-down'
  /** The notice names no cooldown this action can read. */
  | 'unknown-cooldown'
  /** The cooldown ended, but `maxRetries` pull requests whose cooldown ended earlier were asked first. */
  | 'retry-limit';

export type SweepEntry =
  | { number: number; retried: true; comment: PostedComment; collapse: CollapseResult }
  | { number: number; retried: false; skipReason: SweepSkipReason; availableAt?: string };

export interface SweepResult {
  actor: string;
  baseBranch: string;
  /** One entry per open pull request into the base branch, by number. */
  entries: SweepEntry[];
}

/** A pull request whose cooldown has ended, waiting for its turn. */
interface DuePullRequest {
  number: number;
  headSha: string;
  /** Epoch milliseconds the cooldown ended at, grace included. */
  availableAt: number;
  activity: ReviewActivity;
}

/**
 * Reads one listed pull request and decides whether it is due for another command.
 *
 * @throws if its comments cannot be read, or GitHub returns an unreadable timestamp.
 */
async function classify(
  api: TriggerApi,
  pullRequest: ListedPullRequest,
  options: SweepOptions & { actor: string },
): Promise<{ due: DuePullRequest } | { skip: SweepEntry }> {
  const { number } = pullRequest;
  const skip = (skipReason: SweepSkipReason, availableAt?: string): { skip: SweepEntry } => ({
    skip:
      availableAt === undefined
        ? { number, retried: false, skipReason }
        : { availableAt, number, retried: false, skipReason },
  });
  if (pullRequest.incomplete) {
    return skip('incomplete-data');
  }

  const skipReason = skipReasonFor(pullRequest, options);

  if (skipReason !== undefined) {
    return skip(skipReason);
  }

  const activity = await api.getReviewActivity({ ...options.repository, number });
  const duplicate = options.skipDuplicates ? duplicateReason(activity, pullRequest.headSha, options.actor) : undefined;

  if (duplicate !== undefined) {
    return skip(duplicate);
  }

  const notice = standingRateLimit(activity);

  if (notice === undefined) {
    return skip('not-rate-limited');
  }
  if (notice.cooldownMs === undefined) {
    return skip('unknown-cooldown');
  }

  const availableAt = Date.parse(notice.noticedAt) + notice.cooldownMs + COOLDOWN_GRACE_MS;

  if (Number.isNaN(availableAt)) {
    throw new Error(`GitHub returned an unreadable timestamp ${JSON.stringify(notice.noticedAt)} on #${number}.`);
  }
  if (availableAt > options.now) {
    return skip('cooling-down', new Date(availableAt).toISOString());
  }

  return { due: { activity, availableAt, headSha: pullRequest.headSha, number } };
}

/**
 * Asks CodeRabbit again on the open pull requests into the base branch whose rate-limit notice has
 * expired, applying the same skip rules as a single pull request.
 *
 * @throws if the token does not authenticate as a user account, before any pull request is read.
 * @throws if the pull requests or the comments of one of them cannot be read: the sweep stops rather
 *   than ask on a pull request it could not check.
 */
export async function sweepRateLimited(api: TriggerApi, options: SweepOptions): Promise<SweepResult> {
  const actor = await requireUserLogin(api);
  const baseBranch = options.baseBranch === '' ? await api.getDefaultBranch(options.repository) : options.baseBranch;
  const pullRequests = await api.listOpenPullRequests(options.repository, baseBranch);
  const entries: SweepEntry[] = [];
  const due: DuePullRequest[] = [];

  for (const pullRequest of pullRequests) {
    const result = await classify(api, pullRequest, { ...options, actor, baseBranch });

    if ('due' in result) {
      due.push(result.due);
    } else {
      entries.push(result.skip);
    }
  }

  due.sort((left, right) => left.availableAt - right.availableAt || left.number - right.number);

  for (const [index, candidate] of due.entries()) {
    const { number } = candidate;

    if (index >= options.maxRetries) {
      entries.push({ number, retried: false, skipReason: 'retry-limit' });
      continue;
    }

    const outcome = await postCommand(api, {
      activity: { activity: candidate.activity, kind: 'read' },
      actor,
      collapseOutdated: options.collapseOutdated,
      command: options.command,
      headSha: candidate.headSha,
      pullRequest: { ...options.repository, number },
    });
    entries.push({ collapse: outcome.collapse, comment: outcome.comment, number, retried: true });
  }

  entries.sort((left, right) => left.number - right.number);

  return { actor, baseBranch, entries };
}
