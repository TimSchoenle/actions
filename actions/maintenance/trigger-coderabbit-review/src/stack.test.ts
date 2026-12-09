import { describe, expect, it, vi } from 'vitest';

import { MAX_STACK_DEPTH, pendingAncestor, stackPosition } from './stack.js';

import type { ReviewActivity } from './activity.js';
import type { ListedPullRequest } from './github-api.js';
import type { CompletePullRequest } from './stack.js';

const REPOSITORY = { owner: 'owner', repo: 'repo' };

function pull(number: number, headRef: string, baseRef: string, overrides: Partial<CompletePullRequest> = {}) {
  return {
    authorLogin: 'alice',
    authorType: 'User',
    baseRef,
    baseRepoFullName: 'owner/repo',
    draft: false,
    headRef,
    headRepoFullName: 'owner/repo',
    headSha: String(number).padStart(40, '0'),
    number,
    state: 'open',
    ...overrides,
  } satisfies CompletePullRequest;
}

function reviewedOn(headSha: string): ReviewActivity {
  return {
    comments: [],
    reviews: [{ authorIsBot: true, authorLogin: 'coderabbitai', body: 'Review', commitSha: headSha, submittedAt: 'x' }],
  };
}

describe('stackPosition', () => {
  const bottom = pull(1, 'feat-a', 'main');
  const middle = pull(2, 'feat-b', 'feat-a');
  const top = pull(3, 'feat-c', 'feat-b');
  const open: ListedPullRequest[] = [bottom, middle, top];

  it('places a pull request into the base branch at the root', () => {
    expect(stackPosition(bottom, 'main', open, REPOSITORY)).toEqual({ kind: 'root' });
  });

  it('lists the pull requests below a stacked one, nearest first', () => {
    expect(stackPosition(top, 'main', open, REPOSITORY)).toEqual({ ancestors: [middle, bottom], kind: 'stacked' });
  });

  it('treats a branch no open pull request comes from as unrooted', () => {
    expect(stackPosition(pull(4, 'feat-d', 'release'), 'main', open, REPOSITORY)).toEqual({ kind: 'unrooted' });
  });

  it('treats a stack that ends on another branch as unrooted', () => {
    const onRelease = [pull(1, 'feat-a', 'release'), middle];

    expect(stackPosition(middle, 'main', onRelease, REPOSITORY)).toEqual({ kind: 'unrooted' });
  });

  it('does not take a fork branch of the same name as the parent', () => {
    const forked = [pull(1, 'feat-a', 'main', { headRepoFullName: 'someone/repo' }), middle];

    expect(stackPosition(middle, 'main', forked, REPOSITORY)).toEqual({ kind: 'unrooted' });
  });

  it('compares the repository name case-insensitively', () => {
    const upper = [pull(1, 'feat-a', 'main', { headRepoFullName: 'Owner/Repo' }), middle];

    expect(stackPosition(middle, 'main', upper, REPOSITORY)).toMatchObject({ kind: 'stacked' });
  });

  it('treats two open pull requests from the parent branch as unrooted', () => {
    const twice = [bottom, pull(5, 'feat-a', 'release'), middle];

    expect(stackPosition(middle, 'main', twice, REPOSITORY)).toEqual({ kind: 'unrooted' });
  });

  it('cannot follow an incomplete entry', () => {
    expect(stackPosition(middle, 'main', [{ incomplete: true, number: 1 }, middle], REPOSITORY)).toEqual({
      kind: 'unrooted',
    });
  });

  it('ends a cycle instead of looping', () => {
    const cycle = [pull(1, 'x', 'y'), pull(2, 'y', 'x')];

    expect(stackPosition(pull(3, 'z', 'x'), 'main', cycle, REPOSITORY)).toEqual({ kind: 'unrooted' });
  });

  it(`accepts a stack ${MAX_STACK_DEPTH} deep and refuses one deeper`, () => {
    const chain = Array.from({ length: MAX_STACK_DEPTH + 1 }, (_, index) =>
      pull(index + 1, `b${index + 1}`, index === 0 ? 'main' : `b${index}`),
    );

    expect(stackPosition({ baseRef: `b${MAX_STACK_DEPTH}` }, 'main', chain, REPOSITORY)).toMatchObject({
      kind: 'stacked',
    });
    expect(stackPosition({ baseRef: `b${MAX_STACK_DEPTH + 1}` }, 'main', chain, REPOSITORY)).toEqual({
      kind: 'unrooted',
    });
  });
});

describe('pendingAncestor', () => {
  const bottom = pull(1, 'feat-a', 'main');
  const middle = pull(2, 'feat-b', 'feat-a');

  it('is undefined when every pull request below is reviewed on its head', async () => {
    const read = vi.fn(async (number: number) => reviewedOn(number === 1 ? bottom.headSha : middle.headSha));

    await expect(pendingAncestor([middle, bottom], () => false, read)).resolves.toBeUndefined();
  });

  it('names the unreviewed pull request closest to the base branch', async () => {
    const read = vi.fn(async () => ({ comments: [], reviews: [] }));

    await expect(pendingAncestor([middle, bottom], () => false, read)).resolves.toBe(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('does not count a review of an older head', async () => {
    const read = vi.fn(async () => reviewedOn('f'.repeat(40)));

    await expect(pendingAncestor([bottom], () => false, read)).resolves.toBe(1);
  });

  it('judges an ancestor by the head its activity was read on, not the listed one', async () => {
    const moved = 'e'.repeat(40);
    const read = vi.fn(async () => ({ ...reviewedOn(bottom.headSha), headSha: moved }));

    await expect(pendingAncestor([bottom], () => false, read)).resolves.toBe(1);
  });

  it('lets a pull request the skip rules exclude through without reading it', async () => {
    const read = vi.fn(async () => reviewedOn(middle.headSha));

    await expect(pendingAncestor([middle, bottom], (candidate) => candidate.number === 1, read)).resolves.toBe(
      undefined,
    );
    expect(read).toHaveBeenCalledWith(2);
    expect(read).not.toHaveBeenCalledWith(1);
  });

  it('fails when an ancestor cannot be read', async () => {
    const read = vi.fn(async () => {
      throw new Error('GraphQL down');
    });

    await expect(pendingAncestor([bottom], () => false, read)).rejects.toThrow('GraphQL down');
  });
});
