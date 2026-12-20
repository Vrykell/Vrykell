# Vrykell Architecture

The shared workspace ownership map and persistence boundary are documented in [Unified workspace foundation](workspace-foundation.md). Every functional strip uses the same container, tree operations, scoped group model, lifecycle and pane canvas.

> The actual architecture of the current terminal-first implementation on branch `dev`. The terminal surface abstracts terminal output into command blocks named Block. The architecture consists of synchronous Rust StreamScanner scanning, the SessionController three-scene state machine, and one offscreen xterm per block.
>
> This document records the actual architecture of the current implementation. Last updated on 2026-10-27. See §16-§19 for split panes, Agent, themes, and independent AI conversations. Workspace foundation, ACP, typography and security boundaries have dedicated documents.

---

## Table of Contents

1. [Overview and Product Form](#1-overview-and-product-form)
2. [Tech Stack](#2-tech-stack)
3. [Top-Level Layout](#3-top-level-layout)
4. [End-to-End Layering](#4-end-to-end-layering)
5. [Synchronous Dispatch and the Three-Scene State Machine: PTY Output to Screen](#5-synchronous-dispatch-and-the-three-scene-state-machine-pty-output-to-screen)
6. [Three-Scene Switching](#6-three-scene-switching)
7. [Block Lifecycle State Machine](#7-block-lifecycle-state-machine)
8. [Scrolling: Plain DOM + follow-bottom](#8-scrolling-plain-dom--follow-bottom)
9. [Input Box Visibility State Machine](#9-input-box-visibility-state-machine)
10. [Rendering Pipeline](#10-rendering-pipeline)
11. [Output Extraction and Color](#11-output-extraction-and-color)
12. [State Management](#12-state-management)
13. [Backend (Rust PTY Layer)](#13-backend-rust-pty-layer)
14. [Complete Data Flow Timeline](#14-complete-data-flow-timeline)
15. [Key File Index](#15-key-file-index)
16. [Split Panes and Window Layout](#16-split-panes-and-window-layout)
17. [Agent / AI Chat (Code Agent)](#17-agent--ai-chat-code-agent)
18. [Theme System](#18-theme-system)
19. [Independent AI conversations and terminal references](#19-independent-ai-conversations-and-terminal-references)

---

## 1. Overview and Product Form

- **Terminal and AI conversations**: terminals remain the primary command surface. The AI panel owns independent conversations and can be used without a terminal. Each conversation can explicitly select a terminal as its execution environment.
- **Block architecture**: each command is a Block. Completed blocks are rendered by React as real DOM (color HTML), and only the **active command** is handled by a hidden xterm.js.
- **No homegrown terminal emulator**: VT/ANSI parsing and grid storage are entirely delegated to xterm.js. We only handle block boundaries and lifecycle.

## 2. Tech Stack

| Layer | Technology |
|---|---|
| Desktop shell | Tauri 2 |
| Backend | Rust (`portable-pty` for PTY sessions, `rusqlite` for persistence) |
| Frontend | React 19 + TypeScript + Vite |
| Terminal | `@xterm/xterm` (main terminal + per-block offscreen xterm) |
| State | zustand |
| AI | AI SDK + provider catalog (Anthropic / Gemini / OpenAI-compatible / OpenCode) + react-markdown + KaTeX |
| Testing | vitest (unit tests), Playwright (e2e) |

## 3. Top-Level Layout

`src/app/layout/WorkspaceShell.tsx` owns the full-height application grid:

```
WorkspaceShell
├── WorkspaceSidebar (full height, resizable and completely collapsible)
│   ├── Functional navigation
│   ├── Left auxiliary actions and panel slot
│   └── Settings
├── TopDock (40px, beside the sidebar)
└── Workspace body
    ├── Primary column
    │   ├── Horizontal instance tabs (34px)
    │   └── Terminal, code, AI or host-resource content
    ├── Right auxiliary panel slot
    ├── Conditional SSH status slot
    └── Settings overlay
```

`TerminalView` (`src/features/terminal/components/TerminalView.tsx`) is the main terminal surface, driven internally by the SessionController's **scene state** (see §6).

The left middle and top-right action zones share `DockNavigation`. `leftZone` / `rightZone` in `dock.ts` determine button order and panel placement, with one different panel open per side. Version 6 stores both sides independently. Older layouts retain their previous right-only migration and their original storage is not rewritten. `PanelSurfaces` gives each visited panel one DOM host and reparents it between slots. Its portal identity stays stable, preserving feature state when the panel moves, closes or reopens. Collapsing navigation hides its left host without deleting its open state. Conditional SSH status replaces only the right panel. Settings remains fixed in the navigation footer. Window controls remain fixed in the titlebar.

Navigation buttons are dragged via Pointer Events by `useNavigationButtonDrag`, starting only after the pointer moves more than 6px. The source button remains mounted but is removed from the arrangement, and its icon follows the pointer via `NavigationDragPreview`. A real 32px placeholder is inserted at the target position and the other buttons rearrange to make room. The placeholder region retains the corresponding insertion index, preventing the drop point from jumping due to repeated hits after the rearrangement. The gaps between buttons are computed from the neighboring positions. The preview does not modify the layout or persist anything. The commit happens only on release, and the original arrangement is restored on cancel. HTML5 Drag and Drop is forbidden. Native file drag-and-drop in Windows desktop windows intercepts these events, and browser preview cannot verify that behavior directly. Native file drop-in is retained. Navigation buttons and the top-right action zone are not marked as window drag regions. Esc, blur, pointercancel, and unmount cancel the drag. The click produced on release does not trigger a panel switch. Interaction tests disable HTML drag-and-drop events to confirm that pointer dragging works independently.

The titlebar uses `useBalancedTitlebar` to observe the action zone, navigation offset and native control insets. Search is centered relative to the whole application. Available space narrows the field before actions overlap. Back and forward actions sit at the right edge of the title column and re-enter the previous workspace from a session-only trail (`stores/navigation.ts`). They fold away once the title or the search field would lose its readable share. Navigation width is remembered separately from temporary pointer width, so held collapse can reverse and viewport clamping does not overwrite the user's saved size.

## 4. End-to-End Layering

Shared interface code is packaged under `src/ui/actions`, `fields`, `menus`, `feedback`, `layout`, `editor`, `history`, `icons` and `hooks`. Tests and styles stay with their owner. The architecture guard rejects root-level interface source files. All functional workspaces share the generic tree algorithms, flat pane canvas, divider and placement picker. The workbench store owns containers, layouts, focus, selection, groups and strip order. Domain stores own resources. The common workspace's sidebar row opens the existing start-page design. Focused-resource actions stay in the tab toolbar.

Every content row is a real layout-owning container presented through the shared `TabHandle`. `useWorkspaceContainerTabs` provides scoped groups, ordering and the common lifecycle. Code, AI, terminal and common-workspace providers supply resource titles, icons and creation tools. `GroupedTabList` owns rendering and menus. Utility pages retain explicit singleton routing in `TAB_KIND_AREA`. Named groups have the same member deletion/archive semantics in every functional scope.

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│  Rust backend (src-tauri/src)                                                    │
│  pty.rs               portable-pty session lifecycle                             │
│  shell_integration.rs zsh ZDOTDIR / bash --rcfile injection                      │
│                        OSC 133 (block boundary) + OSC 7 (cwd)                    │
│  history.rs/search.rs rusqlite persistence / full-text search                    │
└───────────────────────┬──────────────────────────────────────────────────────────┘
                        │ Tauri IPC (invoke + event emit/listen)
┌───────────────────────▼──────────────────────────────────────────────────────────┐
│  lib/*.ts (IPC wrappers)                                                         │
│  pty.ts  pty_spawn/write/resize/close + pty-output/exit                          │
│  ai.ts   anthropicStream (BYOK streaming)                                        │
│  sessionManager.ts  session/block persistence orchestration                      │
└───────────────────────┬──────────────────────────────────────────────────────────┘
                        │ zustand stores + React
┌───────────────────────▼──────────────────────────────────────────────────────────┐
│  terminal/pipeline/*.ts (event consumption + three-scene state machine, see §5)  │
│  events.ts (ScanEvent mirror) → SessionController                                │
│  → main xterm / single offscreen xterm (executing block)                         │
└───────────────────────┬──────────────────────────────────────────────────────────┘
                        │ React components
┌───────────────────────▼──────────────────────────────────────────────────────────┐
│  TerminalView → TerminalBlockList → BlockItem/RunningItem                        │
│  TerminalPanel (live xterm)  /  InputEditor (input bar)                          │
└──────────────────────────────────────────────────────────────────────────────────┘
```

`src/platform/` is the only infrastructure access layer. `platform/api/*` wraps `invoke` calls and cross-process contract types by domain, and the view/domain layers never invoke directly. Local path semantics are centralized in `platform/path.ts`, covering separators, drive-letter roots and parent directories. Every file path crossing the IPC boundary is normalized in both directions in `platform/api/fs` and workspace/search. Arguments are first canonicalized into the frontend-wide `/` form before invoking, and native paths returned by the backend are canonicalized before entering business state. The business layer uses canonical paths directly and does not handle separators itself. Normalization of the terminal cwd's OSC 7 is still the terminal pipeline's responsibility.

## 5. Synchronous Dispatch and the Three-Scene State Machine: PTY Output to Screen

Each chunk of Rust PTY output is scanned synchronously on the Rust side first, producing events in byte order that are delivered in one batch over Tauri IPC and consumed synchronously by the frontend SessionController.

### 5.1 Rust StreamScanner (`src-tauri/src/terminal/scan.rs`)

- Input: `push(chunk)` returns an ordered `ScanEvent` stream whose order matches byte order, merged via `pty.rs` into the Tauri event `pty-output`.
- Event shape uses serde tag=kind and camelCase. `{kind:'data', text}` / `{kind:'osc', code, payload, raw}` / `{kind:'altEnter'|'altExit', raw}`. The frontend mirror type `DispatchEvent` is in `src/features/terminal/services/pipeline/events.ts`.
- OSC parsing recognizes `133;A` / `133;B` / `133;C` / `133;D;ec` / `133;E;b64` / `133;G;b64`, `7;path` and `0/2;title`. OSC is stripped from the data segment, but `raw` is retained for pass-through to the main xterm in the classic / altScreen scenes, preserving OSC 8 hyperlinks, OSC 52 clipboard, etc. `0/2;title` is also consumed by the SessionController as the foreground program title. It is shown in the tab and window title while a command runs or a full-screen (altScreen) program owns the terminal, cleared when the command ends or the alternate screen exits, and never overriding a manual rename.
- alt-screen observation: detects `\x1b[?1049/1047/47[hl]`, emits an event only, and keeps the sequence itself in the data segment.
- Across chunk boundaries: incomplete ESC / OSC sequences are stored in `pending` and concatenated with the next chunk before scanning.
- The input is the UTF-8 string decoded by the StreamDecoder. What is scanned is entirely ASCII single-byte control characters, so byte indexing is safe.

### 5.2 SessionController (`src/features/terminal/services/pipeline/sessionController.ts`)

One instance per tab (one per pane when split), consuming `DispatchEvent` synchronously:

- **Three-scene state machine**
  - `classic`: default. Before any `133;A` is received, the main xterm works full-screen.
  - `blockList`: entered after the first `133;A` is received. The main xterm is hidden and the React block list is rendered.
  - `altScreen`: after an alt-screen enter sequence is detected in the data segment, it layers on top of the two scenes above and the main xterm takes over.

- **Block lifecycle**
  - `133;A` → creates a new block (status=`pending`). If the previous block has no `D`, it is marked `interrupted`.
  - `133;E;<b64>` → records the command text.
  - `133;G;<b64>` → records the git branch.
  - The block's input bar submitting a command, or a received `133;C` → the block turns `executing` and a single offscreen xterm (`outputTerm`) is created. After the input bar submits, it does not wait for the remote preexec marker, and a late `133;C` does not start it a second time.
  - `133;D;ec` → extracts `outputHtml` / `outputText`, disposes `outputTerm`, status=`done`.
  - Ordinary output segments are routed by the current scene. Pending output goes to `earlyBuf`, executing output goes to `outputTerm`, and classic / altScreen output goes to the main xterm.

- **Store synchronization strategy**
  - block creation / completion / status change → immediately push `useBlockStore.setBlocks`.
  - executing block output → throttled synchronization at ~250ms, only when there is new output.
  - scene switch → immediately write `useTerminalStore.scenes`.

### 5.3 xterm.js Instance Responsibilities

- **Main xterm**: visible and receiving keyboard input in the `classic` and `altScreen` scenes. It is hidden in the `blockList` scene.
- **Single offscreen xterm**: one `outputTerm` per `executing` block, disposed immediately on completion, keeping only the `outputHtml` snapshot.

`createOffscreenTerm(cols)` and `extractSnapshotFromBuffer` in `terminalSnapshot.ts` handle creation and snapshot extraction. xterm.js correctly handles cursor movement, screen clearing, `\r` overwriting, 256 colors, and all other ANSI, which is why the project keeps no homegrown terminal emulator.

## 6. Three-Scene Switching

`TerminalView.tsx` reads `useTerminalStore.scenes` (written by the SessionController) to decide the current rendering:

| Scene | Condition | Rendering |
|------|------|------|
| `loading` | The current tab has no PTY session yet | `LoadingState` ("Starting shell…" spinner) |
| `classic` | No `133;A` received, or shell integration not in effect | Main xterm full-screen (`TerminalPanel`) |
| `blockList` | After the first `133;A` is received | `TerminalBlockList` + bottom `InputEditor` |
| `altScreen` | An alt-screen enter sequence is detected in the data segment | Main xterm covering the full screen (zIndex 100) + `TuiBanner` |

`altScreen` layers on top of `classic` or `blockList`. After exiting alt-screen the SessionController restores the previous scene. After a full-screen app (vi/htop, etc.) exits or is killed, the block retains only the shell noise after teardown. Input box visibility is determined by `inputVisibility.ts` from the current scene and whether there is a long-running command, see §9.

## 7. Block Lifecycle State Machine

`TermBlock` state definitions are in `src/features/terminal/services/pipeline/termBlock.ts`:

```
pending ──(input bar submit / 133;C)──▶ executing ──(133;D)──▶ done
   │                      │
   └──── no D, straight A ────┘           interrupted (triggered by the next 133;A)
```

**Shell hook driven** (OSC 133 / Final Term shell integration):

| Sequence | Meaning | Triggered action |
|------|------|---------|
| `133;A` | precmd | Creates a new pending block. If the previous block has no `D`, it is marked `interrupted` |
| `133;B` | prompt end | The line editor can now accept input. This marks the pane's shell as ready, so deferred commands such as file open are dispatched based on it. The sequence itself creates no block and is not written to the main xterm |
| `133;E;<b64>` | command text | Records `command` |
| `133;G;<b64>` | git branch | Records `gitBranch` |
| `133;C` | preexec | status→executing, creates a single offscreen `outputTerm`. `earlyBuf` is discarded or written back per the typeahead heuristic |
| `133;D;<code>` | command_finished | Extracts the final outputHtml/outputText, disposes `outputTerm`, status→done |

When a submitted command's output arrives before `133;C`, the pending fallback shortens from its 3 s grace to 250 ms. A real `133;C` still wins if it arrives first.

**Completion progression**:
1. `finishBlock(exitCode)`: extracts the snapshot from the `outputTerm` buffer and releases the xterm.
2. Updates `useBlockStore` (status, exitCode, outputHtml/outputText/outputRaw, linesTruncated).
3. The next `133;A` creates a new pending block.

Command text has two sources. The InputEditor submits and stashes it per pane. The shell's `133;E` is a supplementary source that may arrive after `133;C` and correct the command name of the executing block. When the controller is not registered yet, the InputEditor stash is still retained and consumed by the next preexec. When there is no command text the value stays empty, and carrying over the previous block's command is forbidden. When spawning the PTY child process, the inherited `VTE_VERSION` is removed, to prevent GNOME VTE's Bash hook and Vrykell from both sending `133;C`.

## 8. Scrolling: Plain DOM + follow-bottom

In the `blockList` scene, `ScrollStateMachine` was removed in favor of plain DOM scrolling + `useFollowBottom` (`src/features/terminal/hooks/useFollowBottom.ts`):

- When the list is < 2 lines from the bottom, new output scrolls to the bottom automatically.
- Scrolling up by the user disengages following. Manually returning to the bottom re-engages it.
- The scroll container observes the entire output content and its own size. When the running xterm changes height, a bottom-pinned view stays pinned. When reading history, the text position near the viewport is recorded, and after reflow caused by a panel opening/closing or a terminal width change, the view is restored using the text anchor.
- Scrolling in the `altScreen` / `classic` scenes is handled by the main xterm itself.

Running blocks hold their in-block xterm through the `SessionController`, and `RunningTerm` mounts it into a visible host. The controller, pending commands, and the width synchronization callback use the same registry that survives hot updates, so that after a module update in dev mode the PTY does not keep writing to the old controller while the page cannot obtain the live terminal. The diagnostic log records `running-terminal-mounted`, `running-terminal-mount-missing`, and the line count of the first visible output.

## 9. Input Box Visibility State Machine

Corresponds to §7. `isInputBoxVisible` in `inputVisibility.ts` (simplified to 4 conditions):

```
1. isReadOnly            → hidden
2. isAltScreenActive     → hidden
3. isLongRunning (not agent-controlled/tagged) → hidden
4. default               → visible
```

The input box keeps these four conditions. Agent-controlled or tagged long-running commands preserve it through the exception. New conditions must update `inputVisibility.test.ts` and the matching terminal scenarios. When a long-running command hides the input box, `getLongRunningHint` provides the hint "● <command> running · press End to return to the input bar".

`wasLongRunning` is decided by the session controller with a heuristic debounce. A command still executing after a short base delay, output followed by a quiet gap (the program is waiting for input), or entering the alternate screen marks it immediately. A command that finishes inside the debounce never flips, so short commands keep the composer.

## 10. Rendering Pipeline

The current rendering path is determined by the scene:

**(A) Main xterm**: `TerminalPanel` takes over full-screen in the `classic` / `altScreen` scenes, rendering PTY output directly and receiving keyboard input.

**(B) Block DOM**: `TerminalBlockList` renders the entire block list with React in the `blockList` scene. Completed blocks show the `outputHtml` snapshot. Running blocks mount the live xterm held by the controller, presenting PTY output directly. Pending blocks are not shown. The list uses plain DOM scrolling, and whole-output changes drive bottom-pinning via `ResizeObserver`.

The live terminal uses the character height measured by xterm, avoiding clipping the top strokes of the first line when the line height is forcibly compressed. The HTML snapshot of completed blocks uses that same measured row height, computed as `floor(natural line box × line height)` and published to `--terminal-row-height` by the terminal layer. Historical output therefore lines up with the canvas grid row by row. Estimating it from the font size makes fully painted rows overlap.

Terminal width updates with the window, the sidebars, and the split-pane layout, calling resize on the PTY and the live xterm. A horizontal scroll container is not used as a substitute for size synchronization. When extracting the snapshot of a completed block, only soft wraps are merged according to the xterm buffer's `isWrapped`, preserving explicit newlines, blank lines, spacing, and colors. Historical output re-wraps with the current container width. Authentication and screen snapshots still retain the physical grid rows. Terminal history uses a vertical themed scrollbar, with the thumb area reserved in advance, avoiding column-width changes when it overflows.

Surface repaints and GPU resources follow their own contract in `services/terminalRepaint.ts`. An ordinary repaint only calls `refresh` from the buffer and never clears the glyph atlas. Ordinary repaints include tab return, a pane becoming visible again and block-terminal mount. Terminals with the same font, theme and device pixel ratio share one atlas, so clearing it is an app-wide action. Clear once and refresh every live terminal, including pane terminals and running-block terminals. When the page returns from the background via `visibilitychange`, it takes the same path, coalesced into one run per event. Dropping a renderer hands its WebGL context back explicitly, so the browser's live-context cap cannot blank a terminal the user never touched. Such operations include manual redraw, renderer preference change and terminal disposal.

`TerminalBlockList` groups by status:

| Group | Condition | Rendering |
|------|------|------|
| `completed` | `done` / `interrupted` | `BlockItem` (context line + command + outputHtml, hover toolbar) |
| `running` | `executing` | `RunningItem` (pulsing dot, live output, elapsed time, terminate button) |
| `pending` | `pending` | `PendingItem` (shows only the context line) |

## 11. Output Extraction and Color

`terminalSnapshot.ts` is the core of "extracting color HTML + plain text from the xterm buffer":

- `extractSnapshotFromBuffer(buf, cols)`: reads foreground/background colors cell by cell, generates `<span style="...">`, **merges adjacent cells with the same style**, trims trailing blank lines, and joins lines with `<br>`. Supports bold/italic/underline/strikethrough/dim/inverse.
- `createOffscreenTerm`: a hidden xterm (offscreen) used as the extraction carrier.
- `captureTerminalOutput(rawAnsi, cols)`: replays raw ANSI into an offscreen xterm and then extracts, correctly handling cursor movement, screen clearing, and `\r` overwriting that anser/regexes cannot.
- Color: the 256-color `PALETTE` in `blockTypes.ts` (ANSI 16 + 6×6×6 cube + 24 grayscale), with `indexToCss` mapping to CSS color values. Default colors go through `var(--fg/--bg/--cursor)`.

## 12. State Management

zustand, split by domain (`src/features/*/stores/`):

| store | Key state |
|-------|---------|
| `workspace` | tabs, activeId, activate/close, per-tab cwd |
| `terminal` | sessions (tabId→PTY id), dims, `scenes` (tabId→classic/blockList/altScreen), altScreenActive, keyboardTarget, pendingInput. `termInstances` is a module-level Map, not in state |
| `blocks` | `byTab: tabId → TermBlock[]`, setBlocks/updateBlock/clearBlocks/dropTab |
| `chat` | per-tab AI messages, send, setDefaultStream |
| `history` | command history |
| `ui` / `dock` / `workspaceDirs` / `searchHistory` / `searchHighlight` | UI panels, search, etc. |

`TermBlock` (`src/features/terminal/services/pipeline/termBlock.ts`) is the UI-layer block projection, with fields: id/command/cwd/gitBranch/status/exitCode/startedAt/endedAt/wasLongRunning/outputHtml/outputText/outputRaw/linesTruncated/snapshotPending/agent.

## 13. Backend (Rust Layer)

`src-tauri/src/`:

| Directory/File | Responsibility |
|------|------|
| `terminal/pty.rs` | `portable-pty` session lifecycle, commands registered as `pty_spawn/write/resize/close`. A page reload or app exit sweeps all sessions through `pty_close_all` and the `on_page_load` hook. Events `pty-output`/`pty-exit` include StreamDecoder and scan.rs wiring. When TERM/COLORTERM are empty at GUI launch, it supplies `xterm-256color` + truecolor |
| `terminal/scan.rs` | Rust StreamScanner (synchronous byte-stream scanning, see §5.1) |
| `terminal/shell_integration.rs` | OSC 133/7 shell integration script injection through zsh ZDOTDIR, bash --rcfile and PowerShell |
| `terminal/shells.rs` | shell type detection and list_shells |
| `db/` | rusqlite persistence: history, sessions, blocks, groups, workspaces, downloads and SSH connections. Blocks include the `output_html` color snapshot. `HistoryDb` handles layering, and a legacy DB with `user_version<2` is reset outright |
| `commands/` | Tauri command forwarding layer (search/session/group/workspace/download) |
| `files/` | filesystem operations (fs, `fs_disks` disk list, file_open) |
| `remote/ssh.rs` | SSH/SFTP (connection CRUD, host fingerprint TOFU, SFTP download/upload) |
| `agent/` | AI streaming (ai.rs), Skills, memory, MCP, web scraping |
| `theme.rs` | theme configuration persistence |
| `lib.rs` / `main.rs` | Tauri command registration, AppState assembly, startup/exit archiving |

The frontend interacts with the backend through `invoke`/`listen` in `src/platform/pty.ts`.

## 14. Complete Data Flow Timeline

Taking the execution of `ls -la` as an example:

```
T0   The user types "ls -la" in the InputEditor and presses Enter
       → stash the command name → ptyWrite(sessionId, "ls -la\n")
       → Rust pty.rs writes to the PTY → the shell executes it

T1   shell_integration emits OSC 133;E (command text) → 133;C (preexec)
       → If an external 133;C arrives first, the controller consumes the InputEditor stash first; a later 133;E only updates the current block
       → The PTY chunk enters the Rust StreamScanner, producing osc events synchronously (delivered via the pty-output event)
       → SessionController: 133;C turns the block status→executing and creates outputTerm

T2   PTY output "total 48\n..." arrives
       → Rust scan → data events → SessionController routes them to outputTerm
       → ~250ms throttle: extractSnapshotFromBuffer extracts outputHtml
       → useBlockStore.setBlocks updates the RunningItem's live output

T3   The shell emits OSC 133;D;0 (command_finished, exit code 0)
       → SessionController: extracts the final outputHtml/outputText, disposes outputTerm
       → status→done, setBlocks pushes
       → The next 133;A creates a new pending block

T4   Render frame
       → TerminalView reads scene==='blockList'
       → TerminalBlockList renders BlockItem (DOM + outputHtml)
```

With auto-save enabled, records go to `diagnostics-<YYYYMMDDTHH>.jsonl` in the log directory, rotated by UTC hour. When troubleshooting a hanging command, correlate `command-submit`, `command-start`, `pty-io`, `terminal-io`, `terminal-scene-focus`, `terminal-input`, `terminal-input-write-complete`, and `command-done` by time. The log keeps only lengths, statuses, and error types, and does not record commands or raw terminal content. The terminal data path is counted in one-second windows. `pty-io` on the Rust side summarizes reads and output flushes, including chunks, bytes, largest chunk and longest gap. `terminal-io` on the frontend summarizes IPC intake, controller intake and routing destinations. Growing silence is written as `read-idle` at 1 s, 2 s, 4 s, … so a missing-output stretch is visible on its own. `session-controller-register/dispose` and `command-pending-deferred` are used to locate hot-update or lifecycle races.

## 15. Key File Index

### Terminal Core

| File | Contents |
|------|------|
| `src/App.tsx` | Top-level layout (Dock + SidePanel + TerminalView + wallpaper background layer) |
| `src/features/terminal/components/TerminalView.tsx` | scene-driven UI: loading / classic / blockList / altScreen (including split panes) |
| `src/features/terminal/hooks/useTerminalSession.ts` | event wiring + controller lifecycle + main xterm lifecycle |
| `src/features/terminal/hooks/useFollowBottom.ts` | block list bottom-follow hook |
| `src/features/terminal/services/pipeline/events.ts` | `DispatchEvent` type (mirror of the Rust `ScanEvent`) |
| `src/features/terminal/services/pipeline/sessionController.ts` | block lifecycle + three-scene state machine (classic/blockList/altScreen) |
| `src/features/terminal/services/pipeline/termBlock.ts` | UI-visible TermBlock type |
| `src/features/terminal/model/terminalSnapshot.ts` | offscreen xterm + buffer→HTML/plain text extraction |
| `src/features/terminal/model/blockTypes.ts` | 256-color palette + `indexToCss` |
| `src/features/terminal/inputVisibility.ts` | input box visibility state machine |
| `src/features/terminal/components/TerminalBlockList.tsx` | block list + BlockItem/RunningItem/PendingItem |
| `src/features/terminal/components/TerminalPanel.tsx` | main xterm panel (classic / altScreen full-screen) |
| `src/features/terminal/components/InputEditor.tsx` | bottom command input and Ask AI entry point |
| `src/features/terminal/components/BlockOutput.tsx` | block output rendering (HTML/text/highlight) |
| `src/features/terminal/hooks/useTerminalFocus.ts` | terminal focus routing |
| `src/features/terminal/stores/terminal.ts` | session/dimensions/keyboard routing store + `termInstances` |
| `src/features/terminal/stores/blocks.ts` | block store |
| `src/platform/pty.ts` | Tauri IPC wrappers |
| `src/features/terminal/services/terminalWriteQueue.ts` | terminal input write queue: 16K code units per chunk, serialized per session, drops the unsent remainder on interrupt or close |
| `src/features/workspace/services/sessionManager.ts` | session/block persistence orchestration |
| `src/utils/sanitizeHtml.ts` | bidirectional sanitization of outputHtml on persist/render (span whitelist style + br, injection protection) |
| `src/features/workspace/model/windowLayout.ts` | split-pane layout model (TerminalSpec / pane splitting) |
| `src-tauri/src/terminal/pty.rs` | portable-pty session lifecycle + scan wiring |
| `src-tauri/src/terminal/scan.rs` | **Rust StreamScanner** (synchronous PTY byte-stream scanner) |
| `src-tauri/src/terminal/shell_integration.rs` | OSC 133/7 shell integration injection |

### Agent / AI and Panels

| File | Contents |
|------|------|
| `src/features/agent/services/agentStream.ts` | AI SDK streaming implementation for the chat store (streamText + tools) |
| `src/features/agent/model/messageParts.ts` | message part model (ToolRun state, etc.) |
| `src/features/agent/tools/` | tool set (runCommand/terminal/files/skill/webSearch/webFetch/memory) |
| `src/features/agent/stores/permissions.ts` | permission modes (standard/strict/allow) |
| `src/features/agent/model/context.ts` | context strategy (off/window/compact + summary compaction) |
| `src/features/agent/services/skills.ts` / `src/features/agent/services/mcp.ts` | Skills / MCP tool assembly |
| `src/features/chat/components/PanelChat.tsx` | global AI chat panel (dock sidebar) |
| `src/features/chat/components/AiBlock.tsx` / `ToolRunCard.tsx` | conversation exchange card / tool status card |
| `src/features/settings/` | settings page (AI behavior/model/MCP/Skills/shortcuts/terminal open mode/appearance: theme, block appearance, typography, theme files) |
| `src-tauri/src/agent/` | AI stream/config/memory/Skills/MCP/web scraping backend |
| `src-tauri/src/remote/ssh.rs` | SSH/SFTP (host fingerprint TOFU, password authentication) |

### File Panel (single implementation for local / SSH)

The local file panel and the SSH file panel share one browsing and operation state machine, and the differences converge into
the single state variable "execution target".

| File | Contents |
|------|------|
| `src/features/files/model/fileOps.ts` | `FileOps` interface + `FileOpsTarget` (`{kind:'local'}` / `{kind:'ssh', connectionId}`) + `fileOpsFor(target)`, the single implementation selection point. `resolveTargetDir` unifies the right-click/drag-drop target semantics, with folder = itself, file = same level and blank = current directory |
| `src/features/files/services/localFileOps.ts` | local implementation: `@platform/api/fs` + `@platform/path` |
| `src/features/ssh/services/fileOps.ts` | remote implementation: SSH commands + POSIX path utilities |
| `src/features/files/model/filePanelConfig.ts` | panel configuration covers menu item key lists (row/multi-select/blank/more), drag-and-drop semantics (whether dragging out downloads first, whether dragging in moves or uploads), open semantics and test identifiers. The parts that vary by state live only here |
| `src/features/files/hooks/useFileBrowser.ts` | shared browsing and operation state machine covering directory loading, tree lazy loading, selection, visit trail with back/forward (one record per directory), clipboard, undo history (≤20 steps), create/rename/delete |
| `src/features/files/components/FilePanel.tsx` | shared view: top bar breadcrumb (editable), file tree, right-click/blank/more menus, confirmation modal, drag-and-drop wiring |
| `src/features/files/components/PanelFiles.tsx` / `src/features/ssh/components/RemoteFiles.tsx` | thin wrappers: provide only their respective specialized menu callbacks, icons, error views, and download management entry points |
| `src/features/files/services/localPath.ts` | session-only memory of the local panel directory. A remount restores the browsed directory without persisting, including an SSH view swap, download manager round trip or the panel moving to the other side. The remote equivalent is `@features/ssh/utils/remotePath.ts` |

Conventions:

- All file operations go through `FileOps` to backend commands. The view layer must not `invoke` file commands directly, nor handle path separators itself.
- When adding an entry that "is only meaningful for a certain kind of target", first add the menu key and the configuration item, and let the configuration decide whether to show it, avoiding entries that report "the current target does not support this" as soon as they are clicked.
- Name-collision avoidance is guaranteed by the backend (`unique_path` / `unique_remote_path`, with the sequence number inserted before the extension). The real target path is returned, and the undo history is recorded by real path.
- If a difference between local and remote is a matter of "capability" rather than "appearance", it should be expressed as a configuration item (such as `drag.externalDropMode`), not written as `if (isSsh)` inside a component.

### Path Semantics Layering (Local / Remote / Platform Layer)

Whether a path is absolute or relative, how it is joined and what its parent is are platform-dependent judgments, always funneled into the platform layer. Business modules do not decide them on their own.

| Path kind | Frontend | Rust |
|---|---|---|
| Local path | `@platform/path` (separators, drive-letter root `C:/`, parent directory, path segments) | `std::path` (`files/fs.rs`) |
| Remote POSIX path | `@platform/posixPath` (`isPosixAbsolute` / `joinPosix` / `parentPosix` / `fileNamePosix` / `normalizePosix`) | `src-tauri/src/platform/path.rs` (`is_absolute` / `join` / `parent` / `file_name` / `normalize` / `numbered_name` / `name_from_listing` / `is_within`) |
| IPC boundary | `@platform/api/fs` normalizes local paths in both directions | remote paths are sent and received as-is (already POSIX) |

Rules:

- Remote paths **must not** use `std::path`. On a Windows host, `Path::is_absolute("/home/user")` is `false`, `PathBuf::join` inserts backslashes, and the semantics of `Path::new("/a/b").parent()` are also inconsistent with the remote side. Using `Path::new(&posix_string)` in an SFTP call merely hands the string to libssh2. The judgment and joining must be done first with the platform-layer helpers.
- `ssh2`'s convenience `Sftp::readdir` joins paths with the host separator, which is `\` on Windows. Retrieving the file name must go through `platform::path::name_from_listing(listed, dir)`, and then `join` generates the POSIX path.
- The same applies to the frontend. Remote absolute/relative judgment and joining go through `@platform/posixPath`. `features/ssh/utils/remotePath.ts` only re-exports and provides store/pane-related utilities.
- When developing remote features on Windows, unit tests must cover that the joined result contains no `\` and that `/home/user` is judged to be an absolute path. Otherwise this kind of bug only surfaces during real-machine operation.

### Theme

| File | Contents |
|------|------|
| `src/config/theme/tokens.ts` | theme CSS variables (light/dark) |
| `src/features/settings/model/terminalTheme.ts` | terminal theme Store (wallpaper data URL + app opacity + import/export) |
| `src-tauri/src/theme.rs` | theme configuration persistence (JSON file) |

---


## 16. Split Panes and Window Layout

Each terminal tab can be split left/right or top/bottom into multiple independent PTY panes. Each pane has its own SessionController and blocks store key, and they share the bottom input bar, with input routed to the currently focused pane (`useTerminalStore.focusedPaneId`).

- The layout model is in `src/features/workspace/model/windowLayout.ts`, with `TerminalSpec` / `layoutLeaves` / `firstLeaf`. A tab's layout is a **split tree** (N/S/E/W edges), and the leaves are the panes.
- `TerminalView.tsx` renders per leaf: each leaf mounts a `TerminalPanel` + scene-driven view, all managed by `useTerminalSession` for PTY/xterm/controller.
- Split startup flow: NewTabModal (TopDock `+`) to choose the type → `beginSplit` enters drop-point selection to pick which side of the original pane to split on → create the new pane.
- Adjacent pane sizes use absolute positioning + percentages, and dragging adjusts `windowLayout` through a ResizeHandle to update the tree.

### True alignment of the terminal area (8px left, flush right)

The padding of the layers inside a terminal pane is deliberately asymmetric. Read this section before changing the layout, or it is very easy to push full-width elements off-center:

| Layer | Padding | Notes |
|---|---|---|
| `.terminal-pane`, the pane root of `TerminalView` | 0 | Left/right are both 0. Full-width elements such as the status line and authentication input bar align strictly with the pane's left and right edges, with equal left and right padding, both 0 |
| Terminal screen container (xterm host `[data-testid="ssh-terminal-screen"]`, snapshot `pre`) | left 8px, right 0 | The 8px on the left is visual padding for terminal text/prompts. Nothing is left on the right, so that the native scrollbar sits flush against the pane's right edge |
| Top status line / authentication input bar | symmetric | The status line is `4px 8px`. The authentication input bar is `padding: 12`, so its content has 12px on each side |

Therefore:

- Terminal text, cursor and scrollbar use 8px left indentation and a flush right edge, with the flush scrollbar taking priority.
- Full-width elements that need left-right symmetry, including the authentication input bar, input bar and panel borders, must be mounted at the pane root level and not inside the container that carries the 8px left margin. The terminal screen content keeps that 8px.
- The case in `e2e/ssh-auth.spec.ts` that checks the authentication input bar is left-right symmetric within the terminal area locks this convention in. If someone adds the left margin back to the pane root level, the case will fail.

## 17. Agent / AI Chat (Code Agent)

`PanelChat` in the dock manages independent AI conversations. The terminal `InputEditor` submits commands and can stage a terminal snapshot in the AI composer. Legacy inline AI history remains visible in the terminal where it originated.

### Streaming Pipeline (`src/features/agent/`)

```
chat store send → agentStream (AI SDK streamText)
  ├─ createChatModel (provider wrapper: Anthropic/Gemini/OpenAI compatible/OpenCode)
  ├─ buildSystemPrompt + buildSkillsContext + bounded local memory retrieval
  ├─ buildTools (terminal/runCommand/files/*/skill/memory/webSearch/webFetch/webCrawl)
  ├─ buildMcpTool (one tool per MCP server; mcp.rs on the Rust side starts/stops connections)
  ├─ text delta → onChunk (store batches at 50ms); tool events → ToolRun (status card)
  └─ stepCountIs(maxSteps) loop; run_command targets the pane captured when the request starts
```

- **Tool authorization** uses frontend `permissions.ts` and backend `src-tauri/src/agent/permissions.rs`. The backend owns the level table, danger/credential checks and durable-write confirmation. Dedicated file handlers consume single-use command/argument leases. Shared privileged UI commands also consume leases through the dispatch registry. Interface leases additionally bind the native webview. Tool-to-command mappings are validated. The frontend retains the level mirror and approval interface. The main renderer remains trusted. Leases do not isolate callers inside one webview. See the [security model](security-model.md).
- **Permission modes** are defined in `permissions.ts` and come in three levels. Standard decides per tool on the settings page. Strict asks every time. Allow still asks every time for dangerous commands. The Shield status-bar chip cycles through them.
- **Context strategy** is defined in `context.ts` and comes in three levels. The off level uses the full context, the window level uses a token budget, and the compact level adds automatic summary compaction to the budget. Estimates come from `estimateTokens`.
- **Settings layering** is defined in `agentSettings.ts`. It combines global defaults with per-model overrides merged by `resolve(modelId)` and persisted in localStorage. Connection settings such as provider and model remain in the Rust `config.json`. API keys join the SSH passwords in the `secret.rs` platform secret store. Secrets are DPAPI-sealed on Windows, stored in the system keychain on macOS, and kept in a 0600 file elsewhere. `config.json` no longer carries keys, and older plaintext values migrate automatically.
- **Provider catalog** lives in `src/config/providers.json` and `providers.ts`. Family identifiers, labels, default endpoints and conversation-routing headers are data. Preset models live in `modelPresets.json`, and the real model list is synced from the endpoint's `/models`. A unit test checks the endpoint mirror in `ai.rs` against the catalog.
- **Terminal tab titles** are handled by `agent/title.ts`. When a terminal has enough command activity, an LLM can generate its tab title, and the App calls `initAutoTitle()` on startup. Independent conversation titles are managed in the AI panel.
- **Backend** lives in `src-tauri/src/agent/`, with SSE streaming in `ai.rs`, plus `skills.rs`, `memory.rs`, `mcp.rs` and scraping in `web.rs`.

## 18. Theme System

The theme has two layers:

| Layer | Contents |
|---|---|
| Design tokens, located in `src/config/theme/tokens.ts` | Two sets of CSS variables, light/dark, including `--canvas/--text-primary/--border/...`. `applyTheme` writes them synchronously on the first frame to prevent FOUC |
| Appearance theme, located in `src/features/settings/model/terminalTheme.ts` and Rust `theme.rs` | Wallpaper uses a data URL, with a background layer fixed to fill at zIndex 0. App opacity takes effect only when a wallpaper exists, and surfaces portaled to the document body inherit the same value through a root variable. Theme import/export JSON is also supported |

- Configuration is persisted on the Rust side through the `theme_config` command and a JSON file. On startup `applyCachedWallpaper()` runs first, then `load()` asynchronously.
- The terminal ANSI palette is in `src/features/terminal/model/blockTypes.ts`, independent of the design tokens.

## 19. Independent AI conversations and terminal references

The chat domain owns conversation IDs, titles, messages, execution environments and drafts. Terminal navigation, closure and settings do not replace the selected conversation. AI conversation history uses a singleton workspace tab beside session history, with search, open, create and delete actions. Opening a row shows the selected conversation in the Dock panel. Discussion is the default, and terminal access requires explicit environment selection. Each request captures a fixed pane and environment. Tool execution and code-block actions never resolve their target from later focus changes. SSH environments do not register local file tools.

SQLite links `ai_conversations` and `ai_messages` by conversation ID independently of terminal `sessions`. A compatible database migration copies legacy `chat_messages` into `legacy:<session-id>` conversations once. A migration marker prevents deleted conversations from returning. Legacy terminal history remains available, and opening the AI panel never hides history or commands executed by AI.

Messages retain command, directory, exit code and output snapshots plus the request environment. Assistant persistence includes text, tools, stopped and failure states. Reasoning remains in memory. Unsent drafts and reading positions are retained per conversation during the application session. ErrorBox displays save failures with retry. Independent conversations can generate concurrently. Complete tool results are persisted and replayed as paired model messages.

AiBlock reuses the transparent background, padding, divider and action menu of terminal command blocks, with a blue left rail for each exchange. ToolRunCard shows tool status, approval and output in compact rows. Inside the AI panel the rows carry no divider hairline, and expanded reasoning and tool output share the framed surface used by markdown code blocks, with a border, inner radius and flat background. A copy target appears in the tool output box's top-right corner on hover or focus, while inline terminal AI blocks keep the flat separated rows. SafeMarkdown passes explicit execution targets to shell blocks and hides terminal execution for discussion. Terminal InputEditor submits commands. Ask AI stages recent output or a command snapshot for review before sending.
