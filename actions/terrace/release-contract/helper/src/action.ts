import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { runAction } from 'actions-util';
import * as core from 'actions-util/core';

import { reloadDocument, settleDocument } from './document.js';
import { InvalidInputError, ReferrerError, VerificationError } from './errors.js';
import { ActionInput, ActionOutput, getInput, setOutput } from './generated/action-io.js';
import { createReleaseApi } from './github-release.js';
import { indexChildren } from './manifest-tree.js';
import { mintSigningToken, requestToken } from './oidc.js';
import { resolveOptions } from './options.js';
import { checkReferrerManifest } from './referrer.js';
import { checksumFile, publishAssets } from './release.js';
import { realSleep } from './retry.js';
import { renderSummary } from './summary.js';
import { createCommandRunner, createTools } from './tools.js';

import type { TokenRequester, TokenService } from './oidc.js';
import type { ImageRef, RawInputs, ReleaseOptions } from './options.js';
import type { ReleaseApi } from './release.js';
import type { OnRetry, Sleep } from './retry.js';
import type { SummaryRow } from './summary.js';
import type { CommandRunner, Tools } from './tools.js';

/**
 * The bundle the `terrace/release-contract` composite runs, in two phases around `terrace/setup`.
 *
 * 1. `check` validates every input and settles the one document, before anything is installed.
 * 2. `release` conforms the document, verifies every image, attaches and reads back every referrer,
 *    signs the images and the referrers, and publishes the document on the release.
 *
 * The order inside `release` is the design: nothing is written to a registry until every image has
 * passed, and nothing is signed until every referrer read back as the document.
 */

/** The process-level facts the phases read, gathered in one place so tests can supply them. */
export interface RunnerContext {
  readonly runnerTemp: string;
  readonly cwd: string;
  /** `owner/repo` the workflow runs in. */
  readonly repository: string;
  /** The oras terrace-contract runs. */
  readonly oras: string;
  readonly tokenService: TokenService;
}

/** The ports this helper reaches through, injected so `run` stays testable without the tools. */
export interface ActionDependencies {
  readonly runCommand: CommandRunner;
  readonly releaseApi: (token: string, repository: string, retries: number) => ReleaseApi;
  readonly requestToken: TokenRequester;
  readonly sleep: Sleep;
  readonly writeSummary: (markdown: string) => Promise<void>;
  readonly context: RunnerContext;
}

const onRetry: OnRetry = (attempt, attempts, error) => {
  core.warning(
    `attempt ${attempt}/${attempts} failed, retrying: ${error instanceof Error ? error.message : String(error)}`,
  );
};

function readRunnerContext(): RunnerContext {
  const runnerTemp = process.env['RUNNER_TEMP'];
  const oras = process.env['ORAS_BIN'];

  return {
    runnerTemp: runnerTemp === undefined || runnerTemp === '' ? tmpdir() : runnerTemp,
    cwd: process.cwd(),
    repository: process.env['GITHUB_REPOSITORY'] ?? '',
    oras: oras === undefined || oras === '' ? 'oras' : oras,
    tokenService: {
      url: process.env['ACTIONS_ID_TOKEN_REQUEST_URL'],
      bearer: process.env['ACTIONS_ID_TOKEN_REQUEST_TOKEN'],
    },
  };
}

function defaultDependencies(): ActionDependencies {
  return {
    runCommand: createCommandRunner(),
    releaseApi: (token, repository, retries) => createReleaseApi(token, repository, { retries, onRetry }),
    requestToken,
    sleep: realSleep,
    writeSummary: async (markdown) => {
      if ((process.env['GITHUB_STEP_SUMMARY'] ?? '') !== '') {
        await core.summary.addRaw(markdown).write();
      }
    },
    context: readRunnerContext(),
  };
}

function readInputs(): RawInputs {
  return {
    images: getInput(ActionInput.images, { required: true }),
    contract: getInput(ActionInput.contract),
    contracts: getInput(ActionInput.contracts),
    path: getInput(ActionInput.path),
    tier: getInput(ActionInput.tier),
    sign: getInput(ActionInput.sign),
    recursive: getInput(ActionInput.recursive),
    releaseTag: getInput(ActionInput.release_tag),
    assetName: getInput(ActionInput.asset_name),
    retries: getInput(ActionInput.retries),
    ociLayout: getInput(ActionInput.oci_layout),
  };
}

async function check(context: RunnerContext): Promise<void> {
  const options = resolveOptions(readInputs());
  const document = await settleDocument(options.source, context.cwd);
  if (document.legs > 1) {
    core.info(`${document.legs} build legs produced the same document.`);
  }
  setOutput(ActionOutput.contract, document.path);
  setOutput(ActionOutput.contract_sha256, document.sha256);
}

/** Verifies every image; throws only after each one was checked, naming all that failed. */
async function verifyAll(tools: Tools, options: ReleaseOptions, document: string): Promise<void> {
  const failed: string[] = [];
  for (const image of options.images) {
    core.startGroup(`Verify ${image.reference}`);
    try {
      if ((await tools.verify(image, document, options.path)) === 'differs') {
        failed.push(image.reference);
      }
    } finally {
      core.endGroup();
    }
  }
  if (failed.length > 0) {
    for (const reference of failed) {
      core.error(`${reference} does not publish the document.`);
    }
    throw new VerificationError(
      `${failed.length} of ${options.images.length} images do not publish the document; nothing was attached or signed.`,
    );
  }
}

/** Signs each image, and with `recursive` every manifest its index lists. */
async function signImages(tools: Tools, options: ReleaseOptions, tokenFile: string): Promise<void> {
  for (const image of options.images) {
    await (options.recursive
      ? signTree(tools, image.repository, image.digest, tokenFile)
      : tools.sign(image.reference, tokenFile, false));
  }
}

