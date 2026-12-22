import { describe, expect, it } from 'vitest';

import {
  changedPackages,
  closureRoots,
  dependencyClosure,
  dependencyFilter,
  installName,
  manifestOnlyDependenciesChanged,
  parseBunLock,
} from '../lockfile.js';

import type { PlannedTarget } from '../affected.js';

interface LockShape {
  workspaces: Record<string, Record<string, unknown>>;
  packages: Record<string, unknown[]>;
  extra?: Record<string, unknown>;
}

/** Writes a lock the way bun does: JSON with trailing commas. */
function lockText({ workspaces, packages, extra = {} }: LockShape): string {
  const json = JSON.stringify({ lockfileVersion: 2, ...extra, workspaces, packages }, null, 2);

  return json.replaceAll(/\n(\s*)([}\]])/g, ',\n$1$2');
}

const BASE: LockShape = {
  workspaces: {
    '': { name: 'root', devDependencies: { eslint: '1.0.0', '@types/node': '1.0.0' } },
    'actions/a/one': {
      name: 'one',
      dependencies: { lib: '1.0.0', util: 'workspace:*' },
      devDependencies: { vitest: '1' },
    },
    'actions/b/two': { name: 'two', dependencies: { other: '1.0.0' } },
    'packages/util': { name: 'util', dependencies: { tiny: '1.0.0' } },
    'packages/e2e': { name: 'e2e', devDependencies: { vitest: '1' } },
  },
  packages: {
    eslint: ['eslint@1.0.0', '', { dependencies: { shared: '1' } }, 'sha'],
    shared: ['shared@1.0.0', '', {}, 'sha'],
    lib: ['lib@1.0.0', '', { dependencies: { deep: '1' } }, 'sha'],
    deep: ['deep@1.0.0', '', {}, 'sha'],
    'lib/deep': ['deep@0.9.0', '', {}, 'sha'],
    util: ['util@workspace:packages/util'],
    tiny: ['tiny@1.0.0', '', {}, 'sha'],
    other: ['other@1.0.0', '', {}, 'sha'],
    vitest: ['vitest@1.0.0', '', {}, 'sha'],
    '@types/node': ['@types/node@1.0.0', '', {}, 'sha'],
  },
};

function target(id: string, inputs: string[], e2eGroup: string | null = null): PlannedTarget {
  return {
    id,
    shard: null,
    e2eGroup,
    inputs,
    buildDirs: [],
    install: true,
    pullRequestBranches: null,
    pushBranches: [],
    schedule: false,
    jobsSha256: 'x',
  };
}

const ONE = target('a/one', ['actions/a/one', 'bun.lock', 'packages/util']);
const ONE_E2E = target(
  'a/one',
  ['actions/a/one', 'bun.lock', 'package.json', 'packages/e2e', 'packages/util'],
  'e2e-x',
);
const TWO = target('b/two', ['actions/b/two', 'bun.lock']);

function withPackage(name: string, entry: unknown[]): LockShape {
  return { ...BASE, packages: { ...BASE.packages, [name]: entry } };
}

function filterFor(head: LockShape, manifests: Record<string, { base?: string; head?: string }> = {}) {
  return dependencyFilter({ base: lockText(BASE), head: lockText(head) }, (file) => manifests[file] ?? {});
}

describe('parseBunLock', () => {
  it('reads a lockfile with trailing commas, and keeps commas inside strings', () => {
    const lock = parseBunLock('{ "workspaces": { "": { "name": "a,}" }, }, "packages": { "x": ["x@1", ], }, }');

    expect(lock.workspaces['']).toEqual({ name: 'a,}' });
    expect(lock.packages['x']).toEqual(['x@1']);
  });

  it('refuses a file without workspaces and packages', () => {
    expect(() => parseBunLock('{ "packages": {} }')).toThrow('workspaces and packages');
    expect(() => parseBunLock('{ "workspaces": {}, "packages": { "x": 1 } }')).toThrow('is not an array');
  });
});

describe('installName', () => {
  it.each([
    ['lib', 'lib'],
    ['lib/deep', 'deep'],
    ['@s/b', '@s/b'],
    ['a/@s/b', '@s/b'],
  ])('%s installs %s', (key, name) => {
    expect(installName(key)).toBe(name);
  });
});

describe('changedPackages', () => {
  it('names changed, added and removed entries, and leaves @types out', () => {
    const head = parseBunLock(
      lockText({
        ...BASE,
        packages: {
          ...Object.fromEntries(Object.entries(BASE.packages).filter(([key]) => key !== 'other')),
          lib: ['lib@1.1.0', '', { dependencies: { deep: '1' } }, 'sha'],
          fresh: ['fresh@1.0.0', '', {}, 'sha'],
          '@types/node': ['@types/node@2.0.0', '', {}, 'sha'],
        },
      }),
    );

    expect([...(changedPackages(parseBunLock(lockText(BASE)), head) as Set<string>)].sort()).toEqual([
      'fresh',
      'lib',
      'other',
    ]);
  });

  it('reports all when a top-level key other than workspaces and packages changed', () => {
    const head = parseBunLock(lockText({ ...BASE, extra: { overrides: { lib: '2.0.0' } } }));

    expect(changedPackages(parseBunLock(lockText(BASE)), head)).toBe('all');
  });
});

