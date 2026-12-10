import { describe, expect, it } from 'vitest';

import { InvalidInputError } from './errors.js';
import { parseImages, resolveOptions } from './options.js';

import type { RawInputs } from './options.js';

const DIGEST = `sha256:${'a'.repeat(64)}`;

const VALID: RawInputs = {
  images: `docker.io/acme/orders@${DIGEST}\nghcr.io/acme/orders@${DIGEST}\n`,
  contract: 'contract.json',
  contracts: '',
  path: '/config/contract.json',
  tier: '1',
  sign: 'true',
  recursive: 'false',
  releaseTag: 'v1.2.3',
  assetName: 'contract.json',
  retries: '3',
  ociLayout: 'false',
};

function refusal(raw: Partial<RawInputs>): string {
  try {
    resolveOptions({ ...VALID, ...raw });
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidInputError);

    return (error as Error).message;
  }
  throw new Error('resolveOptions accepted the inputs');
}

describe('parseImages', () => {
  it('splits each line into repository and digest, skipping blank lines and trimming', () => {
    expect(parseImages(`\n  docker.io/acme/orders@${DIGEST}  \n\nlocalhost:5000/x@${DIGEST}\r\n`, false)).toEqual([
      { reference: `docker.io/acme/orders@${DIGEST}`, repository: 'docker.io/acme/orders', digest: DIGEST },
      { reference: `localhost:5000/x@${DIGEST}`, repository: 'localhost:5000/x', digest: DIGEST },
    ]);
  });

  it('accepts localhost as a host', () => {
    expect(parseImages(`localhost/x@${DIGEST}`, false)).toHaveLength(1);
  });

  it.each([
    [`acme/orders@${DIGEST}`, 'write docker.io/acme/orders for Docker Hub'],
    [`orders@${DIGEST}`, 'names no registry host'],
    [`ghcr.io/acme/orders:v1@${DIGEST}`, 'carries a tag as well as a digest'],
    ['ghcr.io/acme/orders:v1', 'is not pinned'],
    [`ghcr.io/acme/orders@sha256:${'A'.repeat(64)}`, 'is not pinned'],
    [`ghcr.io/acme/orders@sha512:${'a'.repeat(64)}`, 'is not pinned'],
  ])('refuses %s', (line, reason) => {
    expect(() => parseImages(line, false)).toThrow(reason);
  });

  it('takes a layout path without a host when oci_layout is set', () => {
    expect(parseImages(`layout@${DIGEST}`, true)).toEqual([
      { reference: `layout@${DIGEST}`, repository: 'layout', digest: DIGEST },
    ]);
  });

  it('refuses a repeated line and an empty list', () => {
    expect(() => parseImages(`a.io/x@${DIGEST}\na.io/x@${DIGEST}`, false)).toThrow('is listed twice');
    expect(() => parseImages(' \n\n', false)).toThrow('lists no image');
  });
});

describe('resolveOptions', () => {
  it('resolves valid inputs', () => {
    expect(resolveOptions(VALID)).toMatchObject({
      source: { kind: 'file', path: 'contract.json' },
      tier: 1,
      sign: true,
      recursive: false,
      releaseTag: 'v1.2.3',
      retries: 3,
      ociLayout: false,
    });
  });

  it('takes build legs from contracts', () => {
    expect(resolveOptions({ ...VALID, contract: '', contracts: ' legs ' }).source).toEqual({
      kind: 'legs',
      directory: 'legs',
    });
  });

  it.each<[Partial<RawInputs>, string]>([
    [{ contract: '', contracts: '' }, 'set exactly one of contract and contracts'],
    [{ contracts: 'legs' }, 'set exactly one of contract and contracts'],
    [{ sign: 'yes' }, "sign: must be true or false, not 'yes'"],
    [{ recursive: '' }, 'recursive: must be true or false'],
    [{ ociLayout: 'TRUE' }, 'oci_layout: must be true or false'],
    [{ tier: '4' }, 'tier: must be 1, 2 or 3'],
    [{ retries: '0' }, 'retries: must be a whole number from 1 to 99'],
    [{ retries: '100' }, 'retries: must be a whole number from 1 to 99'],
    [{ assetName: '../contract.json' }, 'asset_name: must be a plain file name'],
    [{ assetName: '.hidden' }, 'asset_name: must be a plain file name'],
    [{ assetName: 'contract.json.' }, 'asset_name: must be a plain file name'],
    [{ contract: 'contract\n.json' }, 'contract: must not contain a line break'],
    [{ contract: '', contracts: 'le\rgs' }, 'contracts: must not contain a line break'],
    [{ path: 'config/contract.json' }, 'path: must be an absolute path'],
    [{ ociLayout: 'true', sign: 'true', releaseTag: '' }, 'an OCI layout carries no signature'],
    [{ ociLayout: 'true', sign: 'false' }, 'an OCI layout belongs to no release'],
  ])('refuses %o', (raw, reason) => {
    expect(refusal(raw)).toContain(reason);
  });
});
