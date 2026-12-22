import { runAction } from 'actions-util';
import * as core from 'actions-util/core';

import { ActionInput, ActionOutput, getInput, setOutput } from './generated/action-io.js';
import { createAppTokenApi } from './github-api.js';
import {
  pairCredentials,
  parseAppIds,
  parseOwner,
  parsePermissions,
  parsePrivateKeys,
  parseRepositories,
} from './inputs.js';
import { rotate } from './rotate.js';

import type { AppTokenApi } from './github-api.js';

/** The seams tests replace; each defaults to the real implementation. */
export interface Dependencies {
  api?: AppTokenApi;
  now?: () => Date;
}

/**
 * Reads the inputs, mints a token from each App's installation on `owner`, and outputs the one
 * whose installation has the most REST budget left.
 *
 * Every input is validated before any request is made. An App that fails is reported as a warning
 * and skipped; the step fails only when no App produced a token. Every token, chosen or not, is
 * masked before anything else can log it.
 */
export function run(dependencies: Dependencies = {}): Promise<void> {
  return runAction(async () => {
    const appIds = parseAppIds(getInput(ActionInput.app_ids, { required: true }));
    const privateKeys = parsePrivateKeys(getInput(ActionInput.private_keys, { required: true }));
    const credentials = pairCredentials(appIds, privateKeys);
    const owner = parseOwner(getInput(ActionInput.owner, { required: true }));
    const repositories = parseRepositories(getInput(ActionInput.repositories));
    const permissions = parsePermissions(getInput(ActionInput.permissions));
    const api = dependencies.api ?? createAppTokenApi();

    // Masked as soon as each exists: a token logged by a failure further down must not leak.
    const maskingApi: AppTokenApi = {
      getCoreBudget: (token) => api.getCoreBudget(token),
      async mint(appJwt, request) {
        core.setSecret(appJwt);
        const minted = await api.mint(appJwt, request);
        core.setSecret(minted.token);
        return minted;
      },
      revoke: (token) => api.revoke(token),
    };

    const result = await rotate(
      maskingApi,
      credentials,
      { owner, permissions, repositories },
      (dependencies.now ?? (() => new Date()))(),
    );

    for (const failure of result.failures) {
      core.warning(`App ${failure.position} (${failure.appId}) produced no token: ${failure.reason}`);
    }
    for (const candidate of result.candidates) {
      core.info(
        `App ${candidate.position} (${candidate.appSlug}): ${candidate.remaining} of ${candidate.limit} requests left.`,
      );
    }
    for (const failure of result.revokeFailures) {
      core.warning(
        `The unused token of App ${failure.position} (${failure.appId}) could not be revoked and expires within an hour: ${failure.reason}`,
      );
    }

    const { chosen } = result;
    if (chosen === undefined) {
      core.setFailed(`None of the ${credentials.length} App(s) produced a token for ${owner}; see the warnings above.`);
      return;
    }

    core.info(`Using App ${chosen.position} (${chosen.appSlug}), installation ${chosen.installationId}.`);
    setOutput(ActionOutput.token, chosen.token);
    setOutput(ActionOutput.app_slug, chosen.appSlug);
    setOutput(ActionOutput.installation_id, String(chosen.installationId));
    setOutput(ActionOutput.remaining, String(chosen.remaining));
  });
}
