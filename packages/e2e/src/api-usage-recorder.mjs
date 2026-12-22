/**
 * Records every GitHub REST request this process makes, one JSON line per HTTP attempt, to the file
 * named by `GITHUB_API_USAGE_LOG`. Does nothing when that variable is unset.
 *
 * Plain JavaScript and dependency-free because it is loaded two ways: as a vitest `setupFiles` entry
 * in each end-to-end worker, and through `NODE_OPTIONS=--import` in every action the harness spawns
 * (see `run-action.ts`). It listens on node's diagnostics channels rather than wrapping a client, so
 * it counts requests from the shipped bundles, the harness and any library alike, retries included:
 * each attempt is charged against the installation's hourly budget, so each one is a line.
 *
 * Why it exists: every end-to-end job mints its token from one GitHub App installation, and all of
 * them share that installation's primary rate limit. `x-ratelimit-used` read before and after a job
 * cannot attribute usage while other jobs drain the same budget, so the count has to be taken at the
 * request. `scripts/api-usage-summary.ts` turns the file into a per-job report.
 *
 * Appends are single `write` calls of one short line to an `O_APPEND` file, which is how several
 * processes in one job share the file without interleaving lines.
 */
import { subscribe } from 'node:diagnostics_channel';
import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const LOG_ENV = 'GITHUB_API_USAGE_LOG';
/** Names the spawned action whose requests this process makes; set by `run-action.ts`. */
const SOURCE_ENV = 'GITHUB_API_USAGE_SOURCE';
const INSTALLED = Symbol.for('actions-e2e.api-usage-recorder');
/**
 * Names the test file a vitest worker is running, set by `api-usage-source.ts` as each file starts.
 * Read at every request rather than once, because a worker runs several files one after another.
 */
const SOURCE = Symbol.for('actions-e2e.api-usage-source');

const logFile = process.env[LOG_ENV];

if (logFile && !globalThis[INSTALLED]) {
  globalThis[INSTALLED] = true;
  install(logFile);
}

function install(file) {
  const apiHost = new URL(process.env.GITHUB_API_URL || 'https://api.github.com').hostname;
  // Release asset uploads go to a host of their own on github.com, and are REST calls all the same.
  const hosts = new Set(apiHost === 'api.github.com' ? [apiHost, 'uploads.github.com'] : [apiHost]);
  let failed = false;

  const record = (method, host, rawPath, status, header) => {
    // A recorder that breaks the action it observes would invalidate the run it is measuring, so a
    // failure is reported once and recording stops; the run itself carries on.
    if (failed) {
      return;
    }
    try {
      const target = resolveTarget(host, rawPath);
      if (target === undefined || !hosts.has(target.host)) {
        return;
      }
      const entry = {
        t: Date.now(),
        pid: process.pid,
        m: method,
        p: target.path,
        s: status,
        used: toInt(header('x-ratelimit-used')),
        rem: toInt(header('x-ratelimit-remaining')),
        res: header('x-ratelimit-resource') ?? null,
        src: globalThis[SOURCE] ?? process.env[SOURCE_ENV] ?? null,
      };
      appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8');
    } catch (error) {
      failed = true;
      process.stderr.write(
        `api-usage-recorder: recording stopped: ${error instanceof Error ? error.message : error}\n`,
      );
    }
  };

  // node:http / node:https, which the shared Octokit's proxy-aware fetch uses.
  subscribe('http.client.response.finish', ({ request, response }) => {
    record(request.method, request.host, request.path, response.statusCode, (name) => single(response.headers[name]));
  });

  // The global fetch (undici), for anything that bypasses node:http.
  subscribe('undici:request:headers', ({ request, response }) => {
    const headers = undiciHeaders(response.headers);
    record(request.method, request.origin, request.path, response.statusCode, (name) => headers.get(name));
  });
}

/** The hostname and query-free path of a request, also when a proxy got an absolute URL as its path. */
function resolveTarget(host, rawPath) {
  if (typeof rawPath !== 'string') {
    return undefined;
  }
  if (/^https?:\/\//i.test(rawPath)) {
    const url = new URL(rawPath);
    return { host: url.hostname, path: url.pathname };
  }
  if (typeof host !== 'string') {
    return undefined;
  }
  // Hostname only: `request.host` carries no port while undici's origin may, and the API is matched
  // by name.
  const bareHost = new URL(/^https?:\/\//i.test(host) ? host : `https://${host}`).hostname;
  return { host: bareHost, path: rawPath.split('?')[0] };
}

function single(value) {
  return Array.isArray(value) ? value[0] : value;
}

function toInt(value) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/** undici reports headers as a flat array of alternating name and value buffers. */
function undiciHeaders(raw) {
  const headers = new Map();
  if (!Array.isArray(raw)) {
    return headers;
  }
  for (let index = 0; index + 1 < raw.length; index += 2) {
    headers.set(String(raw[index]).toLowerCase(), String(raw[index + 1]));
  }
  return headers;
}
