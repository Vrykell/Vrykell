# Security model

## Thread operations

Thread branching copies already redacted records in a database transaction. A provider fork requires the negotiated capability and a distinct returned session identity. Children use a fresh conversation and tool permission scope. Model-requested analysis children have no tools or memory lookup.

Local workspace checkpoints keep bounded before and after images in native memory. The renderer receives an opaque key and relative filenames. Restore accepts only that key, checks the affected paths against the captured directory, and compares file contents and permissions before writing. Concurrent turns in overlapping directories invalidate capture. These commands are absent from the model tool catalog.

## Window shell actions

The main window gains native resize dragging and always-on-top capabilities for its shared titlebar menu. Actions target the current window only. Close retains the existing unsaved-work guards. No new application command, filesystem access, network source, rendered HTML or terminal input is introduced.

## External session folders and images

The read-only `acp_workspace_root` command returns the application-owned default workspace path and prepares that directory. It accepts no caller-supplied path. A session without an explicit project starts in its own new folder. This prevents accidental project inheritance, but does not sandbox the external process. Attachments reuse the existing picker/drop grants and application-owned storage. Image prompts require the capability advertised by the agent, bounded image blocks and a separately bounded outbound frame. Inbound and replay limits stay unchanged. Closing or cancelling a session invalidates pending attachment reads, and failed reads retain the composer draft. No capability, CSP origin, arbitrary read or authorization grant is added.

Local ACP transcript retention adds four application-database commands for save, list, read and delete. The store is application-owned SQLite. It holds at most 200 rows, 16 MiB per transcript and bounded metadata. Recognizable secrets are redacted, and the list path returns metadata only. It grants no file, process or network authority. Native conversation records already cross the same renderer/database boundary. No capability, CSP origin or path scope is broadened. Database round-trip, redaction, pruning and reload tests cover the boundary.

## External execution context

External tool initialization and descriptions explain the distinction between the agent host and the explicitly selected application terminal. Successful terminal reads return bounded host, directory, shell and user-provided notes captured for that turn. Only host/user/port metadata is copied. Authentication fields are excluded. Notes remain untrusted context and grant no permissions. Missing-target and remote/local file mismatches return distinct guidance without selecting a terminal, establishing another connection or changing tool permissions. Native authorization, captured-target ownership and diagnostic redaction remain unchanged. No IPC commands, capabilities or content sources are added.

## Conversation turn and transport limits

Local tools share per-turn serialized execution. A refusal or an unanswered question closes queued and later calls in that turn. Each subsequent user message starts a new scope. Native policy, confirmations and execution leases still apply. External protocol frames and replay buffers have explicit size limits and bounded queues. Replay is consumed while its response is pending. Turn completion follows already received content, and a failed history load cannot inject its partial transcript into a replacement session. Request identifiers retain their original types. These changes add no commands, capabilities, file grants or network sources. Independently configured external tools remain outside this adapter's control.

## Signed stable updates

The main window alone receives check, download, install and restart capabilities. The platform adapter uses a fixed HTTPS release feed and fixed project links. User inputs cannot supply updater endpoints or public keys. The native updater verifies each downloaded artifact against the embedded public key before installation becomes available. Release notes render as bounded plain text. Prerelease versions are rejected even if the feed returns one. No check, download or installation runs automatically at startup.

Installation requires confirmation and the existing unsaved-document guard, then closes terminal sessions and flushes diagnostics before native installation. Retry after a restart failure never reinstalls. The private signing key stays outside the repository and renderer, protected locally and supplied only to release jobs through an encrypted repository secret. The manual release workflow validates aligned stable versions, keeps artifacts in a draft until all four signed platform entries are present, rejects replacing a published release and publishes only when requested. This adds no file grants or renderer content sources. Update and process permissions are privileged main-window capabilities. Existing content isolation remains required.

Local memory uses scoped, expiring records and bounded retrieval. Legacy files remain pending and never enter prompts wholesale. Shared privileged UI operations consume single-use leases at the dispatch boundary. Interface leases bind the native webview and exact payload. Dedicated tool leases retain their authorization path. Tool-to-command mappings are validated, and complete tool results/leases are excluded from diagnostics. No new network service, model, capability or CSP origin is added. The main renderer remains trusted. An interface lease is not a physical user gesture or isolation within one webview. See §5 for lifecycle and remaining limits.

