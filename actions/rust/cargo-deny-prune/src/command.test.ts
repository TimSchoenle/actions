import { describe, expect, it } from 'vitest';

import { stderrTail } from './command.js';

describe('stderrTail', () => {
  it('drops blank lines', () => {
    expect(stderrTail('a\n\n\r\nb\n')).toBe('a\nb');
  });

  it('keeps only the last twenty lines, where the reason a run failed is', () => {
    const lines = Array.from({ length: 50 }, (_, index) => `line ${index}`).join('\n');

    expect(stderrTail(lines).split('\n')).toHaveLength(20);
    expect(stderrTail(lines)).toContain('line 49');
    expect(stderrTail(lines)).not.toContain('line 29');
  });

  it('renders empty output as nothing', () => {
    expect(stderrTail('\n \n')).toBe('');
  });
});
