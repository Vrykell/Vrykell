<div align="center">

<h1><img src="public/app-icon.svg" width="42" align="absmiddle" alt="" /> Vrykell</h1>

A cross-platform terminal with a built-in SSH client and code editor

**[Download](https://github.com/Vrykell/Vrykell/releases/latest)** &nbsp; · &nbsp; [Mirror](https://atomgit.com/Vrykell/Vrykell) &nbsp; · &nbsp; [Build from source](#get-started) &nbsp; · &nbsp; [简体中文](README.zh-CN.md)

<p>
  <a href="https://www.producthunt.com/products/vrykell?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-vrykell"><picture><source media="(prefers-color-scheme: dark)" srcset="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1300533&amp;theme=dark"><img src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1300533&amp;theme=light" alt="Vrykell on Product Hunt" width="250" height="54" /></picture></a>
  <a href="https://atomgit.com/Vrykell/Vrykell"><img src="https://atomgit.com/Vrykell/Vrykell/star/new_badge.svg" alt="AtomGit Star" /></a>
</p>

<a href="docs/images/hero-workspace-en.png"><img src="docs/images/hero-workspace-en.png" width="1600" alt="Editing a file, running a build and reviewing it with an agent" /></a>

<sub>Windows x64 &nbsp; · &nbsp; macOS (Apple silicon / Intel) &nbsp; · &nbsp; Linux x64</sub>

</div>

A tab holds up to four panes in any combination of terminals, files, Git diffs and chats. Dragging a tab between windows keeps its processes running.

<a href="docs/images/feature-completion-en.png"><img src="docs/images/feature-completion-en.png" width="49%" alt="Preview a previous command with the arrow keys and insert it with Tab" /></a>
<a href="docs/images/feature-git-en.png"><img src="docs/images/feature-git-en.png" width="49%" alt="Compare files and stage changes" /></a>

- **Terminal** — Classic mode keeps a continuous scrollback. Block mode groups output by command. Rerun, copy or delete individual blocks.
- **Completion** — Use the arrow keys to select a suggestion, `Tab` to insert it and `Esc` to dismiss the list.
- **[SSH](docs/en/ssh-profiles.md)** — Jump hosts, SFTP and port forwarding.
- **[AI](docs/en/application-tools.md)** — Optional. Configure your own model or connect an external agent over ACP.

<details>
<summary>More screenshots</summary>

<a href="docs/images/feature-classic-en.png"><img src="docs/images/feature-classic-en.png" width="49%" alt="Classic terminal" /></a>
<a href="docs/images/scenario-remote-en.png"><img src="docs/images/scenario-remote-en.png" width="49%" alt="Remote session" /></a>
<a href="docs/images/single-ai-en.png"><img src="docs/images/single-ai-en.png" width="49%" alt="AI chat" /></a>
<a href="docs/images/theme-light-en.png"><img src="docs/images/theme-light-en.png" width="49%" alt="Light workspace" /></a>

Screenshots use sample data and may differ from the latest release.

</details>

## Get started

Build from source with Node.js 22.12+, stable Rust and the [desktop prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
git clone https://github.com/Vrykell/Vrykell.git
cd Vrykell
npm ci
npm run tauri dev
```

Open pull requests against `dev`. [Contributing](CONTRIBUTING.en.md) · [Features](docs/en/feature-spec.md) · [Architecture](docs/en/architecture.md) · [Security](SECURITY.md)

The [AtomGit mirror](https://atomgit.com/Vrykell/Vrykell) provides faster access to the repository and release downloads for users in mainland China.

[Discord](https://discord.gg/kfxmbjbz) · [QQ group 1130135497](docs/images/community-group.jpg) · [Product Hunt](https://www.producthunt.com/products/vrykell)

---

© 2026 Vrykell contributors · [Apache 2.0](LICENSE) · [NOTICE](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Licensing](docs/en/licensing.md)
