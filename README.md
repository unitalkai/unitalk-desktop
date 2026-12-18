<p align="center">
  <a href="https://unitalk.ai">
    <img src="assets/logo.png" alt="Unitalk Logo" width="120" height="120">
  </a>
</p>

<h1 align="center">Unitalk Desktop </h1>

<p align="center">
  <b>The AI Collaborator that grows with your business. Powered by Hermes.</b>
</p>

<p align="center">
  <a href="https://unitalk.ai"><img src="https://img.shields.io/badge/Unitalk-unitalk.ai-0066FF?style=for-the-badge" alt="Website"></a>
  <a href="https://github.com/unitalkai/unitalk-desktop/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="License: MIT"></a>
  <a href="https://github.com/NousResearch/hermes-agent"><img src="https://img.shields.io/badge/Engine-Hermes%20Agent-blueviolet?style=for-the-badge" alt="Powered by Hermes"></a>
  <a href="https://unitalk.ai/home/marketplace/profils-metier"><img src="https://img.shields.io/badge/Store-Expertises%20M%C3%A9tier-FFD700?style=for-the-badge" alt="Marketplace"></a>
</p>

<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Lang-English-blue?style=for-the-badge" alt="English"></a>
  <a href="README.fr.md"><img src="https://img.shields.io/badge/Lang-Fran%C3%A7ais-0055A5?style=for-the-badge" alt="Français"></a>
  <a href="README.es.md"><img src="https://img.shields.io/badge/Lang-Espa%C3%B1ol-orange?style=for-the-badge" alt="Español"></a>
  <a href="README.zh-CN.md"><img src="https://img.shields.io/badge/Lang-%E4%B8%AD%E6%96%87-red?style=for-the-badge" alt="中文"></a>
  <a href="README.ur-pk.md"><img src="https://img.shields.io/badge/Lang-%D8%A7%D8%B1%D8%AF%D9%88-green?style=for-the-badge" alt="اردو"></a>
</p>

---

## Overview

