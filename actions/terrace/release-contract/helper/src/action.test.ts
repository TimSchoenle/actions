import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import * as core from 'actions-util/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { run } from './action.js';
import { sha256Hex } from './document.js';
import { CONTRACT_ARTIFACT_TYPE } from './referrer.js';

import type { ActionDependencies } from './action.js';
import type { Release, ReleaseApi } from './release.js';
import type { CommandResult } from './tools.js';

/**
 * Only the reporting side of `actions-util/core` is mocked. Input reading and the step summary stay
 * real, so these exercise the manifest's own input names.
 */
vi.mock('actions-util/core', async (importOriginal) => ({
  ...(await importOriginal<typeof core>()),
  endGroup: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  setFailed: vi.fn(),
  setOutput: vi.fn(),
  setSecret: vi.fn(),
  startGroup: vi.fn(),
  warning: vi.fn(),
}));

const DIGEST = `sha256:${'a'.repeat(64)}`;
const GHCR_DIGEST = `sha256:${'e'.repeat(64)}`;
const DOCKERHUB = `docker.io/acme/orders@${DIGEST}`;
const GHCR = `ghcr.io/acme/orders@${GHCR_DIGEST}`;
const LAYER = `sha256:${'c'.repeat(64)}`;
const DOCUMENT = '{"terrace_contract":1}\n';

/** The platform manifests each image's index lists. */
function platformsOf(image: string): string[] {
  return image.startsWith('docker.io/')
    ? [`sha256:${'3'.repeat(64)}`, `sha256:${'4'.repeat(64)}`]
    : [`sha256:${'5'.repeat(64)}`, `sha256:${'6'.repeat(64)}`];
}

function referrerOf(image: string): string {
  return image.startsWith('docker.io/') ? `sha256:${'1'.repeat(64)}` : `sha256:${'2'.repeat(64)}`;
}

let root: string;
let summaryDirectory: string;
let summaryFile: string;

beforeAll(async () => {
  summaryDirectory = await mkdtemp(path.join(tmpdir(), 'release-contract-summary-'));
  summaryFile = path.join(summaryDirectory, 'summary.md');
});

afterAll(async () => {
  await rm(summaryDirectory, { recursive: true, force: true });
});

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'release-contract-action-'));
  await writeFile(path.join(root, 'contract.json'), DOCUMENT);
  await writeFile(summaryFile, '');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  await rm(root, { recursive: true, force: true });
});

function setInputs(inputs: Record<string, string>): void {
  const defaults: Record<string, string> = {
    images: `${DOCKERHUB}\n${GHCR}`,
    contract: '',
    contracts: '',
    document: '',
    document_sha256: '',
    path: '/config/contract.json',
    tier: '1',
    sign: 'true',
    recursive: 'false',
    release_tag: '',
    asset_name: 'contract.json',
    release_token: 'release-token',
    retries: '1',
    oci_layout: 'false',
  };
  for (const [name, value] of Object.entries({ ...defaults, ...inputs })) {
    vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
  }
}

function outputs(): Record<string, string> {
  return Object.fromEntries(vi.mocked(core.setOutput).mock.calls.map(([name, value]) => [name, String(value)]));
}

interface Scene {
  /** Images `image verify` reports as differing. */
  differs?: string[];
  /** Bytes the registry serves for the referrer layer. */
  attached?: string;
  release?: Release;
}

