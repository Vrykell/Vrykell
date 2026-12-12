import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';

const {
  writeMock,
  onDataHandlers,
  invokeMock,
  ptyOutputHandlers,
  ptyExitHandlers,
  outputResolvers,
  exitResolvers,
  terminalInitOptions,
  terminalInstances,
  terminalGrid,
  fitProposal,
} = vi.hoisted(() => ({
  writeMock: vi.fn(),
  onDataHandlers: [] as Array<(d: string) => void>,
  invokeMock: vi.fn(),
  ptyOutputHandlers: [] as Array<(id: string, events: unknown[]) => void>,
  ptyExitHandlers: [] as Array<(id: string, code?: number | null) => void>,
  outputResolvers: [] as Array<(u: () => void) => void>,
  exitResolvers: [] as Array<(u: () => void) => void>,
  terminalInitOptions: [] as import('@xterm/xterm').ITerminalOptions[],
  terminalInstances: [] as Array<{ options: Record<string, unknown> }>,
  terminalGrid: { cols: 80, rows: 24 },
  fitProposal: { cols: 80, rows: 24 },
}));

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    constructor(options: import('@xterm/xterm').ITerminalOptions) {
      terminalInitOptions.push(options);
      terminalInstances.push(this);
    }
    cols = terminalGrid.cols;
    rows = terminalGrid.rows;
    options: Record<string, unknown> = { fontSize: 13 };
    buffer = {
      active: { viewportY: 0, baseY: 0, cursorY: 0, getLine: () => undefined, getNullCell: () => ({}) },
      onBufferChange: () => ({ dispose() {} }),
    };
    element = document.createElement('div');
    parser = { registerOscHandler: () => ({ dispose() {} }), registerCsiHandler: () => ({ dispose() {} }) };
    loadAddon() {}
    open() {}
    write = writeMock;
    dispose() {}
    reset() {}
    focus() {}
    attachCustomKeyEventHandler() {}
    attachCustomWheelEventHandler() {}
    getSelection() {
      return '';
    }
    onData(h: (d: string) => void) {
      onDataHandlers.push(h);
      return { dispose() {} };
    }
    onSelectionChange() {
      return { dispose() {} };
    }
    onWriteParsed() {
      return { dispose() {} };
    }
    onScroll() {
      return { dispose() {} };
    }
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    proposeDimensions() {
      return fitProposal;
    }
  },
}));
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }));
vi.mock('@features/ssh/services/hostTrust', () => ({
  prepareSshHost: vi.fn().mockResolvedValue({ known: true, fingerprint: 'SHA256:test', keyType: 'ed25519' }),
}));
vi.mock('@features/ssh/services/forwarding', () => ({ startAutomaticForwarding: vi.fn().mockResolvedValue(undefined) }));

invokeMock.mockResolvedValue('sess-x');
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock('@platform/pty', () => ({
  ptySpawn: vi.fn((_cols: number, _rows: number) => Promise.resolve('sess-x')),
  ptyWrite: vi.fn(() => Promise.resolve()),
  ptyResize: vi.fn(() => Promise.resolve()),
  ptyClose: vi.fn(() => Promise.resolve()),
  onPtyOutput: vi.fn((cb: (id: string, events: unknown[]) => void) => {
    ptyOutputHandlers.push(cb);
    return new Promise<() => void>((resolve) => {
      outputResolvers.push(resolve);
    });
  }),
  onPtyExit: vi.fn((cb: (id: string, code?: number | null) => void) => {
    ptyExitHandlers.push(cb);
    return new Promise<() => void>((resolve) => {
      exitResolvers.push(resolve);
    });
  }),
}));

// jsdom has no ResizeObserver
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

