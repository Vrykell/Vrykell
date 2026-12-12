import { preferredShell } from '@config/terminalDefaults';
import { useShellProfiles } from '@config/shellProfiles';
import { getAvailableShells, type ShellType } from '@platform/shells';
import { createResizeQueue, fitTerminal, repaintTerminal } from '../model/terminalResize';
import { configureTerminalInput, getTerminalInputOptions, terminalInputModes } from '@features/terminal/model/terminalInput';
/**
 * Main xterm lifecycle and SessionController wiring. The main terminal receives data only in
 * the classic and alternate-screen scenes; it stays hidden while the block list is visible.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { captureConnectionFrame, type TerminalFrame } from '../model/terminalFrame';
import { projectBlocks } from '../model/blockProjection';
import { COMMAND_BLOCK_CONTENT_PADDING } from '../model/commandBlockLayout';
import { Terminal } from '@xterm/xterm';
import {
  applyTerminalRenderer,
  hasWebglRenderer,
  loadWebglRenderer,
  releaseTerminalRenderer,
} from '@features/terminal/model/xtermRenderer';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import {
  ptySpawn,
  ptyWrite,
  ptyResize,
  ptyClose,
  ptyInputEpoch,
  observedPtyInputEpoch,
  preparePtyWindowMove,
  onPtyOutput,
  onPtyExit,
  onPtyMoved,
  rememberPtyInputEpoch,
  type PtyMovedSession,
  type PtyOutputBatch,
  type PtySpawnOptions,
} from '@platform/pty';
import { registerTerminal, unregisterTerminal, useTerminalStore } from '@features/terminal';
import { getRecentOutputFor } from '@features/terminal/stores/terminal';
import { useBlockStore } from '@features/terminal';
import { useHistoryStore } from '@features/terminal/stores/history';
import { captureHistoryCommand } from '@features/command-history/services/recording';
import { isTerminalDebugEnabled, isTerminalInputTraceEnabled, terminalDebug } from '@features/terminal/services/terminalDebug';
import { terminalStartupTrace } from '@features/terminal/services/terminalStartupTrace';
import { readXtermTheme } from '@features/terminal/model/xtermTheme';
import { useSessionStore, useUiStore, useWorkspaceNavigation } from '@features/workspace';
import { leaves as layoutLeaves } from '@features/workspace/model/windowLayout';
import * as sessionManager from '@features/workspace/services/sessionManager';
import { agentControl } from '@features/agent/services/agentControl';
import { defaultOpenModeForShell } from '@features/agent/stores/agentSettings';
import { t } from '@i18n';
import { SessionController, type Scene } from '@features/terminal/services/pipeline/sessionController';
import { blockTerminalFor, recoverTerminalSurfaces } from '@features/terminal/services/terminalRepaint';
import {
  captureTerminalPaste,
  copyTerminalSelection,
  hasCopyableSelection,
  pasteClipboardIntoTerminal,
} from '@features/terminal/services/terminalClipboard';
import { cancelTerminalInput, writeTerminalInput } from '@features/terminal/services/terminalWriteQueue';
import { setPendingCommandRegistrar } from '@features/terminal/services/pendingCommandRegistry';
import { querySequences } from '@features/terminal/model/terminalQueries';
import { getCellMetrics } from '@utils/termMetrics';
import type { DispatchEvent } from '@core/terminal/events';
import type { SshLogEntry } from '@core/ssh';
import { appendLogEntry, connectionLogLines, isSshClientNotice } from '../model/connectionLog';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getTerminalFontOptions, measureTerminalDomCellWidth } from '@features/terminal/model/terminalFont';
import { applyTerminalCursorPreference, smoothTerminalCursorRepaints } from '@features/terminal/model/terminalCursor';
import { configureTerminalPointer } from '@features/terminal/model/terminalPointer';
import { prepareSshHost } from '@features/ssh/services/hostTrust';
import { startAutomaticForwarding } from '@features/ssh';
import { useToastStore } from '@ui/feedback/Toast';
import { terminalTypographyChanged, useTypographyStore } from '@config/typography';
import { isLayoutResizeDragActive, onLayoutResizeDragEnd } from '@ui/layout/layoutResizeDrag';
import { incomingTerminalHandoff, registerTerminalHandoff } from '../services/windowHandoff';
import { useInputStore } from '../stores/input';
import { drainWindowBuffers, loadWindowBufferSerializer, restoreWindowBuffer } from '../model/windowScreen';
import { useClassicTerminalSuggestions } from './useClassicTerminalSuggestions';

/** Live session references shared across development reloads. */
interface SessionRegistry {
  controllers: Map<string, SessionController>;
  pendingUiCommands: Map<string, { command: string; wireCommand?: string; stagedAt: number }>;
  widthSyncs: Map<string, () => void>;
}

// Preserve live controller references when the renderer reloads a module during development.
const registryScope = globalThis as typeof globalThis & { __vrykellSessionRegistry?: SessionRegistry };
const sessionRegistry = (registryScope.__vrykellSessionRegistry ??= {
  controllers: new Map<string, SessionController>(),
  pendingUiCommands: new Map<string, { command: string; wireCommand?: string; stagedAt: number }>(),
  widthSyncs: new Map<string, () => void>(),
});
const sessionControllers = sessionRegistry.controllers;
const pendingUiCommands = sessionRegistry.pendingUiCommands;
const widthSyncs = sessionRegistry.widthSyncs;
const PENDING_COMMAND_TTL_MS = 30_000;

/** A write whose parse callback is delayed this long reports the backlog it sat behind. */
const TERMINAL_PARSE_LAG_REPORT_MS = 250;

/** Bound the startup buffer so a stale session flooding output cannot grow it forever. */
const PRE_SESSION_MAX_BATCHES = 512;

/** Clear every output block of a tab; falls back to the store when no live session exists. */
export function clearSessionBlocks(tabId: string): void {
  const c = sessionControllers.get(tabId);
  if (c) c.clear();
  else useBlockStore.getState().clearBlocks(tabId);
}

export async function deleteSessionBlock(paneId: string, blockId: string): Promise<void> {
  await sessionManager.removeCommandBlock(paneId, blockId);
  const controller = sessionControllers.get(paneId);
  if (controller) controller.removeCompletedBlock(blockId);
  else {
    const store = useBlockStore.getState();
    const blocks = store.byTab[paneId];
    if (blocks)
      store.setBlocks(
        paneId,
        blocks.filter((block) => block.id !== blockId),
      );
  }
}

export function setPendingTerminalCommand(tabId: string, command: string, wireCommand?: string): boolean {
  const normalized = command.trim();
  if (!normalized) return false;
  const controller = sessionControllers.get(tabId);
  if (!controller) {
    pendingUiCommands.set(tabId, { command: normalized, wireCommand, stagedAt: Date.now() });
    if (isTerminalDebugEnabled()) {
      terminalDebug('command-pending-deferred', { paneId: tabId, chars: normalized.length, wireChars: wireCommand?.length ?? 0 });
    }
    return true;
  }
  const accepted = controller.setPendingCommand(normalized, wireCommand);
  if (accepted) pendingUiCommands.set(tabId, { command: normalized, wireCommand, stagedAt: Date.now() });
  else pendingUiCommands.delete(tabId);
  return accepted;
}

/** Drop a submission whose PTY write failed before the shell could report it. */
export function clearPendingTerminalCommand(tabId: string): void {
  pendingUiCommands.delete(tabId);
  sessionControllers.get(tabId)?.clearPendingCommand();
}

/** Empty submissions retain their visual spacing while the PTY handles the actual input. */
export function appendTerminalBlankLines(paneId: string, count: number): void {
  sessionControllers.get(paneId)?.appendBlankLines(count);
}

/** Live terminal inside a running block (mounted by RunningItem, focused by useTerminalFocus). */
export function getExecutingTerm(tabId: string) {
  return sessionControllers.get(tabId)?.executingTerm ?? null;
}

/** Scene-aware resize driver; block output follows the available command-list width. */

/** Re-check the PTY and block-terminal width for a tab; no-op without a session. */
export function syncTermWidth(tabId: string): void {
  widthSyncs.get(tabId)?.();
}

