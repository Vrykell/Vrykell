# AGENTS.md

## Project Overview

Tauri 2 desktop app: React 19 + TypeScript frontend, Rust backend. Terminal-first UI with AI chat integration using Anthropic BYOK. User-visible copy lives as English strings in code with Chinese entries in the i18n catalog.

## Quick Commands

```bash
npm install          # Install dependencies
npm run dev          # Frontend dev server (port 1420, strict)
npm run tauri dev    # Full Tauri app with hot reload
npm run build        # tsc + vite build
npm run test         # vitest run (unit tests)
npm run test:e2e     # playwright test (e2e; dev server port from PW_PORT, default 1421)
cargo test           # Rust backend tests (src-tauri/)
npx tsc --noEmit     # typecheck only
npm run check:architecture  # import boundaries + IPC command registry guard
```

macOS builds `libssh2` + OpenSSL from source for SSH, without Homebrew or system OpenSSL.
Xcode Command Line Tools, Perl and Make are required. Install them with `xcode-select --install`.

## Critical Constraints

For each reference-based feature, trace its entry point, component, and underlying data flow in the supplied source before implementing it. Record the source locations and the behavior being matched.

Inspect the closest existing UI and reuse its components, spacing, input, menu, hover, and focus patterns. Extend or extract existing code instead of inventing another visual treatment. Review narrow and wide layouts in the running UI.

Color palettes always sit directly below actions in the shared menu footer. Use meaningful submenus for multiple related choices. Keep single settings destinations and switches directly accessible without a generic Settings parent.

Persistent failures use shared bottom-right notifications through `ErrorBox`, retaining retry, details, dismissal and modal keyboard access. Ordinary action results use `Toast` in the same region. Only the global error page stays full-page.

1. **No custom terminal emulator.** Use xterm.js for all VT/ANSI parsing. It stays invisible and handles PTY and parsing only.
2. **No regex lookbehind.** macOS WKWebView rejects `(?<=...)` and `(?<!...)`.
3. **i18n for user-visible text.** Never hardcode user-visible Chinese in code. Write the string in English and add its Chinese entry to the i18n catalog in `src/i18n`. Code comments in new or edited code are English, use generic terms and carry no brand names. The same ban covers docs and commit messages. Model and agent-harness names are exempt.
4. **TypeScript strict.** Keep zero errors and avoid `any`.
5. **Theme variables only.** Colors come via `theme.css`, ANSI excepted. Animations are 100 ms or slower.
6. **Independent implementation.** Never copy third-party source.
7. **Component icons only.** Use shared icon components, never text glyphs or native disclosure markers as interface icons.

## Conventions Skill

The project skill holds the full agent-facing rule set. It covers shared components, the
architecture map, testing and commit rules, and the definition of done. Its copies live here.

```
.agents/skills/vrykell-conventions/SKILL.md    # canonical (Command Code + Codex)
.claude/skills/vrykell-conventions/SKILL.md    # bridge for Claude Code, frontmatter kept in sync
```

Load it before non-trivial changes. `docs/zh/development-rules.md` is the numbered rule book and
stays the source of truth. Its English mirror is `docs/en/development-rules.md`. Keep the skill
and that file consistent when rules change.

## Testing Requirements

- **Every feature needs unit tests.** Write them in the owning `__tests__/` directory using vitest.
- **Interactive features need e2e.** Write them in `e2e/` using Playwright. `tauri-mock.ts` mocks Tauri and Anthropic, and the suite uses a single worker.
- **Run before commit.** Run `npx tsc --noEmit && npm run test && npm run check:architecture`. Add `npm run test:e2e` or `cargo test` when the change can touch them.

## Diagnosing Runtime Problems

The app records structured diagnostics. Read them before asking for a reproduction.
Diagnostics live in `%LOCALAPPDATA%\com.vrykell.app\logs\diagnostics-<YYYYMMDDTHH>.jsonl`. The
name carries the UTC hour, so segments rotate hourly and the newest 24 / 256 MB are kept. The
`autoSave` flag lives in `%APPDATA%\com.vrykell.app\diagnostics.json`. Only metadata is recorded.
Command text, terminal output and key payloads are redacted. When a question needs something the
log cannot give, add a stable `terminalDebug(...)` marker and read the log again.
See rules 36-41 in `docs/zh/development-rules.md`.

## Architecture

```
PTY output -> Rust StreamScanner (src-tauri/src/terminal/scan.rs)
           -> SessionController (3-scene state machine, one per tab/pane)
           -> offscreen xterm per block, rendered as real DOM
```

Key files: `src-tauri/src/terminal/scan.rs`, `src/core/terminal/events.ts`,
`src/features/terminal/services/pipeline/sessionController.ts`,
`src-tauri/src/terminal/pty.rs`, `src-tauri/src/shell_integration.rs`.

Domains: `src/features/agent` (stream, tools, permissions, MCP, context, memory),
`src/features/chat`, `src/features/settings`, `src/features/ssh`, `src/features/files`,
`src/features/search`, `src/features/terminal`, `src/features/workspace`.

Layers: `src/app` owns bootstrap, providers and root layout. `src/platform` owns Tauri IPC, PTY, fs and
shells. `src/core` owns cross-domain contracts. `src/ui` owns business-agnostic components.
`src/config`, `src/utils`, `src/i18n` and `src/test-utils` hold shared modules. `src-tauri/src` is the Rust backend.

## Commit Convention

Use English commit messages for the subject and body, with the prefix `feat:` / `fix:` / `test:` / `refactor:` / `docs:`. Keep commits small and focused.

## Documentation

Docs are bilingual. Chinese lives in `docs/zh/` and English in `docs/en/`. Keep both in sync when editing.

- `.agents/skills/vrykell-conventions/SKILL.md` - project conventions skill to load first
- `docs/zh/architecture.md` - detailed architecture, mirrored in `docs/en/architecture.md`
- `docs/zh/development-rules.md` - numbered development rules and source of truth, mirrored in `docs/en/development-rules.md`
- `docs/zh/security-model.md` - the security model, its defences and the checklist every new IPC command, rendering path or third-party integration must answer, mirrored in `docs/en/security-model.md`
- `docs/zh/feature-spec.md` - feature specifications and test checklist, mirrored in `docs/en/feature-spec.md`
- `docs/images/` - current product screenshots used by the READMEs and feature docs
