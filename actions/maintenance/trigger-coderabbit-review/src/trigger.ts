/**
 * Decides whether a pull request gets a CodeRabbit review command, and posts it.
 *
 * CodeRabbit stopped reviewing public repositories with fewer than 10 stars on its own. It still
 * answers `@coderabbitai review`, but only from a user account: the same comment from
 * `github-actions[bot]` or a GitHub App is ignored without a reply. The token check therefore runs
 * before anything else, so a misconfigured token fails every run instead of posting comments that
 * look like they worked.
 *
 * @packageDocumentation
 */
import { errorMessage, quoteForLog } from 'actions-util';

import { commandBody, duplicateReason, outdatedComments } from './activity.js';
import { pendingAncestor, stackPosition } from './stack.js';

import type { DuplicateReason, ReviewActivity } from './activity.js';
import type { PostedComment, PullRequestInfo, TriggerApi } from './github-api.js';
import type { PullRequestCoordinates } from 'actions-util';

/** The CodeRabbit commands this action may post. */
export const COMMANDS = ['review', 'full review'] as const;

export type Command = (typeof COMMANDS)[number];

/** Why a pull request was not given a review command. */
export type SkipReason =
  | 'closed'
  | 'other-base'
  | 'outdated'
  | 'draft'
  | 'fork'
  | 'bot-author'
  | 'skipped-author'
  | DuplicateReason
  /** A pull request below it in its stack has not been reviewed on its current head yet. */
  | 'parent-pending';

export interface TriggerOptions {
  pullRequest: PullRequestCoordinates;
  command: Command;
  skipDrafts: boolean;
  skipBots: boolean;
  /** Lower-cased logins. */
  skipAuthors: ReadonlySet<string>;
  rejectForks: boolean;
  /** Branch the pull request must target, or empty for any. */
  baseBranch: string;
  /**
   * Also accept a pull request stacked on `baseBranch`: one that targets the head branch of another
   * open pull request whose stack reaches `baseBranch`. It is asked for only once every pull
   * request below it is reviewed on its head or excluded by the skip rules. Ignored while
   * `baseBranch` is empty.
   */
  stacked: boolean;
  /**
   * The head commit the review was asked for, when it is known. A pull request whose head has moved
   * since is skipped: the push that moved it starts a run of its own, which asks again.
   */
  expectedHeadSha?: string;
  /** Skip when CodeRabbit already reviewed the head commit, or a request for it is pending. */
  skipDuplicates: boolean;
  /** Collapse earlier commands of the token's account and CodeRabbit's replies to commands. */
  collapseOutdated: boolean;
}

/** What collapsing the outdated comments achieved. A failure there does not undo the posted command. */
export interface CollapseResult {
  collapsed: number;
  /** One message for each comment that could not be collapsed. */
  failures: string[];
}

export type TriggerOutcome =
  | { triggered: true; comment: PostedComment; actor: string; collapse: CollapseResult }
  /** `waitingFor` is the pull request a `parent-pending` skip waits for. */
  | { triggered: false; skipReason: SkipReason; waitingFor?: number };

/**
 * Checks `value` against the commands CodeRabbit accepts here.
 *
 * @throws if `value` is not one of {@link COMMANDS}.
 */
export function parseCommand(value: string): Command {
  const command = COMMANDS.find((candidate) => candidate === value.trim());

  if (command === undefined) {
    throw new Error(`Invalid command ${quoteForLog(value)}. Expected one of: ${COMMANDS.join(', ')}.`);
  }

  return command;
}

/** Splits a comma- or newline-separated list of logins into a lower-cased set, dropping blanks. */
export function parseLogins(value: string): Set<string> {
  return new Set(
    value
      .split(/[,\n]/)
      .map((login) => login.trim().toLowerCase())
      .filter((login) => login !== ''),
  );
}

/** The first rule that excludes `pullRequest`, in the order the action reports them, or `undefined`. */
export function skipReasonFor(
  pullRequest: PullRequestInfo,
  options: Pick<
    TriggerOptions,
    'baseBranch' | 'expectedHeadSha' | 'rejectForks' | 'skipAuthors' | 'skipBots' | 'skipDrafts'
  >,
): SkipReason | undefined {
  if (pullRequest.state !== 'open') {
    return 'closed';
  }
  if (options.baseBranch !== '' && pullRequest.baseRef !== options.baseBranch) {
    return 'other-base';
  }
  if (options.expectedHeadSha !== undefined && pullRequest.headSha !== options.expectedHeadSha) {
    return 'outdated';
  }
  if (options.skipDrafts && pullRequest.draft) {
    return 'draft';
  }
  if (
    options.rejectForks &&
    pullRequest.headRepoFullName.toLowerCase() !== pullRequest.baseRepoFullName.toLowerCase()
  ) {
    return 'fork';
  }
  if (options.skipBots && pullRequest.authorType === 'Bot') {
    return 'bot-author';
  }
  if (options.skipAuthors.has(pullRequest.authorLogin.toLowerCase())) {
    return 'skipped-author';
  }

  return undefined;
}

/**
 * The login of the user account the token authenticates as.
 *
 * @throws if the token does not authenticate as a user account, which CodeRabbit would ignore.
 */