/** Estimate command content width before the visible output host mounts. */
const BLOCK_CONTENT_INSET_PX = 16 + 2 * COMMAND_BLOCK_CONTENT_PADDING;

/** Output silence that marks a prompt for shells without the ready marker. */
const SHELL_IDLE_READY_MS = 2500;

/** Automatic reconnect after an unexpected drop: bounded attempts with exponential backoff. */
const SSH_RECONNECT_MAX_ATTEMPTS = 5;
const SSH_RECONNECT_BASE_MS = 1000;
const SSH_RECONNECT_MAX_MS = 16000;

export function useTerminalSession(
  paneId: string,
  tabId: string,
  onReady: (sessionId: string) => void,
  onConnectionOutput?: (text: string) => void,
) {
  const ownerTab = useRef(tabId);
  ownerTab.current = tabId;
  const containerRef = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'connecting' | 'ready' | 'closed' | 'error'>('connecting');
  const [sshAuthenticated, setSshAuthenticated] = useState(false);
  const [sshLog, setSshLog] = useState<SshLogEntry[]>([]);
  const [frame, setFrame] = useState<TerminalFrame | null>(null);
  const {
    attach: attachClassicPrompt,
    input: classicInput,
    handleKey: classicKey,
    menu: classicMenu,
    anchor: classicAnchor,
  } = useClassicTerminalSuggestions(paneId);
  const closeSessionRef = useRef<() => Promise<void>>(async () => {});
  const closeSession = useCallback(() => closeSessionRef.current(), []);
  const [retry, setRetry] = useState<{
    phase: 'idle' | 'waiting' | 'connecting' | 'exhausted' | 'stopped';
    attempt: number;
    seconds: number;
  }>({ phase: 'idle', attempt: 0, seconds: 0 });
  const retryDeadline = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const reconnect = useCallback(async () => {
    // A manual retry supersedes a scheduled one and restarts the attempt budget.
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    reconnectAttemptsRef.current = 0;
    await closeSessionRef.current();
    setFrame(null);
    setRetry({ phase: 'idle', attempt: 0, seconds: 0 });
    setAttempt((value) => value + 1);
  }, []);
  const stopReconnect = useCallback(async () => {
    await closeSessionRef.current();
    setRetry((previous) => ({ ...previous, phase: 'stopped', seconds: 0 }));
  }, []);
  useEffect(() => {
    if (retry.phase !== 'waiting') return;
    const timer = setInterval(
      () => setRetry((previous) => ({ ...previous, seconds: Math.max(0, Math.ceil((retryDeadline.current - Date.now()) / 1000)) })),
      250,
    );
    return () => clearInterval(timer);
  }, [retry.phase]);

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const connectionOutputRef = useRef(onConnectionOutput);
  connectionOutputRef.current = onConnectionOutput;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const traceStartup = terminalStartupTrace(paneId, el);
    traceStartup('effect-start', { tabId: ownerTab.current, attempt });
    setStatus('connecting');
    setSshAuthenticated(false);
    useTerminalStore.getState().setStartupState(paneId, 'starting');

    const term = new Terminal({
      ...getTerminalFontOptions(),
      ...getTerminalInputOptions(),
      cursorBlink: useTypographyStore.getState().terminalCursorBlink,
      // A solid inactive cursor stays visible when the command input takes focus;
      // the default hairline outline reads as a vanished cursor on Retina displays.
      cursorInactiveStyle: 'block',
      scrollback: 5000,
      // The scrollbar width also sizes the overview ruler lane and the fit calculation.
      scrollbar: { width: 10, overviewRuler: { showTopBorder: false, showBottomBorder: false } },
      allowTransparency: false,
      theme: readXtermTheme(),
    });
    traceStartup('terminal-created');
    // Keep the typography preference in charge of blinking while still honoring
    // cursor-shape requests from running programs.
    applyTerminalCursorPreference(term, paneId);
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon());
    // WebGL draws glyphs into GPU textures aligned to the cell grid, so half-block characters
    // join without a seam; the DOM renderer lays their CSS line boxes on the font baseline and
    // always leaves a gap. The shared helper steps down to the DOM renderer when the GPU context
    // is lost or WebGL is unavailable.
    traceStartup('renderer-load-start', { renderer: useTypographyStore.getState().terminalRenderer });
    loadWebglRenderer(term, useTypographyStore.getState().terminalRenderer);
    traceStartup('renderer-loaded');
    term.open(el);
    traceStartup('terminal-opened');
    const disposeCursorRepaints = smoothTerminalCursorRepaints(term, paneId);
    const disposePointer = configureTerminalPointer(term, paneId);
    configureTerminalInput(term);
    captureTerminalPaste(term, paneId);
    let frameRaf = 0;
    // The connection frame is captured when output arrives; a pure resize changes the
    // terminal's column count without writing, so it is refreshed on layout changes too to
    // keep the frozen authentication screen at the pane's current width.
    const scheduleFrameCapture = (reason: 'write' | 'resize') => {
      if (spec?.kind !== 'ssh' || frameRaf) return;
      frameRaf = requestAnimationFrame(() => {
        frameRaf = 0;
        setFrame((previous) => {
          const next = captureConnectionFrame(term, previous, stopped || connectionFailed);
          if (isTerminalDebugEnabled()) {
            terminalDebug('ssh-frame-capture', {
              paneId,
              reason,
              cols: term.cols,
              rows: term.rows,
              previousCols: previous?.cols ?? null,
              previousRows: previous?.rows ?? null,
              reused: next === previous,
            });
          }
          return next;
        });
      });
    };
    let previousInputModes = '';
    const frameSub = term.onWriteParsed?.(() => {
      scheduleFrameCapture('write');
      const modes = terminalInputModes(term);
      const signature = JSON.stringify(modes);
      if (signature !== previousInputModes) {
        previousInputModes = signature;
        terminalDebug('terminal-input-modes', { paneId, ...modes });
      }
    });
    fitTerminal(term, fit);
    traceStartup('initial-fit', { cols: term.cols, rows: term.rows, hostWidth: el.clientWidth, hostHeight: el.clientHeight });
    registerTerminal(paneId, term);
    useTerminalStore.getState().setDims(paneId, term.cols, term.rows);

    let sessionId: string | null = null;
    const resizeQueue = createResizeQueue((cols, rows) => (sessionId ? ptyResize(sessionId, cols, rows) : Promise.resolve()), 120);
    let disposed = false;
    let stopped = false;
    let connectionFailed = false;
    const startupAbort = new AbortController();
    // Buffer initial output (the shell prompt) until spawn returns a session id, then replay it
    // instead of dropping it.
    let preSession: PtyOutputBatch[] = [];
    let stagedExit: { id: string; code: number | null } | undefined;
    let outputSequence = 0;
    const pendingUnlisteners: Promise<UnlistenFn>[] = [];
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    const close = async () => {
      setRetry((previous) => (previous.phase === 'idle' ? previous : { ...previous, phase: 'stopped', seconds: 0 }));
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (disposed || stopped) return;
      stopped = true;
      if (isTerminalDebugEnabled()) {
        terminalDebug('session-close-request', { paneId, tabId: ownerTab.current, hasSession: Boolean(sessionId) });
      }
      const id = sessionId;
      try {
        if (id) await ptyClose(id);
      } catch (reason) {
        stopped = false;
        throw reason;
      }
      startupAbort.abort();
      sessionId = null;
      preSession = [];
      useTerminalStore.getState().clearSession(paneId, id ?? undefined);
      if (spec?.kind === 'ssh') setFrame((previous) => captureConnectionFrame(term, previous, true));
      setStatus('closed');
    };
    closeSessionRef.current = close;

    // Pipeline: the Rust scanner already parsed the stream; consume its events here.

    // Read this terminal's open mode from the window layout (paneId is the terminal id).
    const tab = useSessionStore.getState().tabs.find((t) => t.id === ownerTab.current);
    const spec = tab && tab.kind === 'session' ? layoutLeaves(tab.layout).find((t) => t.id === paneId) : undefined;
    const autoReconnect = spec?.kind === 'ssh' && spec.ssh?.autoReconnect === true;
    let automaticForwardingStarted = false;

    /**
     * Open a fresh session after an unexpected drop. A clean exit (the remote shell ended on
     * purpose) is left to the manual reconnect button, and so is a user-initiated close: that
     * path sets `stopped` before the exit event arrives.
     */
    const scheduleAutoReconnect = (code: number | null) => {
      if (!autoReconnect || disposed || (code !== 255 && code !== null)) return;
      if (reconnectAttemptsRef.current >= SSH_RECONNECT_MAX_ATTEMPTS) {
        setRetry({ phase: 'exhausted', attempt: SSH_RECONNECT_MAX_ATTEMPTS, seconds: 0 });
        return;
      }
      const delay = Math.min(SSH_RECONNECT_BASE_MS * 2 ** reconnectAttemptsRef.current, SSH_RECONNECT_MAX_MS);
      reconnectAttemptsRef.current += 1;
      retryDeadline.current = Date.now() + delay;
      setRetry({ phase: 'waiting', attempt: reconnectAttemptsRef.current, seconds: delay / 1000 });
      if (isTerminalDebugEnabled()) {
        terminalDebug('ssh-auto-reconnect', { paneId, attempt: reconnectAttemptsRef.current, delayMs: delay });
      }
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        if (!disposed) {
          setRetry((previous) => ({ ...previous, phase: 'connecting', seconds: 0 }));
          setAttempt((value) => value + 1);
        }
      }, delay);
    };

    // Disabled integration and unsupported local shells use classic rendering. Otherwise the
    // saved opening mode wins, with classic rendering as the remote restoration default.
    const adoption = incomingTerminalHandoff(paneId);
    const adoptedScreen = adoption?.screen;
    let restoringScreen = !!adoptedScreen;
    const integrationDisabled = spec?.kind === 'ssh' && spec.ssh?.shellIntegration === false;
    const openMode = adoption
      ? adoptedScreen?.blockMode === false
        ? 'classic'
        : 'block'
      : integrationDisabled || (spec?.kind === 'local' && spec.shellType === 'cmd')
        ? 'classic'
        : (spec?.openMode ?? (spec?.kind === 'ssh' ? 'classic' : defaultOpenModeForShell(spec?.shellType)));
    if (integrationDisabled && spec?.openMode === 'block')
      terminalDebug('terminal-open-mode-fallback', { paneId, reason: 'integration-disabled' });
    const blockEnabled = openMode === 'block';
    const classicPrompt =
      !blockEnabled && spec?.kind === 'local' && spec.shellType !== 'cmd' && term.parser
        ? attachClassicPrompt(term, (input) => {
            if (!sessionId || stopped || disposed) return false;
            const id = sessionId;
            const epoch = observedPtyInputEpoch(id);
            if (epoch === undefined) return false;
            void writeTerminalInput(id, input, undefined, {
              epoch,
              isCurrent: () => sessionId === id && !disposed && !stopped && observedPtyInputEpoch(id) === epoch,
            }).catch(() => {});
            return true;
          })
        : undefined;
    // Block mode injects shell integration, which reports the command line through OSC 133;E.
    // Waiting for that marker keeps the visible command authoritative and prevents a late prompt
    // from closing an eager block.
    const deferBlockUntilPreexec = blockEnabled;
    // Remote authentication must remain interactive until shell integration announces its prompt.
    const initialScene: Scene = adoptedScreen?.scene ?? (adoption || (blockEnabled && spec?.kind !== 'ssh') ? 'blockList' : 'classic');
    if (isTerminalDebugEnabled()) {
      // A duplicate mount for the same pane means the pane was torn down and
      // rebuilt (SSH would then re-authenticate from scratch); correlate it with
      // the dispose marker to spot an unexpected remount.
      terminalDebug('session-mount', { paneId, tabId: ownerTab.current, attempt, kind: spec?.kind ?? 'none', openMode });
    }

    // The local scene mirror determines whether the PTY uses full or block-list width.
    let currentScene: Scene = initialScene;
    const writeMain = (data: string) => {
      const queuedAt = performance.now();
      term.write(data, () => {
        // The callback runs once the parser has drained up to this write, so its delay is the
        // backlog the output sat behind - what a stalled or throttled main thread turns into
        // seconds of lag.
        const lagMs = performance.now() - queuedAt;
        if (isTerminalDebugEnabled() && lagMs >= TERMINAL_PARSE_LAG_REPORT_MS) {
          terminalDebug('terminal-parse-lag', { paneId, chars: data.length, lagMs: Math.round(lagMs), scene: currentScene });
        }
        if (spec?.kind === 'ssh' && currentScene === 'classic') {
          connectionOutputRef.current?.(getRecentOutputFor(paneId, 100));
        }
      });
    };
    const controller = new SessionController(
      paneId,
      term.cols,
      {
        writeMain,
        onTerminalData: (data) => {
          if (!sessionId || disposed || stopped) return;
          if (isTerminalInputTraceEnabled()) {
            terminalDebug('block-terminal-data', { paneId, sessionId, chars: data.length, scene: currentScene });
          }
          void writeTerminalInput(sessionId, data).catch((error) => {
            if (isTerminalDebugEnabled()) {
              terminalDebug('pty-write-error', {
                paneId,
                sessionId,
                source: 'block-xterm',
                errorType: error instanceof Error ? error.name : typeof error,
              });
            }
          });
        },
        onBlocksChanged: () => {
          const prev = useBlockStore.getState().byTab[paneId] ?? [];
          const next = projectBlocks(controller.blocks, prev, (id) => agentControl.hasBlock(id));
          if (next !== prev) useBlockStore.getState().setBlocks(paneId, next);
        },
        onSceneChanged: (scene) => {
          if (focusTimer) clearTimeout(focusTimer);
          currentScene = scene;
          useTerminalStore.getState().setScene(paneId, scene);
          // Controller transitions reclaim this pane's surface from manual presentation. A real
          // alternate buffer must never sit behind a stale overlay of the running block terminal.
          if (useTerminalStore.getState().manualFullscreen[paneId]) {
            useTerminalStore.getState().setManualFullscreen(paneId, false);
            if (isTerminalDebugEnabled()) {
              terminalDebug('manual-fullscreen-cancelled', { paneId, reason: scene });
            }
          }
          if (
            useSessionStore.getState().activeId !== ownerTab.current ||
            !['terminal', 'unified'].includes(useWorkspaceNavigation.getState().area) ||
            useUiStore.getState().settingsOpen
          )
            return;
          if (scene === 'blockList') {
            term.reset(); // Drop classic-scene residue.
            useTerminalStore.getState().setKeyboardTarget('input');
          } else {
            useTerminalStore.getState().setKeyboardTarget('terminal');
            focusTimer = setTimeout(() => {
              if (
                disposed ||
                currentScene !== scene ||
                useSessionStore.getState().activeId !== ownerTab.current ||
                !['terminal', 'unified'].includes(useWorkspaceNavigation.getState().area) ||
                useUiStore.getState().settingsOpen ||
                document.activeElement?.closest('.ai-workspace-surface')
              )
                return;
              term.focus();
              const textarea = term.element?.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea');
              if (isTerminalDebugEnabled()) {
                terminalDebug('terminal-scene-focus', {
                  paneId,
                  scene,
                  focused: Boolean(textarea && document.activeElement === textarea),
                  mounted: Boolean(term.element),
                });
              }
            }, 50);
          }
          // Recheck the PTY width when switching between full-width and block-list scenes.
          applyWidth();
        },
        onCwd: (path) => {
          useSessionStore.getState().setTerminalCwd(paneId, path);
        },
        onProgramTitle: (title) => {
          useSessionStore.getState().setProgramTitle(paneId, title);
        },
        onBlockStart: (block) => {
          if (spec) captureHistoryCommand(spec, paneId, block);
          sessionManager.record(ownerTab.current, paneId, block, 'start');
          // The first command of the focused terminal names the tab until the user renames it.
          if (block.command && paneId === useTerminalStore.getState().focusedPaneId) {
            useSessionStore.getState().titleFromCommand(ownerTab.current, block.command);
          }
        },
        onBlockComplete: (block) => {
          if (spec) captureHistoryCommand(spec, paneId, block);
          useHistoryStore.getState().record(block.command, block.cwd ?? '', block.exitCode);
          sessionManager.record(ownerTab.current, paneId, block, 'complete');
          // Return a manually fullscreened running block to the block list when it ends.
          const ts = useTerminalStore.getState();
          if (ts.manualFullscreen[paneId]) {
            ts.setScene(paneId, 'blockList');
            ts.setManualFullscreen(paneId, false);
          }
        },
        takePendingUiCommand: () => {
          const pending = pendingUiCommands.get(paneId);
          if (!pending) return null;
          pendingUiCommands.delete(paneId);
          if (Date.now() - pending.stagedAt > PENDING_COMMAND_TTL_MS) {
            if (isTerminalDebugEnabled()) {
              terminalDebug('command-pending-expired', { paneId, chars: pending.command.length });
            }
            return null;
          }
          return { command: pending.command, wireCommand: pending.wireCommand };
        },
        clearPendingUiCommand: () => {
          pendingUiCommands.delete(paneId);
        },
      },
      term.rows,
      initialScene,
      blockEnabled,
      deferBlockUntilPreexec,
    );
    sessionControllers.set(paneId, controller);
    setPendingCommandRegistrar((targetPane, command, payload) => {
      if (!sessionControllers.has(targetPane) || !setPendingTerminalCommand(targetPane, command, payload)) return;
      const pending = pendingUiCommands.get(targetPane);
      return () => {
        if (pending && pendingUiCommands.get(targetPane) === pending) clearPendingTerminalCommand(targetPane);
      };
    });
    if (isTerminalDebugEnabled()) {
      terminalDebug('session-controller-register', {
        paneId,
        tabId: ownerTab.current,
        scene: initialScene,
        blockEnabled,
        deferBlockUntilPreexec,
      });
    }
    // Place the initial scene without an OSC 133 trigger: the block list clears classic residue
    // and focuses the input bar; classic focuses the xterm for direct typing.
    if (initialScene === 'blockList') {
      useTerminalStore.getState().setScene(paneId, 'blockList');
      term.reset();
      useTerminalStore.getState().setKeyboardTarget('input');
    } else {
      useTerminalStore.getState().setScene(paneId, initialScene);
      useTerminalStore.getState().setKeyboardTarget('terminal');
      focusTimer = setTimeout(() => {
        if (!(spec?.kind === 'ssh' && blockEnabled && connectionOutputRef.current)) term.focus();
        const textarea = term.element?.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea');
        if (isTerminalDebugEnabled()) {
          terminalDebug('terminal-scene-focus', {
            paneId,
            scene: initialScene,
            focused: Boolean(textarea && document.activeElement === textarea),
            mounted: Boolean(term.element),
          });
        }
      }, 50);
    }

    // Restore seeded the persisted blocks into the store per pane before the tab was added.
    // Seed them into the controller so the first onBlocksChanged cannot overwrite them with [].
    const restoredBlocks = useBlockStore.getState().byTab[paneId] ?? [];
    if (restoredBlocks.length > 0) {
      controller.seed(restoredBlocks);
    }

    let startupTimer: ReturnType<typeof setTimeout> | undefined;
    let idleFallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let promptReady = false;
    let startupComplete = false;
    let firstOutput = true;
    let readinessWait: 'prompt-marker' | 'plain-shell' | 'idle-fallback' = 'idle-fallback';
    let readinessDueAt = 0;
    let captureQueue: PtyOutputBatch[] | undefined;
    const readHandoff = () => {
      if (!sessionId || disposed || stopped || !startupComplete || (spec?.kind === 'ssh' && !promptReady && blockEnabled)) return null;
      const terminal = useTerminalStore.getState();
      const blocks = useBlockStore.getState().byTab[paneId] ?? [];
      if (terminal.pendingCommands[paneId]?.length || blocks.some((block) => block.snapshotPending)) return null;
      if (currentScene === 'blockList' && !controller.atMovablePrompt && !controller.executingTerm) return null;
      return {
        paneId,
        sessionId,
        blocks: blocks.filter((block) => block.status === 'done' || block.status === 'interrupted'),
        cwd: useSessionStore.getState().terminalCwds[paneId] ?? spec?.cwd,
        shell: terminal.shellTypes[paneId],
        draft: useInputStore.getState().byPane[paneId],
      };
    };
    const flushCapture = () => {
      const buffered = captureQueue;
      captureQueue = undefined;
      for (const batch of buffered ?? []) consumeOutput(batch.events, batch.sequence);
    };
    const unregisterHandoff = registerTerminalHandoff(paneId, {
      read: readHandoff,
      capture: async () => {
        const original = readHandoff();
        if (!original || captureQueue) return null;
        const id = original.sessionId;
        if (controller.atMovablePrompt && !controller.executingTerm) return { ...original, inputEpoch: await ptyInputEpoch(id) };
        const [checkpoint, serialize] = await Promise.all([preparePtyWindowMove(id), loadWindowBufferSerializer()]);
        const deadline = performance.now() + 750;
        while (outputSequence < checkpoint && sessionId === id && !disposed && !stopped && performance.now() < deadline)
          await new Promise<void>((resolve) => setTimeout(resolve, 10));
        if (outputSequence < checkpoint || captureQueue || readHandoff()?.sessionId !== id) return null;
        const inputEpoch = await ptyInputEpoch(id);
        const settled = readHandoff();
        if (captureQueue || settled?.sessionId !== id) return null;
        if (controller.atMovablePrompt) return { ...settled, inputEpoch };
        const pending: PtyOutputBatch[] = [];
        captureQueue = pending;
        const applied = outputSequence;
        try {
          const live = controller.executingTerm?.term;
          const main = currentScene === 'blockList' ? undefined : term;
          const drained = await drainWindowBuffers([main, live]);
          const snapshot = readHandoff();
          if (!drained || captureQueue !== pending || snapshot?.sessionId !== id) return null;
          const active = (useBlockStore.getState().byTab[paneId] ?? []).find((block) => block.status === 'executing');
          const running = active && controller.runningWindowBlock(active);
          if (!!live !== !!running) return null;
          return {
            ...snapshot,
            inputEpoch,
            outputSequence: applied,
            screen: {
              ...controller.windowState,
              classicPrompt: classicPrompt?.snapshot(),
              promptReady,
              fullscreen: !!useTerminalStore.getState().manualFullscreen[paneId],
              main: main && serialize(main),
              running: live && running ? { ...running, buffer: serialize(live) } : undefined,
            },
          };
        } finally {
          if (captureQueue === pending) flushCapture();
        }
      },
      release: (id) => {
        if (sessionId !== id) return;
        cancelTerminalInput(id);
        stopped = true;
        sessionId = null;
      },
    });
    const markInputReady = (integrated: boolean) => {
      if (disposed || stopped || !sessionId) return;
      if (startupComplete) return;
      clearTimeout(startupTimer);
      clearTimeout(idleFallbackTimer);
      startupComplete = true;
      traceStartup('input-ready', {
        sessionId,
        integrated,
        reason: readinessWait,
        timerLagMs: Math.round(Math.max(0, performance.now() - readinessDueAt)),
      });
      setRetry((previous) => ({ ...previous, phase: 'idle', seconds: 0 }));
      // Only a shell integration marker proves that SSH authentication completed. Output
      // silence can also be an authentication prompt and must not renew the retry budget.
      if (spec?.kind !== 'ssh') reconnectAttemptsRef.current = 0;
      useTerminalStore.getState().setStartupState(paneId, 'ready');
      terminalDebug('shell-input-ready', { paneId, sessionId, integrated });
    };
    const handleOutput = (events: DispatchEvent[]) => {
      if (firstOutput && events.length > 0) {
        firstOutput = false;
        traceStartup('first-output', { sessionId, eventCount: events.length });
      }
      if (
        sessionId &&
        events.some(
          (event) =>
            event.kind === 'altExit' ||
            event.kind === 'altEnter' ||
            (event.kind === 'osc' && ['133;A', '133;C', '133;D'].includes(event.code)),
        )
      ) {
        cancelTerminalInput(sessionId);
      }
      controller.handleEvents(events);
      if (spec?.kind === 'ssh') {
        // Shell output must never enter the connection log, including non-integrated sessions.
        const output = events
          .filter((event): event is Extract<DispatchEvent, { kind: 'data' }> => event.kind === 'data')
          .map((event) => event.text)
          .join('');
        const time = Date.now();
        const lines = output ? connectionLogLines(output).filter(isSshClientNotice) : [];
        if (lines.length) setSshLog((entries) => lines.reduce((log, line) => appendLogEntry(log, { time, text: line }), entries));
      }
      // A real prompt marker also renews the budget after an earlier idle-readiness fallback.
      if (events.some((event) => event.kind === 'osc' && event.code === '133;B')) {
        if (!promptReady) traceStartup('prompt-marker', { sessionId, afterInputReady: startupComplete });
        promptReady = true;
        if (spec?.kind === 'ssh') setSshAuthenticated(true);
        if (spec?.kind === 'ssh' && spec.ssh?.connectionId && !automaticForwardingStarted) {
          automaticForwardingStarted = true;
          void startAutomaticForwarding(spec.ssh.connectionId).catch((reason) => {
            useToastStore.getState().addToast(`${t('Port forwarding failed')}: ${String(reason)}`, 'error');
          });
        }
        if (spec?.kind === 'ssh') reconnectAttemptsRef.current = 0;
        if (spec?.kind === 'ssh') setSshLog((entries) => appendLogEntry(entries, { time: Date.now(), text: t('Shell ready') }));
      }
      if (startupComplete) return;
      // Non-integrated command shells have no OSC readiness marker.
      const plainShellOutput =
        spec?.kind === 'local' && spec.shellType === 'cmd' && events.some((event) => event.kind === 'data' && event.text.length > 0);
      if (promptReady || plainShellOutput) {
        clearTimeout(startupTimer);
        clearTimeout(idleFallbackTimer);
        const reason = promptReady ? 'prompt-marker' : 'plain-shell';
        if (!readinessDueAt || readinessWait !== reason) traceStartup('readiness-wait', { reason, delayMs: 150 });
        readinessWait = reason;
        readinessDueAt = performance.now() + 150;
        // Let the line editor finish its initial repaint before injecting a command.
        startupTimer = setTimeout(() => markInputReady(promptReady), 150);
        return;
      }
      // Shells whose hooks predate the ready marker (or that never send one) would
      // otherwise block the queued command forever. Output that stops for this long
      // means the shell is sitting at its prompt, so type there and record why.
      clearTimeout(idleFallbackTimer);
      if (!readinessDueAt) traceStartup('readiness-wait', { reason: 'idle-fallback', delayMs: SHELL_IDLE_READY_MS });
      readinessWait = 'idle-fallback';
      readinessDueAt = performance.now() + SHELL_IDLE_READY_MS;
      idleFallbackTimer = setTimeout(() => markInputReady(false), SHELL_IDLE_READY_MS);
    };

    // Register output before spawning to retain startup markers.
    const consumeOutput = (events: DispatchEvent[], sequence?: number) => {
      if (sequence !== undefined) {
        if (sequence <= outputSequence) return;
        outputSequence = sequence;
      }
      controller.ioLog.received(events);
      handleOutput(events);
    };
    let moved: PtyMovedSession | undefined;
    const transferred = adoption
      ? new Promise<void>((resolve) => {
          pendingUnlisteners.push(
            onPtyMoved((sessions) => {
              const match = sessions.find((session) => session.id === adoption.sessionId);
              if (match) {
                moved = match;
                resolve();
              }
            }),
          );
          startupAbort.signal.addEventListener('abort', () => resolve(), { once: true });
        })
      : null;

    pendingUnlisteners.push(
      onPtyOutput((id, events, sequence) => {
        if (disposed || stopped) return;
        // Sessions from a previous page can still exist in the backend: drop their
        // output before building any string so a stale TUI cannot cost this pane work.
        if (sessionId !== null && id !== sessionId) return;
        // The request for win32-input-mode arrives in the session output; the
        // matching key encoding happens at the input side.
        const output = events
          .filter((event): event is Extract<DispatchEvent, { kind: 'data' }> => event.kind === 'data')
          .map((event) => event.text)
          .join('');
        if (output) {
          // Questions the program expects the terminal to answer; a line here shows what
          // a session is waiting on without recording the output itself.
          const queries = querySequences(output);
          if (queries.length > 0) terminalDebug('terminal-queries', { id, queries });
        }
        if (sessionId === null) {
          // No session id yet: buffer the batch and replay it once spawn completes.
          if (preSession.length < PRE_SESSION_MAX_BATCHES) preSession.push({ id, events, sequence });
          return;
        }
        if (captureQueue) {
          if (captureQueue.length < PRE_SESSION_MAX_BATCHES) {
            captureQueue.push({ id, events, sequence });
            return;
          }
          flushCapture();
        }
        consumeOutput(events, sequence);
      }),
    );

    const handleExit = (id: string, code: number | null) => {
      if (disposed || stopped) return;
      if (isTerminalDebugEnabled()) terminalDebug('pty-exit', { id, sessionId, code });
      if (id === adoption?.sessionId && sessionId === null) stagedExit = { id, code };
      else if (id === sessionId) {
        // The PTY is gone: input still queued would only fail chunk by chunk, and a
        // block that was executing can never complete its shell integration now.
        cancelTerminalInput(id);
        controller.interruptActive();
        sessionId = null;
        stopped = true;
        useTerminalStore.getState().clearSession(paneId, id);
        setStatus('closed');
        writeMain(`\r\n\x1b[31m${t('terminal.processExited')}\x1b[0m\r\n`);
        if (spec?.kind === 'ssh')
          setSshLog((entries) =>
            appendLogEntry(entries, {
              time: Date.now(),
              text: code == null ? t('Connection ended') : t('Connection ended (exit code {{code}})', { code }),
            }),
          );
        if (code !== 255 && code !== null) setRetry((previous) => ({ ...previous, phase: 'idle', seconds: 0 }));
        scheduleAutoReconnect(code);
      }
    };
    pendingUnlisteners.push(onPtyExit(handleExit));

    // PTY startup.

    // The type and cwd were resolved into the spec before the controller was created.
    let tabCwd = spec?.cwd;
    const spawnOpts: PtySpawnOptions | undefined =
      spec?.kind === 'ssh'
        ? {
            ssh: {
              host: spec.ssh?.host ?? '',
              user: spec.ssh?.user,
              port: spec.ssh?.port,
              identityFile: spec.ssh?.identityFile,
              jumpHost: spec.ssh?.jumpHost,
              jumpConnectionId: spec.ssh?.jumpConnectionId,
              serverAliveInterval: spec.ssh?.serverAliveInterval,
              shellIntegration: spec.ssh?.shellIntegration,
              localForwards: spec.ssh?.localForwards,
              remoteForwards: spec.ssh?.remoteForwards,
              dynamicForwards: spec.ssh?.dynamicForwards,
              proxyId: spec.ssh?.proxyId,
              environment: spec.ssh?.environment,
              authenticationMode: spec.ssh?.authenticationMode,
            },
            openMode,
          }
        : spec?.kind === 'local'
          ? { shell: spec.shellType, openMode }
          : undefined;
    // A split pane may mount before its container is laid out, in which case fit measures 0x0
    // or a transient single-digit grid. Start with fallback dimensions and re-fit to the real
    // size from the ResizeObserver so the PTY never starts at an unusable size.
    const spawnCols = term.cols > 10 ? term.cols : 80;
    const spawnRows = term.rows > 4 ? term.rows : 24;
    if (isTerminalDebugEnabled()) {
      terminalDebug('pty-spawn-request', { paneId, tabId: ownerTab.current, cols: spawnCols, rows: spawnRows, spawnOpts });
    }
    const startSession = async () => {
      if (adoption) {
        await Promise.all(pendingUnlisteners);
        if (adoptedScreen) {
          await Promise.all([
            controller.restoreWindowState(adoptedScreen, adoption.cwd),
            adoptedScreen.main && restoreWindowBuffer(term, adoptedScreen.main),
          ]);
          if (adoptedScreen.classicPrompt) classicPrompt?.restore(adoptedScreen.classicPrompt);
          if (adoptedScreen.fullscreen) useTerminalStore.getState().setManualFullscreen(paneId, true);
        }
        if (disposed || stopped) throw new Error('Terminal window adoption was interrupted');
        adoption.ready();
        await transferred;
        if (disposed || stopped) throw new Error('Terminal window adoption was interrupted');
        outputSequence = adoption.outputSequence ?? 0;
        if (moved?.output.length) {
          // The source already answered any queries in this suffix. Keep the destination
          // unbound while parsing it so its emulator cannot send those replies again.
          for (const batch of moved.output) consumeOutput(batch.events, batch.sequence);
          await drainWindowBuffers([term, controller.executingTerm?.term]);
        }
        return adoption.sessionId;
      }
      if (spec?.kind === 'local' && spawnOpts) {
        traceStartup('shell-detection-start');
        const shells = await getAvailableShells();
        traceStartup('shell-detection-complete', { shellCount: shells.length, cancelled: disposed || stopped });
        spawnOpts.shell = preferredShell((spec.shellType as ShellType) ?? 'system', shells);
        const profile = spawnOpts.shell ? useShellProfiles.getState().profiles[spawnOpts.shell as ShellType] : undefined;
        if (spec.useProfileDirectory !== false) tabCwd ??= profile?.cwd || undefined;
      }
      if (
        spawnOpts?.ssh &&
        !spawnOpts.ssh.jumpConnectionId &&
        (!spawnOpts.ssh.jumpHost || spawnOpts.ssh.jumpHost.toLowerCase() === 'none')
      ) {
        try {
          const info = await prepareSshHost(spawnOpts.ssh.host, spawnOpts.ssh.port, startupAbort.signal, spawnOpts.ssh);
          spawnOpts.ssh.hostKeyType = info.keyType;
        } catch (error) {
          const message = String((error as Error)?.message ?? error);
          const name = (error as Error)?.name;
          // Stop when the user cancelled or a recorded host key changed (possible interception).
          if (
            name === 'SshHostTrustCancelledError' ||
            name === 'SshHostKeyMismatchError' ||
            message.includes('已取消') ||
            message.includes('cancelled') ||
            message.includes('主机密钥不匹配')
          )
            throw error;
          // Preflight only inspects the fingerprint early. Its failure (for example an old server
          // that cannot negotiate an algorithm with the preflight library) must not prevent a
          // usable SSH session: let SSH validate and ask about unknown fingerprints in-terminal.
          if (isTerminalDebugEnabled()) terminalDebug('ssh-preflight-unavailable', { paneId });
          spawnOpts.ssh.hostKeyPolicy = 'ask';
        }
      }
      if (disposed || stopped) throw new Error('Connection cancelled');
      traceStartup('pty-invoke', { cols: spawnCols, rows: spawnRows, currentCols: term.cols, currentRows: term.rows });
      return ptySpawn(spawnCols, spawnRows, tabCwd, spawnOpts);
    };
    startSession()
      .then((id) => {
        traceStartup('pty-returned', { sessionId: id, cancelled: disposed || stopped });
        if (disposed || stopped) {
          ptyClose(id).catch(() => {});
          return;
        }
        sessionId = id;
        const shell = adoption?.shell ?? (spec?.kind === 'local' ? spawnOpts?.shell : undefined);
        if (shell) {
          useTerminalStore.setState((state) => ({ shellTypes: { ...state.shellTypes, [paneId]: shell } }));
        }
        if (adoption) {
          rememberPtyInputEpoch(id, moved?.inputEpoch ?? adoption.inputEpoch);
          if (!adoptedScreen) controller.resumeAtPrompt(adoption.cwd);
          promptReady = adoptedScreen?.promptReady ?? true;
          automaticForwardingStarted = promptReady;
          if (spec?.kind === 'ssh' && promptReady) setSshAuthenticated(true);
          markInputReady(promptReady);
        }
        if (isTerminalDebugEnabled()) terminalDebug('pty-spawn-ready', { paneId, id });
        // Replay initial output buffered before spawn returned (the shell prompt).
        for (const ev of preSession) {
          if (ev.id === sessionId) {
            consumeOutput(ev.events, ev.sequence);
          }
        }
        preSession = [];
        restoringScreen = false;
        if (stagedExit) {
          handleExit(stagedExit.id, stagedExit.code);
          return;
        }
        onReadyRef.current(id);
        setStatus('ready');
        if (
          currentScene === 'classic' &&
          useSessionStore.getState().activeId === ownerTab.current &&
          ['terminal', 'unified'].includes(useWorkspaceNavigation.getState().area) &&
          !useUiStore.getState().settingsOpen &&
          !document.activeElement?.closest('.ai-workspace-surface') &&
          !(spec?.kind === 'ssh' && blockEnabled && connectionOutputRef.current)
        ) {
          term.focus();
        }
        // Re-fit to the real layout once the PTY is ready.
        if (adoptedScreen) applyWidth();
        else {
          requestAnimationFrame(() => {
            if (disposed || el.offsetWidth === 0 || el.offsetHeight === 0) return;
            fitTerminal(term, fit);
            useTerminalStore.getState().setDims(paneId, term.cols, term.rows);
            resizeQueue.request(term.cols, term.rows);
            controller.resize(term.cols, term.rows);
          });
        }
      })
      .catch((e) => {
        traceStartup('startup-rejected', { cancelled: disposed || stopped, errorType: e instanceof Error ? e.name : typeof e });
        if (!disposed && !stopped) {
          setRetry((previous) => ({ ...previous, phase: 'stopped', seconds: 0 }));
          connectionFailed = true;
          useTerminalStore.getState().setStartupState(paneId, 'failed');
          setStatus('error');
          if (isTerminalDebugEnabled()) {
            terminalDebug('pty-spawn-error', { paneId, errorType: e instanceof Error ? e.name : typeof e });
          }
          console.error('[useTerminalSession] PTY spawn failed:', e);
          writeMain(
            `\r\n\x1b[31m[${
              spec?.kind === 'ssh'
                ? t('SSH connection failed: {{error}}', { error: String(e) })
                : t('Could not start the shell: {{error}}', { error: String(e) })
            }]\x1b[0m\r\n`,
          );
        }
      });

    // User input while the xterm owns focus: classic, alternate screen and running blocks.

    // In the block list, End stays with the input bar (its global listener handles it) and must
    // not reach the PTY, where xterm would send \x1b[F.
    term.attachCustomKeyEventHandler((e) => {
      if (classicPrompt && classicKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
      // Copy and paste stay in the terminal: Ctrl+C copies when there is a selection (otherwise
      // it remains the PTY interrupt) and Ctrl+V pastes; Ctrl+Shift+C/V do the same.
      if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        const copy = key === 'c' && (e.metaKey || e.shiftKey || hasCopyableSelection(term));
        const paste = key === 'v';
        if (copy || paste) {
          e.preventDefault();
          if (copy) void copyTerminalSelection(term);
          else void pasteClipboardIntoTerminal(paneId);
          return false;
        }
      }
      if (e.type === 'keydown' && e.key === 'End') {
        const scene = useTerminalStore.getState().scenes[paneId] ?? 'classic';
        if (scene === 'blockList') return false;
      }
      return true;
    });

    // ── Alternate-buffer wheel fallback: wheel → arrow keys ──
    // The alternate buffer has no scrollback, so the built-in wheel handling is a no-op
    // there (in a TUI the wheel appears to do nothing). While the foreground program has
    // not enabled mouse reporting, translate wheel movement into line-by-line ↑/↓ keys
    // for the PTY; with mouse reporting enabled the events pass through to xterm's
    // default handling.
    let wheelResidual = 0;
    term.attachCustomWheelEventHandler((e) => {
      if (term.buffer.active.type !== 'alternate' || term.modes.mouseTrackingMode !== 'none') {
        wheelResidual = 0;
        return true;
      }
      if (!sessionId) return false;
      // Use the renderer's measured row height when converting wheel movement to keys.
      const linePx = Math.max(1, getCellMetrics(term).height);
      if (Math.sign(e.deltaY) !== Math.sign(wheelResidual)) wheelResidual = 0;
      wheelResidual += e.deltaY;
      const lines = Math.trunc(wheelResidual / linePx);
      if (lines === 0) return false;
      wheelResidual -= lines * linePx;
      const seq = (lines < 0 ? '\x1b[A' : '\x1b[B').repeat(Math.min(Math.abs(lines), term.rows));
      ptyWrite(sessionId, seq).catch(() => {});
      return false;
    });

    let pendingInputAt: number | null = null;
    const inputRenderSub = term.onRender?.(() => {
      if (pendingInputAt === null) return;
      const durationMs = Math.round((performance.now() - pendingInputAt) * 10) / 10;
      controller.ioLog.inputPaint(durationMs);
      if (isTerminalInputTraceEnabled()) {
        terminalDebug('terminal-input-render-complete', { paneId, scene: currentScene, durationMs });
      }
      pendingInputAt = null;
    });
    const dataSub = term.onData((data) => {
      if (sessionId && !stopped) {
        if (classicPrompt) classicInput(data);
        const inputScene = currentScene;
        // The latest key owns the paint latency: an earlier key still waiting must not
        // hide how long the key the user just pressed takes to reach the screen.
        pendingInputAt = performance.now();
        controller.ioLog.input(data.length);
        if (isTerminalInputTraceEnabled()) {
          terminalDebug('terminal-input', {
            paneId,
            sessionId,
            scene: inputScene,
            buffer: term.buffer.active.type,
            chars: data.length,
            ...terminalInputModes(term),
          });
        }
        const started = performance.now();
        writeTerminalInput(sessionId, data)
          .then(() => {
            if (!disposed) controller.ioLog.inputWrite(performance.now() - started);
            if (isTerminalInputTraceEnabled()) {
              terminalDebug('terminal-input-write-complete', { paneId, sessionId, chars: data.length });
            }
          })
          .catch((error) => {
            if (isTerminalDebugEnabled()) {
              terminalDebug('pty-write-error', {
                paneId,
                sessionId,
                source: 'main-xterm',
                errorType: error instanceof Error ? error.name : typeof error,
              });
            }
          });
      }
    });

    // ── Resize ──
    // Classic and alternate-screen scenes use the main xterm width. In block-list
    // mode, match the PTY to the visible output width so wrapped lines stay intact.

    /** Measured cell width (renderer service dimensions, same source as RunningTerm's cell height). */
    const cellWidth = (): number => getCellMetrics(term).width;

    /**
     * Return the manual fullscreen host size, or null when it is inactive.
     */
    const fullscreenHostSize = (): { w: number; h: number } | null => {
      if (!useTerminalStore.getState().manualFullscreen[paneId]) return null;
      const fsHost = document.querySelector<HTMLElement>(`[data-testid="tui-fullscreen"][data-pane-id="${paneId}"]`);
      if (!fsHost) return null;
      const style = getComputedStyle(fsHost);
      return {
        w: fsHost.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0),
        h: fsHost.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0),
      };
    };

    let cachedDomCellWidth = 0;
    const domCellWidth = (): number => {
      if (cachedDomCellWidth > 0) return cachedDomCellWidth;
      const measured = measureTerminalDomCellWidth();
      cachedDomCellWidth = measured > 0 ? measured : cellWidth();
      return cachedDomCellWidth;
    };

    /** PTY column count leaves room for browser fallback glyphs in completed snapshots. */
    const effectiveCols = (): number => {
      const scene = useTerminalStore.getState().scenes[paneId] ?? currentScene;
      const manualFullscreen = useTerminalStore.getState().manualFullscreen[paneId];
      const fs = fullscreenHostSize();
      if (fs) {
        const output = controller.executingTerm?.term ?? term;
        if (fs.w > 0) return Math.max(2, Math.floor(fs.w / getCellMetrics(output).width));
        return output.cols;
      }
      if (scene !== 'blockList' && !manualFullscreen) return term.cols;
      // Measure a mounted output host to account for its padding and scrollbars.
      // Before it mounts, estimate the content width from the main terminal container.
      const pane = document.querySelector<HTMLElement>(`[data-testid="pane-${paneId}"]`);
      const host = pane?.querySelector<HTMLElement>('[data-testid="running-term"]');
      const list = pane?.querySelector<HTMLElement>(`[data-testid="terminal-scroll-${paneId}"]`);
      const screenPx = host
        ? host.clientWidth
        : (list?.clientWidth || el.offsetWidth) -
          (list
            ? parseFloat(getComputedStyle(list).getPropertyValue('--command-content-inset')) || BLOCK_CONTENT_INSET_PX
            : BLOCK_CONTENT_INSET_PX);
      // A hidden or not-yet-laid-out host has no measurable width; retry after mount.
      if (screenPx <= 0) return term.cols;
      // The visible block owns its grid. The hidden main terminal can retain a smaller
      // column count or different font metrics after layout and font changes.
      const outputTerm = controller.executingTerm?.term;
      const advance = host && outputTerm?.element ? getCellMetrics(outputTerm).width : domCellWidth();
      return Math.max(2, Math.floor(screenPx / advance));
    };

    /** PTY row count for the current scene; manual fullscreen uses the host height. */
    const effectiveRows = (): number => {
      const fs = fullscreenHostSize();
      if (fs) {
        const output = controller.executingTerm?.term ?? term;
        if (fs.h > 0) return Math.max(1, Math.floor(fs.h / getCellMetrics(output).height));
        return output.rows;
      }
      return term.rows;
    };

    let widthRaf = 0;
    let deferredPtySize: { cols: number; rows: number } | null = null;
    // Idle prompts defer layout-drag notifications to avoid repeated prompt redraws.
    // Running programs receive coalesced sizes during the drag so they can reflow immediately.
    const requestPtySize = (cols: number, rows: number) => {
      if (!sessionId) return;
      if (isLayoutResizeDragActive() && !controller.executingTerm) {
        deferredPtySize = { cols, rows };
        return;
      }
      deferredPtySize = null;
      resizeQueue.request(cols, rows);
    };
    const applyWidth = () => {
      if (restoringScreen || widthRaf) return;
      widthRaf = requestAnimationFrame(() => {
        widthRaf = 0;
        // A hidden background tab has zero width; never squeeze the PTY to two columns.
        if (el.offsetWidth === 0) return;
        const previousCols = term.cols;
        const previousRows = term.rows;
        fitTerminal(term, fit);
        const sizeChanged = previousCols !== term.cols || previousRows !== term.rows;
        // A resize re-lays the buffer; re-capture so the frozen connection frame follows it.
        if (sizeChanged) scheduleFrameCapture('resize');
        if (isTerminalDebugEnabled() && sizeChanged) {
          const screen = term.element?.querySelector('.xterm-screen')?.getBoundingClientRect();
          const host = el.getBoundingClientRect();
          terminalDebug('terminal-resize-frame', {
            paneId,
            scene: currentScene,
            previousCols,
            previousRows,
            cols: term.cols,
            rows: term.rows,
            hostWidth: host.width,
            hostHeight: host.height,
            screenOffsetX: screen ? screen.left - host.left : null,
            screenWidth: screen?.width,
            cellWidth: getCellMetrics(term).width,
            devicePixelRatio: window.devicePixelRatio,
          });
        }
        const scene = useTerminalStore.getState().scenes[paneId] ?? currentScene;
        const manualRequested = !!useTerminalStore.getState().manualFullscreen[paneId];
        const manual = manualRequested && fullscreenHostSize() !== null;
        if (!manual) useTerminalStore.getState().setDims(paneId, term.cols, term.rows);
        if (scene === 'altScreen' && !manualRequested) {
          // A real alternate buffer uses the main terminal's measured grid.
          requestPtySize(term.cols, term.rows);
          controller.resize(term.cols, term.rows);
          return;
        }
        const cols = effectiveCols();
        const rows = effectiveRows();
        if (cols <= 0 || rows <= 0) return;
        if (manual) useTerminalStore.getState().setDims(paneId, cols, rows);
        if (
          useTerminalStore.getState().manualFullscreen[paneId] &&
          controller.executingTerm &&
          (controller.executingTerm.term.cols !== cols || controller.executingTerm.term.rows !== rows)
        ) {
          terminalDebug('manual-fullscreen-resize', { paneId, cols, rows });
        }
        requestPtySize(cols, rows);
        controller.resize(cols, rows);
        if (isTerminalDebugEnabled()) {
          const output = controller.executingTerm;
          if (output)
            terminalDebug('running-terminal-width', {
              paneId,
              cols,
              rows,
              mainCols: term.cols,
              mainHostWidth: el.clientWidth,
              mainHostHeight: el.clientHeight,
              blockCols: output.term.cols,
              cellWidth: getCellMetrics(output.term).width,
              screenWidth: output.el.querySelector('.xterm-screen')?.getBoundingClientRect().width,
            });
        }
      });
    };
    widthSyncs.set(paneId, applyWidth);
    const unsubscribeLayoutDrag = onLayoutResizeDragEnd(() => {
      if (disposed || !deferredPtySize) return;
      const size = deferredPtySize;
      deferredPtySize = null;
      resizeQueue.request(size.cols, size.rows);
    });
    const unsubscribeTypography = useTypographyStore.subscribe((state, previous) => {
      if (state.terminalCursorBlink !== previous.terminalCursorBlink) term.options.cursorBlink = state.terminalCursorBlink;
      if (!terminalTypographyChanged(state, previous)) return;
      Object.assign(term.options, getTerminalFontOptions());
      cachedDomCellWidth = 0;
      if (el.offsetWidth > 0 && el.offsetHeight > 0) {
        fitTerminal(term, fit);
        useTerminalStore.getState().setDims(paneId, term.cols, term.rows);
        scheduleFrameCapture('resize');
        applyWidth();
      }
    });
    // The preferred face can finish loading after this terminal was created, so its first
    // measurement may hold a fallback advance that xterm keeps until an option changes (it does
    // not re-measure on resize). Re-apply the font options once the fonts settle and refit, so
    // the cell grid and the PTY columns follow the font that actually renders.
    if (typeof document !== 'undefined' && document.fonts) {
      void document.fonts.ready.then(() => {
        if (disposed) return;
        const wanted = getTerminalFontOptions();
        const changed =
          term.options.fontSize !== wanted.fontSize ||
          term.options.fontFamily !== wanted.fontFamily ||
          term.options.fontWeight !== wanted.fontWeight ||
          term.options.letterSpacing !== wanted.letterSpacing;
        if (!changed) return;
        Object.assign(term.options, wanted);
        cachedDomCellWidth = 0;
        if (isTerminalDebugEnabled()) {
          terminalDebug('terminal-font-refresh', { paneId, fontSize: wanted.fontSize, letterSpacing: wanted.letterSpacing });
        }
        if (el.offsetWidth > 0 && el.offsetHeight > 0) {
          fitTerminal(term, fit);
          useTerminalStore.getState().setDims(paneId, term.cols, term.rows);
          applyWidth();
        }
      });
    }

    // A pane hidden with display:none (inactive tab or panel) can come back blank: a static
    // alternate-screen application prints nothing to trigger a repaint, and a WebGL context lost
    // while hidden steps down to the DOM renderer without drawing any rows. Restore the surface
    // on the way back and repaint from the buffer, leaving the shared glyph atlas alone.
    const restoreSurface = () => {
      if (disposed || el.offsetWidth === 0 || el.offsetHeight === 0) return;
      applyTerminalRenderer(term, useTypographyStore.getState().terminalRenderer);
      repaintTerminal(term);
      if (isTerminalDebugEnabled()) {
        terminalDebug('terminal-visibility-repaint', { paneId, scene: currentScene, cols: term.cols, rows: term.rows });
      }
    };
    let restoreRaf = 0;
    const unsubscribeActiveTab = useSessionStore.subscribe((state, previous) => {
      if (state.activeId !== ownerTab.current || state.activeId === previous.activeId) return;
      // The store changes before React reveals the pane. Repaint after layout even
      // when a rapid tab switch never produces a zero-size ResizeObserver entry.
      cancelAnimationFrame(restoreRaf);
      restoreRaf = requestAnimationFrame(() => {
        restoreSurface();
        applyWidth();
      });
    });
    let paneWasHidden = false;
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth === 0 || el.offsetHeight === 0) {
        paneWasHidden = true;
        return;
      }
      if (paneWasHidden) {
        paneWasHidden = false;
        restoreSurface();
      }
      applyWidth();
    });
    ro.observe(el);
    // Coming back from a backgrounded window is a shared-atlas reset: the renderer reset and the
    // repaint cover every live terminal, because a single terminal must never clear the glyph
    // atlas that the others hold texture coordinates into.
    const onVisibilityChange = () => {
      if (!document.hidden) recoverTerminalSurfaces();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    // The platform does not always deliver a visibility change when the window leaves and comes
    // back, so the return is also observed through focus. The record carries how long the app was
    // away and which renderer each surface came back with, which makes a silent step down to the
    // DOM renderer visible.
    let blurredAt: number | null = null;
    const onWindowBlur = () => {
      blurredAt = performance.now();
    };
    const onWindowFocus = () => {
      if (disposed) return;
      const awayMs = blurredAt === null ? null : Math.round(performance.now() - blurredAt);
      blurredAt = null;
      const block = blockTerminalFor(paneId);
      terminalDebug('terminal-window-return', {
        paneId,
        awayMs,
        scene: currentScene,
        cols: term.cols,
        rows: term.rows,
        visibility: document.visibilityState,
        focused: document.hasFocus(),
        webgl: hasWebglRenderer(term),
        blockWebgl: block ? hasWebglRenderer(block) : null,
      });
    };
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);

    // Cleanup.

    traceStartup('effect-ready');
    return () => {
      traceStartup('effect-dispose', { startupComplete, hasSession: Boolean(sessionId) });
      unregisterHandoff();
      disposeCursorRepaints();
      disposePointer();
      unsubscribeTypography();
      unsubscribeActiveTab();
      cancelAnimationFrame(restoreRaf);
      disposed = true;
      if (closeSessionRef.current === close) closeSessionRef.current = async () => {};
      startupAbort.abort();
      if (isTerminalDebugEnabled()) {
        terminalDebug('session-controller-dispose', {
          paneId,
          tabId: ownerTab.current,
          attempt,
          kind: spec?.kind ?? 'none',
          hasSession: Boolean(sessionId),
        });
      }
      if (focusTimer) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      clearTimeout(startupTimer);
      clearTimeout(idleFallbackTimer);
      frameSub?.dispose();
      classicPrompt?.dispose();
      cancelAnimationFrame(frameRaf);
      dataSub.dispose();
      inputRenderSub?.dispose();
      resizeQueue.dispose();
      unsubscribeLayoutDrag();
      cancelAnimationFrame(widthRaf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      if (widthSyncs.get(paneId) === applyWidth) widthSyncs.delete(paneId);
      if (sessionControllers.get(paneId) === controller) sessionControllers.delete(paneId);
      pendingUiCommands.delete(paneId);
      controller.dispose();
      pendingUnlisteners.forEach((p) => p.then((u) => u()).catch(() => {}));
      if (sessionId) {
        // Queued input can no longer reach a session that is closing: drop it before the PTY goes.
        cancelTerminalInput(sessionId);
        useTerminalStore.getState().clearSession(paneId, sessionId);
        ptyClose(sessionId).catch(() => {});
      }
      useSessionStore.getState().setProgramTitle(paneId, '');
      unregisterTerminal(paneId, term);
      // Disposing the terminal disposes its addons, which drop the canvas but keep the GPU
      // context; hand it back so long sessions do not accumulate contexts.
      releaseTerminalRenderer(term);
      term.dispose();
      traceStartup('effect-disposed');
    };
  }, [paneId, attempt, attachClassicPrompt, classicInput, classicKey]);

  return {
    ref: containerRef,
    closeSession,
    reconnect,
    stopReconnect,
    retry,
    status,
    frame,
    sshAuthenticated,
    sshLog,
    classicMenu,
    classicAnchor,
  };
}
