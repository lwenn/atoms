import { describe, expect, it } from 'vitest';
import {
  buildBoundedHistory,
  createInitialMachineState,
  getAllowedHandoffTargets,
  getNextCodeModeAgent,
  normalizeTriageDecision,
  normalizeWriteFilesArgs,
  repairEngineerToolCallArgs,
  validateHandoffTransition,
} from '../src/lib/agents/mentions';

describe('Structured triage normalization & initial machine state', () => {
  it('normalizes valid tool triage decisions and trims reason', () => {
    expect(
      normalizeTriageDecision(
        {
          entryAgent: 'alex',
          mode: 'code',
          reason: '  功能代码实现属于工程师职责  ',
        },
        { entryAgent: 'emma', mode: 'assist' }
      )
    ).toEqual({
      entryAgent: 'alex',
      mode: 'code',
      reason: '功能代码实现属于工程师职责',
    });
  });

  it('falls back safely when tool triage payload has invalid agent or mode', () => {
    expect(
      normalizeTriageDecision(
        {
          entryAgent: 'unknown' as never,
          mode: 'invalid' as never,
          reason: '   ',
        },
        { entryAgent: 'emma', mode: 'assist', reason: '默认产品负责人' }
      )
    ).toEqual({
      entryAgent: 'emma',
      mode: 'assist',
      reason: '默认产品负责人',
    });
  });

  it('emits initialHandoff only when explicit @mention is reassigned', () => {
    expect(
      createInitialMachineState({
        triage: { entryAgent: 'emma', mode: 'assist' },
        explicitTarget: 'emma',
      })
    ).toEqual({
      state: {
        currentAgent: 'emma',
        mode: 'assist',
        visited: ['emma'],
        hops: 0,
        maxHops: 4,
      },
      initialHandoff: undefined,
    });

    expect(
      createInitialMachineState({
        triage: {
          entryAgent: 'alex',
          mode: 'code',
          reason: '功能代码实现属于工程师职责',
        },
        explicitTarget: 'emma',
      })
    ).toEqual({
      state: {
        currentAgent: 'alex',
        mode: 'code',
        visited: ['alex'],
        hops: 0,
        maxHops: 4,
      },
      initialHandoff: {
        from: 'emma',
        to: 'alex',
        reason: '功能代码实现属于工程师职责',
      },
    });

    expect(
      createInitialMachineState({
        triage: {
          entryAgent: 'emma',
          mode: 'assist',
          reason: 'PRD 文档由产品经理负责',
        },
        explicitTarget: 'alex',
      })
    ).toEqual({
      state: {
        currentAgent: 'emma',
        mode: 'assist',
        visited: ['emma'],
        hops: 0,
        maxHops: 4,
      },
      initialHandoff: {
        from: 'alex',
        to: 'emma',
        reason: 'PRD 文档由产品经理负责',
      },
    });
  });

  it('enforces team vs engineer entry invariants for unmentioned vs mentioned builds', () => {
    // Team mode + unmentioned fresh build -> enters mike even if triage returned alex
    expect(
      createInitialMachineState({
        triage: { entryAgent: 'alex', mode: 'code' },
        agentMode: 'team',
        hasAppCode: false,
        hasExistingDocs: false,
      })
    ).toEqual({
      state: {
        currentAgent: 'mike',
        mode: 'code',
        visited: ['mike'],
        hops: 0,
        maxHops: 4,
      },
      initialHandoff: undefined,
    });

    // Team mode + unmentioned edit when app code already exists -> keeps alex
    expect(
      createInitialMachineState({
        triage: { entryAgent: 'alex', mode: 'code' },
        agentMode: 'team',
        hasAppCode: true,
        hasExistingDocs: false,
      })
    ).toEqual({
      state: {
        currentAgent: 'alex',
        mode: 'code',
        visited: ['alex'],
        hops: 0,
        maxHops: 4,
      },
      initialHandoff: undefined,
    });

    // Team mode + explicit @Emma reassigned to alex when docs exist -> preserves alex + handoff
    expect(
      createInitialMachineState({
        triage: {
          entryAgent: 'alex',
          mode: 'code',
          reason: '已有 PRD，直接由工程师实现',
        },
        explicitTarget: 'emma',
        agentMode: 'team',
        hasAppCode: false,
        hasExistingDocs: true,
      })
    ).toEqual({
      state: {
        currentAgent: 'alex',
        mode: 'code',
        visited: ['alex'],
        hops: 0,
        maxHops: 4,
      },
      initialHandoff: {
        from: 'emma',
        to: 'alex',
        reason: '已有 PRD，直接由工程师实现',
      },
    });

    // Engineer mode + unmentioned build -> resolves directly to alex
    expect(
      createInitialMachineState({
        triage: { entryAgent: 'mike', mode: 'code' },
        agentMode: 'engineer',
        hasAppCode: false,
        hasExistingDocs: false,
      })
    ).toEqual({
      state: {
        currentAgent: 'alex',
        mode: 'code',
        visited: ['alex'],
        hops: 0,
        maxHops: 4,
      },
      initialHandoff: undefined,
    });
  });
});

