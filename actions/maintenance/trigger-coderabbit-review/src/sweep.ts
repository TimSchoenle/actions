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
 * It also asks for the first review of a pull request stacked on the base branch once every pull
 * request below it is settled, bottom of the stack first: the per-pull-request mode defers such a
 * pull request while its parent is unreviewed, and nothing else comes back to it.
 *
 * @packageDocumentation
 */
import { duplicateReason, requestedHead, reviewedHead, standingRateLimit } from './activity.js';
import { pendingAncestor, stackPosition } from './stack.js';
import { postCommand, requireUserLogin, skipReasonFor } from './trigger.js';

import type { ReviewActivity } from './activity.js';
import type { ListedPullRequest, PostedComment, Repository, TriggerApi } from './github-api.js';
import type { CompletePullRequest } from './stack.js';
import type { CollapseResult, Command, SkipReason } from './trigger.js';

/** Added to the cooldown CodeRabbit names, which it rounds, so a retry does not land just before it ends. */
export const COOLDOWN_GRACE_MS = 60_000;

export interface SweepOptions {
  repository: Repository;
  /** Branch the pull requests must target, or empty for the default branch of the repository. */
  baseBranch: string;
  /** Also go through pull requests stacked on the base branch, bottom of each stack first. */
  stacked: boolean;
  command: Command;
  skipDrafts: boolean;
  skipBots: boolean;
  /** Lower-cased logins. */
  skipAuthors: ReadonlySet<string>;
  rejectForks: boolean;
  skipDuplicates: boolean;
  collapseOutdated: boolean;
  /**
   * At most this many pull requests get the command per sweep: those lowest in their stack first,
   * then those whose cooldown ended first.
   */
  maxRetries: number;
  /** Current time in epoch milliseconds. */
  now: number;
  /**
   * Workflow names, one of which must have a successful `pull_request` run on the head of a stacked
   * pull request before the sweep asks for its first review. Empty asks without looking at runs.
   */
  requiredWorkflows: readonly string[];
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
  /** It was due, but `maxRetries` pull requests ahead of it in the order were asked first. */
  | 'retry-limit'
  /** It is stacked and never asked about, but none of `requiredWorkflows` succeeded on its head yet. */
  | 'workflow-pending';

/**
 * Why the sweep posted the command: CodeRabbit's rate-limit cooldown ended, or a stacked pull
 * request that was never asked about on its head has every pull request below it settled.
 */
export type SweepPostReason = 'rate-limited' | 'stacked';

export type SweepEntry =
  | {
      number: number;
      retried: true;
      reason: SweepPostReason;
      comment: PostedComment;
      collapse: CollapseResult;
    }
  | { number: number; retried: false; skipReason: SweepSkipReason; availableAt?: string; waitingFor?: number };

export interface SweepResult {
  actor: string;
  baseBranch: string;
  /** One entry per open pull request into the base branch or stacked on it, by number. */
  entries: SweepEntry[];
}

/** A pull request due for the command, waiting for its turn. */
interface DuePullRequest {
  number: number;
  headSha: string;
  reason: SweepPostReason;
  /** How many pull requests sit below it in its stack; 0 for one into the base branch. */
  depth: number;
  /** The pull requests below it, nearest first. */
  ancestors: CompletePullRequest[];
  /** Epoch milliseconds the cooldown ended at, grace included; the sweep time for a stacked first request. */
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
  ancestors: CompletePullRequest[],
  options: SweepOptions & { actor: string; readActivity: (number: number) => Promise<ReviewActivity> },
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

  // The base branch was checked when the pull request was placed in its stack.
  const skipReason = skipReasonFor(pullRequest, { ...options, baseBranch: '' });

  if (skipReason !== undefined) {
    return skip(skipReason);
  }

  const activity = await options.readActivity(number);
  const duplicate = options.skipDuplicates ? duplicateReason(activity, pullRequest.headSha, options.actor) : undefined;

  if (duplicate !== undefined) {
    return skip(duplicate);
  }

  const notice = standingRateLimit(activity);
  const due = { activity, ancestors, depth: ancestors.length, headSha: pullRequest.headSha, number };

