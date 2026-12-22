/**
 * The one seam between this action and cargo-deny.
 *
 * Everything that decides what gets deleted is a pure function over the report cargo-deny writes, so
 * the unit tests need no Rust toolchain and the end-to-end cases can assert on the argument vector.
 */
import { getExecOutput } from '@actions/exec';

/** What a finished command left behind. */
export interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs one executable to completion, never throwing on a non-zero exit. */
export type CommandRunner = (
  command: string,
  args: readonly string[],
  options: { readonly cwd: string },
) => Promise<CommandResult>;

/** Trailing lines of cargo-deny's stderr quoted in the error that reports a failed run. */
const REPORTED_STDERR_LINES = 20;

/**
 * Binds {@link CommandRunner} to a real process.
 *
 * @remarks
 * `ignoreReturnCode` because cargo-deny exits 1 whenever a check fails, and a new duplicate failing
 * `bans` is the ordinary case on a pull request that also resolved an old one. `silent` because the
 * JSON report would otherwise fill the log; the action logs what it removed instead.
 */
export function createCommandRunner(): CommandRunner {
  return async (command, args, options) => {
    const result = await getExecOutput(command, [...args], {
      cwd: options.cwd,
      ignoreReturnCode: true,
      silent: true,
    });

    return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
  };
}

/** The non-blank tail of a command's stderr, for the error that reports it. */
export function stderrTail(stderr: string): string {
  const lines = stderr.split(/\r?\n/).filter((line) => line.trim() !== '');

  return lines.slice(-REPORTED_STDERR_LINES).join('\n');
}
