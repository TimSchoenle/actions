/**
 * Narrows a `bun.lock` or root `package.json` change to the targets it can affect.
 *
 * Both files are whole-file inputs of every target that builds or runs end-to-end cases, so a
 * devDependency bump such as eslint used to select nearly every target and spend the end-to-end App
 * installation's API budget on suites the bump cannot change. Here a lockfile change counts for a
 * target only when a package whose lock entry changed lies in the dependency closure of the
 * workspaces the target reads.
 *
 * Imports Node.js built-ins only, like `affected.ts`: the plan step runs before anything is installed.
 * Every uncertainty resolves to "affected": a lockfile that does not parse, a top-level key other than
 * `workspaces` and `packages` that changed, or a root manifest change beyond its dependency maps.
 *
 * @packageDocumentation
 */
import { isWithin } from './affected.js';

import type { PlannedTarget } from './affected.js';

/** The repository-relative path of the lockfile this module reads. */
export const LOCKFILE = 'bun.lock';

/** The root manifest, an input of every target with end-to-end cases. */
export const ROOT_MANIFEST = 'package.json';

/** The harness every end-to-end suite runs under; its devDependencies (vitest) run the cases. */
const HARNESS_WORKSPACE = 'packages/e2e';

/** Dependency maps of a manifest or a lock entry that install a package next to it. */
const RUNTIME_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;

/** {@link RUNTIME_FIELDS} plus `devDependencies`, for the workspaces whose tests run in a suite. */
const ALL_FIELDS = [...RUNTIME_FIELDS, 'devDependencies'] as const;

/**
 * Packages that hold type declarations only. Bun strips types when it bundles and the cases run the
 * bundles, so a change to one cannot change what a target runs; Lint & Test type-checks it.
 */
const TYPES_ONLY = /^@types\//;

/** Manifest fields whose change the lockfile reflects, so the lockfile analysis covers them. */
const MANIFEST_DEPENDENCY_FIELDS: ReadonlySet<string> = new Set(ALL_FIELDS);

type DependencyMap = Readonly<Record<string, string>>;

/** One entry of `workspaces`: a workspace's manifest as bun recorded it. */
interface WorkspaceEntry {
  readonly [field: string]: unknown;
}

/** A parsed `bun.lock`. */
export interface BunLock {
  /** By workspace path; `""` is the root. */
  readonly workspaces: Readonly<Record<string, WorkspaceEntry>>;
  /** By install path: `name`, or `parent/name` for a copy nested below another package. */
  readonly packages: Readonly<Record<string, readonly unknown[]>>;
  /** Every other top-level key, compared as a whole. */
  readonly rest: Readonly<Record<string, unknown>>;
}

/**
 * Removes the trailing commas bun writes before `}` and `]`, outside strings, so `JSON.parse` reads
 * the file. Comments are not handled: bun writes none.
 */
