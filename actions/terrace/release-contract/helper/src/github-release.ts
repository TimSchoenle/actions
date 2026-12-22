import { createOctokit } from 'actions-util/client';

import { ReleaseError } from './errors.js';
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
 * which it does not retry, are retried here. An upload that failed may still have landed, so a retry
 * first reads the release again: an asset with these bytes counts as uploaded, one GitHub left
 * unfinished is removed, and one with other bytes is refused rather than replaced.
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
            assets: match.assets.map((asset) => ({
              id: asset.id,
              name: asset.name,
              complete: asset.state === 'uploaded',
            })),
          };

          return release;
        }
      }

      return undefined;
    },

    downloadAsset: download,

    async uploadAsset(release, name, data, contentType) {
      // A name already on the release here is an unfinished upload (publishAssets uploads no other),
      // so it is settled before the first attempt, not only after a failed one.
      let attempted = release.assets.some((asset) => asset.name === name);
      await withRetry(
        async () => {
          if (attempted && (await reconcile(release.id, name, data))) {
            return;
          }
          attempted = true;
          await octokit.request({
            method: 'POST',
            url: release.uploadUrl,
            name,
            data,
            headers: { 'content-type': contentType, 'content-length': data.length },
          });
        },
        options.retries,
        { retryable: (error) => !(error instanceof ReleaseError), sleep: options.sleep, onRetry: options.onRetry },
      );
    },
  };

  async function download(id: number): Promise<Buffer> {
    const { data } = await octokit.request('GET /repos/{owner}/{repo}/releases/assets/{asset_id}', {
      owner,
      repo,
      asset_id: id,
      headers: { accept: 'application/octet-stream' },
    });

    return Buffer.from(data as unknown as ArrayBuffer);
  }

  /**
   * Settles what an earlier, failed attempt left behind before the next one.
   *
   * @returns true when the asset is already on the release with `data`.
   * @throws {ReleaseError} when it is there with other bytes.
   */
  async function reconcile(releaseId: number, name: string, data: Buffer): Promise<boolean> {
    const { data: current } = await octokit.request('GET /repos/{owner}/{repo}/releases/{release_id}', {
      owner,
      repo,
      release_id: releaseId,
    });
    const asset = current.assets.find((candidate) => candidate.name === name);
    if (asset === undefined) {
      return false;
    }
    if (asset.state !== 'uploaded') {
      // An upload GitHub never finished: it serves no bytes, yet blocks the name until removed.
      await octokit.request('DELETE /repos/{owner}/{repo}/releases/assets/{asset_id}', {
        owner,
        repo,
        asset_id: asset.id,
      });

      return false;
    }
    if ((await download(asset.id)).equals(data)) {
      return true;
    }
    throw new ReleaseError(
      `${name} landed on the release with other bytes during a failed upload; it was not replaced.`,
    );
  }
}
