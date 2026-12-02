import { describe, expect, it } from 'vitest';
import {
  applyMentionSelection,
  detectActiveMention,
  filterMentionAgents,
  insertMentionTrigger,
} from '../src/components/chat/mention-utils';

describe('@ mention autocomplete helpers', () => {
  it('detects active @ query at start or after whitespace and ignores emails', () => {
    expect(detectActiveMention('@', 1)).toEqual({ start: 0, query: '' });
    expect(detectActiveMention('请 @em 帮忙', 5)).toEqual({
      start: 2,
      query: 'em',
    });
    expect(detectActiveMention('hello @Bob check', 10)).toEqual({
      start: 6,
      query: 'Bob',
    });
    expect(detectActiveMention('test@example.com', 10)).toBeNull();
    expect(detectActiveMention('@Emma 已选择', 8)).toBeNull();
  });

  it('filters team roles by name or role title', () => {
    expect(filterMentionAgents('')).toHaveLength(4);
    expect(filterMentionAgents('em').map((o) => o.id)).toEqual(['emma']);
    expect(filterMentionAgents('arch').map((o) => o.id)).toEqual(['bob']);
  });

  it('replaces @query token with @Label and trailing space', () => {
    const res = applyMentionSelection('请 @em 优化交互', 2, 5, 'Emma');
    expect(res).toEqual({
      nextValue: '请 @Emma 优化交互',
      nextCursor: 8,
    });
  });

  it('inserts @ trigger with leading space only when needed', () => {
    expect(insertMentionTrigger('', 0)).toEqual({ nextValue: '@', nextCursor: 1 });
    expect(insertMentionTrigger('hello', 5)).toEqual({ nextValue: 'hello @', nextCursor: 7 });
    expect(insertMentionTrigger('hello ', 6)).toEqual({ nextValue: 'hello @', nextCursor: 7 });
  });
});