Conversation streams run concurrently under separate owner IDs, cancellation controllers, queues and approval scopes. Existing terminal busy guards still reject conflicting command execution. The model proxy marks only failures while establishing a request as potentially retryable. The client never replays a started response or a whole tool turn. Retries retain the same validated endpoint and credential path, use a bounded abortable delay, and add no IPC command or capability.

Empty starter panes use a validated boolean marker in layout metadata. Explicit history restoration recreates them through existing resource owners. It never restores commands or missing nonempty conversation content. Remote starters require an existing saved connection and retain the standard authentication path. No credential, capability or execution policy changes are introduced.

## Foreground-bound terminal paste

Clipboard text, native paste events and image-paste keys retain their original session, terminal surface, running block and input modes across clipboard reads and confirmation. Text encoding still uses the existing terminal parser. Pasted input carries a native epoch. Command/prompt markers and alternate-screen transitions invalidate it before output batching, and the webview compares its last observed epoch with native state before sending. Each queued paste chunk checks its owner. The backend checks again after acquiring the writer lock and between bounded partial writes. Newline keys travel separately from preceding text. Foreground completion cancels queued input without replaying its tail into the command composer or next prompt. Diagnostics contain only cancellation metadata.

`pty_input_epoch` reads an existing session's counter and grants no execution, file or network authority. The optional epoch on `pty_write` only restricts an existing write. The ordinary keyboard path retains its existing authorization. Unit, native partial-writer and browser tests cover exits during a running block, manual fullscreen and an alternate-screen application, plus stale confirmations and delayed clipboard reads.

This is cancellation at observed input boundaries, not process isolation. Bytes already accepted by the system's terminal input buffer cannot be withdrawn. A program or shell that supplies no supported lifecycle marker cannot provide the same boundary evidence. Bracketed paste alone is not an acknowledgement that an application consumed text. Tests must not claim that an already accepted byte can never reach a subsequent reader.

## Session-owned application tools

The internal tool adapter uses authenticated, ephemeral loopback framing and a standard-input/output helper. Tokens remain in the child environment. Each external connection owns its catalog allowlist, active-turn generation and pending result identifiers. Initialization and replay cannot execute tools. Only the main window can answer `acp_app_tool_result`, and results are size-limited and correlated to a live request. Existing tool implementations retain backend policy, path grants, native confirmation and single-use leases. Terminal targets are explicit and fixed for a turn. Remote targets cannot invoke local file tools. Cancellation clears pending approvals and questions, and late approvals cannot execute. No credentials, arbitrary IPC dispatch, public listener or new CSP origin is exposed. See `application-tools.md` for boundaries and tests.

> Readers: **read this page before adding any feature to Vrykell**, especially when integrating
> third-party code (MCP servers, skills, external harnesses) or adding a new IPC command.
> Companion documents: `application-tools.md` (session tool boundaries), `architecture.md` (layering).
> Last updated 2026-10-30.

## Reference-only compositions and tool recovery

Within a request, terminal command calls execute in submission order before authorization and PTY writes. A denied, cancelled or unconfirmed command prevents queued successors from writing. An unconfirmed command lifts its soft boundary for a newly submitted command only after the terminal is confirmed ready again. Calls already queued at the boundary stay blocked. Completed nonzero diagnostics do not poison the queue. The existing busy guard still protects against human or independent callers. Cancellation never kills the live process.

`save_workspace_history` accepts bounded, versioned layout references with whitelisted member fields. It rejects content-bearing payloads, invalid layouts and attempts to overwrite terminal rows. Writes are atomic historical metadata, not startup process records. The additive metadata migration retains existing rows. Source and split filtering use indexed flags maintained on writes. `get_conversation` validates its identifier and performs one parameter-bound metadata lookup without loading messages. Neither command expands file access, network origins, capabilities, CSP or execution privileges.