function stripTrailingCommas(text: string): string {
  // A string literal matches first and is kept whole, so a comma inside one is never touched.
  return text.replaceAll(
    /("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g,
    (_match, literal?: string, closing?: string) => literal ?? closing ?? '',
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses a text `bun.lock`.
 *
 * @throws an `Error` when the text is not a lockfile with `workspaces` and `packages` objects
 */
export function parseBunLock(text: string): BunLock {
  const value: unknown = JSON.parse(stripTrailingCommas(text));
  if (!isRecord(value) || !isRecord(value['workspaces']) || !isRecord(value['packages'])) {
    throw new Error('bun.lock must hold workspaces and packages objects.');
  }
  const packages: Record<string, readonly unknown[]> = {};
  for (const [key, entry] of Object.entries(value['packages'])) {
    if (!Array.isArray(entry)) {
      throw new Error(`bun.lock entry ${JSON.stringify(key)} is not an array.`);
    }
    packages[key] = entry;
  }
  const rest = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'workspaces' && key !== 'packages'));

  return { workspaces: value['workspaces'] as Record<string, WorkspaceEntry>, packages, rest };
}

/**
 * The name a package is installed under, from its install path: `a/@s/b` and `@s/b` both install
 * `@s/b`, `a/b` installs `b`. An npm alias is keyed by its alias, which is what dependents name.
 */
export function installName(key: string): string {
  const segments = key.split('/');
  const last = segments.at(-1) as string;
  const scope = segments.at(-2);

  return scope?.startsWith('@') ? `${scope}/${last}` : last;
}

/** The workspace path of a lock entry that links a workspace package, as in `name@workspace:path`. */
function workspacePath(entry: readonly unknown[]): string | undefined {
  const ident = entry[0];
  if (typeof ident !== 'string') {
    return undefined;
  }
  const marker = ident.indexOf('@workspace:', 1);

  return marker === -1 ? undefined : ident.slice(marker + '@workspace:'.length);
}

function dependencyNames(container: unknown, fields: readonly string[]): string[] {
  if (!isRecord(container)) {
    return [];
  }

  return fields.flatMap((field) => {
    const map = container[field];
    return isRecord(map) ? Object.keys(map as DependencyMap) : [];
  });
}

/**
 * The names of the packages whose lock entries differ between two lockfiles, added and removed ones
 * included and `@types/*` left out, or `all` when a top-level key other than `workspaces` and `packages` changed: an override,
 * a patch or a format change can change any package.
 *
 * A changed `workspaces` entry is not counted here: it mirrors a workspace's `package.json`, which
 * selects its targets as an ordinary input.
 */
export function changedPackages(base: BunLock, head: BunLock): ReadonlySet<string> | 'all' {
  if (JSON.stringify(base.rest) !== JSON.stringify(head.rest)) {
    return 'all';
  }
  const changed = new Set<string>();
  for (const key of new Set([...Object.keys(base.packages), ...Object.keys(head.packages)])) {
    const name = installName(key);
    if (!TYPES_ONLY.test(name) && JSON.stringify(base.packages[key]) !== JSON.stringify(head.packages[key])) {
      changed.add(name);
    }
  }

  return changed;
}

/** A workspace the closure starts from, and whether its devDependencies count. */
export interface ClosureRoot {
  readonly workspace: string;
  readonly dev: boolean;
}

/**
 * Every package name reachable from `roots` through the lock's dependency maps, workspace links
 * followed. Every entry installed under a name counts for that name, whatever its install path, so
 * the closure can only be too large, never too small.
 */
export function dependencyClosure(lock: BunLock, roots: readonly ClosureRoot[]): ReadonlySet<string> {
  const entriesByName = new Map<string, (readonly unknown[])[]>();
  for (const [key, entry] of Object.entries(lock.packages)) {
    const name = installName(key);
    entriesByName.set(name, [...(entriesByName.get(name) ?? []), entry]);
  }

  const names = new Set<string>();
  const visitedWorkspaces = new Set<string>();
  const pendingNames: string[] = [];
  const pendingWorkspaces: ClosureRoot[] = [...roots];

  const visitWorkspace = (root: ClosureRoot): void => {
    const visitKey = `${root.workspace}\0${root.dev}`;
    if (!visitedWorkspaces.has(visitKey)) {
      visitedWorkspaces.add(visitKey);
      pendingNames.push(...dependencyNames(lock.workspaces[root.workspace], root.dev ? ALL_FIELDS : RUNTIME_FIELDS));
    }
  };
  const visitName = (name: string): void => {
    if (names.has(name)) {
      return;
    }
    names.add(name);
    for (const entry of entriesByName.get(name) ?? []) {
      const linked = workspacePath(entry);
      if (linked === undefined) {
        pendingNames.push(...dependencyNames(entry[2], RUNTIME_FIELDS));
      } else {
        pendingWorkspaces.push({ workspace: linked, dev: false });
      }
    }
  };

  while (pendingWorkspaces.length > 0 || pendingNames.length > 0) {
    const root = pendingWorkspaces.pop();
    if (root === undefined) {
      visitName(pendingNames.pop() as string);
    } else {
      visitWorkspace(root);
    }
  }

  return names;
}

/**
 * The workspaces a target's dependency closure starts from: every lock workspace inside one of its
 * input directories, with devDependencies for the harness and for the target's own action when it
 * runs end-to-end cases, since those run the case files. The root workspace never counts: no
 * target's jobs import the repository's own scripts' dependencies.
 */
export function closureRoots(target: PlannedTarget, lock: BunLock): ClosureRoot[] {
  const own = `actions/${target.id}`;

  return Object.keys(lock.workspaces)
    .filter((workspace) => workspace !== '' && target.inputs.some((input) => isWithin(input, workspace)))
    .sort()
    .map((workspace) => ({
      workspace,
      dev: target.e2eGroup !== null && (workspace === HARNESS_WORKSPACE || isWithin(own, workspace)),
    }));
}

/**
 * Whether two root manifests differ only in their dependency maps, whose effect the lockfile records.
 *
 * @throws an `Error` when either text is not a JSON object
 */
export function manifestOnlyDependenciesChanged(baseText: string, headText: string): boolean {
  const base: unknown = JSON.parse(baseText);
  const head: unknown = JSON.parse(headText);
  if (!isRecord(base) || !isRecord(head)) {
    throw new Error('package.json is not a JSON object.');
  }
  const strip = (manifest: Record<string, unknown>): string =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(manifest)
          .filter(([field]) => !MANIFEST_DEPENDENCY_FIELDS.has(field))
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    );

  return strip(base) === strip(head);
}

