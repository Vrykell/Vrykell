import type { IMarker, Terminal } from '@xterm/xterm';
import type { PathCompletion } from '@features/files/services/pathCompletion';
import { getCellMetrics } from '@utils/termMetrics';

export function classicCompletionInput(text: string, candidate: PathCompletion): string | undefined {
  if (candidate.cursor !== candidate.text.length || /[\x00-\x1f\x7f-\x9f]/.test(candidate.text)) return;
  let common = 0;
  while (common < text.length && text[common] === candidate.text[common]) common++;
  const removed = text.slice(common);
  // Backspace units vary by shell line editor for multi-code-unit characters.
  if (/[^\x20-\x7e]/.test(removed)) return;
  return '\x7f'.repeat(removed.length) + candidate.text.slice(common);
}

export interface ClassicPromptLine {
  text: string;
  line: number;
  column: number;
}

/** Read the editable prefix from the shell's prompt-end marker and the parsed cursor. */
export function readClassicPromptLine(term: Terminal, marker: IMarker, column: number): ClassicPromptLine | undefined {
  const buffer = term.buffer.active;
  const line = buffer.baseY + buffer.cursorY;
  if (buffer.type !== 'normal' || marker.isDisposed || marker.line < 0 || line < marker.line || line - marker.line > 4) return;
  let text = '';
  for (let row = marker.line; row <= line; row++) {
    const cells = buffer.getLine(row);
    const start = row === marker.line ? column : 0;
    const end = row === line ? buffer.cursorX : term.cols;
    if (!cells || (row !== marker.line && !cells.isWrapped) || end < start) return;
    text += cells.translateToString(false, start, end);
  }
  return { text, line, column: buffer.cursorX };
}

export function trackClassicPrompt(term: Terminal, change: (prompt: ClassicPromptLine | null) => void, write: (input: string) => boolean) {
  let origin: { marker: IMarker; column: number } | undefined;
  let armed = false;
  let latest: ClassicPromptLine | null = null;
  const hide = () => {
    armed = false;
    if (!latest) return;
    latest = null;
    change(null);
  };
  const reset = () => {
    hide();
    origin?.marker.dispose();
    origin = undefined;
  };
  const ownsFocus = () => term.textarea === document.activeElement;
  const read = () => origin && readClassicPromptLine(term, origin.marker, origin.column);
  const osc = term.parser.registerOscHandler(133, (payload) => {
    const marker = payload.split(';', 1)[0];
    if (marker === 'B') {
      reset();
      const line = term.registerMarker(0);
      if (line && term.buffer.active.type === 'normal') origin = { marker: line, column: term.buffer.active.cursorX };
      else line?.dispose();
    } else if (marker === 'A' || marker === 'C' || marker === 'D' || marker === 'E') reset();
    else return false;
    return true;
  });
  const parsed = term.onWriteParsed(() => {
    if (!armed || !ownsFocus()) return;
    const current = read();
    if (!current?.text.trim()) {
      if (latest) change(null);
      latest = null;
      return;
    }
    if (latest?.text === current.text && latest.line === current.line && latest.column === current.column) return;
    latest = current;
    change(current);
  });
  const buffer = term.buffer.onBufferChange(reset);
  const scroll = term.onScroll(hide);
  term.textarea?.addEventListener('blur', hide);
  return {
    dismiss: hide,
    snapshot() {
      const cursor = read();
      if (!origin || !cursor) return;
      return { rowOffset: origin.marker.line - cursor.line, column: origin.column };
    },
    restore({ rowOffset, column }: { rowOffset: number; column: number }) {
      reset();
      if (term.buffer.active.type !== 'normal' || column > term.cols) return;
      const marker = term.registerMarker(rowOffset);
      if (!marker) return;
      origin = { marker, column };
      if (!read()) reset();
    },
    input(data: string) {
      if (!origin) return;
      // Focus reports and native key releases do not edit the prompt.
      if (data === '\x1b[I' || data === '\x1b[O') return;
      const key = data.endsWith('_') && term.modes.win32InputMode && /^\x1b\[(\d+);\d+;(\d+);([01]);\d+;\d+_$/.exec(data);
      if (key) {
        const vk = Number(key[1]);
        if (key[3] === '0' || vk === 16 || vk === 17 || vk === 18 || vk === 91 || vk === 92) return;
        const code = Number(key[2]);
        if (vk === 8 || (code >= 32 && code !== 127)) {
          hide();
          armed = !!origin && ownsFocus();
        } else if (vk === 13 || code === 3) reset();
        else hide();
        return;
      }
      hide();
      if (/^\x1b(?:\[|O)[A-DHF]$/.test(data)) return;
      if (data !== '\x7f' && /[\x00-\x1f\x7f-\x9f]/.test(data)) reset();
      else armed = !!origin && ownsFocus();
    },
    accept(prompt: ClassicPromptLine, candidate: PathCompletion) {
      const current = read();
      if (
        !ownsFocus() ||
        latest !== prompt ||
        current?.text !== prompt.text ||
        current.line !== prompt.line ||
        current.column !== prompt.column
      )
        return false;
      const edit = classicCompletionInput(prompt.text, candidate);
      if (!edit || !write(edit)) return false;
      hide();
      return true;
    },
    anchor() {
      const element = term.element?.querySelector('.xterm-screen');
      if (!latest || !element) return;
      const screen = element.getBoundingClientRect();
      const { width, height } = getCellMetrics(term);
      const row = latest.line - term.buffer.active.viewportY;
      if (row < 0 || row >= term.rows) return;
      const top = screen.top + row * height;
      return { left: screen.left + latest.column * width, top, bottom: top + height, layout: element };
    },
    dispose() {
      reset();
      osc.dispose();
      parsed.dispose();
      buffer.dispose();
      scroll.dispose();
      term.textarea?.removeEventListener('blur', hide);
    },
  };
}