/**
 * Signs `digest` and then every manifest it lists, depth first, each as its own retried cosign call,
 * so a manifest already signed is not signed again when a later one fails.
 */
async function signTree(tools: Tools, repository: string, digest: string, tokenFile: string): Promise<void> {
  const reference = `${repository}@${digest}`;
  await tools.sign(reference, tokenFile, false);
  for (const child of indexChildren(await tools.fetchManifest(repository, digest), reference)) {
    await signTree(tools, repository, child, tokenFile);
  }
}

/** Attaches the document to `image` and reads the referrer back by its digest. */
async function attachAndReadBack(
  tools: Tools,
  image: ImageRef,
  document: string,
  bytes: Buffer,
  work: string,
): Promise<string> {
  const referrer = await tools.attach(image, document);
  const manifest = await tools.fetchManifest(image.repository, referrer);
  const layer = checkReferrerManifest(manifest, `${image.repository}@${referrer}`, image.digest);
  const output = path.join(work, `${referrer.slice('sha256:'.length)}.json`);
  await tools.fetchBlob(image.repository, layer, output);
  if (!(await readFile(output)).equals(bytes)) {
    throw new ReferrerError(`the referrer ${image.repository}@${referrer} does not hold the document byte for byte.`);
  }
  core.info(`${image.reference}: ${referrer}`);

  return referrer;
}

async function release(dependencies: ActionDependencies): Promise<void> {
  const { context } = dependencies;
  const options = resolveOptions(readInputs());
  const document = getInput(ActionInput.document, { required: true });
  const sha256 = getInput(ActionInput.document_sha256, { required: true });
  const bytes = await reloadDocument(document, sha256);

  const tools = createTools({
    run: dependencies.runCommand,
    retries: options.retries,
    ociLayout: options.ociLayout,
    oras: context.oras,
    sleep: dependencies.sleep,
    onRetry,
  });
  const referrers = new Map<string, string>();
  let signed = false;
  let published = false;
  const work = await mkdtemp(path.join(context.runnerTemp, 'terrace-release-contract-'));

  try {
    await tools.conform(document, options.tier);
    await verifyAll(tools, options, document);

    for (const image of options.images) {
      referrers.set(image.reference, await attachAndReadBack(tools, image, document, bytes, work));
    }
    setOutput(ActionOutput.referrers, JSON.stringify(Object.fromEntries(referrers)));

    let tokenFile: string | undefined;
    if (options.sign) {
      tokenFile = await mintSigningToken(context.tokenService, work, {
        retries: options.retries,
        mask: core.setSecret,
        request: dependencies.requestToken,
        sleep: dependencies.sleep,
        onRetry,
      });
      // Images first: a referrer is only worth vendoring from an image a deployment can trust.
      await signImages(tools, options, tokenFile);
      for (const image of options.images) {
        await tools.sign(`${image.repository}@${referrers.get(image.reference) ?? ''}`, tokenFile, false);
      }
      signed = true;
    }

    if (options.releaseTag !== '') {
      const token = getInput(ActionInput.release_token);
      if (token === '') {
        throw new InvalidInputError('release_token', 'is empty, and release_tag needs a token with contents: write.');
      }
      const name = options.assetName;
      const signingToken = tokenFile;
      const result = await publishAssets(
        dependencies.releaseApi(token, context.repository, options.retries),
        options.releaseTag,
        [
          { name, data: bytes, contentType: 'application/json' },
          { name: `${name}.sha256`, data: Buffer.from(checksumFile(sha256, name)), contentType: 'text/plain' },
        ],
        signingToken === undefined
          ? undefined
          : {
              name: `${name}.sigstore.json`,
              make: async () => {
                // A directory of its own: an asset name must never resolve to the token file beside it.
                const staging = path.join(work, 'assets');
                await mkdir(staging, { recursive: true });
                const copy = path.join(staging, name);
                const bundle = `${copy}.sigstore.json`;
                await writeFile(copy, bytes);
                await tools.signBlob(copy, bundle, signingToken);

                return readFile(bundle);
              },
            },
      );
      published = true;
      for (const kept of result.kept) {
        core.info(`${kept}: already on release ${options.releaseTag} with these bytes.`);
      }
      for (const uploaded of result.uploaded) {
        core.info(`${uploaded}: published on release ${options.releaseTag}.`);
      }
    }
  } finally {
    const rows: SummaryRow[] = options.images.map((image) => ({
      image: image.reference,
      referrer: referrers.get(image.reference),
    }));
    await reportSummary(
      dependencies,
      renderSummary({
        sha256,
        releaseTag: options.releaseTag,
        assetName: options.assetName,
        signed,
        published,
        rows,
      }),
    );
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * The summary is a report, not part of the release: a summary file that cannot be written must
 * neither fail a release that succeeded nor replace the error of one that did not.
 */
async function reportSummary(dependencies: ActionDependencies, markdown: string): Promise<void> {
  try {
    await dependencies.writeSummary(markdown);
  } catch (error) {
    core.warning(`could not write the step summary: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const PHASES = ['check', 'release'] as const;

type Phase = (typeof PHASES)[number];

function parsePhase(value: string): Phase {
  const phase = PHASES.find((candidate) => candidate === value);
  if (phase === undefined) {
    throw new InvalidInputError('phase', `'${value}' is not one of ${PHASES.join(', ')}.`);
  }

  return phase;
}

export function run(dependencies: ActionDependencies = defaultDependencies()): Promise<void> {
  return runAction(async () => {
    const phase = parsePhase(getInput(ActionInput.phase, { required: true }));
    if (phase === 'check') {
      await check(dependencies.context);
    } else {
      await release(dependencies);
    }
  });
}
