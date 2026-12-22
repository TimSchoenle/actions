/**
 * What a referrer read back by its digest must be: a configuration contract, attached to the image
 * it was attached to, holding one layer.
 *
 * Read by digest, which every registry serves consistently, rather than looked up through the
 * referrers index, which Docker Hub updates eventually: a lookup right after the attach can answer
 * with nothing and so check nothing.
 */
import { ReferrerError } from './errors.js';

/** The artifact type `terrace-contract image attach` writes. */
export const CONTRACT_ARTIFACT_TYPE = 'application/vnd.terrace.config-schema.v1+json';

interface Descriptor {
  readonly mediaType?: unknown;
  readonly digest?: unknown;
}

interface ReferrerManifest {
  readonly artifactType?: unknown;
  readonly config?: Descriptor;
  readonly subject?: Descriptor;
  readonly layers?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks a referrer manifest against the image digest it must be attached to.
 *
 * The artifact type sits in `artifactType` for an OCI 1.1 manifest and in the config media type for
 * the OCI 1.0 form oras writes where a registry refuses the former.
 *
 * @returns the digest of the one layer, which holds the document.
 * @throws {ReferrerError} naming what is wrong.
 */
export function checkReferrerManifest(text: string, referrer: string, subject: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ReferrerError(`${referrer} is not a JSON manifest.`);
  }
  if (!isRecord(parsed)) {
    throw new ReferrerError(`${referrer} is not a JSON manifest.`);
  }
  const manifest = parsed as ReferrerManifest;

  const artifactType =
    typeof manifest.artifactType === 'string' && manifest.artifactType !== ''
      ? manifest.artifactType
      : typeof manifest.config?.mediaType === 'string'
        ? manifest.config.mediaType
        : '';
  if (artifactType !== CONTRACT_ARTIFACT_TYPE) {
    throw new ReferrerError(`${referrer} has artifact type '${artifactType}', not a configuration contract.`);
  }

  const boundTo = typeof manifest.subject?.digest === 'string' ? manifest.subject.digest : '';
  if (boundTo !== subject) {
    throw new ReferrerError(`${referrer} is attached to '${boundTo}', not to ${subject}.`);
  }

  const layers = Array.isArray(manifest.layers) ? (manifest.layers as unknown[]) : [];
  const [layer] = layers;
  if (layers.length !== 1 || !isRecord(layer) || typeof layer['digest'] !== 'string') {
    throw new ReferrerError(`${referrer} has ${layers.length} layers, not the one document.`);
  }

  return layer['digest'];
}
