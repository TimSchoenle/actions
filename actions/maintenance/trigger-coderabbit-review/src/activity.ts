/**
 * Reads what has already happened on a pull request, so the action neither asks CodeRabbit twice
 * for the same commit nor leaves a trail of old commands and replies.
 *
 * Every command the action posts carries a hidden marker with the head commit it asked about. Only
 * markers in comments by the token's own account count, so nobody else can suppress a review by
 * pasting one.
 *
 * @packageDocumentation
 */

/** A comment on the pull request conversation. */
export interface ActivityComment {
  /** GraphQL node id, which is what `minimizeComment` takes. */
  nodeId: string;
  /** Login as GraphQL reports it; a bot has no `[bot]` suffix there. Empty for a deleted account. */
  authorLogin: string;
  authorIsBot: boolean;
  body: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
  /** ISO 8601 timestamp of the last edit, or of creation for a comment never edited. */
  updatedAt: string;
  isMinimized: boolean;
}

/** A review submitted on the pull request. */
export interface ActivityReview {
  authorLogin: string;
  authorIsBot: boolean;
  /** The commit the review was submitted on, or empty when GitHub no longer has it. */
  commitSha: string;
  body: string;
  /** ISO 8601 timestamp of the submission, or empty for a review that is still pending. */
  submittedAt: string;
}

/** The most recent comments and reviews of a pull request. */
export interface ReviewActivity {
  /**
   * The head commit of the pull request when these were read. It is fresher than a head from an
   * earlier list of pull requests, so the stack check compares reviews with it when it is there.
   */
  headSha?: string;
  comments: readonly ActivityComment[];
  reviews: readonly ActivityReview[];
}

/** Why a command was not posted although the pull request passed every other rule. */
export type DuplicateReason = 'already-reviewed' | 'already-requested';

const CODERABBIT_LOGINS = new Set(['coderabbitai', 'coderabbitai[bot]']);
const COMMIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const MARKER = /<!-- trigger-coderabbit-review head=([0-9a-f]{40}|[0-9a-f]{64}) -->\s*$/;
/** CodeRabbit puts this in every reply to a review command, whether the command worked or not. */
const COMMAND_REPLY = '<!-- CodeRabbit review command invocation:';
/** The summary of a reply to a command CodeRabbit did not carry out, such as a rate-limited one. */
const NOT_COMPLETED = '<summary>Action not completed</summary>';
/** A command reply carries this when the command failed on the review allowance. */
const RATE_LIMITED_REPLY = /\bReview rate limited\b/i;
/** CodeRabbit puts this in its summary comment while an automatic review is held back by the allowance. */
const RATE_LIMITED_SUMMARY = '<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->';
/**
 * The cooldown CodeRabbit names, in a command reply ("More included reviews will be available in 31
 * minutes.") or in its summary comment ("Next included review available in 30 minutes.").
 */
const COOLDOWN = /(?:more included reviews will be available|next included review available) in ([^.]+)\./i;
const DURATION_PART = /(\d+)\s*(second|minute|hour|day)s?/gi;
const DURATION_SEPARATOR = /^(?:\s|,|and)*$/i;
const UNIT_MS: Record<string, number> = { day: 86_400_000, hour: 3_600_000, minute: 60_000, second: 1000 };

/**
 * The comment body for `command` on `headSha`: the command on its own line, then the marker.
 *
 * @throws if `headSha` is not a full commit id, since it becomes part of the comment.
 */
export function commandBody(command: string, headSha: string): string {
  if (!COMMIT_SHA.test(headSha)) {
    throw new Error(`Refusing to mark a comment with ${JSON.stringify(headSha)}: it is not a full commit id.`);
  }

  return `@coderabbitai ${command}\n\n<!-- trigger-coderabbit-review head=${headSha} -->`;
}

/** The head commit a comment of this action asked about, or `undefined` for any other comment. */
export function markedHead(body: string): string | undefined {
  return MARKER.exec(body)?.[1];
}

/** Whether the author is the CodeRabbit app, not a user who took a similar login. */
function isCodeRabbit(author: { authorLogin: string; authorIsBot: boolean }): boolean {
  return author.authorIsBot && CODERABBIT_LOGINS.has(author.authorLogin.toLowerCase());
}

/** Whether the comment is CodeRabbit's answer to a review command. */
function isCommandReply(comment: ActivityComment): boolean {
  return isCodeRabbit(comment) && comment.body.includes(COMMAND_REPLY);
}

/** Whether the comment is a CodeRabbit reply to a command it did not carry out. */
function isFailedCommandReply(comment: ActivityComment): boolean {
  return isCommandReply(comment) && comment.body.includes(NOT_COMPLETED);
}

/**
 * Whether the comment is CodeRabbit saying the review allowance is used up: a failed command reply
 * that names the rate limit, or the summary comment while it carries the rate-limit marker.
 */
function isRateLimitNotice(comment: ActivityComment): boolean {
  if (!isCodeRabbit(comment)) {
    return false;
  }

  return (
    (isFailedCommandReply(comment) && RATE_LIMITED_REPLY.test(comment.body)) ||
    comment.body.includes(RATE_LIMITED_SUMMARY)
  );
}

