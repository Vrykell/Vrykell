<div align="center">

<h1><img src="public/app-icon.svg" width="42" align="absmiddle" alt="" /> Vrykell</h1>

带 SSH 客户端和代码编辑器的跨平台终端

**[下载最新版](https://github.com/Vrykell/Vrykell/releases/latest)** &nbsp; · &nbsp; [国内镜像](https://atomgit.com/Vrykell/Vrykell) &nbsp; · &nbsp; [从源码运行](#开始使用) &nbsp; · &nbsp; [English](README.md)

<p>
  <a href="https://www.producthunt.com/products/vrykell?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-vrykell"><picture><source media="(prefers-color-scheme: dark)" srcset="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1300533&amp;theme=dark"><img src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1300533&amp;theme=light" alt="Vrykell 在 Product Hunt" width="250" height="54" /></picture></a>
  <a href="https://atomgit.com/Vrykell/Vrykell"><img src="https://atomgit.com/Vrykell/Vrykell/star/new_badge.svg" alt="AtomGit Star" /></a>
</p>

<a href="docs/images/hero-workspace-zh.png"><img src="docs/images/hero-workspace-zh.png" width="1600" alt="编辑器、终端和对话三栏分屏" /></a>

<sub>Windows x64 &nbsp; · &nbsp; macOS (Apple silicon / Intel) &nbsp; · &nbsp; Linux x64</sub>

</div>

一个标签页最多放四个窗格。终端、文件、Git 差异和对话可以混排。把标签拖到另一个窗口时，正在运行的命令会继续执行。

<a href="docs/images/feature-completion-zh.png"><img src="docs/images/feature-completion-zh.png" width="49%" alt="用方向键预览历史命令，按 Tab 填入" /></a>
<a href="docs/images/feature-git-zh.png"><img src="docs/images/feature-git-zh.png" width="49%" alt="对照文件差异，选择要暂存的改动" /></a>

- **终端**　经典模式保留连续输出。块模式按命令分隔输出，可以单独重跑、复制或删除一个块。
- **补全**　用上下键选择候选，按 `Tab` 填入，按 `Esc` 收起。
- **[SSH](docs/zh/ssh-profiles.md)**　支持跳板机、SFTP 和端口转发。
- **[AI](docs/zh/application-tools.md)**　按需配置自己的模型，或通过 ACP 连接外部 Agent。

<details>
<summary>更多截图</summary>

<a href="docs/images/feature-classic-zh.png"><img src="docs/images/feature-classic-zh.png" width="49%" alt="经典终端" /></a>
<a href="docs/images/scenario-remote-zh.png"><img src="docs/images/scenario-remote-zh.png" width="49%" alt="远程会话" /></a>
<a href="docs/images/single-ai-zh.png"><img src="docs/images/single-ai-zh.png" width="49%" alt="AI 对话" /></a>
<a href="docs/images/theme-light-zh.png"><img src="docs/images/theme-light-zh.png" width="49%" alt="浅色工作区" /></a>

截图使用示例数据，界面可能与已发布版本略有不同。

</details>

## 开始使用

从源码运行需要 Node.js 22.12+、稳定版 Rust 和[桌面构建依赖](https://v2.tauri.app/start/prerequisites/)。

```bash
git clone https://github.com/Vrykell/Vrykell.git
cd Vrykell
npm ci
npm run tauri dev
```

向 `dev` 提交 PR。 [贡献指南](CONTRIBUTING.md) · [功能清单](docs/zh/feature-spec.md) · [架构](docs/zh/architecture.md) · [安全政策](SECURITY.zh-CN.md)

本项目在 [AtomGit](https://atomgit.com/Vrykell/Vrykell) 提供国内镜像，方便中国大陆用户更快地访问仓库和下载发行版。

[Discord](https://discord.gg/kfxmbjbz) · [QQ 群 1130135497](docs/images/community-group.jpg) · [Product Hunt](https://www.producthunt.com/products/vrykell)

---

© 2026 Vrykell contributors · [Apache 2.0](LICENSE) · [NOTICE](NOTICE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [许可说明](docs/zh/licensing.md)
