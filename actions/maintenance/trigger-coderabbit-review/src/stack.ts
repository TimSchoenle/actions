/**
 * Places a pull request in its stack and decides whether the pull requests below it are settled.
 *
 * A stacked pull request targets the head branch of another open pull request instead of the base
 * branch. CodeRabbit reviews it against that branch, so a review asked for before its parent is
 * reviewed is often wasted on the scarce allowance. This action therefore asks for a stacked pull
 * request only once every pull request below it is settled: reviewed by CodeRabbit on its current
 * head, or excluded by the skip rules, which would otherwise hold the stack back forever.
 *
 * @packageDocumentation
 */
import { reviewedHead } from './activity.js';

import type { ReviewActivity } from './activity.js';
import type { ListedPullRequest, PullRequestInfo, Repository } from './github-api.js';

/** A stack deeper than this is treated as not reaching the base branch, which also ends a cycle. */
export const MAX_STACK_DEPTH = 20;

/** An open pull request with every field the skip rules read. */
export type CompletePullRequest = Extract<ListedPullRequest, { incomplete?: never }>;

/** Where a pull request sits relative to the base branch. */
export type StackPosition =
  /** It targets the base branch itself. */
  | { kind: 'root' }
  /** It targets the head branch of `ancestors[0]`, whose stack reaches the base branch at `ancestors.at(-1)`. */
  | { kind: 'stacked'; ancestors: CompletePullRequest[] }
  /**
   * Its chain of base branches does not reach the base branch through open pull requests of this
   * repository, two open pull requests come from the same branch on the way, or the chain is
   * deeper than {@link MAX_STACK_DEPTH}.
   */
  | { kind: 'unrooted' };

/** Whether `pullRequest` comes from a branch of `repository` itself, not from a fork. */
function isOwnBranch(pullRequest: PullRequestInfo, repository: Repository): boolean {
  const fullName = `${repository.owner}/${repository.repo}`.toLowerCase();

  return (
    pullRequest.headRepoFullName.toLowerCase() === fullName && pullRequest.baseRepoFullName.toLowerCase() === fullName
  );
}

/**
 * Places `pullRequest` relative to `baseBranch`, following base branches through `openPullRequests`.
 *
 * Only pull requests from branches of `repository` can be parents: a fork's branch of the same name
 * is not the branch the child targets. An incomplete entry cannot be a parent either, so a child of
 * one is unrooted.
 */
export function stackPosition(
  pullRequest: Pick<PullRequestInfo, 'baseRef'>,
  baseBranch: string,
  openPullRequests: readonly ListedPullRequest[],
  repository: Repository,
): StackPosition {
  const byHead = new Map<string, CompletePullRequest[]>();

  for (const candidate of openPullRequests) {
    if (candidate.incomplete || !isOwnBranch(candidate, repository)) {
      continue;
    }
    byHead.set(candidate.headRef, [...(byHead.get(candidate.headRef) ?? []), candidate]);
  }

  const ancestors: CompletePullRequest[] = [];
  let base = pullRequest.baseRef;

  while (base !== baseBranch) {
    const parents = byHead.get(base) ?? [];
    const [parent] = parents;

    if (parents.length !== 1 || parent === undefined || ancestors.length >= MAX_STACK_DEPTH) {
      return { kind: 'unrooted' };
    }
    ancestors.push(parent);
    base = parent.baseRef;
  }

  return ancestors.length === 0 ? { kind: 'root' } : { ancestors, kind: 'stacked' };
}

/**
 * The pull request closest to the base branch among `ancestors` that is not settled yet, or
 * `undefined` when all of them are. An ancestor is settled when the skip rules exclude it or
 * CodeRabbit submitted a review on its current head. That head is taken from the activity, read
 * after the list of pull requests, so a parent pushed since the list counts by its new head.
 *
 * @param isSkipped - whether the skip rules, apart from the base branch, exclude a pull request.
 * @param readActivity - reads the comments and reviews of one ancestor; may cache.
 * @throws if the activity of an ancestor cannot be read: an unread parent must not count as settled.
 */
export async function pendingAncestor(
  ancestors: readonly CompletePullRequest[],
  isSkipped: (pullRequest: CompletePullRequest) => boolean,
  readActivity: (number: number) => Promise<ReviewActivity>,
): Promise<number | undefined> {
  for (const ancestor of [...ancestors].reverse()) {
    if (isSkipped(ancestor)) {
      continue;
    }
    const activity = await readActivity(ancestor.number);

    if (!reviewedHead(activity, activity.headSha ?? ancestor.headSha)) {
      return ancestor.number;
    }
  }

  return undefined;
}