import { useTerminalSession } from '@features/terminal/hooks/useTerminalSession';
import { useTerminalStore } from '@features/terminal/stores/terminal';
import { useBlockStore } from '@features/terminal/stores/blocks';
import { useWorkspaceStore } from '@features/workspace/stores/workspace';
import { leaf } from '@features/workspace/model/windowLayout';
import { useTypographyStore } from '@config/typography';
import { onPtyOutput as mockedOnPtyOutput, ptySpawn as mockedPtySpawn, ptyWrite, ptyClose } from '@platform/pty';
import { prepareSshHost } from '@features/ssh/services/hostTrust';
import { startAutomaticForwarding } from '@features/ssh/services/forwarding';
import { diagnosticSnapshot } from '@platform/diagnostics';

/** Set up a local terminal tab with the given open mode (classic / block). */
function setTab(openMode: 'classic' | 'block') {
  useWorkspaceStore.setState({
    tabs: [{ id: 't1', title: 't', kind: 'session', layout: leaf({ id: 't1', kind: 'local', openMode }) }],
    activeId: 't1',
  });
}

/** Configure an SSH tab with optional automatic reconnect. */
function setSshTab(autoReconnect: boolean) {
  useWorkspaceStore.setState({
    tabs: [
      {
        id: 't1',
        title: 'ssh',
        kind: 'session',
        layout: leaf({ id: 't1', kind: 'ssh', openMode: 'classic', ssh: { name: 'server', host: 'server', autoReconnect } }),
      },
    ],
    activeId: 't1',
  });
}

function TestHarness({ tabId, paneId = tabId, onReady }: { tabId: string; paneId?: string; onReady: (sessionId: string) => void }) {
  const { ref, closeSession, reconnect, sshAuthenticated, sshLog } = useTerminalSession(paneId, tabId, onReady);
  return (
    <>
      <div ref={ref} data-testid="term-host" />
      <output data-testid="ssh-auth-state">{sshAuthenticated ? 'authenticated' : 'unconfirmed'}</output>
      <output data-testid="ssh-log">{sshLog.map((entry) => entry.text).join(' | ')}</output>
      <button onClick={() => void closeSession()}>关闭连接</button>
      <button onClick={() => void reconnect()}>重连</button>
    </>
  );
}

