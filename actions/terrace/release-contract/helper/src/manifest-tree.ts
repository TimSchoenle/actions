/**
 * The manifests an index lists, so each one can be signed, and retried, on its own.
 *
 * `cosign sign --recursive` writes one transparency-log entry per manifest and starts the whole tree
 * over when any one fails, so a transparency log answering a share of requests with 500 fails every
 * attempt even though each entry alone would have gone through.
 */
import { ToolError } from './errors.js';

const DIGEST = /^sha256:[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the digests an index or manifest list names; a single-platform manifest names none.
 *
 * @throws {ToolError} when `text` is not a JSON manifest or an entry has no sha256 digest.
 */
export function indexChildren(text: string, reference: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ToolError(`${reference} is not a JSON manifest.`);
  }
  if (!isRecord(parsed)) {
    throw new ToolError(`${reference} is not a JSON manifest.`);
  }
  const { manifests } = parsed;
  if (manifests === undefined) {
    return [];
  }
  if (!Array.isArray(manifests)) {
    throw new ToolError(`${reference} has a 'manifests' field that is not a list.`);
  }

  return manifests.map((entry: unknown, position) => {
    const digest = isRecord(entry) ? entry['digest'] : undefined;
    if (typeof digest !== 'string' || !DIGEST.test(digest)) {
      throw new ToolError(`${reference} lists entry ${position} without a sha256 digest.`);
    }

    return digest;
  });
}
