import { describe, expect, it } from 'vitest';

import { ToolError } from './errors.js';
import { indexChildren } from './manifest-tree.js';

const AMD64 = `sha256:${'a'.repeat(64)}`;
const ARM64 = `sha256:${'b'.repeat(64)}`;

describe('indexChildren', () => {
  it('returns every digest an index lists, in order', () => {
    const index = JSON.stringify({
      schemaVersion: 2,
      mediaType: 'application/vnd.oci.image.index.v1+json',
      manifests: [
        { mediaType: 'application/vnd.oci.image.manifest.v1+json', digest: AMD64, size: 1 },
        { mediaType: 'application/vnd.oci.image.manifest.v1+json', digest: ARM64, size: 1 },
      ],
    });

    expect(indexChildren(index, 'r')).toEqual([AMD64, ARM64]);
  });

  it('returns nothing for a single-platform manifest', () => {
    const manifest = JSON.stringify({ schemaVersion: 2, layers: [{ digest: AMD64 }] });

    expect(indexChildren(manifest, 'r')).toEqual([]);
  });

  it('refuses text that is not a JSON manifest', () => {
    expect(() => indexChildren('not json', 'r')).toThrow(ToolError);
    expect(() => indexChildren('[]', 'r')).toThrow('r is not a JSON manifest.');
  });

  it('refuses an entry without a sha256 digest', () => {
    const index = JSON.stringify({ manifests: [{ digest: AMD64 }, { digest: 'sha512:00' }] });

    expect(() => indexChildren(index, 'r')).toThrow('r lists entry 1 without a sha256 digest.');
  });

  it('refuses a manifests field that is not a list', () => {
    expect(() => indexChildren('{"manifests":{}}', 'r')).toThrow("'manifests' field that is not a list");
  });
});
