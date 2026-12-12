import { useEffect, useRef, useState, type RefObject } from 'react';
import type { PathCompletion } from '@features/files/services/pathCompletion';
import { useSessionStore } from '@features/workspace';
import { leaves } from '@features/workspace/model/windowLayout';
import { warmShellCompletion } from '@platform/api/completion';
import { isWindows } from '@platform/runtime';
import { terminalDebug } from '../services/terminalDebug';
import { queryTerminalSuggestions, suggestionOptions } from '../services/terminalSuggestions';
import { useTerminalStore } from '../stores/terminal';

const WARM_INTERVAL_MS = 60_000;

/** Windows PowerShell identifiers and the Windows default shell all need the resident helper. */
function usesPowerShell(shell: string | undefined): boolean {
  return shell === 'powershell' || shell === 'pwsh' || shell === 'cmd' || (shell === undefined && isWindows);
}

export function usePathCompletion({
  paneId,
  text,
  cwd,
  visible,
  isFocused,
  inputRef,
  setText,
}: {
  paneId: string;
  text: string;
  cwd?: string;
  visible: boolean;
  isFocused: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setText: (value: string) => void;
}) {
  const spec = useSessionStore((state) =>
    state.tabs.flatMap((tab) => (tab.kind === 'session' ? leaves(tab.layout) : [])).find((pane) => pane.id === paneId),
  );
  const connectionId = spec?.kind === 'ssh' ? spec.ssh?.connectionId : undefined;
  const remote = spec?.kind === 'ssh';
  const runningShell = useTerminalStore((state) => state.shellTypes?.[paneId]);
  const shell = remote ? undefined : (runningShell ?? spec?.shellType);
  const cycle = useRef<{ base: string; cursor: number; candidates: PathCompletion[]; index: number; current: string } | null>(null);
  const sequence = useRef(0);
  const pending = useRef(false);
  const warmedAt = useRef<number | null>(null);
  const [ownsCompletion, setOwnsCompletion] = useState(false);
  const latest = useRef({ text, cwd, visible, isFocused, connectionId, shell });
  latest.current = { text, cwd, visible, isFocused, connectionId, shell };
  useEffect(() => {
    sequence.current++;
    pending.current = false;
    if (cycle.current?.current !== text) {
      cycle.current = null;
      setOwnsCompletion(false);
    }
  }, [text]);
  useEffect(() => {
    sequence.current++;
    cycle.current = null;
    pending.current = false;
    setOwnsCompletion(false);
  }, [cwd, connectionId, shell, visible, isFocused]);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  useEffect(() => {
    if (!spec || remote || !visible || !isFocused || !text.trim() || !usesPowerShell(shell)) return;
    const now = performance.now();
    if (warmedAt.current !== null && now - warmedAt.current < WARM_INTERVAL_MS) return;
    warmedAt.current = now;
    terminalDebug('completion-warm', { shell: shell ?? 'system' });
    void warmShellCompletion(shell).catch(() => {});
  }, [isFocused, remote, shell, spec, text, visible]);

  const apply = (candidate: PathCompletion) => {
    if (cycle.current) cycle.current.current = candidate.text;
    setText(candidate.text);
    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(candidate.cursor, candidate.cursor);
    });
  };
  const acceptPathCompletion = (reverse: boolean) => {
    const input = inputRef.current;
    if (!visible || !isFocused || !input || input.selectionStart !== input.selectionEnd || (remote && !connectionId)) return false;
    const current = cycle.current;
    if (pending.current) return true;
    if (current && current.current === text) {
      current.index = (current.index + (reverse ? -1 : 1) + current.candidates.length) % current.candidates.length;
      apply(current.candidates[current.index]!);
      return true;
    }
    const cursor = input.selectionStart;
    const started = performance.now();
    const request = ++sequence.current;
    pending.current = true;
    setOwnsCompletion(true);
    const context = latest.current;
    const isCurrent = () =>
      request === sequence.current &&
      latest.current.text === text &&
      latest.current.cwd === context.cwd &&
      latest.current.connectionId === context.connectionId &&
      latest.current.shell === context.shell &&
      latest.current.visible &&
      latest.current.isFocused &&
      inputRef.current === input &&
      document.activeElement === input &&
      input.selectionStart === cursor &&
      input.selectionEnd === cursor;
    void queryTerminalSuggestions({ text, cursor, cwd, shell, remote, connectionId }, isCurrent).then((result) => {
      if (!isCurrent()) {
        if (request === sequence.current) {
          pending.current = false;
          setOwnsCompletion(false);
        }
        return;
      }
      pending.current = false;
      if (!result) {
        terminalDebug('completion-miss', { chars: text.length, elapsedMs: Math.round(performance.now() - started) });
        setOwnsCompletion(false);
        return;
      }
      const candidates = suggestionOptions(text, result.candidates);
      if (
        request !== sequence.current ||
        latest.current.text !== text ||
        latest.current.cwd !== context.cwd ||
        latest.current.connectionId !== context.connectionId ||
        latest.current.shell !== context.shell ||
        !latest.current.visible ||
        !latest.current.isFocused ||
        inputRef.current !== input ||
        document.activeElement !== input ||
        input.selectionStart !== cursor ||
        input.selectionEnd !== cursor ||
        !candidates.length
      ) {
        setOwnsCompletion(false);
        return;
      }
      terminalDebug('completion-resolved', {
        provider: result.provider,
        chars: text.length,
        elapsedMs: Math.round(performance.now() - started),
      });
      const index = reverse ? candidates.length - 1 : 0;
      cycle.current = { base: text, cursor, candidates, index, current: text };
      apply(candidates[index]!);
    });
    return true;
  };
  const restorePathCompletion = () => {
    const current = cycle.current;
    if (pending.current) {
      sequence.current++;
      pending.current = false;
      setOwnsCompletion(false);
      return true;
    }
    if (!current || current.current !== text) return false;
    sequence.current++;
    cycle.current = null;
    setOwnsCompletion(false);
    apply({ text: current.base, cursor: current.cursor });
    return true;
  };
  return {
    acceptPathCompletion,
    restorePathCompletion,
    ownsCompletion,
    shell,
    remote,
    connectionId,
    isCyclingPathCompletion: () => pending.current || cycle.current !== null,
  };
}
