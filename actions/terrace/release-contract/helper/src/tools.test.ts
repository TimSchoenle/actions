import { describe, expect, it } from 'vitest';

import { ToolError } from './errors.js';
import { createTools } from './tools.js';

import type { ImageRef } from './options.js';
import type { CommandResult, CommandRunner } from './tools.js';

const DIGEST = `sha256:${'a'.repeat(64)}`;
const REFERRER = `sha256:${'b'.repeat(64)}`;
const IMAGE: ImageRef = {
  reference: `ghcr.io/acme/orders@${DIGEST}`,
  repository: 'ghcr.io/acme/orders',
  digest: DIGEST,
};

/** Answers each call from a queue; an unexpected call fails the case. */
function runner(answers: Partial<CommandResult>[], calls: string[][] = []): CommandRunner {
  return (command, args) => {
    calls.push([command, ...args]);
    const answer = answers.shift();
    if (answer === undefined) {
      return Promise.reject(new Error(`unexpected command: ${[command, ...args].join(' ')}`));
    }

    return Promise.resolve({ exitCode: 0, stdout: '', stderr: '', ...answer });
  };
}

function tools(answers: Partial<CommandResult>[], calls: string[][] = [], ociLayout = false) {
  return createTools({
    run: runner(answers, calls),
    retries: 3,
    ociLayout,
    oras: 'oras',
    sleep: () => Promise.resolve(),
  });
}

describe('verify', () => {
  it('passes the image, the path and the document, and reports a pass', async () => {
    const calls: string[][] = [];

    await expect(tools([{}], calls).verify(IMAGE, '/d.json', '/config/contract.json')).resolves.toBe('publishes');
    expect(calls).toEqual([
      ['terrace-contract', 'image', 'verify', '--image', IMAGE.reference, '--path', '/config/contract.json', '/d.json'],
    ]);
  });

  it('reports a readable image that differs at once, without asking again', async () => {
    const calls: string[][] = [];

    await expect(tools([{ exitCode: 1 }], calls).verify(IMAGE, '/d.json', '/p')).resolves.toBe('differs');
    expect(calls).toHaveLength(1);
  });

  it('asks again while the image could not be read', async () => {
    const calls: string[][] = [];

    await expect(tools([{ exitCode: 2 }, { exitCode: 2 }, {}], calls).verify(IMAGE, '/d.json', '/p')).resolves.toBe(
      'publishes',
    );
    expect(calls).toHaveLength(3);
  });

  it('throws when the image stays unreadable', async () => {
    await expect(
      tools([{ exitCode: 2 }, { exitCode: 2 }, { exitCode: 2, stderr: 'registry down' }]).verify(IMAGE, '/d', '/p'),
    ).rejects.toThrow('registry down');
  });

  it('throws, rather than calling it a mismatch, when the tool fails in another way', async () => {
    const calls: string[][] = [];

    await expect(tools([{ exitCode: 101, stderr: 'panicked' }], calls).verify(IMAGE, '/d', '/p')).rejects.toThrow(
      'panicked',
    );
    expect(calls).toHaveLength(1);
  });

  it('reads a layout with --oci-layout', async () => {
    const calls: string[][] = [];

    await tools([{}], calls, true).verify(IMAGE, '/d.json', '/p');
    expect(calls[0]).toContain('--oci-layout');
  });
});

describe('attach', () => {
  it('returns the digest on the last line of stdout', async () => {
    await expect(tools([{ stdout: `progress\n${REFERRER}\n` }]).attach(IMAGE, '/d.json')).resolves.toBe(REFERRER);
  });

  it('refuses output that is not a digest', async () => {
    await expect(tools([{ stdout: 'attached\n' }]).attach(IMAGE, '/d.json')).rejects.toThrow(ToolError);
  });

  it('retries a failed attach', async () => {
    const calls: string[][] = [];

    await expect(tools([{ exitCode: 1 }, { stdout: REFERRER }], calls).attach(IMAGE, '/d.json')).resolves.toBe(
      REFERRER,
    );
    expect(calls).toHaveLength(2);
  });
});

describe('oras and cosign', () => {
  it('fetch by digest through the configured oras', async () => {
    const calls: string[][] = [];
    const bound = createTools({
      run: runner([{ stdout: '{}' }, {}], calls),
      retries: 1,
      ociLayout: false,
      oras: '/bin/oras-x',
    });

    await expect(bound.fetchManifest('ghcr.io/acme/orders', REFERRER)).resolves.toBe('{}');
    await bound.fetchBlob('ghcr.io/acme/orders', DIGEST, '/tmp/out');
    expect(calls).toEqual([
      ['/bin/oras-x', 'manifest', 'fetch', `ghcr.io/acme/orders@${REFERRER}`],
      ['/bin/oras-x', 'blob', 'fetch', '--output', '/tmp/out', `ghcr.io/acme/orders@${DIGEST}`],
    ]);
  });

  it('sign with the token file, recursively only when asked', async () => {
    const calls: string[][] = [];
    const bound = tools([{}, {}, {}], calls);

    await bound.sign(IMAGE.reference, '/t', true);
    await bound.sign(IMAGE.reference, '/t', false);
    await bound.signBlob('/f', '/f.sigstore.json', '/t');
    expect(calls).toEqual([
      ['cosign', 'sign', '--yes', '--recursive', '--identity-token', '/t', IMAGE.reference],
      ['cosign', 'sign', '--yes', '--identity-token', '/t', IMAGE.reference],
      ['cosign', 'sign-blob', '--yes', '--identity-token', '/t', '--bundle', '/f.sigstore.json', '/f'],
    ]);
  });

  it('conform is not retried', async () => {
    await expect(tools([{ exitCode: 1, stderr: 'tier 3 needs' }]).conform('/d.json', 3)).rejects.toThrow(
      'tier 3 needs',
    );
  });
});
