import { parseRepository, quoteForLog, runAction } from 'actions-util';
import * as core from 'actions-util/core';

import { ActionInput, ActionOutput, getBooleanInput, getInput, setOutput } from './generated/action-io.js';
import { createBudgetApi, createRunApi } from './github-api.js';
import { rerunRateLimited } from './rerun.js';

import type { BudgetApi, RunApi } from './github-api.js';

/** Capped well below 2^31 so the numbers are safe everywhere they are used. */
const POSITIVE_INTEGER = /^[1-9]\d{0,8}$/;

/** A workflow file name under `.github/workflows`, or a workflow's numeric id. */
const WORKFLOW = /^(?:[\w.-]+\.ya?ml|[1-9]\d{0,18})$/;

const MILLISECONDS_PER_HOUR = 3_600_000;

/** Parses a positive integer input, failing with the input's name rather than guessing. */
export function parsePositiveInteger(name: string, value: string): number {
  const trimmed = value.trim();

  if (!POSITIVE_INTEGER.test(trimmed)) {
    throw new Error(`${name} must be a positive integer, got ${quoteForLog(value)}.`);
  }

  return Number(trimmed);
}

/** Validates the workflow input; anything else could steer the request to another endpoint. */
export function parseWorkflow(value: string): string {
  const trimmed = value.trim();

  if (!WORKFLOW.test(trimmed)) {
    throw new Error(
      `workflow must be a workflow file name such as verify.yaml or a numeric workflow id, got ${quoteForLog(value)}.`,
    );
  }

  return trimmed;
}

/**
 * Validates the match input. An empty text would be contained in every annotation and so re-run
 * every failed run, whatever it failed on.
 */
export function parseMatch(value: string): string {
  const trimmed = value.trim();

  if (trimmed === '') {
    throw new Error('match must contain text other than whitespace.');
  }

  return trimmed;
}

function publish(runIds: readonly number[], skippedReason: string): void {
  setOutput(ActionOutput.rerun_count, String(runIds.length));
  setOutput(ActionOutput.rerun_run_ids, JSON.stringify(runIds));
  setOutput(ActionOutput.skipped_reason, skippedReason);
}

/** The seams tests replace; each defaults to the GitHub REST API bound to its token input. */
export interface Dependencies {
  runApi?: RunApi;
  budgetApi?: BudgetApi;
  now?: () => Date;
}

/**
 * Reads the inputs, checks the budget token's remaining budget when one is given, and re-runs the
 * failed jobs of the workflow's recent runs that failed on the rate limit.
 *
 * Every input is validated before any request is made. With too little budget left, nothing is
 * examined and `skipped_reason` is `budget`: re-running then would only fail again. A re-run GitHub
 * refuses fails the step after the remaining runs were tried.
 */
export function run(dependencies: Dependencies = {}): Promise<void> {
  return runAction(async () => {
    const token = getInput(ActionInput.token, { required: true });
    const repositoryInput = getInput(ActionInput.repository, { required: true });
    const repository = parseRepository(repositoryInput);
    const workflow = parseWorkflow(getInput(ActionInput.workflow, { required: true }));
    const lookbackHours = parsePositiveInteger('lookback_hours', getInput(ActionInput.lookback_hours));
    const maxAttempts = parsePositiveInteger('max_attempts', getInput(ActionInput.max_attempts));
    const maxReruns = parsePositiveInteger('max_reruns', getInput(ActionInput.max_reruns));
    const match = parseMatch(getInput(ActionInput.match, { required: true }));
    const budgetToken = getInput(ActionInput.budget_token);
    const dryRun = getBooleanInput(ActionInput.dry_run);
    const now = (dependencies.now ?? (() => new Date()))();

    if (budgetToken !== '') {
      core.setSecret(budgetToken);
      // Validated only here: without budget_token the input is documented as ignored.
      const minRemaining = parsePositiveInteger('min_remaining', getInput(ActionInput.min_remaining));
      const budget = await (dependencies.budgetApi ?? createBudgetApi(budgetToken)).getCoreBudget();

      if (budget.remaining < minRemaining) {
        core.notice(
          `Skipping: the budget token has ${budget.remaining} of ${budget.limit} requests left, ` +
            `below min_remaining ${minRemaining}; its window resets at ${budget.reset.toISOString()}.`,
        );
        publish([], 'budget');
        return;
      }

      core.info(`The budget token has ${budget.remaining} of ${budget.limit} requests left.`);
    }

    core.info(
      `${dryRun ? 'Listing' : 'Re-running'} rate-limited runs of ${quoteForLog(workflow)} in ` +
        `${quoteForLog(repositoryInput)} from the last ${lookbackHours} hour(s).`,
    );

    const result = await rerunRateLimited(dependencies.runApi ?? createRunApi(token), {
      dryRun,
      match,
      maxAttempts,
      maxReruns,
      repository,
      since: new Date(now.getTime() - lookbackHours * MILLISECONDS_PER_HOUR),
      workflow,
    });

    core.info(
      `Done: ${result.examined.length} failed run(s) examined, ${result.rerun.length} ` +
        `${dryRun ? 'would be re-run' : 're-run'}, ${result.failures.length} refused.`,
    );
    publish(
      result.rerun.map((rerun) => rerun.id),
      '',
    );

    if (result.failures.length > 0) {
      core.setFailed(`GitHub refused to re-run ${result.failures.length} run(s).`);
    }
  });
}
