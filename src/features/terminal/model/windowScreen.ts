import type { Terminal } from '@xterm/xterm';
import type { TermBlock } from '../services/pipeline/termBlock';
import { resizeTerminal } from './terminalResize';

export interface WindowTerminalBuffer {
  cols: number;
  rows: number;
  contents: string;
  nativeInput: boolean;
}

export interface RunningWindowBlock {
  block: TermBlock & { status: 'executing' };
  buffer: WindowTerminalBuffer;
  commandEcho: string | null;
  echoPrefixConsumed: boolean;
  consumeEchoTerminator: boolean;
  commandFromUi: boolean;
}

export interface WindowTerminalScreen {
  scene: 'classic' | 'blockList' | 'altScreen';
  preAltScene: 'classic' | 'blockList';
  blockMode: boolean;
  promptReady: boolean;
  classicPrompt?: { rowOffset: number; column: number };
  fullscreen: boolean;
  programTitle: string;
  main?: WindowTerminalBuffer;
  running?: RunningWindowBlock;
}

export async function loadWindowBufferSerializer() {
  const { SerializeAddon } = await import('@xterm/addon-serialize');
  return (term: Terminal): WindowTerminalBuffer => {
    const addon = new SerializeAddon();
    addon.activate(term);
    try {
      return {
        cols: term.cols,
        rows: term.rows,
        contents: addon.serialize({ scrollback: 1000 }),
        nativeInput: term.modes.win32InputMode,
      };
    } finally {
      addon.dispose();
    }
  };
}

/** Wait for all writes queued before the transfer boundary to reach the parsed buffers. */
export async function drainWindowBuffers(terminals: readonly (Terminal | undefined)[]): Promise<boolean> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.all(terminals.map((terminal) => terminal && new Promise<void>((resolve) => terminal.write('', resolve)))).then(() => true),
      new Promise<false>((resolve) => {
        timeout = setTimeout(() => resolve(false), 750);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

export function restoreWindowBuffer(term: Terminal, snapshot: WindowTerminalBuffer): Promise<void> {
  resizeTerminal(term, snapshot.cols, snapshot.rows);
  // The framebuffer serializer does not include the negotiated native keyboard mode.
  const keyboardMode = snapshot.nativeInput ? '\x1b[?9001h' : '';
  return new Promise<void>((resolve) => term.write(snapshot.contents + keyboardMode, resolve));
}