function dependencies(scene: Scene = {}) {
  const commands: string[][] = [];
  const uploads: string[] = [];
  const summaries: string[] = [];

  const runCommand = async (command: string, args: readonly string[]): Promise<CommandResult> => {
    commands.push([command, ...args]);
    const ok = { exitCode: 0, stdout: '', stderr: '' };
    const reference = args.at(-1) ?? '';
    if (command === 'terrace-contract' && args[1] === 'verify') {
      const image = args[args.indexOf('--image') + 1] ?? '';

      return (scene.differs ?? []).includes(image) ? { ...ok, exitCode: 1 } : ok;
    }
    if (command === 'terrace-contract' && args[1] === 'attach') {
      return { ...ok, stdout: `${referrerOf(args[args.indexOf('--image') + 1] ?? '')}\n` };
    }
    if (command === 'oras' && args[0] === 'manifest' && (reference === DOCKERHUB || reference === GHCR)) {
      return { ...ok, stdout: JSON.stringify({ manifests: platformsOf(reference).map((digest) => ({ digest })) }) };
    }
    if (command === 'oras' && args[0] === 'manifest' && /@sha256:[3456]{64}$/.test(reference)) {
      return { ...ok, stdout: JSON.stringify({ layers: [] }) };
    }
    if (command === 'oras' && args[0] === 'manifest') {
      const subject = reference.startsWith('docker.io/') ? DIGEST : GHCR_DIGEST;

      return {
        ...ok,
        stdout: JSON.stringify({
          artifactType: CONTRACT_ARTIFACT_TYPE,
          subject: { digest: subject },
          layers: [{ digest: LAYER }],
        }),
      };
    }
    if (command === 'oras' && args[0] === 'blob') {
      await writeFile(args[args.indexOf('--output') + 1] ?? '', scene.attached ?? DOCUMENT);

      return ok;
    }
    if (command === 'cosign' && args[0] === 'sign-blob') {
      await writeFile(args[args.indexOf('--bundle') + 1] ?? '', '{"bundle":true}');

      return ok;
    }

    return ok;
  };

  const releaseApi = (): ReleaseApi => ({
    findRelease: () => Promise.resolve(scene.release),
    downloadAsset: () => Promise.resolve(Buffer.from('')),
    uploadAsset: (_release, name) => {
      uploads.push(name);

      return Promise.resolve();
    },
  });

  const deps: ActionDependencies = {
    runCommand,
    releaseApi,
    requestToken: () => Promise.resolve({ status: 200, body: '{"value":"oidc"}' }),
    sleep: () => Promise.resolve(),
    writeSummary: (markdown) => {
      summaries.push(markdown);

      return Promise.resolve();
    },
    context: {
      runnerTemp: root,
      cwd: root,
      repository: 'acme/orders',
      oras: 'oras',
      tokenService: { url: 'https://token.example/id?x=1', bearer: 'b' },
    },
  };

  return { deps, commands, uploads, summaries };
}

function releaseInputs(extra: Record<string, string> = {}): Record<string, string> {
  return {
    phase: 'release',
    contract: 'contract.json',
    document: path.join(root, 'contract.json'),
    document_sha256: sha256Hex(Buffer.from(DOCUMENT)),
    ...extra,
  };
}

describe('check', () => {
  it('settles the document and records its hash before anything is installed', async () => {
    setInputs({ phase: 'check', contract: 'contract.json' });
    const { deps, commands } = dependencies();

    await run(deps);

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(outputs()).toEqual({
      contract: path.join(root, 'contract.json'),
      contract_sha256: sha256Hex(Buffer.from(DOCUMENT)),
    });
    expect(commands).toEqual([]);
  });

  it('fails on an input it cannot use', async () => {
    setInputs({ phase: 'check', contract: 'contract.json', images: `acme/orders@${DIGEST}` });

    await run(dependencies().deps);

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('docker.io/acme/orders'));
  });
});

