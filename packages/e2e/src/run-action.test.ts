import { describe, expect, it } from 'vitest';

import { apiUsageEnv } from './run-action.js';

describe('apiUsageEnv', () => {
  it('loads the recorder into a node action when the run records usage', () => {
    const env = apiUsageEnv('node', { GITHUB_API_USAGE_LOG: '/tmp/usage.jsonl' });

    expect(env['GITHUB_API_USAGE_LOG']).toBe('/tmp/usage.jsonl');
    expect(env['NODE_OPTIONS']).toMatch(/^--import=file:\/\/.*\/api-usage-recorder\.mjs$/);
  });

  it('names the action as the source of its requests', () => {
    const env = apiUsageEnv('node', { GITHUB_API_USAGE_LOG: '/tmp/usage.jsonl' }, `${process.cwd()}/actions/common/x`);

    expect(env['GITHUB_API_USAGE_SOURCE']).toBe('action:actions/common/x');
  });

  it('names no source when no action directory is given', () => {
    expect(apiUsageEnv('node', { GITHUB_API_USAGE_LOG: '/tmp/usage.jsonl' })).not.toHaveProperty(
      'GITHUB_API_USAGE_SOURCE',
    );
  });

  it('adds nothing when the run does not record usage', () => {
    expect(apiUsageEnv('node', {})).toEqual({});
    expect(apiUsageEnv('node', { GITHUB_API_USAGE_LOG: '' })).toEqual({});
  });

  it('leaves a bun action alone, since only node honours NODE_OPTIONS=--import', () => {
    expect(apiUsageEnv('bun', { GITHUB_API_USAGE_LOG: '/tmp/usage.jsonl' })).toEqual({});
  });
});
