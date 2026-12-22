import { errorMessage } from 'actions-util';

import { createAppJwt } from './jwt.js';

import type { AppTokenApi, MintedToken, TokenRequest } from './github-api.js';
import type { AppCredential } from './inputs.js';

/** One App whose token was minted and whose budget was read. */
export interface Candidate extends MintedToken {
  /** 1-based position of the App in the inputs. */
  position: number;
  remaining: number;
  limit: number;
}

/** One App that produced no usable token. */
export interface Failure {
  position: number;
  appId: string;
  reason: string;
}

export interface RotationResult {
  /** `undefined` when every App failed. */
  chosen: Candidate | undefined;
  candidates: Candidate[];
  failures: Failure[];
  /** Tokens that were minted but could not be revoked, by position, with the reason. */
  revokeFailures: Failure[];
}

/**
 * Mints a token from every App's installation, reads each installation's REST budget, and keeps the
 * token with the most left; a tie goes to the App listed first. Every other token is revoked.
 *
 * An App that fails is reported and left out rather than failing the rotation, so one broken key
 * or uninstalled App does not stop the job while another can serve it. A token whose budget cannot
 * be read is revoked and counted as a failure: it cannot be compared.
 */
export async function rotate(
  api: AppTokenApi,
  credentials: readonly AppCredential[],
  request: TokenRequest,
  now: Date,
): Promise<RotationResult> {
  const failures: Failure[] = [];
  const revokeFailures: Failure[] = [];

  const revoke = async (position: number, appId: string, token: string): Promise<void> => {
    try {
      await api.revoke(token);
    } catch (error) {
      revokeFailures.push({ appId, position, reason: errorMessage(error) });
    }
  };

  const attempts = await Promise.all(
    credentials.map(async ({ appId, privateKey }, index): Promise<Candidate | undefined> => {
      const position = index + 1;
      let minted: MintedToken;
      try {
        minted = await api.mint(createAppJwt(appId, privateKey, now), request);
      } catch (error) {
        failures.push({ appId, position, reason: errorMessage(error) });
        return undefined;
      }
      try {
        return { ...minted, ...(await api.getCoreBudget(minted.token)), position };
      } catch (error) {
        failures.push({ appId, position, reason: `its budget could not be read: ${errorMessage(error)}` });
        await revoke(position, appId, minted.token);
        return undefined;
      }
    }),
  );

  const candidates = attempts.filter((attempt): attempt is Candidate => attempt !== undefined);
  const chosen = candidates.reduce<Candidate | undefined>(
    (best, candidate) => (best === undefined || candidate.remaining > best.remaining ? candidate : best),
    undefined,
  );

  await Promise.all(
    candidates
      .filter((candidate) => candidate !== chosen)
      .map((candidate) => revoke(candidate.position, credentials[candidate.position - 1].appId, candidate.token)),
  );

  const byPosition = (a: Failure, b: Failure): number => a.position - b.position;

  return {
    candidates,
    chosen,
    failures: failures.sort(byPosition),
    revokeFailures: revokeFailures.sort(byPosition),
  };
}
