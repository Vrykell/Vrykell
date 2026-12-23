import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import { useAgentSettings } from '@features/agent';
import { useSessionStore } from '@features/workspace';
import { warmShellCompletion } from '@platform/api/completion';
import { classicCompletionInput, trackClassicPrompt, type ClassicPromptLine } from '../model/classicCompletion';
import { useTerminalStore } from '../stores/terminal';
import { useTerminalSuggestions } from './useTerminalSuggestions';

export function useClassicTerminalSuggestions(paneId: string) {
  const [prompt, setPrompt] = useState<ClassicPromptLine | null>(null);
  const cwd = useSessionStore((state) => state.terminalCwds?.[paneId]);
  const shell = useTerminalStore((state) => state.shellTypes?.[paneId]);
  const completeOn = useAgentSettings((state) => state.global.completeEnabled !== false);
  const livePrompt = useRef<ReturnType<typeof trackClassicPrompt> | null>(null);
  const warmedAt = useRef<number | undefined>(undefined);
  const request = useMemo(
    () => (completeOn && prompt && shell ? { text: prompt.text, cursor: prompt.text.length, cwd, shell } : null),
    [completeOn, cwd, prompt, shell],
  );
  useEffect(() => {
    if (!request || (shell !== 'powershell' && shell !== 'pwsh')) return;
    const now = performance.now();
    if (warmedAt.current !== undefined && now - warmedAt.current < 60_000) return;
    warmedAt.current = now;
    void warmShellCompletion(shell).catch(() => {});
  }, [request, shell]);
  const menu = useTerminalSuggestions(request, (option) => !!prompt && !!livePrompt.current?.accept(prompt, option), {
    canInsert: (option) => !!prompt && !!classicCompletionInput(prompt.text, option),
  });
  const keyHandler = useRef(menu.handleKey);
  keyHandler.current = menu.handleKey;

  const attach = useCallback((term: Terminal, write: (input: string) => boolean) => {
    const current = trackClassicPrompt(term, setPrompt, write);
    livePrompt.current = current;
    return {
      ...current,
      dispose() {
        if (livePrompt.current === current) livePrompt.current = null;
        current.dispose();
      },
    };
  }, []);
  const input = useCallback((data: string) => livePrompt.current?.input(data), []);
  const anchor = useCallback(() => livePrompt.current?.anchor(), []);
  const handleKey = useCallback((event: KeyboardEvent) => {
    const { key } = event;
    if (key !== 'Tab' && key !== 'Escape' && key !== 'ArrowUp' && key !== 'ArrowDown') return false;
    if (
      event.type !== 'keydown' ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      event.isComposing ||
      event.keyCode === 229
    )
      return false;
    if (!keyHandler.current(key)) return false;
    if (key === 'Escape') livePrompt.current?.dismiss();
    return true;
  }, []);
  return { attach, input, handleKey, menu, anchor };
}
