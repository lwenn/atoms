import { describe, expect, it } from 'vitest';
import { prepareChatMarkdown } from '../src/components/chat/markdown-utils';

describe('chat markdown preprocessing helper', () => {
  it('normalizes CRLF line endings and keeps code blocks by default', () => {
    const raw = '## 架构说明\r\n\r\n```ts\r\nconst x = 1;\r\n```';
    expect(prepareChatMarkdown(raw)).toBe(
      '## 架构说明\n\n```ts\nconst x = 1;\n```'
    );
  });

  it('strips fenced plan JSON blocks when stripPlanJson is true', () => {
    const raw = `我将先整理方案：\n\n\`\`\`json\n{\n  "title": "Demo",\n  "features": ["A"]\n}\n\`\`\`\n\n请确认是否开始构建。`;
    expect(prepareChatMarkdown(raw, { stripPlanJson: true })).toBe(
      '我将先整理方案：\n\n请确认是否开始构建。'
    );
  });
});
