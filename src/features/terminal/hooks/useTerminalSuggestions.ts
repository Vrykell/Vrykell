import { useEffect, useId, useRef, useState } from 'react';
import type { PathCompletion } from '@features/files/services/pathCompletion';
import { queryTerminalSuggestions, suggestionOptions, type TerminalSuggestionRequest } from '../services/terminalSuggestions';

export function useTerminalSuggestions(
  request: TerminalSuggestionRequest | null,
  insert: (option: PathCompletion) => boolean,
  {
    extra = [],
    canInsert = () => true,
    historyGhost = false,
  }: {
    extra?: readonly PathCompletion[];
    canInsert?: (option: PathCompletion) => boolean;
    historyGhost?: boolean;
  } = {},
) {
  const id = useId();
  const [results, setResults] = useState<{
    request: TerminalSuggestionRequest;
    result: Awaited<ReturnType<typeof queryTerminalSuggestions>>;
  }>();
  const [selection, setSelection] = useState<{ request: TerminalSuggestionRequest; index: number }>();
  const [dismissed, setDismissed] = useState<TerminalSuggestionRequest>();
  const latest = useRef(request);
  latest.current = request;
  useEffect(() => {
    if (!request || request === dismissed) return;
    let live = true;
    const isCurrent = () => live && latest.current === request;
    const timer = setTimeout(() => {
      void queryTerminalSuggestions(request, isCurrent).then((result) => {
        if (isCurrent()) setResults({ request, result });
      });
    }, 140);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [request, dismissed]);

  const result = request && results?.request === request ? results.result : null;
  const options =
    request && dismissed !== request ? suggestionOptions(request.text, [...(result?.candidates ?? []), ...extra]).filter(canInsert) : [];
  const index = selection?.request === request ? Math.min(selection.index, Math.max(0, options.length - 1)) : 0;
  const active = options[index];
  const dismiss = () => {
    if (request) setDismissed(request);
  };
  const accept = (selected: number) => {
    const option = options[selected];
    if (!option || !insert(option)) return false;
    dismiss();
    return true;
  };
  const handleKey = (key: string) => {
    if (!request || !active) return false;
    if (key === 'Tab') return accept(index);
    if (key === 'Escape') dismiss();
    else if (key === 'ArrowDown' || key === 'ArrowUp') {
      setSelection({ request, index: (index + (key === 'ArrowDown' ? 1 : -1) + options.length) % options.length });
    } else return false;
    return true;
  };
  const source = (option: PathCompletion) => (result?.candidates.includes(option) ? result.provider : historyGhost ? 'builtin' : undefined);
  return { id, options, index, active, accept, handleKey, source, prefix: request?.text.slice(0, request.cursor) ?? '' };
}

export type TerminalSuggestionMenuState = ReturnType<typeof useTerminalSuggestions>;
