import { localCompleteCandidates } from '@features/agent/services/complete';
import { fileOpsFor } from '@features/files';
import { completeFilePath, isPathShapedToken, pathCompletionToken, type PathCompletion } from '@features/files/services/pathCompletion';
import { completeShell } from '@platform/api/completion';
import { resolveCompletion, type CompletionProvider } from './completionArbiter';

export interface TerminalSuggestionRequest {
  text: string;
  cursor: number;
  cwd?: string;
  shell?: string;
  remote?: boolean;
  connectionId?: string;
}

export function queryTerminalSuggestions(
  { text, cursor, cwd, shell, remote, connectionId }: TerminalSuggestionRequest,
  isCurrent: () => boolean,
) {
  const providers: CompletionProvider<PathCompletion>[] = [];
  if (!text.trim() || /[\x00-\x1f\x7f-\x9f]/.test(text) || (remote && !connectionId)) return Promise.resolve(null);
  const suffixes = cursor === text.length ? localCompleteCandidates(text).filter((suffix) => !/[\x00-\x1f\x7f-\x9f]/.test(suffix)) : [];
  const token = pathCompletionToken(text, cursor, shell);
  if (suffixes.length) {
    providers.push({
      id: 'builtin',
      complete: async () => suffixes.map((suffix) => ({ text: text + suffix, cursor: text.length + suffix.length })),
    });
  } else if (token) {
    const ops = fileOpsFor(connectionId ? { kind: 'ssh', connectionId } : { kind: 'local' });
    if (!remote && (shell === 'powershell' || shell === 'pwsh') && !isPathShapedToken(token)) {
      providers.push({ id: 'shell', complete: () => completeShell(text, cursor, cwd, shell) });
    }
    providers.push({ id: 'path', complete: () => completeFilePath(text, cursor, token, cwd, ops) });
  } else if (!remote) {
    providers.push({ id: 'shell', complete: () => completeShell(text, cursor, cwd, shell) });
  }
  return resolveCompletion(providers, isCurrent);
}

export function suggestionOptions(text: string, candidates: readonly PathCompletion[]) {
  const seen = new Set<string>([text]);
  return candidates
    .filter((candidate) => {
      if (
        typeof candidate.text !== 'string' ||
        /[\x00-\x1f\x7f-\x9f]/.test(candidate.text) ||
        !Number.isInteger(candidate.cursor) ||
        candidate.cursor < 0 ||
        candidate.cursor > candidate.text.length ||
        seen.has(candidate.text)
      )
        return false;
      seen.add(candidate.text);
      return true;
    })
    .slice(0, 80);
}