/** Decides, per target, whether a changed file that is one of its inputs leaves it unaffected. */
export type UnaffectedFilter = (target: PlannedTarget, file: string) => boolean;

/** A file's text on the base and the head side, `undefined` where that side lacks it. */
export interface FileSides {
  readonly base?: string;
  readonly head?: string;
}

/** The workspace a `package.json` path belongs to: `""` for the root, else its directory. */
function manifestWorkspace(file: string): string | undefined {
  if (file === ROOT_MANIFEST) {
    return '';
  }

  return file.endsWith(`/${ROOT_MANIFEST}`) ? file.slice(0, -`/${ROOT_MANIFEST}`.length) : undefined;
}

/** A workspace's dependency maps as the lock records them, `@types/*` left out, for comparison. */
function workspaceDependencies(lock: BunLock, workspace: string, dev: boolean): string {
  const entry = lock.workspaces[workspace];
  const fields = dev ? ALL_FIELDS : RUNTIME_FIELDS;

  return JSON.stringify(
    fields.map((field) => {
      const map = isRecord(entry) && isRecord(entry[field]) ? (entry[field] as DependencyMap) : {};
      return Object.entries(map)
        .filter(([name]) => !TYPES_ONLY.test(name))
        .sort(([a], [b]) => a.localeCompare(b));
    }),
  );
}

/**
 * Builds the filter `selectTargets` applies to the lockfile and to `package.json` files, with a note
 * for the job summary.
 *
 * A target counts as affected by the dependency change when a changed package lies in its closure,
 * or when the dependency maps of one of its closure roots changed, on either side. Then:
 *
 * - `bun.lock` leaves a target unaffected when the dependency change does not affect it.
 * - A workspace's or the root's `package.json` whose change is confined to its dependency maps does
 *   the same; the lock records those maps, so the analysis above already covers them.
 *
 * Without a readable lockfile on both sides, or with `all` packages changed, nothing is filtered.
 *
 * @param lock - the lockfile on both sides
 * @param manifest - reads a changed `package.json` on both sides
 */
export function dependencyFilter(
  lock: FileSides,
  manifest: (file: string) => FileSides,
): { filter: UnaffectedFilter; note?: string } {
  const none: UnaffectedFilter = () => false;
  if (lock.base === undefined || lock.head === undefined) {
    return { filter: none };
  }

  let base: BunLock;
  let head: BunLock;
  try {
    base = parseBunLock(lock.base);
    head = parseBunLock(lock.head);
  } catch (error) {
    return {
      filter: none,
      note: `bun.lock selects as a whole file: it could not be read (${(error as Error).message}).`,
    };
  }
  const changed = changedPackages(base, head);
  if (changed === 'all') {
    return { filter: none, note: 'bun.lock selects as a whole file: a key other than its packages changed.' };
  }

  const affected = new Map<PlannedTarget, boolean>();
  const dependencyChangeAffects = (target: PlannedTarget): boolean => {
    const cached = affected.get(target);
    if (cached !== undefined) {
      return cached;
    }
    const roots = [...closureRoots(target, base), ...closureRoots(target, head)];
    const reached =
      roots.some(
        (root) =>
          workspaceDependencies(base, root.workspace, root.dev) !==
          workspaceDependencies(head, root.workspace, root.dev),
      ) ||
      [base, head].some((side) => {
        const closure = dependencyClosure(side, closureRoots(target, side));
        return [...changed].some((name) => closure.has(name));
      });
    affected.set(target, reached);
    return reached;
  };

  const covered = new Map<string, boolean>();
  const manifestCovered = (file: string): boolean => {
    const cached = covered.get(file);
    if (cached !== undefined) {
      return cached;
    }
    const workspace = manifestWorkspace(file);
    const sides = workspace === undefined || !(workspace in head.workspaces) ? {} : manifest(file);
    let result = false;
    if (sides.base !== undefined && sides.head !== undefined) {
      try {
        result = manifestOnlyDependenciesChanged(sides.base, sides.head);
      } catch {
        // A manifest that does not parse selects as a whole file, as it did before this filter.
        result = false;
      }
    }
    covered.set(file, result);
    return result;
  };

  return {
    filter: (target, file) => (file === LOCKFILE || manifestCovered(file)) && !dependencyChangeAffects(target),
    note:
      `bun.lock changed ${changed.size} package(s) besides @types/*; it and dependency-only package.json ` +
      'changes select only the targets whose dependencies they reach.',
  };
}