describe('useTerminalSession', () => {
  it('keeps the process attached when a stable pane moves to a different container', async () => {
    setTab('block');
    const ready = vi.fn();
    const view = render(<TestHarness tabId="t1" paneId="t1" onReady={ready} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalledOnce());
    act(() =>
      useWorkspaceStore.setState({
        tabs: [{ id: 'moved', title: 'Moved', kind: 'session', layout: leaf({ id: 't1', kind: 'local', openMode: 'block' }) }],
        activeId: 'moved',
      }),
    );
    view.rerender(<TestHarness tabId="moved" paneId="t1" onReady={ready} />);
    expect(mockedPtySpawn).toHaveBeenCalledOnce();
    expect(ptyClose).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    terminalGrid.cols = 80;
    terminalGrid.rows = 24;
    fitProposal.cols = 80;
    fitProposal.rows = 24;
    terminalInitOptions.length = 0;
    terminalInstances.length = 0;
    vi.mocked(mockedPtySpawn).mockClear();
    vi.mocked(ptyClose).mockClear();
    vi.mocked(ptyWrite).mockClear();
    vi.mocked(prepareSshHost).mockClear();
    vi.mocked(startAutomaticForwarding).mockClear();
    writeMock.mockClear();
    invokeMock.mockClear();
    onDataHandlers.length = 0;
    ptyOutputHandlers.length = 0;
    ptyExitHandlers.length = 0;
    outputResolvers.length = 0;
    exitResolvers.length = 0;
    useTerminalStore.setState({
      sessions: {},
      shellTypes: {},
      startupStates: {},
      pendingCommands: {},
      dims: {},
      scenes: {},
      manualFullscreen: {},
      keyboardTarget: 'input',
    });
    useBlockStore.setState({ byTab: {} });
    setTab('block');
  });

  it('configures a 10px native scrollbar so fitting uses the same width', () => {
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    expect(terminalInitOptions[0]?.scrollbar).toEqual({ width: 10, overviewRuler: { showTopBorder: false, showBottomBorder: false } });
  });

  it('starts the PTY with a usable grid when the pane mounts at a transient tiny size', async () => {
    terminalGrid.cols = 2;
    terminalGrid.rows = 1;
    fitProposal.cols = 0;
    fitProposal.rows = 0;
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalledOnce());
    expect(mockedPtySpawn).toHaveBeenCalledWith(80, 24, undefined, expect.anything());
  });

  it('records the resolved system shell for a live process and clears it on disposal', async () => {
    invokeMock.mockImplementation((command) =>
      Promise.resolve(command === 'list_shells' ? [{ id: 'pwsh', label: 'Shell', default: true }] : 'sess-x'),
    );
    try {
      const view = render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
      await waitFor(() => expect(useTerminalStore.getState().shellTypes.t1).toBe('pwsh'));
      expect(vi.mocked(mockedPtySpawn)).toHaveBeenCalledWith(
        expect.any(Number),
        expect.any(Number),
        undefined,
        expect.objectContaining({ shell: 'pwsh' }),
      );
      view.unmount();
      expect(useTerminalStore.getState().shellTypes.t1).toBeUndefined();
      expect(useTerminalStore.getState().sessions.t1).toBeUndefined();
    } finally {
      invokeMock.mockResolvedValue('sess-x');
    }
  });

  it('records the window return with the renderer state of each surface', async () => {
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    const before = diagnosticSnapshot().length;
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });
    const returns = diagnosticSnapshot()
      .slice(before)
      .filter((record) => record.event === 'terminal-window-return');
    expect(returns).toHaveLength(1);
    // The record answers what the terminal came back as: a missing WebGL addon here means the
    // pane silently stepped down to the DOM renderer while the window was away.
    expect(returns[0]!.detail).toMatchObject({ paneId: 't1', awayMs: expect.any(Number), webgl: expect.any(Boolean) });
  });

  it('re-applies the settled font options so a late-loaded face re-measures the terminal grid', async () => {
    let resolveReady!: () => void;
    Object.defineProperty(document, 'fonts', {
      value: {
        ready: new Promise<void>((resolve) => {
          resolveReady = resolve;
        }),
      },
      configurable: true,
    });
    try {
      render(<TestHarness tabId="t1" onReady={() => {}} />);
      const term = terminalInstances[terminalInstances.length - 1]!;
      // The terminal was created with pre-load options, as a fallback face measured at creation.
      expect(term.options.fontSize).toBe(13);
      await act(async () => {
        resolveReady();
        await Promise.resolve();
      });
      expect(term.options.fontSize).toBe(useTypographyStore.getState().terminalFontSize);
      expect(term.options.letterSpacing).toBeTypeOf('number');
    } finally {
      Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('keeps the shared block cursor for SSH sessions', () => {
    setSshTab(false);
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    expect(terminalInitOptions[terminalInitOptions.length - 1]?.cursorStyle).toBeUndefined();
    expect(terminalInstances[terminalInstances.length - 1]?.options.cursorStyle).toBeUndefined();
    expect(terminalInitOptions[terminalInitOptions.length - 1]?.cursorBlink).toBe(false);
    const term = terminalInstances[terminalInstances.length - 1]!;
    act(() => useTypographyStore.getState().update({ terminalCursorBlink: true }));
    expect(term.options.cursorBlink).toBe(true);
    act(() => useTypographyStore.getState().update({ terminalCursorBlink: false }));
    expect(term.options.cursorBlink).toBe(false);
  });

  it('confirms SSH authentication only after a remote prompt marker and resets on reconnect', async () => {
    setSshTab(false);
    const view = render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    expect(view.getByTestId('ssh-auth-state')).toHaveTextContent('unconfirmed');
    vi.useFakeTimers();
    try {
      await act(async () => {
        ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'Password:' }]);
        await vi.advanceTimersByTimeAsync(2600);
      });
      expect(useTerminalStore.getState().startupStates.t1).toBe('ready');
      expect(view.getByTestId('ssh-auth-state')).toHaveTextContent('unconfirmed');
      await act(async () => {
        ptyOutputHandlers[0]!('sess-x', [{ kind: 'osc', code: '133;B', payload: '', raw: '\x1b]133;B\x07' }]);
      });
      expect(view.getByTestId('ssh-auth-state')).toHaveTextContent('authenticated');
      await act(async () => {
        fireEvent.click(view.getByText('重连'));
      });
      expect(view.getByTestId('ssh-auth-state')).toHaveTextContent('unconfirmed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts saved automatic forwarding only once after authentication for each connection', async () => {
    useWorkspaceStore.setState({
      tabs: [
        {
          id: 't1',
          title: 'ssh',
          kind: 'session',
          layout: leaf({ id: 't1', kind: 'ssh', openMode: 'classic', ssh: { name: 'server', host: 'server', connectionId: 'saved' } }),
        },
      ],
      activeId: 't1',
    });
    const view = render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    expect(startAutomaticForwarding).not.toHaveBeenCalled();
    const ready = [{ kind: 'osc', code: '133;B', payload: '', raw: '\x1b]133;B\x07' }];
    await act(async () => {
      ptyOutputHandlers[0]!('sess-x', ready);
      ptyOutputHandlers[0]!('sess-x', ready);
    });
    expect(startAutomaticForwarding).toHaveBeenCalledExactlyOnceWith('saved');
    view.rerender(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    expect(startAutomaticForwarding).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(view.getByText('重连'));
    });
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalledTimes(2));
    await act(async () => {
      ptyOutputHandlers[1]!('sess-x', ready);
    });
    expect(startAutomaticForwarding).toHaveBeenCalledTimes(2);
  });

  it('logs real client output, shell readiness and the exit code', async () => {
    setSshTab(false);
    const view = render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    const log = () => view.getByTestId('ssh-log').textContent ?? '';
    await act(async () => {
      ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'private-shell-output-before-any-marker\r\n' }]);
    });
    expect(log()).not.toContain('private-shell-output-before-any-marker');
    await act(async () => {
      ptyOutputHandlers[0]!('sess-x', [
        { kind: 'data', text: '\x1b[31mWarning: Permanently added server to the list of known hosts.\x1b[0m\r\n' },
      ]);
    });
    expect(log()).toContain('Warning: Permanently added server');
    await act(async () => {
      ptyOutputHandlers[0]!('sess-x', [{ kind: 'osc', code: '133;B', payload: '', raw: '\x1b]133;B\x07' }]);
    });
    expect(log()).toContain('远端 Shell 就绪');
    await act(async () => {
      ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'deploy@server$ ls\r\n' }]);
    });
    expect(log()).not.toContain('deploy@server$ ls');
    await act(async () => {
      ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'Connection to server closed.\r\n' }]);
    });
    expect(log()).toContain('Connection to server closed.');
    await act(async () => {
      ptyExitHandlers[0]!('sess-x', 0);
    });
    expect(log()).toContain('连接结束（退出码 0）');
  });

  it('keeps startup pending until the shell emits its prompt-end marker', async () => {
    const before = diagnosticSnapshot().slice(-1)[0]?.sequence ?? 0;
    render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));

    ptyOutputHandlers[0]!('sess-x', [
      { kind: 'osc', code: '133;A', payload: '', raw: '\x1b]133;A\x07' },
      { kind: 'data', text: '~/project $ ' },
    ]);
    expect(useTerminalStore.getState().startupStates.t1).toBe('starting');

    ptyOutputHandlers[0]!('sess-x', [{ kind: 'osc', code: '133;B', payload: '', raw: '\x1b]133;B\x07' }]);
    await waitFor(() => expect(useTerminalStore.getState().startupStates.t1).toBe('ready'));
    const records = diagnosticSnapshot().filter((record) => record.sequence > before && record.event === 'terminal-startup-stage');
    expect(records.map((record) => (record.detail as { stage: string }).stage)).toEqual(
      expect.arrayContaining([
        'effect-start',
        'renderer-load-start',
        'renderer-loaded',
        'terminal-opened',
        'initial-fit',
        'shell-detection-start',
        'shell-detection-complete',
        'pty-invoke',
        'pty-returned',
        'first-output',
        'prompt-marker',
        'input-ready',
      ]),
    );
    expect(records.slice(-1)[0]?.detail).toMatchObject({ reason: 'prompt-marker', integrated: true, timerLagMs: expect.any(Number) });
    expect(JSON.stringify(records)).not.toContain('~/project $');
  });

  it('marks input ready after quiet output even without a ready marker', async () => {
    const before = diagnosticSnapshot().slice(-1)[0]?.sequence ?? 0;
    vi.useFakeTimers();
    try {
      render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
      await vi.advanceTimersByTimeAsync(1);
      expect(useTerminalStore.getState().sessions.t1).toBe('sess-x');

      ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'PS C:\\Users\\e2e> ' }]);
      expect(useTerminalStore.getState().startupStates.t1).toBe('starting');

      await vi.advanceTimersByTimeAsync(2400);
      expect(useTerminalStore.getState().startupStates.t1).toBe('starting');
      await vi.advanceTimersByTimeAsync(200);
      expect(useTerminalStore.getState().startupStates.t1).toBe('ready');
      const ready = diagnosticSnapshot().find(
        (record) =>
          record.sequence > before &&
          record.event === 'terminal-startup-stage' &&
          (record.detail as { stage: string }).stage === 'input-ready',
      );
      expect(ready?.detail).toMatchObject({ reason: 'idle-fallback', integrated: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('restores legacy CMD block sessions into an interactive classic scene', async () => {
    useWorkspaceStore.setState({
      tabs: [{ id: 't1', title: 'CMD', kind: 'session', layout: leaf({ id: 't1', kind: 'local', shellType: 'cmd', openMode: 'block' }) }],
    });
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalled());
    expect(vi.mocked(mockedPtySpawn).mock.calls[0]?.[3]).toMatchObject({ shell: 'cmd', openMode: 'classic' });
    expect(useTerminalStore.getState().scenes.t1).toBe('classic');
    ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'CMD command output' }]);
    expect(writeMock).toHaveBeenCalledWith('CMD command output', expect.any(Function));
  });

  it('hands the surface back when a real alternate screen starts under a manual fullscreen', async () => {
    render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    // The user fullscreened the running block terminal; the foreground program then switches to
    // the alternate buffer, whose live screen is drawn by the main xterm.
    useTerminalStore.getState().setScene('t1', 'altScreen');
    useTerminalStore.getState().setManualFullscreen('t1', true);
    useTerminalStore.getState().setManualFullscreen('background-pane', true);

    ptyOutputHandlers[0]!('sess-x', [{ kind: 'altEnter', raw: '\x1b[?1049h' }]);

    expect(useTerminalStore.getState().scenes.t1).toBe('altScreen');
    expect(useTerminalStore.getState().manualFullscreen.t1).toBeUndefined();
    expect(useTerminalStore.getState().manualFullscreen['background-pane']).toBe(true);
  });

  it('keeps SSH block authentication interactive until the remote prompt arrives', async () => {
    useWorkspaceStore.setState({
      tabs: [
        {
          id: 't1',
          title: 'ssh',
          kind: 'session',
          layout: leaf({ id: 't1', kind: 'ssh', openMode: 'block', ssh: { name: 'server', host: 'server', user: 'user' } }),
        },
      ],
      activeId: 't1',
    });
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalled());
    expect(prepareSshHost).toHaveBeenCalledWith('server', undefined, expect.any(AbortSignal), expect.objectContaining({ host: 'server' }));
    expect(mockedPtySpawn).toHaveBeenCalledWith(
      80,
      24,
      undefined,
      expect.objectContaining({ ssh: expect.objectContaining({ hostKeyType: 'ed25519' }), openMode: 'block' }),
    );
    expect(useTerminalStore.getState().scenes.t1).toBe('classic');
    ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'Password: ' }]);
    expect(writeMock).toHaveBeenCalledWith('Password: ', expect.any(Function));
    onDataHandlers[0]!('response\r');
    expect(ptyWrite).toHaveBeenCalledWith('sess-x', 'response\r');
    ptyOutputHandlers[0]!('sess-x', [{ kind: 'osc', code: '133;A', payload: '', raw: '\x1b]133;A\x07' }]);
    await waitFor(() => expect(useTerminalStore.getState().scenes.t1).toBe('blockList'));
  });
  it('uses classic rendering when the remote profile disables integration despite a block preference', async () => {
    useWorkspaceStore.setState({
      tabs: [
        {
          id: 't1',
          title: 'ssh',
          kind: 'session',
          layout: leaf({ id: 't1', kind: 'ssh', openMode: 'block', ssh: { name: 'server', host: 'server', shellIntegration: false } }),
        },
      ],
      activeId: 't1',
    });
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalledWith(80, 24, undefined, expect.objectContaining({ openMode: 'classic' })));
    act(() =>
      ptyOutputHandlers[0]!('sess-x', [
        { kind: 'osc', code: '133;A', payload: '', raw: '\x1b]133;A\x07' },
        { kind: 'data', text: 'menu application' },
      ]),
    );
    expect(useTerminalStore.getState().scenes.t1).toBe('classic');
    expect(writeMock).toHaveBeenCalledWith(expect.stringContaining('menu application'), expect.any(Function));
  });

  it('keeps a working ssh available when the fingerprint preflight cannot run', async () => {
    // An old server may fail to negotiate with the preflight library: ssh then verifies the host itself,
    // and the connection must still work.
    vi.mocked(prepareSshHost).mockRejectedValueOnce(new Error('SSH 握手失败：[Session(-5)] Unable to exchange encryption keys'));
    useWorkspaceStore.setState({
      tabs: [
        {
          id: 't1',
          title: 'ssh',
          kind: 'session',
          layout: leaf({ id: 't1', kind: 'ssh', openMode: 'block', ssh: { name: 'server', host: 'server', user: 'user' } }),
        },
      ],
      activeId: 't1',
    });
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalled());
    expect(mockedPtySpawn).toHaveBeenCalledWith(
      80,
      24,
      undefined,
      expect.objectContaining({
        ssh: expect.objectContaining({ hostKeyPolicy: 'ask' }),
      }),
    );
    expect(vi.mocked(mockedPtySpawn).mock.calls[0]?.[3]).not.toHaveProperty('ssh.hostKeyType');
  });

  it('stops before spawning when the recorded host key changed', async () => {
    vi.mocked(prepareSshHost).mockRejectedValueOnce(new Error('主机密钥不匹配（可能存在中间人攻击）：server'));
    useWorkspaceStore.setState({
      tabs: [
        {
          id: 't1',
          title: 'ssh',
          kind: 'session',
          layout: leaf({ id: 't1', kind: 'ssh', openMode: 'block', ssh: { name: 'server', host: 'server', user: 'user' } }),
        },
      ],
      activeId: 't1',
    });
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(writeMock).toHaveBeenCalledWith(expect.stringContaining('SSH 连接失败'), expect.any(Function)));
    expect(mockedPtySpawn).not.toHaveBeenCalled();
  });

  it('stops before spawning when host trust was cancelled without localized text', async () => {
    // Cancellation carries a stable error name so a locale change cannot turn it into a retry.
    vi.mocked(prepareSshHost).mockRejectedValueOnce(
      Object.assign(new Error('Host trust was cancelled'), { name: 'SshHostTrustCancelledError' }),
    );
    useWorkspaceStore.setState({
      tabs: [
        {
          id: 't1',
          title: 'ssh',
          kind: 'session',
          layout: leaf({ id: 't1', kind: 'ssh', openMode: 'block', ssh: { name: 'server', host: 'server', user: 'user' } }),
        },
      ],
      activeId: 't1',
    });
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(writeMock).toHaveBeenCalledWith(expect.stringContaining('SSH 连接失败'), expect.any(Function)));
    expect(mockedPtySpawn).not.toHaveBeenCalled();
  });

  it('classic mode: data goes straight to the main xterm without creating blocks', async () => {
    setTab('classic');
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(ptyOutputHandlers.length).toBe(1));

    ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'hello' }]);
    await waitFor(() => expect(writeMock).toHaveBeenCalledWith('hello', expect.any(Function)));
  });

  it('closes the PTY and ignores output and keyboard input after cancellation', async () => {
    const { getByText } = render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    fireEvent.click(getByText('关闭连接'));
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBeUndefined());
    expect(ptyClose).toHaveBeenCalledWith('sess-x');
    writeMock.mockClear();
    ptyOutputHandlers[0]!('sess-x', [{ kind: 'data', text: 'late password prompt' }]);
    onDataHandlers[0]!('secret\r');
    expect(writeMock).not.toHaveBeenCalled();
    expect(ptyWrite).not.toHaveBeenCalled();
  });

  it('closes a late spawn without publishing a session after cancellation', async () => {
    let finish!: (id: string) => void;
    vi.mocked(mockedPtySpawn).mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const onReady = vi.fn();
    const { getByText } = render(<TestHarness tabId="t1" onReady={onReady} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalled());
    fireEvent.click(getByText('关闭连接'));
    finish('late-session');
    await waitFor(() => expect(ptyClose).toHaveBeenCalledWith('late-session'));
    expect(onReady).not.toHaveBeenCalled();
  });

  it('removes the session mapping when its process exits', async () => {
    render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    ptyExitHandlers[0]!('sess-x');
    expect(useTerminalStore.getState().sessions.t1).toBeUndefined();
  });

  it('reopens an interrupted SSH session automatically and leaves a clean exit alone', async () => {
    setSshTab(true);
    render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    expect(mockedPtySpawn).toHaveBeenCalledTimes(1);

    // A drop (the client exits non-zero) reopens the session after the first backoff step.
    ptyExitHandlers[0]!('sess-x', 255);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalledTimes(2), { timeout: 4000 });

    // A clean exit (the remote shell ended on purpose) leaves the session closed.
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    await act(async () => {
      ptyExitHandlers[1]!('sess-x', 0);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });
    expect(mockedPtySpawn).toHaveBeenCalledTimes(2);
  });

  it('cancels a pending automatic retry when the user disconnects', async () => {
    setSshTab(true);
    const { getByText } = render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    await act(async () => {
      ptyExitHandlers[0]!('sess-x', 255);
    });
    fireEvent.click(getByText('关闭连接'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });
    expect(mockedPtySpawn).toHaveBeenCalledTimes(1);
  });

  it('does not retry a remote command that exits with a nonzero status', async () => {
    setSshTab(true);
    render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    await act(async () => {
      ptyExitHandlers[0]!('sess-x', 1);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });
    expect(mockedPtySpawn).toHaveBeenCalledTimes(1);
  });

  it('keeps the retry budget bounded across quiet authentication prompts and renews it on manual retry', async () => {
    setSshTab(true);
    const { getByText } = render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));
    vi.useFakeTimers();
    try {
      for (let retry = 0; retry < 6; retry += 1) {
        await act(async () => {
          ptyOutputHandlers[ptyOutputHandlers.length - 1]!('sess-x', [{ kind: 'data', text: 'Password:' }]);
          await vi.advanceTimersByTimeAsync(2600);
        });
        await act(async () => {
          ptyExitHandlers[ptyExitHandlers.length - 1]!('sess-x', 255);
          await vi.advanceTimersByTimeAsync(16000);
        });
        expect(mockedPtySpawn).toHaveBeenCalledTimes(1 + Math.min(retry + 1, 5));
      }
      await act(async () => {
        fireEvent.click(getByText('重连'));
      });
      expect(mockedPtySpawn).toHaveBeenCalledTimes(7);
      await act(async () => {
        ptyExitHandlers[ptyExitHandlers.length - 1]!('sess-x', 255);
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(mockedPtySpawn).toHaveBeenCalledTimes(8);
      await act(async () => {
        ptyOutputHandlers[ptyOutputHandlers.length - 1]!('sess-x', [{ kind: 'data', text: 'Password:' }]);
        await vi.advanceTimersByTimeAsync(2600);
        ptyOutputHandlers[ptyOutputHandlers.length - 1]!('sess-x', [{ kind: 'osc', code: '133;B', payload: '', raw: '\x1b]133;B\x07' }]);
        await vi.advanceTimersByTimeAsync(200);
        ptyExitHandlers[ptyExitHandlers.length - 1]!('sess-x', 255);
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(mockedPtySpawn).toHaveBeenCalledTimes(9);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preflights a profile with an explicitly disabled jump host', async () => {
    useWorkspaceStore.setState({
      tabs: [
        {
          id: 't1',
          title: 'ssh',
          kind: 'session',
          layout: leaf({ id: 't1', kind: 'ssh', openMode: 'classic', ssh: { name: 'direct', host: 'direct', jumpHost: 'none' } }),
        },
      ],
      activeId: 't1',
    });
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(mockedPtySpawn).toHaveBeenCalled());
    expect(prepareSshHost).toHaveBeenCalledWith(
      'direct',
      undefined,
      expect.any(AbortSignal),
      expect.objectContaining({ host: 'direct', jumpHost: 'none' }),
    );
  });

  it('does not reopen an interrupted session when the connection has no automatic reconnect', async () => {
    setSshTab(false);
    render(<TestHarness tabId="t1" onReady={(id) => useTerminalStore.getState().setSession('t1', id)} />);
    await waitFor(() => expect(useTerminalStore.getState().sessions.t1).toBe('sess-x'));

    await act(async () => {
      ptyExitHandlers[0]!('sess-x', 255);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });
    expect(mockedPtySpawn).toHaveBeenCalledTimes(1);
  });

  it('block mode: starts in blockList and OSC 133;A creates a block', async () => {
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(ptyOutputHandlers.length).toBe(1));

    // The initial scene is already blockList (open mode block)
    expect(useTerminalStore.getState().scenes['t1']).toBe('blockList');

    ptyOutputHandlers[0]!('sess-x', [{ kind: 'osc', code: '133;A', payload: '', raw: '\x1b]133;A\x07' }]);
    await waitFor(() => expect(useBlockStore.getState().byTab['t1']?.length).toBe(1));
  });

  it('block mode: block structure changes sync to blockStore', async () => {
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(ptyOutputHandlers.length).toBe(1));

    ptyOutputHandlers[0]!('sess-x', [{ kind: 'osc', code: '133;A', payload: '', raw: '\x1b]133;A\x07' }]);
    await waitFor(() => expect(useBlockStore.getState().byTab['t1']?.length).toBe(1));
  });

  it('onPtyOutput is registered before ptySpawn so OSC markers at spawn time are not lost', async () => {
    render(<TestHarness tabId="t1" onReady={() => {}} />);
    await waitFor(() => expect(mockedOnPtyOutput).toHaveBeenCalled());

    const outputOrder = vi.mocked(mockedOnPtyOutput).mock.invocationCallOrder[0] ?? Infinity;
    const spawnOrder = vi.mocked(mockedPtySpawn).mock.invocationCallOrder[0] ?? Infinity;
    expect(outputOrder).toBeLessThan(spawnOrder);
  });

  it('a late listener resolution after early unmount does not write to the destroyed terminal', async () => {
    const { unmount } = render(<TestHarness tabId="t1" onReady={() => {}} />);
    unmount();

    // Simulate a listener promise resolving only after cleanup
    outputResolvers.forEach((resolve) => resolve(() => {}));
    exitResolvers.forEach((resolve) => resolve(() => {}));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Fire a late output event: it must not write to the disposed term
    ptyOutputHandlers.forEach((h) => h('sess-x', [{ kind: 'data', text: 'late' }]));
    expect(writeMock).not.toHaveBeenCalled();
  });
});
