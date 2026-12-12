import { invoke } from '@platform/diagnostics';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { DispatchEvent } from '@core/terminal/events';
import type { SshOptions } from '@core/ssh';

/** SSH connection target (passed through to the backend pty_spawn ssh argument). */
export interface SshSpawnTarget extends SshOptions {
  host: string;
  user?: string;
  port?: number;
  hostKeyType?: string;
}

export interface PtySpawnOptions {
  /** Local shell type (zsh / bash / powershell / pwsh / cmd); defaults to $SHELL detection. */
  shell?: string;
  /** SSH connection target; mutually exclusive with shell, SSH wins. */
  ssh?: SshSpawnTarget | null;
  /** Terminal presentation mode; block hides the native prompt in integrated shells. */
  openMode?: 'classic' | 'block';
}

const observedInputEpochs = new Map<string, number>();

export function ptySpawn(cols: number, rows: number, cwd?: string, opts?: PtySpawnOptions): Promise<string> {
  return invoke('pty_spawn', {
    cols,
    rows,
    cwd: cwd ?? null,
    shell: opts?.shell ?? null,
    ssh: opts?.ssh ?? null,
    openMode: opts?.openMode ?? null,
  });
}

export function ptyWrite(id: string, data: string, expectedEpoch?: number): Promise<void> {
  return invoke('pty_write', { id, data, ...(expectedEpoch === undefined ? {} : { expectedEpoch }) });
}

export function observedPtyInputEpoch(id: string): number | undefined {
  return observedInputEpochs.get(id);
}

/** Bind pasted input to the native foreground boundary before awaiting clipboard or confirmation. */
export async function ptyInputEpoch(id: string): Promise<number> {
  const observed = observedPtyInputEpoch(id);
  if (observed === undefined) throw new Error('terminal input target changed');
  const current = await invoke<number>('pty_input_epoch', { id });
  if (current !== observed) throw new Error('terminal input target changed');
  return observed;
}

export function ptyResize(id: string, cols: number, rows: number): Promise<void> {
  return invoke('pty_resize', { id, cols, rows });
}

export function ptyClose(id: string): Promise<void> {
  return invoke('pty_close', { id });
}

export function preparePtyWindowMove(id: string): Promise<number> {
  return invoke('pty_prepare_window_move', { id });
}

export function movePtySessions(
  target: string,
  moves: { id: string; inputEpoch: number; tabId: string; outputSequence?: number }[],
): Promise<void> {
  return invoke('pty_move_to_window', { target, moves });
}

export function rememberPtyInputEpoch(id: string, epoch: number): void {
  observedInputEpochs.set(id, Math.max(epoch, observedInputEpochs.get(id) ?? 0));
}

/** Terminate the current workspace window's PTY sessions on reload. */
export function ptyCloseAll(): Promise<number> {
  return invoke('pty_close_all');
}

function ownerTarget() {
  try {
    return { target: getCurrentWindow().label };
  } catch {
    return undefined;
  }
}

export interface PtyOutputBatch {
  id: string;
  events: DispatchEvent[];
  inputEpoch?: number;
  sequence?: number;
}

export interface PtyMovedSession {
  id: string;
  inputEpoch: number;
  output: PtyOutputBatch[];
}

export function onPtyOutput(cb: (id: string, events: DispatchEvent[], sequence?: number) => void): Promise<UnlistenFn> {
  return listen<PtyOutputBatch>(
    'pty-output',
    (e) => {
      if (typeof e.payload.inputEpoch === 'number') rememberPtyInputEpoch(e.payload.id, e.payload.inputEpoch);
      cb(e.payload.id, e.payload.events, e.payload.sequence);
    },
    ownerTarget(),
  );
}

/** `code` is the child exit code, or null when the reader ended without one. */
export function onPtyExit(cb: (id: string, code: number | null) => void): Promise<UnlistenFn> {
  return listen<{ id: string; code: number | null }>('pty-exit', (e) => cb(e.payload.id, e.payload.code ?? null), ownerTarget());
}

export function onPtyMoved(cb: (sessions: PtyMovedSession[]) => void): Promise<UnlistenFn> {
  return listen<PtyMovedSession[]>('pty-moved', (event) => cb(event.payload), ownerTarget());
}