describe('Bounded agent handoff state machine', () => {
  it('computes unvisited handoff targets and clears at maxHops', () => {
    expect(
      getAllowedHandoffTargets({
        currentAgent: 'emma',
        mode: 'assist',
        visited: ['mike', 'emma'],
        hops: 1,
        maxHops: 4,
      })
    ).toEqual(['bob', 'alex']);

    expect(
      getAllowedHandoffTargets({
        currentAgent: 'alex',
        mode: 'code',
        visited: ['mike', 'emma', 'bob', 'alex'],
        hops: 3,
        maxHops: 4,
      })
    ).toEqual([]);
  });

  it('transitions emma (assist) -> alex (code) vs alex (assist) cleanly', () => {
    const startState = createInitialMachineState({
      triage: { entryAgent: 'emma', mode: 'assist' },
      explicitTarget: 'emma',
    }).state;

    expect(
      validateHandoffTransition(startState, {
        targetAgent: 'alex',
        reason: '需要实现可运行页面',
        requiresCodeBuild: true,
      })
    ).toEqual({
      allowed: true,
      nextState: {
        currentAgent: 'alex',
        mode: 'code',
        visited: ['emma', 'alex'],
        hops: 1,
        maxHops: 4,
      },
    });

    expect(
      validateHandoffTransition(startState, {
        targetAgent: 'alex',
        reason: '仅需技术咨询，不需要改代码',
        requiresCodeBuild: false,
      })
    ).toEqual({
      allowed: true,
      nextState: {
        currentAgent: 'alex',
        mode: 'assist',
        visited: ['emma', 'alex'],
        hops: 1,
        maxHops: 4,
      },
    });
  });

  it('completes full mike -> emma -> bob -> alex chain within maxHops=4 and rejects self/cycles/overflow', () => {
    const s0 = createInitialMachineState({
      triage: { entryAgent: 'mike', mode: 'code' },
      maxHops: 4,
    }).state;

    const r1 = validateHandoffTransition(s0, {
      targetAgent: 'emma',
      requiresCodeBuild: true,
    });
    expect(r1.allowed).toBe(true);
    if (!r1.allowed) return;

    // Self handoff rejected
    expect(
      validateHandoffTransition(r1.nextState, { targetAgent: 'emma' })
    ).toEqual({ allowed: false, reason: 'Cannot hand off to self' });

    const r2 = validateHandoffTransition(r1.nextState, {
      targetAgent: 'bob',
      requiresCodeBuild: true,
    });
    expect(r2.allowed).toBe(true);
    if (!r2.allowed) return;

    // Cycle back to mike rejected
    expect(
      validateHandoffTransition(r2.nextState, { targetAgent: 'mike' })
    ).toEqual({
      allowed: false,
      reason: 'Agent mike already visited in this turn',
    });

    const r3 = validateHandoffTransition(r2.nextState, {
      targetAgent: 'alex',
      requiresCodeBuild: true,
    });
    expect(r3.allowed).toBe(true);
    if (!r3.allowed) return;
    expect(r3.nextState).toEqual({
      currentAgent: 'alex',
      mode: 'code',
      visited: ['mike', 'emma', 'bob', 'alex'],
      hops: 3,
      maxHops: 4,
    });

    // Overflow beyond maxHops=4 rejected
    const tiny = {
      currentAgent: 'mike' as const,
      mode: 'code' as const,
      visited: ['mike' as const],
      hops: 1,
      maxHops: 2,
    };
    expect(
      validateHandoffTransition(tiny, { targetAgent: 'alex' })
    ).toEqual({
      allowed: false,
      reason: 'Maximum agent handoff hops reached',
    });
  });

  it('returns invariant next agent in code mode for team vs engineer mode', () => {
    expect(getNextCodeModeAgent('mike', 'team')).toBe('emma');
    expect(getNextCodeModeAgent('emma', 'team')).toBe('bob');
    expect(getNextCodeModeAgent('bob', 'team')).toBe('alex');
    expect(getNextCodeModeAgent('alex', 'team')).toBeNull();

    expect(getNextCodeModeAgent('mike', 'engineer')).toBe('alex');
    expect(getNextCodeModeAgent('emma', 'engineer')).toBe('alex');
    expect(getNextCodeModeAgent('bob', 'engineer')).toBe('alex');
    expect(getNextCodeModeAgent('alex', 'engineer')).toBeNull();
  });
});

