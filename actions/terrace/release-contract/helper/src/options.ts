/**
 * Validation of every input, before anything is installed, so a misconfigured job fails in seconds
 * and says which input is wrong.
 */
import { InvalidInputError } from './errors.js';

/** A pushed image, pinned by the digest its registry serves. */
export interface ImageRef {
  /** The line as given, trimmed: `REPOSITORY@sha256:DIGEST`. */
  readonly reference: string;
  /** Everything before the `@`: `REGISTRY/REPOSITORY`, or a layout's path. */
  readonly repository: string;
  /** `sha256:` and 64 hex digits. */
  readonly digest: string;
}

/** The inputs as the runner hands them over. */
export interface RawInputs {
  readonly images: string;
  readonly contract: string;
  readonly contracts: string;
  readonly path: string;
  readonly tier: string;
  readonly sign: string;
  readonly recursive: string;
  readonly releaseTag: string;
  readonly assetName: string;
  readonly retries: string;
  readonly ociLayout: string;
}

/** Where the document comes from: one file, or one per build leg. */
export type DocumentSource =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'legs'; readonly directory: string };

/** The inputs after validation. */
export interface ReleaseOptions {
  readonly images: readonly ImageRef[];
  readonly source: DocumentSource;
  readonly path: string;
  readonly tier: 1 | 2 | 3;
  readonly sign: boolean;
  readonly recursive: boolean;
  /** Empty publishes nothing. */
  readonly releaseTag: string;
  readonly assetName: string;
  readonly retries: number;
  readonly ociLayout: boolean;
}

const PINNED = /^([^@\s]+)@(sha256:[0-9a-f]{64})$/;

/** A file name GitHub keeps as given: no path, no leading dot, no characters it would rewrite. */
const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

/** Line breaks and other control characters, which no step output or log line carries intact. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point.
const CONTROL = /[\u0000-\u001f\u007f]/;

/** At most 99 attempts: past that a retry loop is hiding an outage rather than riding out a blip. */
const RETRIES = /^[1-9]\d?$/;

function parseBoolean(input: string, value: string): boolean {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  throw new InvalidInputError(input, `must be true or false, not '${value}'.`);
}

function parseTier(value: string): 1 | 2 | 3 {
  switch (value) {
    case '1': {
      return 1;
    }
    case '2': {
      return 2;
    }
    case '3': {
      return 3;
    }
    default: {
      throw new InvalidInputError('tier', `must be 1, 2 or 3, not '${value}'.`);
    }
  }
}

/**
 * Whether a repository names a registry host, as oras reads it.
 *
 * oras applies no implicit `docker.io` the way docker, crane and cosign do: it reads the first segment
 * of `user/repo` as a hostname. A first segment with a dot or a port, or `localhost`, is a host.
 */
function namesRegistryHost(repository: string): boolean {
  const slash = repository.indexOf('/');
  if (slash <= 0) {
    return false;
  }
  const host = repository.slice(0, slash);

  return host.includes('.') || host.includes(':') || host === 'localhost';
}

/**
 * Parses `images`: one `REFERENCE@sha256:DIGEST` per line, blank lines skipped.
 *
 * @throws {InvalidInputError} for a line that is not pinned by digest alone, a registry reference
 * without its host, a repeated line, or no line at all.
 */
export function parseImages(value: string, ociLayout: boolean): ImageRef[] {
  const images: ImageRef[] = [];
  const seen = new Set<string>();

  for (const raw of value.split(/\r?\n/)) {
    const reference = raw.trim();
    if (reference === '') {
      continue;
    }
    if (seen.has(reference)) {
      throw new InvalidInputError('images', `'${reference}' is listed twice.`);
    }
    seen.add(reference);
    images.push(parseImageLine(reference, ociLayout));
  }

  if (images.length === 0) {
    throw new InvalidInputError('images', 'lists no image.');
  }

  return images;
}

/** Parses one trimmed, non-empty line of `images`. */
function parseImageLine(reference: string, ociLayout: boolean): ImageRef {
  const match = PINNED.exec(reference);
  if (match === null) {
    throw new InvalidInputError('images', `'${reference}' is not pinned as REFERENCE@sha256:DIGEST.`);
  }
  const [, repository = '', digest = ''] = match;

  if (!ociLayout) {
    if (!namesRegistryHost(repository)) {
      throw new InvalidInputError(
        'images',
        `'${reference}' names no registry host; write docker.io/${repository} for Docker Hub.`,
      );
    }
    const lastSegment = repository.slice(repository.lastIndexOf('/') + 1);
    if (lastSegment.includes(':')) {
      throw new InvalidInputError(
        'images',
        `'${reference}' carries a tag as well as a digest; pin it by digest alone.`,
      );
    }
  }

  return { reference, repository, digest };
}

/**
 * Validates every input and resolves the combinations that cannot work.
 *
 * @throws {InvalidInputError} naming the first input that is wrong.
 */
export function resolveOptions(raw: RawInputs): ReleaseOptions {
  const sign = parseBoolean('sign', raw.sign);
  const recursive = parseBoolean('recursive', raw.recursive);
  const ociLayout = parseBoolean('oci_layout', raw.ociLayout);
  const tier = parseTier(raw.tier);

  if (!RETRIES.test(raw.retries)) {
    throw new InvalidInputError('retries', `must be a whole number from 1 to 99, not '${raw.retries}'.`);
  }
  // GitHub renames an asset whose name ends in a period, which would orphan NAME.sha256's reference.
  if (!ASSET_NAME.test(raw.assetName) || raw.assetName.endsWith('.')) {
    throw new InvalidInputError('asset_name', `must be a plain file name, not '${raw.assetName}'.`);
  }
  if (!raw.path.startsWith('/')) {
    throw new InvalidInputError('path', `must be an absolute path inside the image, not '${raw.path}'.`);
  }

  const contract = raw.contract.trim();
  const contracts = raw.contracts.trim();
  if ((contract === '') === (contracts === '')) {
    throw new InvalidInputError('contract', 'set exactly one of contract and contracts.');
  }
  for (const [input, value] of [
    ['contract', contract],
    ['contracts', contracts],
    ['path', raw.path],
  ] as const) {
    if (CONTROL.test(value)) {
      throw new InvalidInputError(input, 'must not contain a line break or another control character.');
    }
  }
  const source: DocumentSource =
    contract === '' ? { kind: 'legs', directory: contracts } : { kind: 'file', path: contract };

  if (ociLayout && sign) {
    throw new InvalidInputError('sign', 'an OCI layout carries no signature; set sign to false.');
  }
  if (ociLayout && raw.releaseTag !== '') {
    throw new InvalidInputError('release_tag', 'an OCI layout belongs to no release; leave release_tag empty.');
  }

  return {
    images: parseImages(raw.images, ociLayout),
    source,
    path: raw.path,
    tier,
    sign,
    recursive,
    releaseTag: raw.releaseTag,
    assetName: raw.assetName,
    retries: Number(raw.retries),
    ociLayout,
  };
}