/** Whether the comment is a command this action posted as `actor`. */
function isOwnMarkedComment(comment: ActivityComment, actor: string): boolean {
  // GraphQL drops the `[bot]` suffix, so an app named like the actor must not pass as the actor.
  return (
    !comment.authorIsBot &&
    comment.authorLogin.toLowerCase() === actor.toLowerCase() &&
    markedHead(comment.body) !== undefined
  );
}

/**
 * Whether CodeRabbit submitted a review with a body on `headSha`. Its replies in review threads are
 * reviews too, but with an empty body, and do not count.
 */
export function reviewedHead(activity: ReviewActivity, headSha: string): boolean {
  return activity.reviews.some(
    (review) => isCodeRabbit(review) && review.commitSha === headSha && review.body.trim() !== '',
  );
}

/** Whether `actor` ever posted a marked command for `headSha`, whatever CodeRabbit answered. */
export function requestedHead(activity: ReviewActivity, headSha: string, actor: string): boolean {
  return activity.comments.some(
    (comment) => isOwnMarkedComment(comment, actor) && markedHead(comment.body) === headSha,
  );
}

/**
 * Whether asking CodeRabbit about `headSha` again would be a duplicate:
 *
 * - `already-reviewed`: CodeRabbit submitted a review with a body on that commit. Its replies in
 *   review threads are reviews too, but with an empty body, and do not count.
 * - `already-requested`: `actor` already posted a marked command for that commit, and CodeRabbit
 *   has not answered any command with "Action not completed", nor put a rate-limit notice in its
 *   summary comment, since. A rate-limited or refused request is asked again on the next run. A reply counts by its last edit, so one CodeRabbit
 *   rewrote after the request counts too, and timestamps in the same second count as after,
 *   since GitHub records only whole seconds.
 */
export function duplicateReason(activity: ReviewActivity, headSha: string, actor: string): DuplicateReason | undefined {
  if (reviewedHead(activity, headSha)) {
    return 'already-reviewed';
  }

  const latestRequest = activity.comments
    .filter((comment) => isOwnMarkedComment(comment, actor) && markedHead(comment.body) === headSha)
    .map((comment) => comment.createdAt)
    .sort()
    .at(-1);
  if (latestRequest === undefined) {
    return undefined;
  }

  const failedSince = activity.comments.some(
    (comment) => (isFailedCommandReply(comment) || isRateLimitNotice(comment)) && comment.updatedAt >= latestRequest,
  );

  return failedSince ? undefined : 'already-requested';
}

/**
 * The comments a new command makes outdated: earlier marked commands of `actor`, and every
 * CodeRabbit reply to a review command. Comments already collapsed are left out.
 */
export function outdatedComments(activity: ReviewActivity, actor: string): string[] {
  return activity.comments
    .filter((comment) => !comment.isMinimized && (isOwnMarkedComment(comment, actor) || isCommandReply(comment)))
    .map((comment) => comment.nodeId);
}

/**
 * The duration in a CodeRabbit cooldown phrase such as "31 minutes", "30 seconds" or "1 hour and 5
 * minutes", in milliseconds, or `undefined` when the phrase holds anything else.
 */
export function parseCooldown(phrase: string): number | undefined {
  let total = 0;
  let parts = 0;
  let end = 0;

  for (const match of phrase.matchAll(DURATION_PART)) {
    if (!DURATION_SEPARATOR.test(phrase.slice(end, match.index))) {
      return undefined;
    }
    total += Number(match[1]) * (UNIT_MS[(match[2] ?? '').toLowerCase()] ?? Number.NaN);
    parts += 1;
    end = match.index + match[0].length;
  }

  if (parts === 0 || !DURATION_SEPARATOR.test(phrase.slice(end)) || !Number.isSafeInteger(total)) {
    return undefined;
  }

  return total;
}

/** The latest rate-limit notice of CodeRabbit that nothing it did afterwards has settled. */
export interface RateLimitNotice {
  /** ISO 8601 timestamp of the notice's last edit, which the cooldown counts from. */
  noticedAt: string;
  /** The cooldown the notice names, in milliseconds, or `undefined` when it names none this action can read. */
  cooldownMs: number | undefined;
}

/**
 * The rate-limit notice still standing on the pull request, or `undefined` when there is none.
 *
 * The latest notice by last edit counts. It is settled, and `undefined` is returned, when CodeRabbit
 * afterwards submitted a review with a body or answered a command without "Action not completed".
 * The cooldown counts from the notice's last edit: CodeRabbit rewrites its summary comment for other
 * reasons too, which can only make the wait longer than the one it named, never shorter.
 */
export function standingRateLimit(activity: ReviewActivity): RateLimitNotice | undefined {
  const notice = activity.comments
    .filter((comment) => isRateLimitNotice(comment))
    .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt))
    .at(-1);

  if (notice === undefined) {
    return undefined;
  }

  const reviewedSince = activity.reviews.some(
    (review) =>
      isCodeRabbit(review) &&
      review.body.trim() !== '' &&
      review.submittedAt !== '' &&
      review.submittedAt > notice.updatedAt,
  );
  const performedSince = activity.comments.some(
    (comment) => isCommandReply(comment) && !isFailedCommandReply(comment) && comment.createdAt > notice.updatedAt,
  );

  if (reviewedSince || performedSince) {
    return undefined;
  }

  const phrase = COOLDOWN.exec(notice.body)?.[1];

  return { cooldownMs: phrase === undefined ? undefined : parseCooldown(phrase), noticedAt: notice.updatedAt };
}
