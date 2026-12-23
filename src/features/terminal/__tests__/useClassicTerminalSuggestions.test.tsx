import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassicTerminalSuggestions } from '@features/terminal/hooks/useClassicTerminalSuggestions';

const mocks = vi.hoisted(() => ({
  completeEnabled: true,
  requests: [] as unknown[],
  change: null as ((prompt: { text: string; line: number; column: number } | null) => void) | null,
}));

vi.mock('@features/agent', () => ({
  useAgentSettings: (selector: (state: { global: { completeEnabled: boolean } }) => unknown) =>
    selector({ global: { completeEnabled: mocks.completeEnabled } }),
}));
vi.mock('@features/workspace', () => ({
  useSessionStore: (selector: (state: { terminalCwds: Record<string, string> }) => unknown) =>
    selector({ terminalCwds: { pane: '/work' } }),
}));
vi.mock('@platform/api/completion', () => ({ warmShellCompletion: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@features/terminal/model/classicCompletion', () => ({
  classicCompletionInput: () => undefined,
  trackClassicPrompt: (_term: unknown, change: (prompt: { text: string; line: number; column: number } | null) => void) => {
    mocks.change = change;
    return {
      accept: vi.fn(),
      input: vi.fn(),
      dismiss: vi.fn(),
      dispose: vi.fn(),
      snapshot: vi.fn(),
      restore: vi.fn(),
      anchor: vi.fn(),
    };
  },
}));
vi.mock('@features/terminal/stores/terminal', () => ({
  useTerminalStore: (selector: (state: { shellTypes: Record<string, string> }) => unknown) => selector({ shellTypes: { pane: 'bash' } }),
}));
vi.mock('@features/terminal/hooks/useTerminalSuggestions', () => ({
  useTerminalSuggestions: (request: unknown) => {
    mocks.requests.push(request);
    return {
      id: 'suggestions',
      options: [],
      index: 0,
      active: undefined,
      accept: () => false,
      handleKey: () => false,
      source: () => undefined,
      prefix: '',
    };
  },
}));

describe('useClassicTerminalSuggestions', () => {
  beforeEach(() => {
    mocks.completeEnabled = true;
    mocks.requests.length = 0;
    mocks.change = null;
  });

  afterEach(() => {
    mocks.change = null;
  });

  it('queries classic suggestions only while command completion is enabled', () => {
    mocks.completeEnabled = false;
    const view = renderHook(() => useClassicTerminalSuggestions('pane'));
    act(() => {
      view.result.current.attach({} as never, () => true);
      mocks.change?.({ text: 'git', line: 1, column: 3 });
    });
    expect(mocks.requests[mocks.requests.length - 1]).toBeNull();
    view.unmount();

    mocks.completeEnabled = true;
    mocks.requests.length = 0;
    const enabled = renderHook(() => useClassicTerminalSuggestions('pane'));
    act(() => {
      enabled.result.current.attach({} as never, () => true);
      mocks.change?.({ text: 'git', line: 1, column: 3 });
    });
    expect(mocks.requests[mocks.requests.length - 1]).toMatchObject({ text: 'git', cursor: 3, cwd: '/work', shell: 'bash' });
  });
});
