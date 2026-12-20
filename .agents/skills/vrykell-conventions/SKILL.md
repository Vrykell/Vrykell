---
name: vrykell-conventions
description: MANDATORY reading before any change to Vrykell code, tests or docs - hard constraints, commands, shared components, testing, commit rules and definition of done. Always open this skill first; never write Vrykell code from memory of the project.
---

# Vrykell conventions

> **Mandatory: read this in full before writing, editing or reviewing anything.**
> A change that breaks a constraint below stays open even when the tests are
> green. Re-check this list against your own diff before reporting a task
> finished.

Vrykell is a Tauri 2 desktop app with a React 19 + TypeScript frontend and a Rust backend in
`src-tauri/`. Its terminal-first UI includes AI chat using Anthropic BYOK. User-visible copy lives as
English strings in code with Chinese entries in `src/i18n`. All code comments are English.

## Commands

| Task | Command |
| --- | --- |
| Install dependencies | `npm install` |
| Frontend dev server on strict port 1420 | `npm run dev` |
| Full desktop app with hot reload | `npm run tauri dev` |
| Typecheck | `npx tsc --noEmit` |
| Unit tests with vitest and jsdom | `npm run test` |
| E2E with Playwright, dev server port from `PW_PORT`, default 1421 | `npm run test:e2e` |
| Architecture boundaries | `npm run check:architecture` |
| Rust tests | `cargo test` in `src-tauri/` |

Before committing, run at least `npx tsc --noEmit`, `npm run test` and
`npm run check:architecture`. Run `cargo test` / e2e when the change can touch them.

Release package builds are opt-in. Run `npm run tauri build` or another
installer/package builder only when the user explicitly asks to build packages.
Requests to fix, review, test or verify behavior use tests, typechecking,
architecture checks or dev mode.

## Hard constraints (never break)

1. Terminal parsing is xterm.js only. Never implement a VT/ANSI parser, and never show
   xterm in the UI. It exists only for hidden PTY handling and VT parsing.
2. No regex lookbehind such as `(?<=...)` or `(?<!...)`, because macOS WKWebView rejects it.
   No lookahead tricks that rely on it either.
3. Never hardcode user-visible Chinese. Write the string in English and add its Chinese entry
   to `src/i18n`. New or edited JSDoc, inline, CSS or Rust comments are English and use generic
   terms and carry no third-party product or brand names. Docs and commit messages follow the same ban.
   Model and agent-harness names are exempt.
4. TypeScript strict with zero errors. Avoid `any` unless unavoidable.
5. Colors come from `theme.css` variables. No hardcoded colors except the ANSI palette.
   Animations are 100 ms or slower.
6. Independent implementation. Never copy third-party source code.
7. Interface icons use shared icon components, never text glyphs or native disclosure markers. Keyboard labels and mathematical operators remain text.

## Shared components (reuse, never fork)

- **Existing design first** - Before changing a surface, inspect its closest existing counterpart and reuse its component, spacing, input, menu, hover, and focus patterns. Extend or extract the existing implementation when needed. Do not invent a new visual treatment for an interaction the app already has. Review the result in the running UI at its actual narrow and wide sizes.

- **Sidebar rows** - `src/ui/layout/sidebarItem.tsx`. Session tab rows and SSH rows render through
  `SidebarItem`. A new list that looks like them must use it instead of hand-rolling markup.
- **List reordering** lives in `src/ui/layout/listReorder.tsx`. The mechanic matches the titlebar buttons.
  The dragged row leaves its slot, a borderless placeholder marks the drop slot, an icon preview
  follows the pointer, Escape cancels and the post-drag click is suppressed. Lists opt in with
  `data-reorder-list` on the container and `data-reorder-item` with `data-reorder-kind` on rows.
  Rows start drags through `useListReorderDrag`, and gaps are rendered with
  `ListReorderPlaceholder` / `ListReorderZonePlaceholder`. Do not add a second reorder look.
- **Error surfaces** use `ErrorBox` for tone, title, message, actions and collapsible details, and
  `ErrorDetails` for collapsible raw text and copy from `src/ui/`. A failure of something the
  panel is displaying uses a persistent bottom-right notification through ErrorBox. A transient action result uses Toast in the same shared notification region. The global error page remains full-page. Keep retry, details, dismissal and modal keyboard access.
  Bare `role="alert"` blocks are not acceptable.
  AI reply failures stay in their transcript through `ErrorBox placement="inline"`. Tool cards keep their status and stored result without footer errors or automatic failure notifications. Explicit result review expands the reason and output inside the card, never in the notification region. Routine repository discovery and operation failures use timed bottom-right informational notifications with details and recovery. Persistent error notifications are reserved for failures that prevent continued use. Loading history and approval outcomes never automatically publish notifications.
- **Settings option groups** use the `Select` dropdown from
  `src/ui/fields/Select.tsx`.
- **Connection authentication** uses the shared `SegmentedControl` for its four explicit modes. Editable tag pills use `TagInput`. Text fields use the shared field variant instead of local input styling.
- **Hover hints** go through `data-tip` and `src/ui/feedback/TooltipLayer.tsx`. It renders one
  themed bubble. Components do not set `title` because the OS tooltip cannot be styled.
  Icon-only controls keep an `aria-label` as their accessible name.
