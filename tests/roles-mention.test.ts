import { describe, expect, it } from 'vitest';
import {
  hasRunnableAppFiles,
  parseMentionTarget,
  parsePlanPayloadFromText,
  sanitizeDocPath,
} from '../src/lib/agents/mentions';

describe('agent mention, doc path, and plan payload helpers', () => {
  it('extracts @role mention at leading position and anywhere mid-sentence while ignoring emails', () => {
    expect(parseMentionTarget('@Emma Refine onboarding flow')).toEqual({
      targetAgent: 'emma',
      cleanedPrompt: 'Refine onboarding flow',
    });

    expect(parseMentionTarget('  @bob: split components')).toEqual({
      targetAgent: 'bob',
      cleanedPrompt: 'split components',
    });

    expect(parseMentionTarget('帮我 @Emma 写一份产品需求文档')).toEqual({
      targetAgent: 'emma',
      cleanedPrompt: '帮我 @Emma 写一份产品需求文档',
    });

    expect(parseMentionTarget('请联系 user@alex.com 确认')).toEqual({
      targetAgent: undefined,
      cleanedPrompt: '请联系 user@alex.com 确认',
    });

    expect(parseMentionTarget('Build a CRM app')).toEqual({
      targetAgent: undefined,
      cleanedPrompt: 'Build a CRM app',
    });
  });

  it('detects runnable app files vs docs-only snapshots', () => {
    expect(hasRunnableAppFiles({})).toBe(false);
    expect(hasRunnableAppFiles({ 'docs/prd.md': '# PRD' })).toBe(false);
    expect(
      hasRunnableAppFiles({ 'docs/prd.md': '# PRD', 'src/App.tsx': '...' })
    ).toBe(true);
    expect(hasRunnableAppFiles({ 'package.json': '{}' })).toBe(true);
  });

  it('sanitizes doc paths under docs/*.md safely', () => {
    expect(sanitizeDocPath('docs/prd.md')).toBe('docs/prd.md');
    expect(sanitizeDocPath('architecture')).toBe('docs/architecture.md');
    expect(sanitizeDocPath('../../etc/passwd')).toBe('docs/passwd.md');
    expect(sanitizeDocPath('')).toBe('docs/document.md');
  });

  it('parses fenced JSON plan card payload', () => {
    const raw = `Here is the plan:
\`\`\`json
{
  "title": "Todo Board",
  "summary": "Kanban todo tracker",
  "features": ["Create task", "Filter by status"],
  "routes": ["/"],
  "collections": ["todos"]
}
\`\`\``;
    expect(parsePlanPayloadFromText(raw)).toEqual({
      title: 'Todo Board',
      summary: 'Kanban todo tracker',
      features: ['Create task', 'Filter by status'],
      routes: ['/'],
      collections: ['todos'],
    });
  });
});
