import { createPrivateKey } from 'node:crypto';

import { quoteForLog } from 'actions-util';

/** One GitHub App's credentials, as the action receives them. */
export interface AppCredential {
  /** The App ID or client ID, used as the JWT issuer. */
  appId: string;
  /** The App's private key as one PEM block. */
  privateKey: string;
}

/** An App ID (digits) or a client ID (`Iv1.…`, `Iv23…`). */
const APP_ID = /^[A-Za-z\d][\w.]{0,63}$/;

/** A GitHub account name. */
const OWNER = /^[A-Za-z\d](?:[A-Za-z\d-]{0,38})$/;

/** A repository name; `.` and `..` are excluded separately. */
const REPOSITORY = /^[\w.-]{1,100}$/;

/** A permission name in REST spelling (`pull_requests`), or with hyphens (`pull-requests`). */
const PERMISSION_NAME = /^[a-z][a-z_-]{0,63}$/;

const PERMISSION_ACCESS = new Set(['read', 'write', 'admin']);

/** One PEM block; the label must match on both ends. */
const PEM_BLOCK = /-----BEGIN ([A-Z ]+)-----[\s\S]*?-----END \1-----/g;

/** GitHub's own cap on the repositories one installation token may name. */
const MAX_REPOSITORIES = 500;

function splitList(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/** Parses `app_ids`: at least one, each an App ID or client ID, none repeated. */
export function parseAppIds(value: string): string[] {
  const ids = splitList(value);

  if (ids.length === 0) {
    throw new Error('app_ids must name at least one GitHub App.');
  }
  for (const id of ids) {
    if (!APP_ID.test(id)) {
      throw new Error(`app_ids must hold App IDs or client IDs, got ${quoteForLog(id)}.`);
    }
  }
  if (new Set(ids).size !== ids.length) {
    throw new Error('app_ids names the same App more than once.');
  }

  return ids;
}

/**
 * Parses `private_keys` into its PEM blocks. Only whitespace may surround them, so a key cut short
 * or pasted twice fails here instead of pairing the wrong key with an App. Error messages never
 * quote the input, which is secret.
 */
export function parsePrivateKeys(value: string): string[] {
  // Secrets stored with escaped line breaks, as some tooling writes them.
  const text = value.replaceAll('\\n', '\n');
  const keys = [...text.matchAll(PEM_BLOCK)].map((match) => match[0]);

  if (keys.length === 0) {
    throw new Error('private_keys must hold at least one PEM private key.');
  }
  if (text.replaceAll(PEM_BLOCK, '').trim() !== '') {
    throw new Error('private_keys holds text outside its PEM blocks; pass only the keys, one after the other.');
  }
  keys.forEach((key, index) => {
    try {
      createPrivateKey(key);
    } catch {
      throw new Error(`private key ${index + 1} in private_keys is not a valid PEM private key.`);
    }
  });

  return keys;
}

/** Pairs each App with its key by position. */
export function pairCredentials(appIds: readonly string[], privateKeys: readonly string[]): AppCredential[] {
  if (appIds.length !== privateKeys.length) {
    throw new Error(
      `app_ids names ${appIds.length} App(s) but private_keys holds ${privateKeys.length} key(s); pass one key per App, in the same order.`,
    );
  }

  return appIds.map((appId, index) => ({ appId, privateKey: privateKeys[index] }));
}

export function parseOwner(value: string): string {
  const owner = value.trim();

  if (!OWNER.test(owner)) {
    throw new Error(`owner must be a GitHub account name, got ${quoteForLog(value)}.`);
  }

  return owner;
}

/** Parses `repositories`: bare names of owner's repositories, `owner/name` is refused. */
export function parseRepositories(value: string): string[] {
  const names = splitList(value);

  for (const name of names) {
    if (!REPOSITORY.test(name) || name === '.' || name === '..') {
      throw new Error(`repositories must hold repository names without the owner, got ${quoteForLog(name)}.`);
    }
  }
  if (names.length > MAX_REPOSITORIES) {
    throw new Error(`repositories may name at most ${MAX_REPOSITORIES} repositories, got ${names.length}.`);
  }

  return [...new Set(names)];
}

/**
 * Parses `permissions`, one `name: access` pair per line. Whether GitHub knows the name is left to
 * GitHub, which refuses an unknown permission when the token is minted.
 */
export function parsePermissions(value: string): Record<string, string> {
  const permissions: Record<string, string> = {};

  for (const line of value.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    const separator = trimmed.indexOf(':');
    const name = separator === -1 ? '' : trimmed.slice(0, separator).trim();
    const access = separator === -1 ? '' : trimmed.slice(separator + 1).trim();

    if (!PERMISSION_NAME.test(name) || !PERMISSION_ACCESS.has(access)) {
      throw new Error(
        `permissions must hold one name: access pair per line, with access read, write or admin, got ${quoteForLog(trimmed)}.`,
      );
    }
    const key = name.replaceAll('-', '_');
    if (key in permissions) {
      throw new Error(`permissions names ${quoteForLog(key)} more than once.`);
    }
    permissions[key] = access;
  }

  return permissions;
}