- **Multi-select menus** use `src/ui/menus/CheckboxMenu.tsx`. Toggling keeps the menu open.
  It closes only when an outside press or Escape removes focus.
- **Menu hierarchy and colors** - color palettes in action menus always appear directly below the actions
  in the shared footer, never in a submenu. Use a meaningful submenu for multiple related
  choices. Keep single destinations and switches directly accessible, without a generic Settings parent.
- **One implementation per surface** - local and SSH file panels share the `FileOps`
  interface plus `filePanelConfig`. View code must not branch on the target or bypass the
  interface as required by rule 24 in `docs/zh/development-rules.md`.

## Architecture in one screen

```
PTY output -> Rust StreamScanner (src-tauri/src/terminal/scan.rs, synchronous)
           -> SessionController (src/features/terminal/services/pipeline/sessionController.ts,
              3-scene state machine, one per tab/pane)
           -> offscreen xterm per block, rendered as real DOM by TerminalBlockList
```

- `src/core/terminal/events.ts` mirrors the Rust `ScanEvent` as `DispatchEvent`.
- Domains: `src/features/agent` holds stream, tools, permissions, MCP, context and memory.
  `src/features/chat` holds AiBlock, ToolRunCard, Markdown and PanelChat. Other domains are
  `src/features/settings`, `src/features/ssh`, `src/features/files`, `src/features/search`,
  `src/features/terminal` and `src/features/workspace`.
- Infrastructure: `src/platform/` holds Tauri IPC, PTY, fs and shells. `src/ui/` holds
  business-agnostic components. Other modules are `src/config/`, `src/utils/`, `src/i18n/`, `src/test-utils/`.
- `src-tauri/src/shell_integration.rs` owns the OSC 133/7 shell hooks.

## Testing

- Every feature gets vitest unit tests in the owning `__tests__/` directory.
- Every interactive feature gets Playwright e2e in `e2e/`. Tauri and Anthropic mocks live in
  `e2e/tauri-mock.ts`, and the suite runs with a single worker. Its dev server takes `PW_PORT`,
  default 1421, so parallel worktrees never shut down each other's server.
- Assert user-visible behavior such as labels, test ids and persisted settings. Coverage gates: 80%
  statements/functions/lines, 75% branches.
- When a refactor moves markup, either keep the existing hooks such as `data-testid`,
  `data-tab-row-id`, `data-tab-group` and ARIA labels, or update every spec in the same commit.

## Diagnosing runtime problems

The app records structured diagnostics. Read what is already recorded before asking for a
reproduction, a hand-run probe or a log by hand.

- `%LOCALAPPDATA%\com.vrykell.app\logs\diagnostics-<YYYYMMDDTHH>.jsonl` - IPC calls, PTY writes,
  scan events, terminal input, scene changes and block transitions, each with a timestamp and a
  `sequence` number. The name carries the UTC hour, so a new segment starts every hour. The newest
  24 segments are kept up to a 256 MB total, and older ones are pruned.
- `%APPDATA%\com.vrykell.app\diagnostics.json` holds the `autoSave` flag. Its state belongs to
  the machine. Check the records that already exist instead of turning auto-save on again for
  every run.
- Only metadata is recorded under rule 37. Command text, terminal output and key payloads are
  redacted. When a question needs something the log cannot give, add a stable
  `terminalDebug(...)` marker in the same commit as the fix, then read the log again.

## Workflow

1. Read the owning feature and the shared component before adding code. Read
   `docs/zh/security-model.md` as well when the change touches IPC, rendering or third-party
   integration.
2. When something fails at runtime, read the app's own diagnostics first, as listed above.
   Ask for a reproduction only when the log cannot answer the question.
3. Small focused commits. Use an English subject with the `feat:` / `fix:` / `test:` / `refactor:` /
   `docs:` prefix, details as body bullets.
4. New features update the test checklist in `docs/zh/feature-spec.md` and its mirror `docs/en/feature-spec.md`.
5. Definition of done. Typecheck, unit tests and the architecture guard are green. E2e covers
   touched interactions. No dead code, unused imports or commented-out blocks remain. Every comment
   you wrote or edited is English and brand-free, and so are your doc changes and commit messages
   under constraint 3, while user-visible copy stays Chinese.
6. Edit source files with the edit tool. Never rewrite file text through shell redirection,
   `Set-Content` or whole-file regex scripts. This is rule 53. PowerShell's default encoding has
   broken files twice. The shell is for reading, searching and git.

## Deep references

- `AGENTS.md` - the always-on summary of these rules. Codex and other agents read it first.
- `docs/zh/development-rules.md` and its mirror `docs/en/development-rules.md` - the numbered rule
  book. This skill and that file must agree.
- `docs/zh/security-model.md` and its mirror `docs/en/security-model.md` - the seven defences, the two
  things that cannot be done, and the checklist every new IPC command, rendering path or
  third-party integration must answer. Read it before ACP work.
- `docs/zh/architecture.md` - pipeline and module detail.
- `docs/zh/feature-spec.md` - feature specifications and test checklist.
- Docs are bilingual with Chinese in `docs/zh/` and English in `docs/en/`. Keep both in sync when editing.
