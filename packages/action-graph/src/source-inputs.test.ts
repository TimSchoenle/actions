import { afterEach, describe, expect, it } from 'vitest';

import { affected, rootBuildInputs, sourceInputs, workspacePackages } from './source-inputs.js';
import { compositeAction, createRepository, nodeAction, removeRepository, writeFiles } from './test-fixtures.js';

let root: string | undefined;

afterEach(() => {
  if (root !== undefined) {
    removeRepository(root);
    root = undefined;
  }
});

function pkg(name: string, dependencies: Record<string, string> = {}, devDependencies: Record<string, string> = {}) {
  return JSON.stringify({ name, dependencies, devDependencies });
}

function monorepo(): string {
  root = createRepository({
    'package.json': JSON.stringify({ name: 'root', workspaces: ['actions/**/*', 'packages/*'] }),
    'bun.lock': '',
    '.bun-version': '1.4.4',
    'tsconfig.json': '{}',
    'packages/util/package.json': pkg('util', { shared: 'workspace:*' }),
    'packages/shared/package.json': pkg('shared'),
    'packages/unused/package.json': pkg('unused'),
    'actions/a/action.yaml': nodeAction(),
    'actions/a/package.json': pkg('a', { util: 'workspace:*', yaml: '2.0.0' }),
    'actions/b/action.yaml': compositeAction([{ run: 'node "$GITHUB_ACTION_PATH/helper/dist/index.js"' }]),
    'actions/b/helper/action.yaml': nodeAction(),
    'actions/b/helper/package.json': pkg('b-helper', {}, { shared: 'workspace:^' }),
    'actions/c/action.yaml': compositeAction([{ uses: 'owner/repo@v1' }]),
    'actions/a/node_modules/util/package.json': pkg('util'),
  });

  return root;
}

describe('workspacePackages', () => {
  it('maps every package name to its directory, outside dependency trees', () => {
    expect(Object.fromEntries(workspacePackages(monorepo()))).toEqual({
      a: 'actions/a',
      'b-helper': 'actions/b/helper',
      shared: 'packages/shared',
      unused: 'packages/unused',
      util: 'packages/util',
    });
  });

  it('ignores a nested checkout outside the workspaces globs, such as a git worktree', () => {
    const repository = monorepo();
    writeFiles(repository, {
      '.claude/worktrees/x/.git': 'gitdir: ../../../.git/worktrees/x\n',
      '.claude/worktrees/x/packages/util/package.json': pkg('util'),
      '.claude/worktrees/x/packages/stray/package.json': pkg('stray'),
    });

    const packages = workspacePackages(repository);

    expect(packages.get('util')).toBe('packages/util');
    expect(packages.has('stray')).toBe(false);
  });

  it('ignores package.json files the workspaces globs do not name', () => {
    const repository = monorepo();
    writeFiles(repository, {
      'tools/renovate/package.json': pkg('renovate'),
      'actions/.hidden/package.json': pkg('hidden'),
    });

    expect(workspacePackages(repository).has('renovate')).toBe(false);
    expect(workspacePackages(repository).has('hidden')).toBe(false);
  });

  it('accepts the object form of workspaces', () => {
    const repository = monorepo();
    writeFiles(repository, { 'package.json': JSON.stringify({ workspaces: { packages: ['packages/*'] } }) });

    expect([...workspacePackages(repository).keys()].sort()).toEqual(['shared', 'unused', 'util']);
  });

  it('matches a wildcard inside a segment', () => {
    const repository = monorepo();
    writeFiles(repository, { 'package.json': JSON.stringify({ workspaces: ['packages/u*l', 'packages/*ar*d'] }) });

    expect([...workspacePackages(repository).keys()].sort()).toEqual(['shared', 'util']);
  });

  it('finds no packages when the root declares no workspaces', () => {
    const repository = monorepo();
    writeFiles(repository, { 'package.json': pkg('root') });

    expect(workspacePackages(repository).size).toBe(0);
  });

  it('matches a dot-prefixed directory only through a glob segment that starts with a dot', () => {
    const repository = monorepo();
    writeFiles(repository, {
      'package.json': JSON.stringify({ workspaces: ['.tools/*'] }),
      '.tools/lint/package.json': pkg('lint'),
    });

    expect(Object.fromEntries(workspacePackages(repository))).toEqual({ lint: '.tools/lint' });
  });

  it('rejects a workspaces field that is not a list of globs', () => {
    const repository = monorepo();
    writeFiles(repository, { 'package.json': JSON.stringify({ workspaces: 'packages/*' }) });

    expect(() => workspacePackages(repository)).toThrow(/workspaces must be an array of glob strings/);
  });

  it('rejects glob syntax it does not implement', () => {
    const repository = monorepo();
    writeFiles(repository, { 'package.json': JSON.stringify({ workspaces: ['packages/{a,b}'] }) });

    expect(() => workspacePackages(repository)).toThrow(/uses syntax other than/);
  });
});

describe('sourceInputs', () => {
  it('holds the action, its transitive workspace dependencies and the root build inputs', () => {
    expect(sourceInputs(monorepo(), ['actions/a'])).toEqual([
      '.bun-version',
      'actions/a',
      'bun.lock',
      'packages/shared',
      'packages/util',
      'tsconfig.json',
    ]);
  });

  it('does not follow devDependencies, which never reach a bundle', () => {
    expect(sourceInputs(monorepo(), ['actions/b/helper'])).not.toContain('packages/shared');
  });

  it('names the package.json it cannot parse', () => {
    const repository = monorepo();
    writeFiles(repository, { 'packages/util/package.json': '{ "name": ' });

    expect(() => sourceInputs(repository, ['actions/a'])).toThrow(
      expect.objectContaining({
        message: expect.stringMatching(/^packages\/util\/package\.json: not valid JSON: /),
        cause: expect.any(SyntaxError),
      }),
    );
  });

  it('lists only root build inputs that exist', () => {
    expect(rootBuildInputs(monorepo())).toEqual(['bun.lock', '.bun-version', 'tsconfig.json']);
  });
});

describe('affected', () => {
  it.each([
    ['packages/shared/src/x.ts', ['actions/a']],
    ['packages/util/src/x.ts', ['actions/a']],
    ['actions/b/helper/src/x.ts', ['actions/b']],
    ['bun.lock', ['actions/a', 'actions/b']],
    // actions/c builds nothing, so a toolchain change cannot affect it.
    ['.bun-version', ['actions/a', 'actions/b']],
    // C3a: its paths are how the bundler resolves the workspace packages, so it changes every bundle.
    ['tsconfig.json', ['actions/a', 'actions/b']],
    // A path equal to an action directory, as a deleted or renamed directory is reported.
    ['actions/a', ['actions/a']],
    // Compared by segment: actions/a2 is not inside actions/a.
    ['actions/a2/x', []],
    ['actions/c/action.yaml', ['actions/c']],
    ['packages/unused/src/x.ts', []],
    ['README.md', []],
  ])('maps a change to %s onto %j', (file, expected) => {
    expect(affected(monorepo(), [file], ['actions/a', 'actions/b', 'actions/c'])).toEqual(expected);
  });
});