describe('release', () => {
  it('verifies every image, then attaches, then signs images before referrers, then publishes', async () => {
    setInputs(releaseInputs({ release_tag: 'v1.2.3', recursive: 'true' }));
    const { deps, commands, uploads, summaries } = dependencies({ release: { id: 1, uploadUrl: 'u', assets: [] } });

    await run(deps);

    expect(core.setFailed).not.toHaveBeenCalled();
    const steps = commands.map(([command, first, second]) =>
      `${command} ${first} ${command === 'terrace-contract' ? (second ?? '') : ''}`.trim(),
    );
    expect(steps).toEqual([
      'terrace-contract conform --tier',
      'terrace-contract image verify',
      'terrace-contract image verify',
      'terrace-contract image attach',
      'oras manifest',
      'oras blob',
      'terrace-contract image attach',
      'oras manifest',
      'oras blob',
      ...Array.from({ length: 2 }, () => [
        'cosign sign',
        'oras manifest',
        'cosign sign',
        'oras manifest',
        'cosign sign',
        'oras manifest',
      ]).flat(),
      'cosign sign',
      'cosign sign',
      'cosign sign-blob',
    ]);
    const signed = commands
      .filter(([command, first]) => command === 'cosign' && first === 'sign')
      .map((call) => call.at(-1));
    expect(signed).toEqual([
      DOCKERHUB,
      ...platformsOf(DOCKERHUB).map((digest) => `docker.io/acme/orders@${digest}`),
      GHCR,
      ...platformsOf(GHCR).map((digest) => `ghcr.io/acme/orders@${digest}`),
      `docker.io/acme/orders@${referrerOf(DOCKERHUB)}`,
      `ghcr.io/acme/orders@${referrerOf(GHCR)}`,
    ]);
    expect(commands.filter((call) => call.includes('--recursive'))).toHaveLength(0);
    expect(JSON.parse(outputs()['referrers'] ?? '{}')).toEqual({
      [DOCKERHUB]: referrerOf(DOCKERHUB),
      [GHCR]: referrerOf(GHCR),
    });
    expect(uploads).toEqual(['contract.json', 'contract.json.sha256', 'contract.json.sigstore.json']);
    expect(summaries.join('')).toContain(`| \`${GHCR}\` | \`${referrerOf(GHCR)}\` |`);
  });

  /**
   * `cosign sign --recursive` restarted the whole tree on every retry, so while rekor.sigstore.dev
   * answered a share of entries with 500 each attempt failed on some manifest and the release never
   * signed, although every entry alone went through within its retries.
   */
  it('retries a platform manifest on its own without signing the index again', async () => {
    setInputs(releaseInputs({ recursive: 'true', retries: '2' }));
    const { deps, commands } = dependencies();
    const [flaky] = platformsOf(DOCKERHUB);
    let failedOnce = false;
    const runCommand: ActionDependencies['runCommand'] = async (command, args) => {
      if (
        command === 'cosign' &&
        args[0] === 'sign' &&
        args.at(-1) === `docker.io/acme/orders@${flaky}` &&
        !failedOnce
      ) {
        failedOnce = true;
        commands.push([command, ...args]);

        return { exitCode: 1, stdout: '', stderr: 'status 500: unexpected result from transparency log' };
      }

      return deps.runCommand(command, args);
    };

    await run({ ...deps, runCommand });

    expect(core.setFailed).not.toHaveBeenCalled();
    const signed = commands
      .filter(([command, first]) => command === 'cosign' && first === 'sign')
      .map((call) => call.at(-1));
    expect(signed.filter((reference) => reference === DOCKERHUB)).toHaveLength(1);
    expect(signed.filter((reference) => reference === `docker.io/acme/orders@${flaky}`)).toHaveLength(2);
  });

  it('keeps the signing token intact when the asset is named like its file', async () => {
    setInputs(releaseInputs({ release_tag: 'v1.2.3', asset_name: 'terrace-release-contract-oidc' }));
    const { deps, commands } = dependencies({ release: { id: 1, uploadUrl: 'u', assets: [] } });
    const tokens: string[] = [];
    const runCommand: ActionDependencies['runCommand'] = async (command, args) => {
      if (command === 'cosign' && args[0] === 'sign-blob') {
        tokens.push(await readFile(args[args.indexOf('--identity-token') + 1] ?? '', 'utf8'));
      }

      return deps.runCommand(command, args);
    };

    await run({ ...deps, runCommand });

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(tokens).toEqual(['oidc']);
    expect(commands.some(([command, first]) => command === 'cosign' && first === 'sign-blob')).toBe(true);
  });

  it('attaches and signs nothing when one image does not publish the document', async () => {
    setInputs(releaseInputs());
    const { deps, commands, summaries } = dependencies({ differs: [GHCR] });

    await run(deps);

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('nothing was attached or signed'));
    expect(core.error).toHaveBeenCalledWith(`${GHCR} does not publish the document.`);
    expect(
      commands.some(([command, first, second]) => command === 'cosign' || second === 'attach' || first === 'manifest'),
    ).toBe(false);
    expect(summaries.join('')).toContain('not attached');
  });

  it('signs nothing when a referrer reads back with other bytes', async () => {
    setInputs(releaseInputs());
    const { deps, commands } = dependencies({ attached: '{}' });

    await run(deps);

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('does not hold the document byte for byte'));
    expect(commands.some(([command]) => command === 'cosign')).toBe(false);
  });

  it('refuses a document that changed after the check phase', async () => {
    setInputs(releaseInputs());
    await writeFile(path.join(root, 'contract.json'), '{}');
    const { deps, commands } = dependencies();

    await run(deps);

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('changed after it was checked'));
    expect(commands).toEqual([]);
  });

  it('fails on a release tag with no release, after signing what it attached', async () => {
    setInputs(releaseInputs({ release_tag: 'v9.9.9' }));
    const { deps } = dependencies();

    await run(deps);

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('there is no release tagged v9.9.9'));
  });

  it('keeps the release error when the summary cannot be written', async () => {
    setInputs(releaseInputs());
    const { deps } = dependencies({ differs: [GHCR] });

    await run({ ...deps, writeSummary: () => Promise.reject(new Error('no summary file')) });

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('nothing was attached or signed'));
    expect(core.warning).toHaveBeenCalledWith('could not write the step summary: no summary file');
  });

  it('does not fail a release that succeeded when the summary cannot be written', async () => {
    setInputs(releaseInputs({ sign: 'false' }));
    const { deps } = dependencies();

    await run({ ...deps, writeSummary: () => Promise.reject(new Error('no summary file')) });

    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it('runs no cosign and mints no token without sign', async () => {
    setInputs(releaseInputs({ sign: 'false' }));
    const { deps, commands } = dependencies();
    const requestToken = vi.fn(deps.requestToken);

    await run({ ...deps, requestToken });

    expect(core.setFailed).not.toHaveBeenCalled();
    expect(requestToken).not.toHaveBeenCalled();
    expect(commands.some(([command]) => command === 'cosign')).toBe(false);
    await expect(readFile(path.join(root, 'contract.json'), 'utf8')).resolves.toBe(DOCUMENT);
  });
});
