/**
 * The three tools this action delegates to: terrace-contract, oras and cosign.
 *
 * Every command runs as an argument vector through `@actions/exec`, never through a shell, and with
 * references that {@link parseImages} already validated.
 */
import { getExecOutput } from '@actions/exec';

import { ToolError } from './errors.js';
import { withRetry } from './retry.js';

import type { ImageRef } from './options.js';
import type { OnRetry, Sleep } from './retry.js';

/** What a finished command left behind. */
export interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs one executable to completion, never throwing on a non-zero exit. */
export type CommandRunner = (command: string, args: readonly string[]) => Promise<CommandResult>;

/** Binds {@link CommandRunner} to a real process, its output streamed to the log as it runs. */
export function createCommandRunner(): CommandRunner {
  return async (command, args) => {
    const result = await getExecOutput(command, [...args], { ignoreReturnCode: true });

    return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
  };
}

/** `terrace-contract` exits 1 for an image it read and found wrong, 2 when it could not answer. */
export const TERRACE_UNANSWERED = 2;

/** `terrace-contract` read the input and found it wrong. */
export const TERRACE_FINDINGS = 1;

/** The outcome of `terrace-contract image verify`. */
export type VerifyOutcome = 'publishes' | 'differs';

const DIGEST = /^sha256:[0-9a-f]{64}$/;

const TERRACE = 'terrace-contract';

/** A failed command, carrying its exit code so a retry rule can read it. */
class CommandFailure extends ToolError {
  constructor(
    readonly exitCode: number,
    command: string,
    args: readonly string[],
    stderr: string,
  ) {
    const detail = stderr.trim().split(/\r?\n/).slice(-10).join('\n');
    super(`${command} ${args.join(' ')} exited with ${exitCode}${detail === '' ? '.' : `:\n${detail}`}`);
    this.name = 'CommandFailure';
  }
}

/** Where the tools live and how hard to try, for {@link createTools}. */
export interface ToolOptions {
  readonly run: CommandRunner;
  readonly retries: number;
  readonly ociLayout: boolean;
  /** The oras terrace-contract runs: `ORAS_BIN` when set, else `oras` on the path. */
  readonly oras: string;
  readonly sleep?: Sleep;
  readonly onRetry?: OnRetry;
}

/** What this action asks of the tools. */
export interface Tools {
  conform(document: string, tier: number): Promise<void>;
  verify(image: ImageRef, document: string, path: string): Promise<VerifyOutcome>;
  /** Attaches the document and returns the referrer digest `image attach` printed. */
  attach(image: ImageRef, document: string): Promise<string>;
  fetchManifest(repository: string, digest: string): Promise<string>;
  fetchBlob(repository: string, digest: string, output: string): Promise<void>;
  sign(reference: string, tokenFile: string, recursive: boolean): Promise<void>;
  signBlob(file: string, bundle: string, tokenFile: string): Promise<void>;
}

/** Binds {@link Tools} to the commands, with the retry rule each one needs. */
export function createTools(options: ToolOptions): Tools {
  const { run, retries, ociLayout, oras, sleep, onRetry } = options;
  const layout = ociLayout ? ['--oci-layout'] : [];

  async function once(command: string, args: readonly string[]): Promise<CommandResult> {
    const result = await run(command, args);
    if (result.exitCode !== 0) {
      throw new CommandFailure(result.exitCode, command, args, result.stderr);
    }

    return result;
  }

  function retried(command: string, args: readonly string[]): Promise<CommandResult> {
    return withRetry(() => once(command, args), retries, { sleep, onRetry });
  }

  return {
    async conform(document, tier) {
      await once(TERRACE, ['conform', '--tier', String(tier), document]);
    },

    async verify(image, document, path) {
      const args = ['image', 'verify', ...layout, '--image', image.reference, '--path', path, document];
      try {
        // Only an unanswered question is asked again: an image that was read and found wrong stays wrong.
        await withRetry(() => once(TERRACE, args), retries, {
          retryable: (error) => error instanceof CommandFailure && error.exitCode === TERRACE_UNANSWERED,
          sleep,
          onRetry,
        });

        return 'publishes';
      } catch (error) {
        // Any other exit code is a failure of the tool, not a verdict on the image, and keeps its context.
        if (error instanceof CommandFailure && error.exitCode === TERRACE_FINDINGS) {
          return 'differs';
        }
        throw error;
      }
    },

    async attach(image, document) {
      const { stdout } = await retried(TERRACE, ['image', 'attach', ...layout, '--image', image.reference, document]);
      const referrer = stdout.trim().split(/\r?\n/).pop()?.trim() ?? '';
      if (!DIGEST.test(referrer)) {
        throw new ToolError(`attaching to ${image.reference} printed '${referrer}', not a referrer digest.`);
      }

      return referrer;
    },

    async fetchManifest(repository, digest) {
      const { stdout } = await retried(oras, ['manifest', 'fetch', ...layout, `${repository}@${digest}`]);

      return stdout;
    },

    async fetchBlob(repository, digest, output) {
      await retried(oras, ['blob', 'fetch', ...layout, '--output', output, `${repository}@${digest}`]);
    },

    async sign(reference, tokenFile, recursive) {
      await retried('cosign', [
        'sign',
        '--yes',
        ...(recursive ? ['--recursive'] : []),
        '--identity-token',
        tokenFile,
        reference,
      ]);
    },

    async signBlob(file, bundle, tokenFile) {
      await retried('cosign', ['sign-blob', '--yes', '--identity-token', tokenFile, '--bundle', bundle, file]);
    },
  };
}
