/**
 * Publishing the document beside the release notes, for a consumer that reads releases rather than
 * registries.
 *
 * Reruns keep what an earlier run published when it holds the same bytes, and refuse to replace it
 * when it does not: a published asset is a claim others may already have pinned.
 */
import { ReleaseError } from './errors.js';

/** An asset already on the release. */
export interface ReleaseAsset {
  readonly id: number;
  readonly name: string;
  /**
   * False for an upload GitHub never finished: it serves no bytes, so it is uploaded again, and
   * {@link ReleaseApi.uploadAsset} clears it out of the way first.
   */
  readonly complete: boolean;
}

/** The release the document goes on. */
export interface Release {
  readonly id: number;
  readonly uploadUrl: string;
  readonly assets: readonly ReleaseAsset[];
}

/** The GitHub operations publishing needs, kept minimal so they can be faked in tests. */
export interface ReleaseApi {
  /** The release whose tag is `tag`, drafts included; `undefined` when there is none. */
  findRelease(tag: string): Promise<Release | undefined>;
  downloadAsset(id: number): Promise<Buffer>;
  /** Uploads `name`, first clearing an unfinished asset of that name out of the way. */
  uploadAsset(release: Release, name: string, data: Buffer, contentType: string): Promise<void>;
}

/** One file to put on the release. */
export interface AssetFile {
  readonly name: string;
  readonly data: Buffer;
  readonly contentType: string;
}

/** What publishing did with each name. */
export interface PublishResult {
  readonly uploaded: readonly string[];
  readonly kept: readonly string[];
}

/** The checksum file's content, in the `sha256sum` format `sha256sum -c` reads. */
export function checksumFile(sha256: string, name: string): string {
  return `${sha256}  ${name}\n`;
}

/**
 * Publishes `files` on the release tagged `tag`, and the bundle `makeBundle` produces when there is
 * none yet.
 *
 * A bundle is not reproducible, so one already there is kept rather than compared; `makeBundle` runs
 * only when it is missing, so a rerun signs nothing it does not upload.
 *
 * @throws {ReleaseError} when the release does not exist, or holds another file under one of the names.
 */
export async function publishAssets(
  api: ReleaseApi,
  tag: string,
  files: readonly AssetFile[],
  bundle?: { readonly name: string; readonly make: () => Promise<Buffer> },
): Promise<PublishResult> {
  const release = await api.findRelease(tag);
  if (release === undefined) {
    throw new ReleaseError(`there is no release tagged ${tag}, draft or published, that this token can see.`);
  }
  const held = new Map(release.assets.filter((asset) => asset.complete).map((asset) => [asset.name, asset.id]));

  const uploads: AssetFile[] = [];
  const kept: string[] = [];
  for (const file of files) {
    const id = held.get(file.name);
    if (id === undefined) {
      uploads.push(file);
      continue;
    }
    const existing = await api.downloadAsset(id);
    if (!existing.equals(file.data)) {
      throw new ReleaseError(`release ${tag} already holds a different ${file.name}; it is not replaced.`);
    }
    kept.push(file.name);
  }

  if (bundle !== undefined) {
    if (held.has(bundle.name)) {
      kept.push(bundle.name);
    } else {
      uploads.push({ name: bundle.name, data: await bundle.make(), contentType: 'application/json' });
    }
  }

  for (const file of uploads) {
    await api.uploadAsset(release, file.name, file.data, file.contentType);
  }

  return { uploaded: uploads.map((file) => file.name), kept };
}
