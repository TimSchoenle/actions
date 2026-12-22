import { createOctokit } from 'actions-util/client';

/** What the installation token is asked for. */
export interface TokenRequest {
  owner: string;
  /** Empty: every repository the installation can reach. */
  repositories: readonly string[];
  /** Empty: every permission the installation has. */
  permissions: Readonly<Record<string, string>>;
}

/** An installation token and where it came from. */
export interface MintedToken {
  token: string;
  appSlug: string;
  installationId: number;
}

/** The REST budget left to a token in its current window. */
export interface CoreBudget {
  remaining: number;
  limit: number;
}

/** The GitHub operations this action needs, kept minimal so they can be faked in tests. */
export interface AppTokenApi {
  /** Finds the App's installation on `request.owner` with the App JWT and mints a token from it. */
  mint(appJwt: string, request: TokenRequest): Promise<MintedToken>;
  /** The `core` resource of `GET /rate_limit`, which GitHub does not count against the budget. */
  getCoreBudget(token: string): Promise<CoreBudget>;
  /** Revokes an installation token. */
  revoke(token: string): Promise<void>;
}

export function createAppTokenApi(): AppTokenApi {
  return {
    async getCoreBudget(token: string): Promise<CoreBudget> {
      const { data } = await createOctokit(token).request('GET /rate_limit');

      return { limit: data.resources.core.limit, remaining: data.resources.core.remaining };
    },

    async mint(appJwt: string, { owner, permissions, repositories }: TokenRequest): Promise<MintedToken> {
      const octokit = createOctokit(appJwt);
      const [firstRepository] = repositories;
      // A repository's installation is the owner's, but asking for it also proves the App can reach it.
      const { data: installation } =
        firstRepository === undefined
          ? await octokit.request('GET /users/{username}/installation', { username: owner })
          : await octokit.request('GET /repos/{owner}/{repo}/installation', { owner, repo: firstRepository });
      const { data } = await octokit.request('POST /app/installations/{installation_id}/access_tokens', {
        installation_id: installation.id,
        ...(repositories.length > 0 ? { repositories: [...repositories] } : {}),
        // GitHub validates the names; the endpoint's type lists only the ones it knew at build time.
        ...(Object.keys(permissions).length > 0 ? { permissions: { ...permissions } as never } : {}),
      });

      return { appSlug: installation.app_slug, installationId: installation.id, token: data.token };
    },

    async revoke(token: string): Promise<void> {
      await createOctokit(token).request('DELETE /installation/token');
    },
  };
}
