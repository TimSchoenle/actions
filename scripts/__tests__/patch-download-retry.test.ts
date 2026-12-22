import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { ROOT_DIR } from '../lib/utils.js';

/**
 * The download retry of `actions/common/commit-patch` and `actions/common/find-patch`. The artifact
 * service can answer "Artifact not found" for an artifact upload-artifact finalized a second earlier,
 * so each action tries the download three times and lets only the last attempt fail. Lives here
 * rather than beside the actions, so a change to it does not release them.
 */

interface Step {
  readonly 'continue-on-error'?: boolean;
  readonly env?: Record<string, string>;
  readonly id?: string;
  readonly if?: string;
  readonly name: string;
  readonly run?: string;
  readonly uses?: string;
  readonly with?: Record<string, string>;
}

const DOWNLOAD_ACTION = 'actions/download-artifact@';

function loadSteps(action: string): Step[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed action names below
  const manifest = parse(fs.readFileSync(path.join(ROOT_DIR, 'actions/common', action, 'action.yaml'), 'utf8')) as {
    runs: { steps: Step[] };
  };

  return manifest.runs.steps;
}

const ACTIONS = [
  { action: 'commit-patch', firstIf: "inputs.directory == ''", directory: '${{ steps.prepare.outputs.directory }}' },
  {
    action: 'find-patch',
    firstIf: "steps.lookup.outputs.found == 'true'",
    directory: '${{ steps.lookup.outputs.directory }}',
  },
] as const;

describe.each(ACTIONS)('$action download retry', ({ action, directory, firstIf }) => {
  const steps = loadSteps(action);
  const downloads = steps.filter((step) => step.uses?.startsWith(DOWNLOAD_ACTION));
  const waits = steps.filter((step) => step.name.startsWith('Wait Before'));

  it('tries the download three times, each attempt only after the previous one failed', () => {
    expect(downloads.map((step) => step.id)).toEqual(['download_1', 'download_2', 'download_3']);
    expect(downloads.map((step) => step.if)).toEqual([
      firstIf,
      "steps.download_1.outcome == 'failure'",
      "steps.download_2.outcome == 'failure'",
    ]);
  });

  it('lets only the last attempt fail the step', () => {
    expect(downloads.map((step) => step['continue-on-error'] === true)).toEqual([true, true, false]);
  });

  it('gives every attempt the same artifact, directory and source', () => {
    const [first, ...rest] = downloads;

    expect(first?.with?.['path']).toBe(directory);
    for (const step of rest) {
      expect(step.uses, step.name).toBe(first?.uses);
      expect(step.with, step.name).toEqual(first?.with);
    }
  });

  it('empties the directory and waits before each retry', () => {
    expect(waits.map((step) => step.if)).toEqual([
      "steps.download_1.outcome == 'failure'",
      "steps.download_2.outcome == 'failure'",
    ]);
    expect(waits.map((step) => step.env?.['DELAY_SECONDS'])).toEqual(['5', '15']);

    for (const wait of waits) {
      expect(wait.env?.['DIRECTORY'], wait.name).toBe(directory);
      expect(wait.run, wait.name).toContain('find "$DIRECTORY" -mindepth 1 -delete');
      expect(wait.run, wait.name).toContain('sleep "$DELAY_SECONDS"');
    }
  });

  it('never lets a wait step fail silently', () => {
    for (const wait of waits) {
      expect(wait['continue-on-error'], wait.name).toBeUndefined();
    }
  });

  // The retry relies on the implicit success(): a status function here would run the next step on an
  // empty directory after the last attempt failed.
  it('skips the step after the last attempt when every attempt failed', () => {
    const next = steps[steps.findIndex((step) => step.id === 'download_3') + 1];

    expect(next, 'a step follows the last attempt').toBeDefined();
    expect(next?.if ?? '').not.toMatch(/always\(|failure\(|cancelled\(/);
  });

  it('places each wait between the attempts it separates', () => {
    const order = steps.map((step) => step.id ?? step.name);

    expect(order.indexOf('download_1')).toBeLessThan(order.indexOf('Wait Before Retrying Download'));
    expect(order.indexOf('Wait Before Retrying Download')).toBeLessThan(order.indexOf('download_2'));
    expect(order.indexOf('download_2')).toBeLessThan(order.indexOf('Wait Before Last Download Attempt'));
    expect(order.indexOf('Wait Before Last Download Attempt')).toBeLessThan(order.indexOf('download_3'));
  });
});

describe('commit-patch download source', () => {
  const [first] = loadSteps('commit-patch').filter((step) => step.uses?.startsWith(DOWNLOAD_ACTION));

  // download-artifact reads this run through the runtime token only while github-token is empty.
  it('uses the job token and run_id only when run_id is set', () => {
    expect(first?.with?.['github-token']).toBe("${{ inputs.run_id != '' && github.token || '' }}");
    expect(first?.with?.['run-id']).toBe('${{ inputs.run_id || github.run_id }}');
    expect(first?.with?.['repository']).toBe('${{ github.repository }}');
  });
});
