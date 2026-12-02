import { describe, expect, it } from 'vitest';
import {
  parseMentionTarget,
  parsePlanPayloadFromText,
} from '../src/lib/agents/mentions';

describe('agent mention and plan payload parsers', () => {
  it('extracts leading @role mention case-insensitively', () => {
    expect(parseMentionTarget('@Emma Refine onboarding flow')).toEqual({
      targetAgent: 'emma',
      cleanedPrompt: 'Refine onboarding flow',
    });

    expect(parseMentionTarget('  @bob: split components')).toEqual({
      targetAgent: 'bob',
      cleanedPrompt: 'split components',
    });

    expect(parseMentionTarget('@Alex fix build error')).toEqual({
      targetAgent: 'alex',
      cleanedPrompt: 'fix build error',
    });

    expect(parseMentionTarget('Build a CRM app')).toEqual({
      targetAgent: undefined,
      cleanedPrompt: 'Build a CRM app',
    });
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
