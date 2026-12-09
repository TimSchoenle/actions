import * as github from 'actions-util/octokit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAppTokenApi } from './github-api.js';

vi.mock('actions-util/octokit');

function mockOctokit(): { request: ReturnType<typeof vi.fn> } {
  const octokit = { request: vi.fn() };

  vi.mocked(github.getOctokit).mockReturnValue(octokit as unknown as ReturnType<typeof github.getOctokit>);

  return octokit;
}

describe('createAppTokenApi', () => {
  let octokit: { request: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    octokit = mockOctokit();
  });

  it('finds the installation through the first repository and mints a scoped token', async () => {
    octokit.request
      .mockResolvedValueOnce({ data: { app_slug: 'bot', id: 42 } })
      .mockResolvedValueOnce({ data: { token: 'ghs_x' } });

    const minted = await createAppTokenApi().mint('a.b.c', {
      owner: 'owner',
      permissions: { contents: 'write' },
      repositories: ['one', 'two'],
    });

    expect(minted).toEqual({ appSlug: 'bot', installationId: 42, token: 'ghs_x' });
    expect(github.getOctokit).toHaveBeenCalledWith('a.b.c', undefined, expect.anything());
    expect(octokit.request.mock.calls).toEqual([
      ['GET /repos/{owner}/{repo}/installation', { owner: 'owner', repo: 'one' }],
      [
        'POST /app/installations/{installation_id}/access_tokens',
        { installation_id: 42, permissions: { contents: 'write' }, repositories: ['one', 'two'] },
      ],
    ]);
  });

  it("uses the owner's installation and asks for no limits when none are given", async () => {
    octokit.request
      .mockResolvedValueOnce({ data: { app_slug: 'bot', id: 7 } })
      .mockResolvedValueOnce({ data: { token: 'ghs_y' } });

    await createAppTokenApi().mint('a.b.c', { owner: 'owner', permissions: {}, repositories: [] });

    expect(octokit.request.mock.calls).toEqual([
      ['GET /users/{username}/installation', { username: 'owner' }],
      ['POST /app/installations/{installation_id}/access_tokens', { installation_id: 7 }],
    ]);
  });

  it('reads the core budget', async () => {
    octokit.request.mockResolvedValue({ data: { resources: { core: { limit: 5000, remaining: 4321, reset: 1 } } } });

    await expect(createAppTokenApi().getCoreBudget('ghs_x')).resolves.toEqual({ limit: 5000, remaining: 4321 });
    expect(octokit.request).toHaveBeenCalledWith('GET /rate_limit');
  });

  it('revokes with the token itself', async () => {
    octokit.request.mockResolvedValue({ status: 204 });

    await createAppTokenApi().revoke('ghs_x');

    expect(github.getOctokit).toHaveBeenCalledWith('ghs_x', undefined, expect.anything());
    expect(octokit.request).toHaveBeenCalledWith('DELETE /installation/token');
  });
});
