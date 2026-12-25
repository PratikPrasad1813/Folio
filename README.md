<div align="center">

<img src="public/folio-icon.png" alt="Folio" width="72" height="72" />

# Folio

**A little clarity. A lot of possibility.**

A calm, private workspace for the things you are working toward: projects, milestones, tasks, ideas, your calendar and an optional AI project manager. Free and open source, as a [Notion](https://www.notion.so) and [Linear](https://linear.app) alternative that you can host yourself.

[Live site](https://folio-management-studio.vercel.app) ·
[Documentation](https://folio-management-studio.vercel.app/docs) ·
[Download the desktop app](https://folio-management-studio.vercel.app/download) ·
[Changelog](CHANGELOG.md)

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-5b7195?style=flat-square)](LICENSE.txt)
![Next.js 16](https://img.shields.io/badge/Next.js-16-25232c?style=flat-square&logo=next.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15%2B-5b7195?style=flat-square&logo=postgresql&logoColor=white)
![Tauri v2](https://img.shields.io/badge/Desktop-Tauri%20v2-8572b5?style=flat-square)

<img src="public/screenshots/dashboard.png" alt="The Folio dashboard" width="860" />

</div>

---

## What you get

- **Projects and milestones.** Plan the work with checkpoints, dates, priorities and live progress.
- **Tasks your way.** A Kanban board, a dense list and a calendar over the same tasks, with sub-tasks, labels and drag and drop.
- **Ideas.** Capture a thought in a second and turn it into a project with one click.
- **Search and saved filters.** `Ctrl` + `K` finds anything. Filter by status, priority, labels and dates, and save the views you use often.
- **Google Calendar.** Two-way sync, with your events next to your tasks. If you allow it, Folio AI can plan your day into it: you see every event first and can undo the ones it adds.
- **Reminders.** Due, overdue and event reminders with quiet hours and your own timezone, without duplicates.
- **Folio AI, with your own key.** Plans a whole project from a sentence (milestones, dated tasks, sub-tasks) and asks before anything changes. Works with Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Sarvam AI (made in India), OpenRouter, Mistral, DeepSeek, GLM (Z.ai), Kimi (Moonshot), Qwen, MiniMax, Grok (xAI), Groq and Cohere, and it lists each provider's current models and shows attachment and thinking options only where a model supports them. Your key is encrypted on the server and Folio puts no limit on your usage.
- **Folio AI on your computer (desktop app).** Folio AI (about 4 GB) or the smaller Folio AI Lite (about 0.8 GB), built on Google's Gemma models, with no key and no internet after the download. Small models make more mistakes than large cloud ones.
- **Web search.** Add your own Tavily or Brave Search key and Folio AI can look up current things.
- **A desktop app that works offline.** Windows, macOS and Linux. It keeps your workspace in a local SQLite database and syncs in the background.
- **Folio local user.** In the desktop app you can skip the account: everything stays on your computer, and Folio AI talks straight from your computer to the AI provider you choose, with a key kept in your computer's password store. Google Calendar works too, straight between your computer and Google. Ollama and LM Studio are optional.
- **Yours to own.** Delete your account and every trace of your data in one step, or host the whole thing yourself.

<div align="center">
  <img src="public/screenshots/tasks-board.png" alt="Folio Kanban board" width="425" />
  <img src="public/screenshots/folio-ai-light.png" alt="Folio AI planning a project" width="425" />
</div>

## Quick start

You need Node.js 22 and a PostgreSQL database (a free [Neon](https://neon.tech) project works well).

```sh
git clone https://github.com/PratikPrasad1813/FOLIO.git
cd FOLIO
cp .env.example .env.local     # set DATABASE_URL and FOLIO_ENCRYPTION_KEY (openssl rand -hex 32)
npm ci
npm run db:init                # creates or updates the tables; safe to run again
npm run dev                    # http://localhost:3000
```

If something does not connect, `npm run db:check` tells you exactly why, in plain English.

## Documentation

Everything is documented inside the app, in eight chapters, at **[/docs](https://folio-management-studio.vercel.app/docs)** (or `http://localhost:3000/docs` when you run it yourself):

| Chapter | Covers |
| --- | --- |
| 1. Architecture & philosophy | How the website, API, database and desktop app fit together |
| 2. Environment & database | Every environment variable, the data model, migrations, connection errors |
| 3. Authentication & deep links | Sessions, Google and GitHub sign-in, desktop sign-in, account deletion, email features |
| 4. Productivity engines | Projects, milestones, tasks, ideas, search, filters, reminders |
| 5. Google Calendar sync | Connecting, the "not verified" screen, desktop connect, Folio AI and your calendar |
| 6. Folio AI & BYOK providers | Bring-your-own-key setup, Folio AI on your computer, web search, privacy, how plans work |
| 7. Tauri desktop client | Local-first design, sign-in, offline sync, packaging, uninstalling |
| 8. Hosting, reminders & releases | Vercel, your own server, background reminders, versions, screenshots, troubleshooting |

## Deploy

- **Vercel (easiest).** Import the repository, add a Neon database and the environment variables from the docs, and deploy. `vercel.json` already describes the service.
- **Your own server.** `npm run build`, then `npm start` behind an HTTPS reverse proxy.
- **Reminders.** A GitHub Actions workflow, `.github/workflows/reminders.yml`, calls your site every 10 minutes. Add the repository variable `FOLIO_APP_URL` and the secret `FOLIO_CRON_SECRET`, and set the same secret on your server.

The step-by-step version, including sign-in redirect addresses, is chapter 8 of the docs.

## The desktop app

Folio Desktop is a [Tauri v2](https://tauri.app) app. Installers for Windows (`.exe`, `.msi`), macOS (`.dmg`) and Linux (`.deb`, AppImage) are attached to each [GitHub release](https://github.com/PratikPrasad1813/FOLIO/releases). To build it yourself you also need [Rust](https://rustup.rs):

```sh
npm run tauri build
```

Two optional things are needed for every feature: a Google "Desktop app" OAuth client (see `.env.example`), and, for Folio AI on your computer, the file list filled in by the **Folio AI files** GitHub workflow (run it once and merge its pull request).

The installers are not code-signed yet, so Windows may show a "Windows protected your PC" notice. Compare the SHA-256 file on the release page if you want to be sure the download is intact.

## Checks before a pull request

```sh
npm run lint
npm run typecheck
npm run build
npm run test:desktop-sync
npm run check:desktop
```

## Contributing

Pull requests are welcome. Keep each one about a single thing, make sure the checks above pass with no warnings, write every message a person can see in plain English, and never commit a real key, token or password. If you change how something behaves, update the matching docs chapter and add a line to [CHANGELOG.md](CHANGELOG.md).

For a security problem, please do not post details in a public issue. Use the repository's **Security** tab to report it privately.

## Licence

Folio is free and open source under the [Apache License 2.0](LICENSE.txt). You may use, copy, modify and distribute it, including commercially, as long as you keep the licence and the [NOTICE](NOTICE) file and say what you changed. The fonts in `public/fonts` and the npm and Cargo packages Folio uses keep their own licences.
