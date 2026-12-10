import { createOctokit } from 'actions-util/client';

import { withRetry } from './retry.js';

import type { Release, ReleaseApi } from './release.js';
import type { OnRetry, Sleep } from './retry.js';

/** GitHub's ceiling on `per_page`. */
const MAX_PAGE_SIZE = 100;

/**
 * Binds {@link ReleaseApi} to the GitHub REST API.
 *
 * The release is found by listing rather than through `releases/tags/{tag}`, which does not return a
 * draft, and a repository that publishes its release only after every asset is up keeps it a draft
 * while this runs. Rate limits and transient read failures are retried by `createOctokit`; uploads,
 * which it does not retry, are retried here.
 */
export function createReleaseApi(
  token: string,
  repository: string,
  options: { retries: number; sleep?: Sleep; onRetry?: OnRetry },
): ReleaseApi {
  const [owner = '', repo = ''] = repository.split('/');
  const octokit = createOctokit(token);

  return {
    async findRelease(tag) {
      const pages = octokit.paginate.iterator('GET /repos/{owner}/{repo}/releases', {
        owner,
        repo,
        per_page: MAX_PAGE_SIZE,
      });
      for await (const { data } of pages) {
        const match = data.find((release) => release.tag_name === tag);
        if (match !== undefined) {
          const release: Release = {
            id: match.id,
            uploadUrl: match.upload_url,
            assets: match.assets.map((asset) => ({ id: asset.id, name: asset.name })),
          };

          return release;
        }
      }

      return undefined;
    },

    async downloadAsset(id) {
      const { data } = await octokit.request('GET /repos/{owner}/{repo}/releases/assets/{asset_id}', {
        owner,
        repo,
        asset_id: id,
        headers: { accept: 'application/octet-stream' },
      });

      return Buffer.from(data as unknown as ArrayBuffer);
    },

    async uploadAsset(release, name, data, contentType) {
      await withRetry(
        () =>
          octokit.request({
            method: 'POST',
            url: release.uploadUrl,
            name,
            data,
            headers: { 'content-type': contentType, 'content-length': data.length },
          }),
        options.retries,
        { sleep: options.sleep, onRetry: options.onRetry },
      );
    },
  };
}