  if (notice === undefined) {
    if (ancestors.length === 0) {
      return skip('not-rate-limited');
    }

    // A first request for a stacked pull request is the sweep's job, but only where nothing was ever
    // asked or reviewed on the head, whatever skip_duplicates says and whatever CodeRabbit answered:
    // a request it refused for another reason than the allowance would otherwise be posted again on
    // every sweep. The next push asks again.
    if (reviewedHead(activity, pullRequest.headSha)) {
      return skip('already-reviewed');
    }
    if (requestedHead(activity, pullRequest.headSha, options.actor)) {
      return skip('already-requested');
    }

    return { due: { ...due, availableAt: options.now, reason: 'stacked' } };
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

  return { due: { ...due, availableAt, reason: 'rate-limited' } };
}

/**
 * The pull requests below `pullRequest` in its stack, nearest first, or `undefined` when its stack
 * does not reach `baseBranch`. An incomplete entry has no base branch to place it by; it is placed
 * at the root, where it is reported and never acted on.
 */
function ancestorsOf(
  pullRequest: ListedPullRequest,
  baseBranch: string,
  listed: readonly ListedPullRequest[],
  repository: Repository,
): CompletePullRequest[] | undefined {
  if (pullRequest.incomplete) {
    return [];
  }

  const position = stackPosition(pullRequest, baseBranch, listed, repository);

  if (position.kind === 'unrooted') {
    return undefined;
  }

  return position.kind === 'stacked' ? position.ancestors : [];
}

/** Reads the comments and reviews of a pull request once per sweep, since a parent is read for each child too. */
function cachedActivityReader(api: TriggerApi, repository: Repository): (number: number) => Promise<ReviewActivity> {
  const activities = new Map<number, ReviewActivity>();

  return async (number) => {
    const cached = activities.get(number);

    if (cached !== undefined) {
      return cached;
    }

    const activity = await api.getReviewActivity({ ...repository, number });
    activities.set(number, activity);

    return activity;
  };
}

/**
 * Posts the command on the due pull requests, lowest in their stack first, then those whose cooldown
 * ended first, up to `maxRetries`, and reports the rest.
 *
 * @throws if a comment cannot be posted, or the pull requests below a candidate cannot be read again.
 */
async function postDue(
  api: TriggerApi,
  due: DuePullRequest[],
  options: SweepOptions & { actor: string; isSkipped: (pullRequest: CompletePullRequest) => boolean },
): Promise<SweepEntry[]> {
  const { actor, isSkipped } = options;
  const results: SweepEntry[] = [];

  due.sort(
    (left, right) => left.depth - right.depth || left.availableAt - right.availableAt || left.number - right.number,
  );

  for (const [index, candidate] of due.entries()) {
    const { number, reason } = candidate;

    if (index >= options.maxRetries) {
      results.push({ number, retried: false, skipReason: 'retry-limit' });
      continue;
    }

    // The activity read above may be a while old by now, so the pull requests below are read again
    // right before posting: a parent pushed meanwhile holds the child back until its new head is reviewed.
    const stillWaitingFor = await pendingAncestor(candidate.ancestors, isSkipped, (ancestor) =>
      api.getReviewActivity({ ...options.repository, number: ancestor }),
    );

    if (stillWaitingFor !== undefined) {
      results.push({ number, retried: false, skipReason: 'parent-pending', waitingFor: stillWaitingFor });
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
    results.push({ collapse: outcome.collapse, comment: outcome.comment, number, reason, retried: true });
  }

  return results;
}

/**
 * Asks CodeRabbit again on the open pull requests into the base branch whose rate-limit notice has
 * expired, applying the same skip rules as a single pull request. With `stacked`, pull requests
 * stacked on the base branch are gone through too: each waits until every pull request below it is
 * settled, and gets its first request from here once it is.
 *
 * @throws if the token does not authenticate as a user account, before any pull request is read.
 * @throws if the pull requests or the comments of one of them cannot be read: the sweep stops rather
 *   than ask on a pull request it could not check.
 */
export async function sweepRateLimited(api: TriggerApi, options: SweepOptions): Promise<SweepResult> {
  const actor = await requireUserLogin(api);
  const baseBranch = options.baseBranch === '' ? await api.getDefaultBranch(options.repository) : options.baseBranch;
  const listed = await api.listOpenPullRequests(options.repository, options.stacked ? undefined : baseBranch);
  const entries: SweepEntry[] = [];
  const due: DuePullRequest[] = [];
  const readActivity = cachedActivityReader(api, options.repository);
  const isSkipped = (pullRequest: CompletePullRequest): boolean =>
    skipReasonFor(pullRequest, { ...options, baseBranch: '' }) !== undefined;

  for (const pullRequest of listed) {
    const ancestors = options.stacked ? ancestorsOf(pullRequest, baseBranch, listed, options.repository) : [];

    // Pull requests into unrelated branches are not this sweep's business, as without `stacked`.
    if (ancestors === undefined) {
      continue;
    }

    const result = await classify(api, pullRequest, ancestors, { ...options, actor, baseBranch, readActivity });

    if ('skip' in result) {
      entries.push(result.skip);
      continue;
    }

    const waitingFor = await pendingAncestor(result.due.ancestors, isSkipped, readActivity);

    if (waitingFor !== undefined) {
      entries.push({ number: result.due.number, retried: false, skipReason: 'parent-pending', waitingFor });
      continue;
    }
    // The push path asks only after the workflow its job follows succeeded on the head, because a
    // failed run usually means a generated patch is about to be committed. The sweep holds a first
    // request to the same gate, so it does not ask for a review of a head about to be replaced. A
    // rate-limited retry passed that gate when it was first asked for.
    if (
      result.due.reason === 'stacked' &&
      options.requiredWorkflows.length > 0 &&
      !(await api.hasSuccessfulWorkflowRun(options.repository, result.due.headSha, options.requiredWorkflows))
    ) {
      entries.push({ number: result.due.number, retried: false, skipReason: 'workflow-pending' });
      continue;
    }

    due.push(result.due);
  }

  entries.push(...(await postDue(api, due, { ...options, actor, isSkipped })));

  entries.sort((left, right) => left.number - right.number);

  return { actor, baseBranch, entries };
}
