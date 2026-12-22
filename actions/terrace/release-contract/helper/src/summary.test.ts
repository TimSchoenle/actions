import { describe, expect, it } from 'vitest';

import { renderSummary } from './summary.js';

describe('renderSummary', () => {
  it('lists every image with its referrer, or says it was not attached', () => {
    expect(
      renderSummary({
        sha256: 'ab',
        releaseTag: 'v1.2.3',
        assetName: 'api.contract.json',
        signed: true,
        published: true,
        rows: [
          { image: 'docker.io/a/b@sha256:1', referrer: 'sha256:2' },
          { image: 'ghcr.io/a/b@sha256:1', referrer: undefined },
        ],
      }),
    ).toBe(
      [
        '### Configuration contract',
        '',
        'SHA-256 `ab`',
        '',
        'Published on release `v1.2.3` as `api.contract.json`.',
        '',
        '| Image | Referrer (signed) |',
        '| --- | --- |',
        '| `docker.io/a/b@sha256:1` | `sha256:2` |',
        '| `ghcr.io/a/b@sha256:1` | not attached |',
        '',
      ].join('\n'),
    );
  });

  it('says so when a release tag was given but the run stopped before publishing', () => {
    const markdown = renderSummary({
      sha256: 'ab',
      releaseTag: 'v1',
      assetName: 'c',
      signed: false,
      published: false,
      rows: [],
    });

    expect(markdown).toContain('Not published on release `v1`: the run stopped first.');
    expect(markdown).not.toContain('(signed)');
  });

  it('leaves out the release line when nothing was published', () => {
    expect(
      renderSummary({ sha256: 'ab', releaseTag: '', assetName: 'c', signed: false, published: false, rows: [] }),
    ).not.toContain('Published');
  });
});