AI tool denials end tool access for the current turn, including further questions. Explain the result once and finish the reply. The next user message gets a fresh recovery scope. Native confirmation and authorization leases remain required. Interpreter or encoding substitutions never grant permission. Window focus does not skip or reject native confirmation. Unanswered prompts still time out and late approvals cannot execute. Remote tool contexts reject local filesystem access even at execution time. Tool failures and approval outcomes remain stored in the transcript without automatic notifications. Explicit result review expands the reason and stored output inside the card without tool footer errors. Only registered tools are callable. Policy-disabled tools are named in the prompt, and a model call to an unavailable tool becomes an inline note instead of an error card. Terminal readiness reports distinguish busy, ready, interactive and unknown. A quiet screen is not completion evidence, while a retained late completion marker is. Diagnostics continue to omit commands, outputs and credentials.

`ask_user` is bounded in-memory interaction, not privileged execution or approval. At most one question is opened per turn. The answered question is removed from subsequent tool choices, and repeated or paraphrased requests cannot open another card. A skipped or cancelled question ends tool continuation. Requests bind to a conversation and call, support cancellation and expire after fifteen minutes. Answers never create grants. Pending callbacks are not persisted. Hidden leaked control syntax is never executed. This adds no IPC, filesystem or network authority.

## 1. Threat model: who can influence what

Structured external questions advertise form elicitation only when the native handler is present. Forms bind to the receiving connection and its live agent session. Unsupported setup scopes and URL requests are declined. Flat schemas, fields, choices, pending requests and answer sizes are bounded. Native validation retains typed values, checks required fields and constraints, rejects unknown answers and credential fields, and compiles patterns with a bounded linear-time engine. Answers are one-shot. Timeout, stop, close and transport loss release pending state. Questions never create execution grants. Diagnostics record lifecycle identities and status only, without schemas, questions or answers.

External child processes inherit explicit harness proxy settings first, then process proxy settings, then the enabled manual desktop proxy on Windows. Local bridge hosts always bypass configured proxies. Environment changes apply only to the child. Credentials and proxy URLs are not logged. Automatic proxy scripts are not evaluated by this fallback.

| Input source | Trust level | What it can reach |
| --- | --- | --- |
| The user (keyboard, panels, settings) | Authority | Everything. The terminal is arbitrary code execution, which is the product |
| Model output, this app's agent | **Untrusted content** | The rendering path via Markdown and tool arguments constrained by approvals and leases |
| Fetched pages, search snippets, skill text, MCP tool results | **Untrusted content** | The same, and the prompt-injection entry point where content may say "send X to Y" |
| Remote SSH hosts | **Untrusted content** | Terminal output and remote file names. Sessions are persisted and rendered again |
| Third-party harnesses, ACP integrated | **A program the user adds** | Its own process rights cannot be stopped. Operations through the capabilities we advertised can be stopped |
| A fully compromised renderer | Worst case | Everything the UI can do, including typing into the PTY. See §3 |

In one line, we protect against untrusted content becoming a rendering-layer or
execution-layer instruction, and require a confirmation for dangerous operations that the page cannot forge.
The renderer itself and the programs the user installs remain outside this protection model.

## 2. The security lines of defence (state, evidence, verification)