describe('Bounded conversation history helper', () => {
  it('truncates oversized single messages and respects maxMessages & maxTotalChars in order', () => {
    const huge = 'x'.repeat(3000);
    const rows = Array.from({ length: 10 }, (_, idx) => ({
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: idx === 7 ? huge : `msg-${idx}`,
    }));

    const clipped = buildBoundedHistory(rows, {
      maxMessages: 4,
      maxCharsPerMessage: 100,
      maxTotalChars: 200,
    });

    expect(clipped).toHaveLength(4);
    expect(clipped[0].content).toBe('msg-6');
    expect(clipped[1].content.startsWith('x'.repeat(100))).toBe(true);
    expect(clipped[1].content).toContain('...[earlier long output truncated]');
    expect(clipped[2].content).toBe('msg-8');
    expect(clipped[3].content).toBe('msg-9');
  });

  it('always preserves the newest message even if larger than maxTotalChars', () => {
    const out = buildBoundedHistory(
      [
        { role: 'user', content: 'older-message' },
        { role: 'assistant', content: 'y'.repeat(300) },
      ],
      { maxMessages: 8, maxCharsPerMessage: 200, maxTotalChars: 150 }
    );

    expect(out).toHaveLength(1);
    expect(out[0].role).toBe('assistant');
    expect(out[0].content.startsWith('y'.repeat(200))).toBe(true);
  });
});

describe('Engineer writeFiles normalization & tool call repair', () => {
  it('normalizes batch, flat single-file, wrapped file, and double-stringified inputs', () => {
    expect(
      normalizeWriteFilesArgs({
        files: [{ path: 'src/App.tsx', content: 'app' }],
      })
    ).toEqual([{ path: 'src/App.tsx', content: 'app' }]);

    expect(
      normalizeWriteFilesArgs({
        path: 'src/components/MapView.tsx',
        content: 'map',
      })
    ).toEqual([{ path: 'src/components/MapView.tsx', content: 'map' }]);

    expect(
      normalizeWriteFilesArgs({
        files: JSON.stringify([{ filePath: 'src/a.ts', code: 'x' }]),
      })
    ).toEqual([{ path: 'src/a.ts', content: 'x' }]);

    expect(
      normalizeWriteFilesArgs({
        file: { filename: 'src/b.ts', content: 'y' },
      })
    ).toEqual([{ path: 'src/b.ts', content: 'y' }]);

    expect(normalizeWriteFilesArgs({ content: 'missing-path' })).toEqual([]);
  });

  it('repairs malformed writeFiles and readFile tool call JSON payloads', () => {
    expect(
      repairEngineerToolCallArgs(
        'writeFiles',
        JSON.stringify({ path: 'src/components/MapView.tsx', content: 'code' })
      )
    ).toBe(
      JSON.stringify({
        files: [{ path: 'src/components/MapView.tsx', content: 'code' }],
      })
    );

    expect(
      repairEngineerToolCallArgs(
        'readFile',
        JSON.stringify({ filePath: 'src/App.tsx' })
      )
    ).toBe(JSON.stringify({ path: 'src/App.tsx' }));

    expect(repairEngineerToolCallArgs('writeFiles', 'not-json')).toBeNull();
  });
});