describe('dependencyClosure and closureRoots', () => {
  const lock = parseBunLock(lockText(BASE));

  it('follows runtime dependencies, nested copies and workspace links', () => {
    expect([...dependencyClosure(lock, closureRoots(ONE, lock))].sort()).toEqual(['deep', 'lib', 'tiny', 'util']);
  });

  it('adds the devDependencies of the harness and the own action for a target with cases', () => {
    expect(closureRoots(ONE_E2E, lock)).toEqual([
      { workspace: 'actions/a/one', dev: true },
      { workspace: 'packages/e2e', dev: true },
      { workspace: 'packages/util', dev: false },
    ]);
    expect(dependencyClosure(lock, closureRoots(ONE_E2E, lock)).has('vitest')).toBe(true);
  });

  it('never starts from the root workspace', () => {
    expect(closureRoots(target('root', ['', 'bun.lock']), lock).some((root) => root.workspace === '')).toBe(false);
  });
});

describe('manifestOnlyDependenciesChanged', () => {
  it('is true for a dependency bump and false for any other field', () => {
    const base = JSON.stringify({ name: 'x', scripts: { e2e: 'vitest' }, devDependencies: { eslint: '1' } });

    expect(manifestOnlyDependenciesChanged(base, base.replace('"1"', '"2"'))).toBe(true);
    expect(manifestOnlyDependenciesChanged(base, base.replace('vitest', 'vitest run'))).toBe(false);
    expect(() => manifestOnlyDependenciesChanged('[]', base)).toThrow('not a JSON object');
  });
});

describe('dependencyFilter', () => {
  it('leaves every target unaffected by a bump outside their dependencies', () => {
    const { filter, note } = filterFor(
      withPackage('eslint', ['eslint@1.1.0', '', { dependencies: { shared: '1' } }, 'sha']),
    );

    expect(filter(ONE, 'bun.lock')).toBe(true);
    expect(filter(TWO, 'bun.lock')).toBe(true);
    expect(note).toMatch(/1 package/);
  });

  it('keeps the target whose closure holds a changed package, transitively and through a workspace', () => {
    const deep = filterFor(withPackage('lib/deep', ['deep@0.9.1', '', {}, 'sha'])).filter;
    const tiny = filterFor(withPackage('tiny', ['tiny@1.0.1', '', {}, 'sha'])).filter;

    expect(deep(ONE, 'bun.lock')).toBe(false);
    expect(deep(TWO, 'bun.lock')).toBe(true);
    expect(tiny(ONE, 'bun.lock')).toBe(false);
  });

  it('keeps an end-to-end target on a vitest bump, and drops a target without cases', () => {
    const { filter } = filterFor(withPackage('vitest', ['vitest@1.0.1', '', {}, 'sha']));

    expect(filter(ONE_E2E, 'bun.lock')).toBe(false);
    expect(filter(ONE, 'bun.lock')).toBe(true);
  });

  it('keeps the target whose workspace gained a dependency the lock already held', () => {
    const head: LockShape = {
      ...BASE,
      workspaces: {
        ...BASE.workspaces,
        'actions/b/two': { name: 'two', dependencies: { other: '1.0.0', tiny: '1.0.0' } },
      },
    };
    const manifests = {
      'actions/b/two/package.json': {
        base: JSON.stringify({ name: 'two', dependencies: { other: '1.0.0' } }),
        head: JSON.stringify({ name: 'two', dependencies: { other: '1.0.0', tiny: '1.0.0' } }),
      },
    };
    const { filter } = filterFor(head, manifests);

    expect(filter(TWO, 'actions/b/two/package.json')).toBe(false);
    expect(filter(TWO, 'bun.lock')).toBe(false);
  });

  it('drops a dependency-only manifest change the lock analysis does not reach, and keeps any other', () => {
    const head = withPackage('eslint', ['eslint@1.1.0', '', {}, 'sha']);
    const manifests = {
      'package.json': {
        base: JSON.stringify({ devDependencies: { eslint: '1.0.0' } }),
        head: JSON.stringify({ devDependencies: { eslint: '1.1.0' } }),
      },
      'actions/a/one/package.json': {
        base: JSON.stringify({ name: 'one', version: '1.0.0' }),
        head: JSON.stringify({ name: 'one', version: '1.1.0' }),
      },
    };
    const { filter } = filterFor(head, manifests);

    expect(filter(ONE_E2E, 'package.json')).toBe(true);
    expect(filter(ONE, 'actions/a/one/package.json')).toBe(false);
    expect(filter(ONE, 'actions/a/one/src/index.ts')).toBe(false);
  });

  it('ignores a devDependency change of a workspace whose devDependencies the target does not run', () => {
    const head: LockShape = {
      ...BASE,
      workspaces: {
        ...BASE.workspaces,
        'actions/a/one': { ...BASE.workspaces['actions/a/one'], devDependencies: { vitest: '2' } },
      },
    };

    expect(filterFor(head).filter(ONE, 'bun.lock')).toBe(true);
    expect(filterFor(head).filter(ONE_E2E, 'bun.lock')).toBe(false);
  });

  it('filters nothing when a side lacks the lock, it does not parse, or every package counts', () => {
    const missing = dependencyFilter({ base: lockText(BASE) }, () => ({}));
    const broken = dependencyFilter({ base: lockText(BASE), head: '{' }, () => ({}));
    const overridden = filterFor({ ...BASE, extra: { patchedDependencies: { lib: 'x.patch' } } });

    for (const result of [missing, broken, overridden]) {
      expect(result.filter(TWO, 'bun.lock')).toBe(false);
    }
    expect(broken.note).toMatch(/could not be read/);
    expect(overridden.note).toMatch(/other than its packages/);
  });

  it('keeps a manifest that does not parse whole', () => {
    const manifests = { 'package.json': { base: '{', head: '{}' } };

    expect(filterFor(BASE, manifests).filter(ONE_E2E, 'package.json')).toBe(false);
  });
});