**Unitalk Desktop** is the official business distribution of [Hermes Agent](https://github.com/NousResearch/hermes-agent) developed by [Nous Research](https://nousresearch.com).

While vanilla Hermes is built as a developer-centric agent configured via CLI and raw terminal environments, **Unitalk Desktop** packages the engine into a turn-key, 1-click installable application tailored for companies, executives, and business teams.

### Core Value Proposition

| Enterprise Need | Vanilla Hermes Agent | Unitalk Desktop |
| :--- | :--- | :--- |
| **Onboarding** | Requires terminal `curl \| bash` | **1-click signed installers (`.exe` & `.dmg`)** |
| **Identity** | Anonymized CLI bot prompt | **Single embodied Collaborator with customer-chosen name** |
| **Multimodal** | Fragmented sub-agents | **Built-in modules: Chat, Images, Videos, Meetings** |
| **Authentication** | Local terminal single-user | **Native Clerk SSO (Google Workspace, M365, Corporate email)** |
| **AI Routing & Billing** | Multiple manual API keys or Nous Portal | **Unitalk AI Gateway (LiteLLM) with 10,000 free trial credits (€5)** |
| **Business Skills** | Manual prompt scripting | **Free Business Expertises Store (`unitalk.ai/home/marketplace/`)** |
| **Data Ownership** | Local ephemeral workstation process | **Corporate asset (Honcho persistent memory, Qdrant KB)** |

---

## Key Capabilities (Phase 1)

1. **Embodied Identity (Single Persona)**:
   - Your AI Collaborator has a single first name chosen by your organization (*Emma*, *Thomas*, etc.).
   - No confusing sub-personas: specialized tasks are handled through native capability tabs (**Images**, **Videos**, **Meetings**).

2. **Pre-Provisioned AI Gateway**:
   - Access top frontier models (OpenAI, Anthropic, Google, open-source) through a unified, optimized gateway powered by LiteLLM.
   - Every install includes **10,000 free trial credits (€5)** to test immediately without entering credit card details.

3. **Seamless Work SSO (Google Workspace, Microsoft 365)**:
   - Built-in Clerk SSO allows users to log in in 1 click with their work accounts (Google Workspace, Microsoft 365, or company email) and link their Collaborator to their organization.

4. **Business Expertises Store**:
   - Upgrade your Collaborator's capabilities in 1 click from the [Marketplace](https://unitalk.ai/home/marketplace/profils-metier):
     - **Sales & BD**: SDR, Account Executive, Sales Director, Key Account Manager.
     - **Administration**: Executive Assistant, Administrative Manager.
     - **Leadership & Strategy**: CEO Chief of Staff, Market & Competitive Intelligence.

---

## Download & Installation

### For End-Users & Customers

Direct 1-click downloads are available on the official portal:

👉 **[Download Unitalk Desktop for Windows & macOS](https://unitalk.ai/download)**

- **Windows**: Download and run `Unitalk-Desktop-Setup.exe`.
- **macOS**: Download `Unitalk-Desktop.dmg`, drag to Applications, and launch.

---

### For Developers & Contributors

To run and build the desktop application locally from source:

```bash
# 1. Clone the repository
git clone https://github.com/unitalkai/unitalk-desktop.git
cd unitalk-desktop

# 2. Switch to the distribution branch
git checkout distribution/unitalk

# 3. Install workspace dependencies
pnpm install

# 4. Run the desktop application in development mode
pnpm --filter @hermes/desktop dev
```

---

## Upstream Tracking & License

Unitalk Desktop is a downstream distribution of [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent).

- **Clean Distribution Model**: We do not hard-fork or patch the core Python agent loop. Upstream updates from Nous Research are continuously merged via `upstream/main`.
- **License**: Released under the **MIT License**. See the [LICENSE](LICENSE) file for complete upstream copyright notices.

---

## Getting Started

```bash
hermes              # Interactive CLI — start a conversation
hermes model        # Choose your LLM provider and model
hermes tools        # Configure which tools are enabled
hermes config set   # Set individual config values
hermes config get   # Print individual config values
hermes gateway      # Start the messaging gateway (Telegram, Discord, etc.)
hermes setup        # Run the full setup wizard (configures everything at once)
hermes update       # Update to the latest version
hermes doctor       # Diagnose any issues
```

📖 **[Full documentation →](https://hermes-agent.nousresearch.com/docs/)**

---

## Skip the API-key collection — Nous Portal

Hermes works with whatever provider you want — that's not changing. But if you'd rather not collect five separate API keys for the model, web search, image generation, TTS, and a cloud browser, **[Nous Portal](https://portal.nousresearch.com)** covers all of them under one subscription:

- **300+ models** — pick any of them with `/model <name>`
- **Tool Gateway** — web search, image generation (FAL), text-to-speech (OpenAI), cloud browser (Browser Use), all routed through your sub. No extra accounts.

One command from a fresh install:

```bash
hermes setup --portal
```

That logs you in via OAuth, sets Nous as your provider, and turns on the Tool Gateway. Check what's wired up any time with `hermes portal info`. Full details on the [Tool Gateway docs page](https://hermes-agent.nousresearch.com/docs/user-guide/features/tool-gateway).

You can still bring your own keys per-tool whenever you want — the gateway is per-backend, not all-or-nothing.

---

## CLI vs Messaging Quick Reference

Hermes has two entry points: start the terminal UI with `hermes`, or run the gateway and talk to it from Telegram, Discord, Slack, WhatsApp, Signal, or Email. Once you're in a conversation, many slash commands are shared across both interfaces.

| Action                         | CLI                                           | Messaging platforms                                                              |
| ------------------------------ | --------------------------------------------- | -------------------------------------------------------------------------------- |
| Start chatting                 | `hermes`                                      | Run `hermes gateway setup` + `hermes gateway start`, then send the bot a message |
| Start fresh conversation       | `/new` or `/reset`                            | `/new` or `/reset`                                                               |
| Change model                   | `/model [provider:model]`                     | `/model [provider:model]`                                                        |
| Set a personality              | `/personality [name]`                         | `/personality [name]`                                                            |
| Retry or undo the last turn    | `/retry`, `/undo`                             | `/retry`, `/undo`                                                                |
| Compress context / check usage | `/compress`, `/usage`, `/insights [--days N]` | `/compress`, `/usage`, `/insights [days]`                                        |
| Browse skills                  | `/skills` or `/<skill-name>`                  | `/<skill-name>`                                                                  |
| Interrupt current work         | `Ctrl+C` or send a new message                | `/stop` or send a new message                                                    |
| Platform-specific status       | `/platforms`                                  | `/status`, `/sethome`                                                            |

For the full command lists, see the [CLI guide](https://hermes-agent.nousresearch.com/docs/user-guide/cli) and the [Messaging Gateway guide](https://hermes-agent.nousresearch.com/docs/user-guide/messaging).

---

## Documentation

All documentation lives at **[hermes-agent.nousresearch.com/docs](https://hermes-agent.nousresearch.com/docs/)**:

| Section                                                                                             | What's Covered                                             |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [Quickstart](https://hermes-agent.nousresearch.com/docs/getting-started/quickstart)                 | Install → setup → first conversation in 2 minutes          |
| [CLI Usage](https://hermes-agent.nousresearch.com/docs/user-guide/cli)                              | Commands, keybindings, personalities, sessions             |
| [Configuration](https://hermes-agent.nousresearch.com/docs/user-guide/configuration)                | Config file, providers, models, all options                |
| [Messaging Gateway](https://hermes-agent.nousresearch.com/docs/user-guide/messaging)                | Telegram, Discord, Slack, WhatsApp, Signal, Home Assistant |
| [Security](https://hermes-agent.nousresearch.com/docs/user-guide/security)                          | Command approval, DM pairing, container isolation          |
| [Tools & Toolsets](https://hermes-agent.nousresearch.com/docs/user-guide/features/tools)            | 40+ tools, toolset system, terminal backends               |
| [Skills System](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills)              | Procedural memory, Skills Hub, creating skills             |
| [Memory](https://hermes-agent.nousresearch.com/docs/user-guide/features/memory)                     | Persistent memory, user profiles, best practices           |
| [MCP Integration](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp)               | Connect any MCP server for extended capabilities           |
| [Cron Scheduling](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron)              | Scheduled tasks with platform delivery                     |
| [Context Files](https://hermes-agent.nousresearch.com/docs/user-guide/features/context-files)       | Project context that shapes every conversation             |
| [Architecture](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture)             | Project structure, agent loop, key classes                 |
| [Contributing](https://hermes-agent.nousresearch.com/docs/developer-guide/contributing)             | Development setup, PR process, code style                  |
| [CLI Reference](https://hermes-agent.nousresearch.com/docs/reference/cli-commands)                  | All commands and flags                                     |
| [Environment Variables](https://hermes-agent.nousresearch.com/docs/reference/environment-variables) | Complete env var reference                                 |

---

## Migrating from OpenClaw or another agent

If you're coming from OpenClaw, Claude Code, Codex CLI or Cursor, Hermes can import your settings, memories and skills (and, for OpenClaw, API keys when you ask for them).

**During setup:** `hermes setup` asks whether to import from another agent, pre-selects the ones it finds (`~/.openclaw`, `~/.claude`, `~/.codex`, `~/.cursor`), installs the official `agent-importers` plugin and runs the import with a preview first.

**Anytime after install:**

```bash
hermes plugins install agent-importers          # once per profile
hermes import-agent openclaw                    # interactive migration (full preset)
hermes import-agent openclaw --dry-run          # preview what would be migrated
hermes import-agent openclaw --migrate-secrets  # also bring allowlisted API keys
hermes import-agent claude-code                 # or codex / cursor
```

What gets imported from OpenClaw:

- **SOUL.md** — persona file
- **Memories** — MEMORY.md and USER.md entries
- **Skills** — user-created skills → `~/.hermes/skills/openclaw-imports/`
- **Command allowlist** — approval patterns
- **Messaging settings** — platform configs, allowed users, working directory
- **API keys** — allowlisted secrets (Telegram, OpenRouter, OpenAI, Anthropic, ElevenLabs), only with `--migrate-secrets`
- **TTS assets** — workspace audio files
- **Workspace instructions** — AGENTS.md (with `--workspace-target`)

`hermes claw migrate` still works as the older spelling. See the [OpenClaw migration guide](https://hermes-agent.nousresearch.com/docs/guides/migrate-from-openclaw) and [Import from Other Agents](https://hermes-agent.nousresearch.com/docs/user-guide/import-from-other-agents).

---

## Contributing

We welcome contributions! See the [Contributing Guide](https://hermes-agent.nousresearch.com/docs/developer-guide/contributing) for development setup, code style, and PR process.

Start with the [PM developer workflow](apps/docs/content/en/reference/package-management.md#developer-workflow)
for activation, daily use, dependency changes, and leaving the environment.
[Development Setup](CONTRIBUTING.md#development-setup) covers the separate test environment and verification commands.

---

## Community

- 💬 [Discord](https://discord.gg/NousResearch)
- 📚 [Skills Hub](https://agentskills.io)
- 🐛 [Issues](https://github.com/NousResearch/hermes-agent/issues)
- 🔌 [computer-use-linux](https://github.com/avifenesh/computer-use-linux) — Linux desktop-control MCP server for Hermes and other MCP hosts, with AT-SPI accessibility trees, Wayland/X11 input, screenshots, and compositor window targeting.
- 🔌 [HermesClaw](https://github.com/AaronWong1999/hermesclaw) — Community WeChat bridge: Run Hermes Agent and OpenClaw on the same WeChat account.

---

## License

MIT — see [LICENSE](LICENSE).

**Forks & third-party credentials:** Open-source forks and redistributions of Hermes Agent need their own Google Cloud OAuth client and must not reuse Nous Research's Client ID. A fork's own client will not get Connect with Gemini access unless Google approves it.

*Built with ❤️ by [Unitalk](https://unitalk.ai) · Powered by [Hermes Agent](https://github.com/NousResearch/hermes-agent) by Nous Research.*
