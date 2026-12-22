import { describe, expect, it } from 'vitest';

import { CONTRACT_ARTIFACT_TYPE, checkReferrerManifest } from './referrer.js';

const SUBJECT = `sha256:${'a'.repeat(64)}`;
const LAYER = `sha256:${'c'.repeat(64)}`;

function manifest(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schemaVersion: 2,
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
    artifactType: CONTRACT_ARTIFACT_TYPE,
    config: { mediaType: 'application/vnd.oci.empty.v1+json', digest: 'sha256:44', size: 2 },
    layers: [{ mediaType: 'application/json', digest: LAYER, size: 10 }],
    subject: { mediaType: 'application/vnd.oci.image.index.v1+json', digest: SUBJECT, size: 1 },
    ...overrides,
  });
}

describe('checkReferrerManifest', () => {
  it('returns the one layer of a contract attached to the subject', () => {
    expect(checkReferrerManifest(manifest(), 'r', SUBJECT)).toBe(LAYER);
  });

  it('reads the artifact type from the config media type in the OCI 1.0 form', () => {
    const legacy = manifest({
      artifactType: undefined,
      config: { mediaType: CONTRACT_ARTIFACT_TYPE, digest: 'sha256:1', size: 1 },
    });

    expect(checkReferrerManifest(legacy, 'r', SUBJECT)).toBe(LAYER);
  });

  it.each([
    ['another artifact type', manifest({ artifactType: 'application/vnd.dev.sbom' }), 'not a configuration contract'],
    ['another subject', manifest({ subject: { digest: `sha256:${'d'.repeat(64)}` } }), 'is attached to'],
    ['no subject', manifest({ subject: undefined }), "is attached to ''"],
    ['two layers', manifest({ layers: [{ digest: LAYER }, { digest: LAYER }] }), 'has 2 layers'],
    ['no layers', manifest({ layers: [] }), 'has 0 layers'],
    ['not JSON', 'nope', 'is not a JSON manifest'],
    ['a JSON array', '[]', 'is not a JSON manifest'],
  ])('refuses %s', (_name, text, reason) => {
    expect(() => checkReferrerManifest(text, 'r', SUBJECT)).toThrow(reason);
  });
});