| Line | State | Evidence | How it is verified |
| --- | --- | --- | --- |
| No Node in the renderer | ✅ Tauri by construction. The renderer has no direct filesystem access, everything goes through IPC | `src-tauri/tauri.conf.json` | Structural |
| Explicit IPC with a capability list | ✅ Only `core:default` + dialog/drag/clipboard/opener + window controls, plus application-owned commands | `src-tauri/capabilities/default.json` | Changing the list means updating the docs |
| Per-command authorization leases | ✅ The four gated commands `read_file_text`/`write_file_text`/`edit_file_text`/`fs_search` must present a **single-use lease bound to the command plus an argument digest** or fail closed | `src-tauri/src/agent/permissions.rs` | The lease cases in `cargo test --lib` |
| Unforgeable confirmation for dangerous work | ✅ A hit on a dangerous command, a credential path or a durable write raises a **native system dialog**. Window focus does not bypass the dialog or cause an automatic refusal. Approval cards have a deadline | the same file | cargo tests + e2e `approval-timeout` |
| Authorization granularity | ✅ Level table of allow/ask/deny, **per-shape session approval** so `npm run` opens that kind only, and danger rules decided before any grant | the same file | cargo shape-derivation cases + e2e `approval-shape` |
| Path grants, arbitrary reads closed | ✅ Commands that hand file *contents* to the page, such as attachment import, only accept a path an **operating-system gesture** produced. A grant registry in Rust lives in `files/grants.rs`, persisted to `~/.vrykell/approved-paths.json`. Pickers run through our `pick_path`, since only Rust opening the dialog knows the choice came from the user, and drops are recorded from `WindowEvent::DragDrop`. The app's own directories such as attachments and skills need no gesture. The unused `read_image_data_url` command is gone | `files/grants.rs`, `lib.rs` | cargo tests (granted file, granted directory, app-owned directory, everything else refused) |
| Rendering hygiene | ✅ Markdown enables no raw HTML, bare URLs are not linkified, remote images degrade to text, and links never navigate the app window but go to the system browser. Terminal, command-block and SSH screen snapshots all pass through `sanitizeOutputHtml`, allowing only `<span>` with safe styles plus `<br>`, under a threat model that includes a tampered local database | `Markdown.tsx`, `sanitizeHtml.ts`, `TerminalPanel.tsx` | vitest (links, snapshot sanitizing) + e2e `chat-links` |
| CSP and resource scope | ✅ Production CSP: `default-src 'self'`, `script-src 'self'` (Tauri's own injected scripts are hash-allowed), `style-src 'self' 'unsafe-inline'` (React inline styles need it), `object-src 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, images only self/data/asset, connect only ipc. The development exceptions (HMR websocket, inline scripts) live in `devCsp` only | `src-tauri/tauri.conf.json` | After `npm run build`, `dist/index.html` has no inline script. CSP changes need an app restart |
| Secrets and credentials | Platform-dependent storage: the system credential store on macOS, per-user encryption on Windows, and **plaintext** `~/.vrykell/secrets.json` on Linux and other platforms, with directory mode `0700` and file mode `0600`. File permissions are not encryption. **Model requests are proxied in Rust so stored keys are not returned to the renderer**. Attachment reads are confined to the attachments directory. Do not sync or share the plaintext credential file. | `secret.rs`, `files/fs.rs` | Native credential tests. Inspect storage permissions and confirm `config.json` holds no key |

## 3. Two things that cannot be done, stated plainly

1. **Real isolation is out of reach**: the UI must drive the PTY, since the terminal is the product, so a
   compromised renderer already means arbitrary command execution as the user. No IPC split or move of
   the agent out of the webview changes that. Our goal is therefore to shrink what a
   compromise is worth, not to prevent the compromise.
2. **Caller identity is currently empty**: the agent and the UI are both JavaScript in the same
   webview, so the backend cannot tell them apart. It is technically possible, since Tauri injects the
   calling webview into a command signature and the page cannot forge it, but with a single webview
   it would buy nothing. When a second webview appears, such as an ACP harness session UI, add
   command namespaces, per-caller authorization and leases bound to a `webview_label`
   in the same batch.

## 4. Checklist for every new feature (each PR should answer these)

1. **New IPC command**: is it gated by a lease or policy? Is it in the gated-command list? Could it
   become a new entry point for reading, writing or executing any path?
2. **New rendering path**: is something else being pushed into the DOM as `innerHTML`? Can it go
   through Markdown or text instead? If it must be HTML, does it pass `sanitizeOutputHtml`?
3. **New content source** (third-party text, files, endpoints): is it untrusted content? Is it
   sanitized before rendering? Could it invite an external-link click? (Links always go through
   `Link`, which hands web links to the system browser.)
4. **New capability or resource**: does the CSP need relaxing? Does the `assetProtocol` scope need to
   grow? Does the capability list need an entry? All three answers belong in the PR description.
5. **New third-party code** (process, script, plugin): is it added explicitly by the user? Does the
   settings copy say that adding it is the authorization?
6. **New authorization**: does it reuse the existing chain (level table, shape grants, deadlines,
   danger rules), or invent a second one? An invented one needs review.
7. **Logging**: does new logging leak command text, output or secrets? (Diagnostics record metadata
   only.)
8. **Tests**: does this line of defence have a unit or e2e test? (See the last column of §2.)

## 5. Known gaps and their cost

| Gap | Cost |
| --- | --- |
| `opener`'s `open_path` scope is `**`. The file panel must be able to open any user file, by design and no worse than the PTY | — |
| Starting an external harness (`acp_handshake`) | A **documented class**, not a gap. It only starts a program the user **enabled** in `~/.vrykell/harnesses.json`, a probe **runs no tools** and every permission request is refused, and it does not widen the surface, since the same webview can already run anything through the PTY. The ACP settings section states that adding a harness is the authorization |
| Capability-based file access for the whole panel, where paths must come from a user gesture or the shell's cwd | 3–6 weeks, changes product semantics, still does not stop the PTY, so not doing it |
| Moving the agent out of the webview | 2–4 months in Rust or 2–4 weeks as a sidecar, still does not stop the PTY, so not doing it |

## Native dependency warnings (2026-10-30)

The lockfile advisory audit retains warnings instead of suppressing them. A successful audit means no entries classified as vulnerabilities by that database. It does not mean that all native dependencies are maintained or free of memory-safety problems.

- `glib 0.18.5` has the unresolved iterator-soundness warning [RUSTSEC-2024-0429](https://rustsec.org/advisories/RUSTSEC-2024-0429.html). The Linux toolkit dependency graph requires the `0.18` family. The fix starts at `0.20`. Adding a second version does not fix the existing toolkit. Follow the upstream runtime migration and validate the affected platform before claiming this issue resolved.
- Transitive `serial`, `proc-macro-error`, the `unic-*` family, `zbus_names`, `zvariant` and `zvariant_derive` have maintenance warnings. They come through terminal, native toolkit, rendering or system-integration dependencies. Review replacements when their owning dependency updates. These warnings remain visible in CI.
- The central advisory entry [GHSA-qwgh-2vcv-g2f7](https://github.com/advisories/GHSA-qwgh-2vcv-g2f7) matches `block-buffer 0.10.4`, while the [upstream advisory](https://github.com/RustCrypto/utils/security/advisories/GHSA-qwgh-2vcv-g2f7) specifies `>=0.11.0,<0.12.1`. Treat this as conflicting version metadata and recheck the affected range before changing the older dependency family. Do not describe a database match as a reproduced exploit.

Repeat the audit before each release. Dependency warnings, platform tests and the exact source revision belong in release validation. Source changes do not repair previously published installers.

## Saved connection extensions

Workspace foundation: pane transfer and deletion accept bounded, distinct identifiers and at most four pane references. Transfers require existing terminal-session owners and run in a database transaction. Values use bound SQL parameters. Deletion targets only selected pane content, including mapped legacy primary-pane rows. Snapshots validate scope, groups, tree shape/count, ratios and unique references before restoration. Parsing alone starts no process or file operation. Resource adapters reuse existing close guards and process cleanup. No file grant, capability, network origin, HTML interpretation or approval path is added. Transaction, malformed-input, sibling-preservation and live-host tests cover the boundary.

Independent forwarding adds three explicit lifecycle commands: start accepts only a saved connection identifier and a saved rule identifier, stop addresses that pair, and status returns only runtime metadata. The backend reloads and validates the saved endpoints and reuses existing authentication, proxy and strict host-key checks. The renderer cannot supply shell text or credential arguments. Loopback is the default bind address. A user-selected public listener exposes the configured network endpoint, so automatic start remains an explicit per-rule preference. Session and client counts, protocol handshakes and buffers are bounded. Stop, endpoint changes, profile deletion and application exit close the managed listeners. No CSP, capability or path scope is broadened. No new HTML rendering or diagnostic payload is introduced.

The proxy configuration commands validate profile identifiers, endpoint syntax, port ranges and credential sizes. Non-secret profiles are written atomically. Passwords stay in the existing platform credential store and are omitted from returned objects. The terminal helper uses a validated profile ID rather than credentials in command arguments. HTTP CONNECT and SOCKS5 headers, addresses and handshake duration are bounded, and destination host-key verification is unchanged. The initial proxy-authentication exchange is not encrypted by these protocols. Use trusted proxies on protected networks.

Remote environment values are sent as session options, never installed into the local process environment. Names, sizes, counts and control characters are validated independently in the UI and backend. Notes are byte-bounded user context, not policy or authorization. Diagnostics redact environment contents and both note fields. No capabilities or CSP origins are broadened. Protocol, argument, serialization and database round-trip tests accompany the full-page editor tests. See `ssh-profiles.md` for supported combinations and limitations.

## Endpoint migration and text operations

Detached tabs and groups transfer validated layouts and bounded buffers over targeted, in-process window events. A random one-use window label or transfer token identifies the handoff. The new window URL carries the source label. Payloads and drafts stay in memory and are omitted from diagnostics. The source retains its tabs until the destination is ready, and the source revisions are rechecked before committing. For terminals, a native command atomically reassigns up to 128 live sessions across at most 32 tabs after checking the owning window, input epochs, and destination. Input, resize, foreground signals, output, and cleanup are scoped to the current owner. A source window can request a bounded, expiring output journal for a PTY it owns. The move checks the output sequence and the input writer before changing ownership. The destination restores the validated terminal buffer and parses only the suffix after that snapshot with PTY replies disabled during replay. A missing suffix rejects the move and keeps the original PTY owner. Historical output passes through the existing sanitizer. A moved terminal stays excluded from another window's startup restore while its native session is alive. Native pointer tracking accepts a workspace caller and is limited to one gesture, at most 30 seconds. The temporary destination is a regular workspace window. It presents staged content with input disabled until ownership commits. External sessions reconnect only after commitment. The source controls cursor passthrough until the gesture ends. Pointer updates contain coordinates and a transient random gesture identifier. The transfer adds no filesystem, network, or content-rendering permissions.

A pointer drag over a same-process destination can conceal the source window. The source can settle its own short-lived restoration receipt. Cancellation, settlement or timeout releases the compositor state. The receiving strip uses its existing rendering and reorder code under the same CSP and window capabilities.

Each visit to a receiving strip uses a fresh transfer token. Leaving clears that visit's preview and restores the prior workspace selection. On release the receiver confirms that its prepared visit is still live before source ownership changes. A detached window must still be visible when the source commits. Terminals retain their source owner and external sessions wait for commitment. A temporary detached window reports only its local tab bounds to align it with the original pointer grip.

The existing credential-write command can copy a configured endpoint's key to a validated HTTP(S) endpoint of the same API family. It prefers an already configured destination key and never reveals plaintext to the renderer. The UI asks for explicit consent before reusing a key at a different origin. Cancellation leaves the original endpoint and key unchanged. Original credentials remain available for other configured models. Custom provider metadata contains no key material.

Fenced-code highlighting renders token slices as escaped text elements, never injected HTML. Unknown languages and oversized input remain plain text. Modal editor commands reuse existing save, picker, revision checks and close guards. Explicit force-close does not save a draft. Copy operators write only the text selected by the user to the existing system clipboard channel. No new native command, file grant, network origin or capability is added.

New local terminal processes read registered system/user executable search paths and merge them into the child environment. They never mutate the parent process environment or run a script to obtain paths. Inherited custom entries retain priority. This does not grant access to additional files or change remote environments.

## Completion requests

Classic completion reads the parsed input prefix at a recognized local prompt. Accepting a candidate queues a character edit bound to the native input epoch. Candidates containing control characters cannot be written to the terminal.

The new `shell_complete` command accepts only known shell identifiers, a bounded absolute working directory, bounded plain completion text and a valid cursor offset. PowerShell uses a resident helper. A constant script reads base64 JSON requests from standard input, so every request stays data rather than an executable script. Inputs, candidate counts, response sizes and per-query waits are bounded. A timeout or closed connection terminates the helper, which the next request rebuilds, idle helpers exit, and application exit closes them. bash/zsh keep short-lived children with closed standard input. Queries never enter the live terminal, and remote panes never query the local shell. Completion candidates live in memory for 20 seconds and are never written to disk. Diagnostics still redact completion text. This read-only discovery path adds no file-write grant, capability or CSP exception.

The read-only `history_page` command accepts bounded sizes, whitelisted source/sort values and length-bounded keyset cursors. SQL fragments come only from internal whitelists. Cursor values remain bound parameters. It returns metadata only and exposes no path, script or remote request. Diagnostics contain counts, cursor presence, success and separate lock/query timings, never cursor values or content. Mixed placement moves existing hosts within the same webview, adding no HTML interpretation, file grant, capability, process owner or approval path. Validated layout references cannot reopen files or start processes by themselves.

File metadata and mutations reuse authenticated file channels independently of terminal sessions and transfers. Retention is bounded to 32 idle channels and two per profile. Channels idle for 60 seconds are not reused. Binding includes the saved endpoint/options, a password digest and temporary-authentication revision. Profile edits/deletion, proxy changes and authentication clearing invalidate retention and prevent late returns from restoring old channels. Network operations and cleanup never hold the pool lock. Reused-channel read failures may reconnect once. Mutations are never replayed automatically. Host trust and authentication still run when a channel opens. No new IPC, file grant, capability or network origin is added. Diagnostics record reuse, success and timing only, without paths, contents or credentials.

Saved jump references are resolved by the backend from the existing connection database, with cycle detection and an eight-hop limit. Resolved credentials never serialize to the renderer. Each hop verifies its own host key before authentication. The destination handshake remains encrypted inside forwarding channels. Internal loopback socket pairs accept only their preconnected peer and close their listener before relaying. Each direction uses bounded buffers. Destination ownership cancels the relay chain, and profile/authentication changes invalidate retained channels and dependent forwards. The system client receives a temporary non-secret configuration that is removed when the terminal reader exits. Route resolution adds no capabilities, file grants, content sources or relaxed host trust. Input recovery writes fixed mode resets only to the existing terminal parser, never to the remote shell. Diagnostics contain mode flags without key payloads.

Before every backend handshake, supported host-key algorithms matching the endpoint's existing trust records are preferred in their original relative order. The trust library matches names, hashed names and explicit ports. RSA signature variants share the recorded RSA key identity. Remaining supported algorithms retain their order, and the negotiated key still passes the existing strict comparison before authentication. An alternative key type never bypasses an existing mismatch or writes a new trust record. Diagnostics record the negotiated algorithm and whether a known key type was preferred, without key material or credentials. Unit and isolated multi-key protocol tests cover endpoint matching, unknown hosts, unchanged trusted keys and real key changes.

Connection tests reuse the same host-key verification and never change trust implicitly. A first connection stops before authentication and asks the user to compare the SHA256 fingerprint of the exact endpoint that was reached, including a saved jump hop. Accepting records only that fingerprint and retests, cancelling records nothing. A changed key stays a hard failure. The warning names the failing hop plus the key type and fingerprint the server presented, offers no trust action and never overwrites the saved record. If the presented fingerprint cannot be read again, the warning says it is unavailable instead of reusing an earlier value. A test result remains bound to the host and port that produced it, and changing the target clears it. An empty username is rejected only after host-key verification, and an unreadable trust store is reported as a configuration failure rather than a network error. Tests expose no credentials and add no capability, file grant, CSP origin or content source.

Interactive service authentication extends the existing authentication command with a challenge channel and adds response/cancel commands scoped to the calling window and attempt identifier. The backend reloads the saved endpoint and route, binds the completion to its authentication revision and rechecks the route before retaining a session. At most 16 attempts run, each with a five-minute lifetime, 90 seconds per answer, 32 rounds and 16 fields per round. Instructions, field labels and answers have byte limits. Unknown host keys require explicit confirmation of the exact fingerprint on the live session. Mismatches never reach authentication. Remote prompts render as plain text. All response fields are redacted in frontend and backend diagnostics. Answers are not cached, serialized into profiles or replayed on reconnect. The authentication library owns transient answer buffers during the protocol call.

At most 64 temporary authentication entries are retained. Interactive entries own the authenticated transport. Files and monitoring share a bounded ten-second operation gate and five-second network timeout. Forwarding and transfer sessions cannot clone it or change its blocking mode. Profile edits, clearing authentication, proxy changes and dependent-terminal closure invalidate the retained transport. Closing runs outside the cache lock. Cancellation wakes pending challenges and prevents retaining a cancelled result. No network operation holds the authentication registry or cache lock. No CSP sources, file grants or terminal input paths are added. Unit, browser and isolated protocol checks cover owner/round validation, bounds, cancellation, trust, concurrent reuse and response redaction.

Endpoint credentials use an endpoint binding. Retained transports and in-flight completion checks use the full route binding. Flattening a hop does not invalidate its credential or revoke its own service transport. A bounded set of the latest 64 completion records retains only attempt/window identifiers, connection identifiers and revisions, allowing late cancellation to revoke exactly the published revision. Registry removal and completion publication are atomic. Cancellation is checked before authentication calls and between key candidates. Failed subsystems may be reopened or an empty channel opened to check transport health, without replaying a file operation or remote command. Actual transport loss still requires fresh authentication.