export async function requireUserLogin(api: TriggerApi): Promise<string> {
  const identity = await api.getTokenIdentity();

  if (identity?.type !== 'User') {
    const actor =
      identity === undefined
        ? 'a GitHub App or GITHUB_TOKEN (GET /user answered 403)'
        : `the ${identity.type} account ${quoteForLog(identity.login)}`;

    throw new Error(
      `The token authenticates as ${actor}, and CodeRabbit ignores commands that do not come from a user account. ` +
        'Pass a personal access token of a user with Pull requests: write on this repository.',
    );
  }

  return identity.login;
}

/**
 * Posts `@coderabbitai <command>` on the pull request unless a skip rule applies.
 *
 * @throws if the token does not authenticate as a user account, before the pull request is read.
 */
export async function triggerReview(api: TriggerApi, options: TriggerOptions): Promise<TriggerOutcome> {
  const actor = await requireUserLogin(api);
  const pullRequest = await api.getPullRequest(options.pullRequest);
  const mayBeStacked = options.stacked && options.baseBranch !== '' && pullRequest.baseRef !== options.baseBranch;
  // A pull request into another branch may still be stacked on the base branch, which takes a list
  // of the open pull requests to tell, so every cheaper rule runs first.
  const skipReason = skipReasonFor(pullRequest, mayBeStacked ? { ...options, baseBranch: '' } : options);

  if (skipReason !== undefined) {
    return { skipReason, triggered: false };
  }

  const { owner, repo } = options.pullRequest;
  const position = mayBeStacked
    ? stackPosition(pullRequest, options.baseBranch, await api.listOpenPullRequests({ owner, repo }), { owner, repo })
    : ({ kind: 'root' } as const);

  if (position.kind === 'unrooted') {
    return { skipReason: 'other-base', triggered: false };
  }

  const activity = await readActivity(api, options);

  if (options.skipDuplicates && activity.kind === 'read') {
    const duplicate = duplicateReason(activity.activity, pullRequest.headSha, actor);

    if (duplicate !== undefined) {
      return { skipReason: duplicate, triggered: false };
    }
  }

  if (position.kind === 'stacked') {
    const pending = await pendingAncestor(
      position.ancestors,
      (ancestor) => skipReasonFor(ancestor, { ...options, baseBranch: '', expectedHeadSha: undefined }) !== undefined,
      (number) => api.getReviewActivity({ number, owner, repo }),
    );

    if (pending !== undefined) {
      return { skipReason: 'parent-pending', triggered: false, waitingFor: pending };
    }
  }

  return postCommand(api, {
    activity,
    actor,
    collapseOutdated: options.collapseOutdated,
    command: options.command,
    headSha: pullRequest.headSha,
    pullRequest: options.pullRequest,
  });
}

/** What {@link postCommand} posts, where, and what it may collapse afterwards. */
export interface PostCommandOptions {
  pullRequest: PullRequestCoordinates;
  command: Command;
  headSha: string;
  /** Login of the token's account. */
  actor: string;
  activity: ActivityRead;
  collapseOutdated: boolean;
}

/** Posts the marked command, then collapses what it made outdated when `activity` was read. */
export async function postCommand(
  api: TriggerApi,
  options: PostCommandOptions,
): Promise<Extract<TriggerOutcome, { triggered: true }>> {
  const { activity, actor } = options;
  const comment = await api.postComment(options.pullRequest, commandBody(options.command, options.headSha));
  let collapse: CollapseResult = { collapsed: 0, failures: [] };

  if (activity.kind === 'read' && options.collapseOutdated) {
    collapse = await collapseComments(api, outdatedComments(activity.activity, actor));
  } else if (activity.kind === 'unreadable') {
    collapse = { collapsed: 0, failures: [`could not read the comments: ${activity.message}`] };
  }

  return { actor, collapse, comment, triggered: true };
}

/** The comments and reviews, or why they were not read. */
export type ActivityRead =
  | { kind: 'read'; activity: ReviewActivity }
  | { kind: 'skipped' }
  | { kind: 'unreadable'; message: string };

/**
 * Reads the comments and reviews when a rule needs them. A failure is fatal while
 * `skipDuplicates` relies on them; when only collapsing needs them, the command is still posted.
 */
async function readActivity(api: TriggerApi, options: TriggerOptions): Promise<ActivityRead> {
  if (!options.skipDuplicates && !options.collapseOutdated) {
    return { kind: 'skipped' };
  }

  try {
    return { activity: await api.getReviewActivity(options.pullRequest), kind: 'read' };
  } catch (error) {
    if (options.skipDuplicates) {
      throw error;
    }

    return { kind: 'unreadable', message: errorMessage(error) };
  }
}

/** Collapses each comment in turn, collecting failures instead of stopping at the first. */
async function collapseComments(api: TriggerApi, nodeIds: readonly string[]): Promise<CollapseResult> {
  const result: CollapseResult = { collapsed: 0, failures: [] };

  for (const nodeId of nodeIds) {
    try {
      await api.minimizeComment(nodeId);
      result.collapsed += 1;
    } catch (error) {
      // The command is already posted, so a comment that stays expanded is reported, not fatal.
      result.failures.push(`${nodeId}: ${errorMessage(error)}`);
    }
  }

  return result;
}
