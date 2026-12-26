# Changelog

Folio versions follow `V<major>.<minor>`: every release bumps the minor number (V1.1 → V1.2 → V1.3 …) and a major release moves to the next whole number (V2).
The version lives in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `package.json` and `src/lib/desktop-downloads.ts` (installer file names).

## V3.2.1 — 2026-12-26

A small update: proper "page not found" and error screens, and a fix for the **Folio AI files** workflow. Installers and the website are version `3.2.1`. There are no database changes and no new settings.

### Fixed
- **A mistyped address showed a half-loaded workspace.** An address such as `/aaa` drew the sidebar and grey loading blocks, with a built-in "404" underneath; on a computer set to dark mode part of the window turned black. It now shows Folio's own "page not found" screen in your theme, with buttons to go to Overview, go back or open the help pages, and it no longer asks you to sign in first.
- **The Folio AI files workflow would have failed.** Its default engine ("latest") holds no program files to download, and GitHub has retired the Mac machine it used. The default is now the llama.cpp build `b12977`, which has files for Windows, Linux and both kinds of Mac, and the Mac check runs on `macos-15`.

### Changed
- The "something went wrong" screens now carry the Folio logo, sit properly in light and dark, and number the steps to try.

## V3.2.0 — 2026-12-25

Folio AI can now run on your own computer, search the web, and plan your day into Google Calendar. Installers and the website are version `3.2.0`. This version adds one database migration (`0017_folio_ai_calendar_access`); it runs by itself on the first request.

### Added
- **Folio AI and Folio AI Lite (desktop app).** Two AI models that run on your computer, with no key and no internet after the download: Folio AI, built on Google's Gemma 4 E2B (about 4 GB; reads pictures), and Folio AI Lite, built on Google's Gemma 3 1B (about 0.8 GB). Lite asks you to confirm that you understand it is less capable before it downloads. Folio gives the models its own instructions; it does not retrain them. The engine that runs them (llama.cpp) is downloaded with them and runs as a helper program that only your computer can reach. The files must be listed first: run the **Folio AI files** workflow once and merge its pull request.
- **PDF files with the models on your computer.** Folio reads the words in a PDF (up to 12 MB).
- **Web search,** for everyone, with your own Tavily or Brave Search key. Only the words to search for are sent.
- **Folio AI and Google Calendar.** In AI Settings choose Off (the starting choice), Read, or Read and write. With Read and write, ask it to plan your day: every event is shown before anything happens, events it adds are marked "Added by Folio AI", and **Undo calendar events** removes them again.
- **Google Calendar for Folio local users.** Your computer talks to Google directly and nothing about your calendar is sent to Folio. A self-built app needs a Google "Desktop app" client (`NEXT_PUBLIC_FOLIO_GOOGLE_DESKTOP_CLIENT_ID` and `_SECRET`).
- **First-run questions for Folio local users** (time zone, country and the rest), the same as for an account.

### Fixed
- **Folio AI on the website could not add, change or delete Google Calendar events.** Approving such a plan answered "Folio blocked that request". Folio's own calendar step now carries your sign-in details correctly.
- **Events near midnight could land on the wrong day** for people whose time zone differs from the server's.
- **A plan with a mistake is repaired instead of given up on.** Folio asks again only for the broken steps, up to twice, keeps the steps that are fine, completes plans that were cut off, and says plainly what could not be done.

### Changed
- Folio AI keeps to work in Folio: asked about something else, it answers briefly and brings you back, without refusing.
- Terms, privacy policy, installer terms, in-app help and README describe the models on your computer, web search and the calendar permission.
- The Windows installer and uninstaller also close a leftover Folio AI engine.

## V3.1.1 — 2026-12-19

A small follow-up to V3.1: a failing GitHub check is fixed and the AI providers on the landing page now move.

### Fixed
- **The "Check the Vercel ignore file and the desktop settings" step in GitHub's CI no longer fails by mistake.** It judged files by `.gitignore` as well as `.vercelignore`, so a file that your own `.gitignore` lists (such as `next-env.d.ts`) but that is also in the repository was reported as "hidden from Vercel". The check now looks only at `.vercelignore`, the file Vercel actually reads, and still fails if `.vercelignore` would really hide something the website needs.

- **Landing page header on tablets.** Between about 1020 and 1140 pixels wide (an iPad held sideways, a small laptop window) the menu links, Sign in and Star buttons ran off the right edge of the screen and the page scrolled sideways. The header now switches to the menu button below 1160 pixels, the menu links never wrap onto two lines, and on phones and tablets the buttons sit at the right-hand edge instead of next to the logo. Checked at 18 widths from 320 to 2560 pixels: no sideways scrolling anywhere.

### Changed
- **Landing page: the AI providers are now one moving row.** It slides slowly and stops while the pointer is over it, while a finger is on it and while someone tabs through it. There is also a Pause button. Each logo opens that provider's own website in a new tab. On laptops and larger screens a few logos also float gently in the empty space beside the text; phones and small tablets keep the clean row without them. With "reduce motion" switched on in the device settings nothing moves and the row can be scrolled by hand.
- Each provider in the catalog now has a `website` address (checked by a unit test), which the landing page uses for the links.

## V3.1 — 2026-12-18

The "world class AI" release. Folio AI now works with fourteen AI providers (including Sarvam AI, made in India), lists each provider's current models by itself, offers attachments and thinking levels only where a model really has them, and has a new full-height panel inside the workspace. The desktop app can be used without any account ("Folio local user"), with everything kept on your computer. The landing page shows every provider's logo and was polished for phones and tablets. Installers and the website are version `3.1.0`. This version adds one database migration (`0016_byok_more_providers`); it runs by itself on the first request.

### Added
- **Folio local user (desktop app).** On first run you can sign in with email, Google or GitHub, or choose "Folio local user". A local user has no account: projects, tasks, ideas, the profile and AI chats are stored on the computer only, nothing is synced and Folio's servers receive nothing. Folio AI works through the same engine as before, but runs on the device and talks **straight from the computer to your AI provider**. The key is kept in the computer's password store (Windows Credential Manager, macOS Keychain, Linux secret service), or in a private file when there is no password store. Calendar and reminders need an account, and the app says so in plain words. If a local user later signs in to an account, the app asks before adding the local work to it. "Delete my data" in Settings removes the local database, attached-file copies and saved keys.
- **Ollama and LM Studio (optional, desktop).** If one is installed and running, a local user can use it, and no provider receives their prompts. If it is not installed, Folio explains that this is optional and points to the cloud providers.
- **Fourteen cloud AI providers:** Anthropic (Claude), OpenAI (ChatGPT), Google (Gemini), Sarvam AI, OpenRouter, Mistral, DeepSeek, Z.ai (GLM), Kimi, Qwen, MiniMax, xAI (Grok), Groq and Cohere. Adding a provider later is a change in one file, and every page that lists providers follows it.
- **Sarvam AI, made in India.** AI Settings shows a "Folio recommends Sarvam AI" box with its real strengths (made in India, Indian languages, low cost billed in rupees, one key for other hosted models) and an honest privacy note with a link to Sarvam's policy.
- **Models that keep up by themselves.** "Refresh list" asks the provider what the key can use, so new models appear and retired ones drop off. What each model can do comes from the public models.dev directory (read at run time, never typed in by hand).
- **Attachments.** The attach button appears only when the model accepts files (pictures, PDFs, sound or text, up to five per message). Folio does not keep the files: they go with the request, a copy stays on your device for follow-up questions, and only the file names are saved with the chat.
- **Thinking levels.** The thinking control appears only for models that have thinking, and offers the levels that model has.
- **A new Folio AI panel.** It lives inside the workspace with the sidebar visible (no more "Go back to Folio"), with a conversation list, a model picker with badges, and a new composer.
- **Provider logo wall on the landing page,** with a "Made in India" Sarvam highlight, a note on the optional local apps and a trademark notice.
- **Unit tests** for the AI action runner, attachments, thinking levels, model directory, provider catalog and Sarvam, plus a desktop test of 100+ checks (`verify-local-user.mjs`) that runs the whole local-user engine against a real SQLite database with a mocked provider.

### Changed
- **The landing page works better on phones and tablets.** The hero badge, the city line and the product tabs (now a swipeable strip) were fixed, the AI panel no longer overflows on narrow phones, the provider wall adapts from three columns up to two balanced rows, and the dark theme was checked. The page was not redesigned.
- **Text about providers, version numbers and release names now comes from one place** (the provider catalog and `RELEASE_LABEL`), so the landing page, terms, privacy policy and docs cannot disagree with the app.
- **Terms, privacy policy, installer terms, docs and README** describe the new providers, attachments, model lists and local-user mode, including that a provider's own privacy terms apply to what you send it.
- **The release workflow now runs `npm run test:unit`** (every unit test) instead of a shorter hand-kept list, and the desktop test run includes the local-user test.
- **Default OpenAI model** is `gpt-6-luna`, because OpenAI retires `gpt-4o` and `gpt-4o-mini` on 14 January 2027.

### Fixed
- **A page's "Found 3 matchs" style wording in AI replies** (the plural of "match", and "a idea" for "an idea") is correct now.
- **AI settings no longer break when a saved provider is not in the code any more.** The database only checks that the provider name looks right.
- **Local user privacy was tightened after a review.** The "local user" switch no longer flips to account mode if the app has trouble reading its own sign-in record, and only changes after an account sign-in was saved. Starting as a local user also clears any half-finished browser sign-in.
- **Adding local work to an account can no longer lose it.** Each item is queued for the account first and moved second. If you sign out before the first sync has sent it, the unsent items go back to the local user instead of being removed from both places.
- **"Delete my data" is now honest.** It removes saved AI keys first. If the computer's password store will not let one go (for example it is locked), Folio says which key is stuck, deletes nothing else and lets you try again. After deleting it also compacts the database file so deleted rows do not linger. Half-written key files are removed too.
- **Attached-file copies are kept per mode.** Signing out of an account no longer removes a local user's copies, and deleting local data no longer touches an account's.
- **Changes by id stay with their owner.** An account can no longer change or delete a local user's item on the same computer, and the reverse.
- **The privacy wording on the sign-in and AI settings screens now says** that a short summary of your workspace (project names, task titles and similar) travels with each AI request to the provider you chose.

### Notes
- Users who saved OpenAI with `gpt-4o` or `gpt-4o-mini` should switch model in AI Settings before 14 January 2027.
- The desktop app reads model information from `https://models.dev/api.json`. The address can be changed or switched off with `FOLIO_MODEL_DIRECTORY_URL` (`off` turns it off and Folio uses each provider's own list).
- On Windows, "Delete the application data" in the uninstaller does not remove AI keys held in the Credential Manager; "Delete my data" inside the app does.
- Not changed: signed-in users still keep their AI key encrypted on Folio's server (see the Terms, section 5.2).
- Not changed from V3.0: the desktop window has no extra content-security policy (`csp` is `null`). It was left alone on purpose because tightening it without testing on real machines could break the app.
- The real operating-system password store (Credential Manager, Keychain, Secret Service) and real provider calls were tested only with stand-ins here. Please try them on a real computer.

## V3.0 — 2026-12-11

The security and reliability release. Folio went through a full pre-launch security review, the desktop sync was made safe against late and failed uploads, the landing page got a fresh set of pictures and a new video, and signing in has a one-click demo workspace. Installers and the website are version `3.0.0`. This version adds one database migration (`0015_sync_server_cursor`); it runs by itself on the first request.

### Security
- **Desktop sign-in could be hijacked with a crafted link.** The browser step now has to be approved by the person who started the sign-in, in the same browser, before the app is given a session.
- **A crafted "Connect Google Calendar" link could attach someone else's calendar to your account.** Connecting now shows a confirmation page, and the result messages are fixed text (a link can no longer put its own words on the calendar page).
- **Rate limits could be bypassed with a made-up `X-Forwarded-For` header.** Folio now reads the real visitor address (Vercel's `x-real-ip`, or a set number of trusted proxies, `FOLIO_TRUSTED_PROXY_HOPS`).
- **Requests with no `Origin` header were allowed through the same-site check.** Changing requests now need a same-site `Origin`, a same-origin browser signal, or the desktop app's Bearer token.
- **The encryption key had a fallback derived from `DATABASE_URL`.** In production there is no fallback: with no `FOLIO_ENCRYPTION_KEY`, Folio says so plainly and does not connect accounts or save AI keys.
- **Email links could be built from the request's `Host` header.** In production they now come from `APP_URL`; with no `APP_URL`, Folio sends no email instead of a link that could point elsewhere.
- **Browser protection headers.** Every page now sends a Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options`, Referrer-Policy, Permissions-Policy, Cross-Origin-Opener-Policy and (in production) HSTS. The policy still allows inline scripts because Next.js needs them.
- **Sign-up protection.** Sign-ups are limited to ten an hour per address, and Cloudflare Turnstile can be switched on with `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
- **The profile "delete account" route could be used to guess a password without limit.** It now has the same limit as the account route.
- **Build errors can no longer be switched off.** `typescript.ignoreBuildErrors` is gone (this brought out one type error that had been hidden in the desktop build, which is fixed), and a new GitHub Actions workflow (`.github/workflows/ci.yml`) runs lint, type check, tests, an audit of the production dependencies and both builds on every pull request.
- **A script with a hard-coded demo password was removed** (`scripts/make-demo-user.mjs`). The hero-video recorder no longer depends on a private folder of one computer; it is part of `scripts/screenshots.mjs` now (`FOLIO_RECORD_TOUR=1`).
- **Dependencies.** In-range updates fixed the advisories in the development tools (`cross-spawn`, `minimatch`, `typescript-eslint`). `npm audit --omit=dev` reports nothing. One moderate note remains in `drizzle-kit`'s `esbuild`, which is used only on a developer's computer.
- **New files:** `SECURITY.md` and `/.well-known/security.txt` say how to report a problem. `.gitignore` now excludes `next-env.d.ts`, `*.tsbuildinfo` and `AUDIT.md`.
- **Full pre-launch legal & documentation upgrade.** `/terms`, `/privacy`, and `src-tauri/installer/TERMS_AND_PRIVACY.txt` were rewritten for V3.0 launch readiness with exhaustive disclosures and explicit exceptions (Apache-2.0 vs. hosted service separation, self-hosted data-controller rules, 7-day web / 90-day desktop sessions, Last-Write-Wins sync conflicts, unsigned desktop binaries, BYOK AI billing/non-reliance, Google Calendar Limited Use & unverified-app status, best-effort reminders, warranty disclaimers, liability caps, indemnification, and governing law). The in-app docs (`/docs`) were also updated for V3.0 (`/api/auth/desktop/approve`, current AI request bounds, `3.0.0` desktop config, and a dedicated Legal, terms & privacy section).

### Fixed (sync and data)
- **A change made offline and uploaded later never reached your other computers.** Desktop download used each device's own edit time as the cursor, so an edit that was uploaded after another computer had already downloaded was skipped for good (a late delete could even be undone by the next edit). The server now stamps every row it writes (`server_modified_at`, set by a database trigger) and the desktop asks "what changed on the server since I last asked". Every desktop downloads the workspace once after the upgrade to catch anything an older version missed.
- **Starring a project on the web never reached the desktop.** The new server stamp also covers this.
- **A temporary database problem could delete an edit.** A deadlock or timeout on one change used to be reported as "rejected", and the desktop threw the edit away. Only changes that can never succeed are rejected now; everything else is sent again later.
- **A computer with a fast clock could lock a row.** Edit times more than five minutes ahead of the server are capped, so later correct edits are not discarded.
- **Workspaces with thousands of items could be only partly downloaded.** Downloads now arrive in pages until everything is delivered.
- **A synced item could point at another person's project or task.** The server now checks that the parent belongs to the same account.
- **Creating a Google Calendar event for a task that does not exist created a duplicate in Google on retry.** The task is checked before Google is called.
- **Notifications could repeat or skip between pages.** Paging now has a stable order.
- **Saving a milestone as complete again moved its completion time.** It keeps the original time.
- **Project names:** the web and the desktop now both allow 200 characters (the web used to stop at 100).
- **Time zones:** every database connection is set to UTC, so database defaults and JavaScript timestamps agree on any server.
- **Slow lists:** new indexes for the activity feed, sync downloads and sessions.
- **Reminder save errors** no longer show database text.

### Fixed (screens)
- **The calendar showed two "All events" filters and two "New event" buttons.** Only one of each remains.
- **Task details cut off the Project and Milestone values**, and the landing-page sparkle sat on top of the Delete button.
- **Calendar cells and badges** ("+2 more", "DIWALI") no longer touch the cell border.
- **The landing-page showcase tabs flashed empty** while pictures loaded. All screens now load ahead of time.

### Added
- **A demo workspace.** "Try the demo workspace" on the sign-in and sign-up pages opens a throwaway account with sample data. It lasts 24 hours and is deleted automatically.
- **New landing-page pictures and video.** All twenty screenshots (ten screens, light and dark) and the hero video were recorded again with the new Folio AI screen.
- **A "What Folio checks on every request" section** in the Authentication and Security chapter of the docs, and the new settings in the hosting tables.

### Notes
- Add `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` (optional), `FOLIO_ENCRYPTION_KEY` (the same on every host) and `APP_URL` to your hosting settings. See `.env.example`.
- Run `git rm --cached next-env.d.ts` once (or `git add -A`) so the generated file stops being tracked.
- Known and not changed in this release: setting a due date in bulk does not check an existing start date; two people adding a sub-task at the very same moment can get the same position; the reminder check goes through all accounts in one run; Google events that cross midnight in your time zone can be missing from the first or last day of a range for people far from UTC; changes from the desktop do not yet update reminder times.

## V2.1 — 2026-12-08

A reliability release for the Windows desktop app: Folio no longer leaves an invisible process behind, so the taskbar icon, Alt + Tab and the uninstaller work again. Installers and the website are version `2.1.0`.

### Fixed
- **Folio could stop responding to the taskbar icon and Alt + Tab, and could not be uninstalled.** When the window closed, the SQL plugin closed the local database before the program ended. On some computers (typically with real-time antivirus scanning such as McAfee) that wait never finished, so a Folio process kept running with no window. Clicking Folio again started a second copy that handed over to the invisible one and quit, so nothing appeared; Alt + Tab had no window to show; and the uninstaller said Folio was running and then stopped with "unable to close Folio". Folio now ends itself six seconds after its main window closes unless you have opened it again. Nothing is lost, because every change is committed to the local database as it happens.
- **Starting Folio again could do nothing.** A second launch (a taskbar click, a Start menu click or a `folio://` sign-in link) used to act only if the main window still existed. It now always ends with a visible window: it reuses the existing one or opens a new one. The sign-in link is delivered to the new window as well.
- **The second-launch handler no longer runs inside the window system's own message handler,** so it can never block it.

### Changed
- **The Desktop chapter of the docs has a new section, "Will not open or uninstall",** with the Task Manager and `taskkill` steps for a copy that is already stuck, and the three folders to exclude from McAfee's real-time scan if you want to (optional from this version on). The troubleshooting table and the Rust excerpt in the docs match the new code.
- **`npm run check:desktop` now also checks the shutdown guard.** It fails with a plain message if the exit watchdog or the reopen-a-window logic is removed from `src-tauri/src/lib.rs`.

### Notes
- The installer closes a running Folio before it installs or uninstalls (a normal close, then a search by install folder, then `taskkill`) and shows a plain-English Retry window if something still refuses. An uninstaller that is already on your computer comes from the version you installed, so a stuck copy from an older version must be ended once by hand (Task Manager, Details tab, End process tree on `folio.exe`) or by installing V2.1 over it.

## V2.0 — 2026-12-07

The first major release. Folio now has a complete set of in-app docs, a cleaner repository, a redesigned page for signing in to the desktop app, fixes across the public pages, and a fix for the Kanban board in the desktop app. Installers and the website are version `2.0.0`.

### Fixed
- **The Kanban board could not be dragged in the desktop app.** Tauri's own file-drop handler was switched on for the window, and on Windows it swallows the browser's drag-and-drop events, so cards never moved. The window now sets `dragDropEnabled` to `false`. This also fixes dragging on the Ideas board and in the task calendar. The "Move to" menu and the Shift + arrow keys always worked. A new release check (`npm run check:desktop`) fails if the setting is ever removed.
- **The Folio AI tab on the landing page looked blank.** It showed an old, nearly empty picture that loaded late. The screenshots were recaptured with the real screenshot pipeline (a saved demo key and a full demo conversation), and the picture now loads straight away.
- **The dark banner near the bottom of the landing page was hard to read.** Its headline, text and buttons now keep their own high-contrast colours in both themes.
- **The hero picture was cut off,** the **Workflows grid left a gap** in the 2 x 2 layout, and the **calendar date badge (for example "DIWALI") overflowed its box.** All three are fixed.
- **Dark mode was forgotten between the home page and the sign-in page.** The landing page used its own theme setting. It now shares the app's one setting, so the theme you picked stays when you go to `/login`.
- **Opening the sign-in or sign-up page from the home page felt slow.** A loading screen in Folio's style now appears at once while the page prepares.
- **The page after desktop sign-in could spin forever** when you pressed "Try again". It now asks again properly and explains every failure in plain English.
- **The FAQ promised a JSON export of your workspace, which does not exist.** The answer now says so honestly and explains how your data stays yours.
- **Wrong addresses and a wrong file name.** The page metadata pointed at an old Netlify address, `llms.txt` was saved as `llms.txt.txt`, and a few messages (the reminder settings and database errors) told people to read markdown files or use Netlify. They now point to the in-app docs.

### Changed
- **A new page for signing in to the desktop app.** After Google or GitHub sign-in, the browser shows a page in the same look as the Folio Desktop sign-in screen: a deep plum canvas, stacked pages, an italic headline and the Folio icon. It shows what is happening (getting ready, signed in, or something went wrong), has an "Open Folio Desktop" button and a short "Not opening?" help list, and works on a phone-sized window. The page is kept out of search results and sends no referrer, because its address can hold a one-time code. The old "copy code" box is gone: the app never had a place to paste it, and it signs in on its own.
- **The in-app docs are complete for V2.** There are now eight chapters. The new chapter 8, "Hosting, reminders & releases", covers Vercel, running Folio on your own server, background reminders, versions and releases, local checks, screenshots, contributing and plain-English fixes. The Desktop chapter is rewritten for the local-first app (bundled interface, local SQLite, sign-in handoff, sync, packaging, uninstalling). Search and filters, reminders, account deletion, email features and database connection errors have their own sections, and the HTTP reference lists the sync, desktop sign-in, search, reminder, account and health routes.
- **The README is now a short landing page** that points to the docs. All other markdown guides were folded into the docs and removed.
- **Footer documentation links** on the public pages now go to the real docs chapters and the changelog.

### Added
- `scripts/check-desktop-config.mjs` (`npm run check:desktop`), run by the release check. It fails with a plain message if `dragDropEnabled` is missing or the version differs between `package.json`, `tauri.conf.json`, `Cargo.toml` and `desktop-downloads.ts`.
- Loading screens for `/login` and `/signup`.

### Removed
- Thirteen markdown guides (authentication, database setup, Google Calendar, reminders, screenshots, search and filters, Vercel deployment and the older phase and audit notes), the generated `AGENTS.md`, and an unused `drizzle.config.json` that held a made-up database address. `tsconfig.tsbuildinfo` is no longer tracked.

## V1.12 — 2026-12-05

### Fixed
- **Desktop sign-in with Google ended in "Error 400: redirect_uri_mismatch".** The desktop app was still built to use the old Render address, while Google only accepts the Vercel address now. The app now uses `https://folio-management-studio.vercel.app`. An address saved on a computer, or set in the release build, that names the old Render host is ignored, so installed apps move over by themselves. Other places that quoted the Render address (the Google Calendar notice, the Folio AI docs link, the docs and README) were updated.

### Changed
- **A new desktop sign-in screen.** Folio's lavender and plum colours, an editorial headline, and the form as the top sheet of a stack of pages. Google and GitHub sit side by side, labels are sentence case, and the whole screen fits the smallest window (900 × 600) without scrolling, in both Sign in and Create account. The sync server address moved to a quiet "Change" link under "Syncs with …".

### Added
- Tests for the address choice (`src/lib/desktop/api-base.test.ts`), run by the release check.

## V1.11 — 2026-12-05

### Fixed
- **Vercel build failed with "Module not found: Can't resolve '@/lib/desktop/desktop-workspace'".** The `.vercelignore` added in V1.10 listed `desktop/`, which Vercel also applied to `src/lib/desktop/` and `src/components/desktop/` (and the desktop sign-in routes under `src/app/api/auth/desktop/`), so those files were never uploaded. Every line now starts with `/` and only matches at the top of the repository.

### Added
- **`scripts/check-vercelignore.mjs`**, run by the release check, fails with a plain message if `.vercelignore` ever hides a file the website needs.

## V1.10 — 2026-12-04

### Changed: Folio AI plans like a project manager
- **It knows your whole workspace.** For every reply the server now builds a fresh snapshot: today's date and time in your timezone, every active project with its milestones and progress, open tasks (overdue first) with their sub-tasks, what you finished this week, ideas, how busy each coming day is, and the next seven days of Google Calendar events if connected. It is the same on the web and in the desktop app, and nothing is kept in the browser.
- **It can do what you can do in Folio.** Projects, milestones (new), tasks, sub-tasks, ideas, reminders and calendar events: create, edit, move, complete, reopen, delete, in bulk, plus reports. A single plan can create a project, its milestones, the tasks inside each milestone, and their sub-tasks, deadlines, priorities, estimates and labels (steps point at things made earlier in the same plan with `"ref"` / `"$ref"`). Up to 60 steps, 40 tasks and 20 milestones per plan.
- **It decides how to plan; nothing is hard-coded.** The old fallback that guessed actions from keywords in your message, and the canned replacement text, are gone. Folio AI is given a general planning guide (`operating-manual.ts`, generated from the same action definitions that validate plans) and your workspace, and reasons from them: it judges the size of the job, finds what is hard, starts with research or decisions when something is unknown, sets realistic dates, and spreads work across the days you have.
- **It asks when it truly needs to.** If one missing fact would change the plan, it asks a short multiple-choice question (tap an answer, type your own, or press "You decide"). It does not ask about things it can work out.
- **The plan is shown as a project.** Project → milestones → tasks, with dates, priorities, estimates, labels and sub-tasks, and existing items by name instead of by id.

### Fixed
- **"I completed 0 of 1 requested action: fetch failed".** Approving a plan used to call the server's own web address, which is an internal address on Render and Vercel. Plans now run inside the server on the database directly, for the person who is signed in. Each step says plainly what was done or why it was skipped, and one failing step no longer stops the others.
- **Why plans were weak.** An apostrophe in a title ("Euclid's lemma") made the plan unreadable; replies were cut off at 1,024 tokens; plans with line breaks or long text were rejected; and the AI only knew your 20 most recent tasks. Replies can now be up to 8,192 tokens (with an automatic retry at a smaller limit if a provider refuses), the reader repairs the usual JSON slips, and long text is shortened instead of throwing the plan away.
- **A plan the AI wrote badly is fixed on the server.** If a plan is cut off or has a mistake, Folio asks the model once to rewrite just that block before you see anything. If that fails too, you get a short plain message and nothing is changed.
- **The "Ready for review" label on the plan card** was squashed into a tiny box and showed only one word. It now shows in full, and the plan and question cards keep a sensible minimum width.
- **Security alert.** GitHub flagged test code that looked like a Google API key. The tests now put fake keys together at run time (`src/lib/test-support/fake-keys.ts`); there is no key-shaped text in the source. (The fake key is not real, so nothing needs revoking.)

### Licence
- **Folio is now licensed under the Apache License 2.0** (was MIT): `LICENSE.txt`, a new `NOTICE` file, package and Cargo metadata, the installer's licence page and the README are updated.

### Added: Vercel
- **Folio can be deployed on Vercel** as a one-service project (`vercel.json`), with a deploy guide: `VERCEL_DEPLOYMENT.md`. Database locks use `DATABASE_URL_UNPOOLED` when it is set (Neon's Vercel integration sets it), long AI requests declare their time limit, and the site's address is worked out from Vercel when `APP_URL` is empty.
- **Reminders on any host:** `.github/workflows/reminders.yml` calls `/api/notifications/process` every 10 minutes (Vercel's free plan only allows a cron job once a day).

### Tests
- New: plan preview, workspace snapshot, operating manual, conversation fitting, action validation and `$ref` plans, fake-key fixtures. The AI actions integration script now runs real plans (project + milestones + tasks + sub-tasks, edits, bulk changes, partial failure) instead of the removed keyword parser.

## V1.9 — 2026-12-02

### Fixed
- **Folio AI now answers in the real app (web on Render and the Windows desktop app).** In the production build, the browser code that reads the AI's reply was left out of the bundle, because two files imported each other and the build tool dropped one. The reply arrived in under a second and then the chat crashed, stayed on "Running", and after a minute the server wrote "Folio lost contact" or "Worker stopped before completion". It did not happen in development mode, which is why earlier checks missed it. The two files no longer depend on each other.
- **The chat can no longer be left stuck by a bug in reading a reply.** If turning a request into a Folio action ever fails, the reply is still saved and shown.
- The plan card now lists the tasks by name instead of showing raw code, creating several tasks no longer asks you to tick a "destructive or bulk change" box, and the "Review only" button that did nothing was removed.

### Added
- **A build safety check** (`scripts/check-client-bundle.mjs`, run at the end of `npm run build`). It opens the finished browser bundle and stops the build with a plain message if any code Folio AI needs is missing. A broken build can no longer reach Render or the installer.
- Unit tests for reading AI replies (`intent-pipeline.test.ts`), added to the GitHub release check.

## V1.8 — 2026-12-02

### Security
- **Your AI key is now encrypted and kept on the server, not in your browser.** The key is sealed with AES-256-GCM (its own encryption key per saved key, derived from the server's `FOLIO_ENCRYPTION_KEY` with a fresh random salt and IV) and is bound to your account and provider, so a copied value will not open for anyone else. After you save it, Folio shows only its last four characters (`••••••••ab12`); the browser and the desktop app never hold the key again, and chat requests no longer carry it.
- **Old keys are moved automatically.** The first time Folio AI opens after the update, a key still stored in the browser (V1.6 and earlier) is uploaded to the encrypted store and wiped from the browser.
- **Rotating the server secret is safe.** Put the old secret in `FOLIO_ENCRYPTION_KEY_PREVIOUS`: saved keys keep working and are sealed again with the new one. If the old secret is simply dropped, people are asked to paste their key again.
- A server without an encryption secret refuses to save AI keys and says so in AI Settings instead of storing them weakly. Keys are deleted with the account. Privacy page updated.
- Keys are checked before they are saved (spaces, odd characters, a key that belongs to another provider) with a plain-English message.

### Fixed
- **"Worker stopped before completion" can no longer happen to a reply that is still streaming.** The server now knows which replies it is writing and the task checker never closes those, whatever happens to the browser's or the database's check-ins. A task is closed only when its reply is really over and nothing has checked in for 60 seconds, with a plain message ("Folio lost contact with this request… Press Retry").
- **Provider errors are specific for all four providers.** Anthropic, OpenAI, OpenRouter and Google now explain, in plain English, a key that was not accepted, no credit left, a used-up quota, a missing model, a provider outage, a dropped connection or a region block, instead of one generic line. Problems in the middle of a reply read the same way.
- **GPT-5 and o-series models could write no reply** for the same reason Gemini could: they think first and the thinking counts toward the length limit. They now get the same lighter thinking level and room as Gemini, with a retry if the model refuses the option. OpenRouter now uses `max_tokens`, the name OpenRouter documents.
- The default Anthropic models were retired versions; the list now offers Claude Sonnet 5.5 (default), Haiku 5.5 and Opus 5.5.

### Added
- **Test connection** in AI Settings: sends one tiny message and tells you whether the key, the model and the provider work, how fast, or exactly what is wrong.
- **Refresh list** in AI Settings: loads the models your key can really use from the provider. The Model box accepts any model name the provider offers.
- Saved keys show as "saved & encrypted" with Replace key and Remove key. A tick marks each provider that has a key.
- One log line per reply on the server (`reply started`, `reply finished` with the time to the first word, or `reply failed` with the reason). Keys never appear in logs.
- Docs: new "How your API key is protected" section; "When a reply is slow or fails" now covers every provider and Test connection.
- Tests: encryption vault (tampering, other account, rotation), key rules, provider error messages, limits for every provider. All are in the release pipeline.

### Changed
- `GET/PUT/DELETE /api/ai/keys`, `POST /api/ai/keys/test` and `POST /api/ai/keys/models` are new. Folio apps older than V1.8 still send the key in headers and keep working until they update; the server then stores nothing for them.
- Database: new table `folio_ai_keys` (migration `0014_folio_ai_keys`, applied automatically on start).

## V1.6 — 2026-11-29

### Fixed
- **"Worker stopped before completion" on every prompt (web and desktop).** Folio AI marked a reply as stopped when the browser's own check-ins did not reach the server for 60 seconds, even while your AI provider was still working. The server now keeps the task alive itself while it waits on the provider, so a late or blocked check-in can no longer fail a working reply. The message now appears only when both sides have really gone quiet (for example the tab was closed).
- **A provider that never answers left "Running" on screen forever.** After two minutes of silence the request now ends with "Your AI provider is taking too long to answer. Try again, or pick a faster model in AI Settings." and a Retry button.
- **Provider problems showed as "network error".** The server closed the stream in a way that threw away the message it had just sent (a rejected key, a rate limit, an empty reply). The message now reaches the screen.
- **The screen said "Running" next to an "Interrupted" message.** When the server has already closed a task, the browser now notices at its next check-in, stops waiting and shows the same state (with Retry), instead of an endless "Running" and a Stop button that did nothing.
- **Retry task was always refused** with "This task has already started an AI request". A retry now starts a fresh request.
- **Google Gemini 3 and 4 could write no reply.** These models think first and Google counts the thinking toward the length limit, so a 1,024-token limit could be used up before the first word. For Google, Folio now asks for a lighter thinking level and a 4,096-token limit, and asks again without the thinking option if a model refuses it. Other providers are unchanged.
- **The "Start a new conversation?" and "Delete this conversation?" boxes had their buttons touching the edge.** The buttons now line up with the text, and the duplicated sentence is gone.

### Changed
- **"Explore Folio AI" now opens the Folio AI chapter of the docs** (`/docs/ai`) in a new tab. The desktop app opens the same page of the Folio website in your normal browser.
- Your own messages show your initials in the avatar instead of a second "You".
- Docs: new section "When a reply is slow or fails" in the Folio AI chapter.
- New test for the Gemini limits (`src/lib/folio-ai/byok-service.test.ts`), added to the release pipeline.

## V1.5 — 2026-11-29

### Fixed
- **Google Calendar on the desktop app took you to the overview page.** The Connect button opened a web address that does not exist inside the app. It now finishes the connection in your normal web browser using a one-time link (valid for 10 minutes, works once), shows a "Google Calendar is connected" page, and the app notices by itself and starts syncing.
- **After signing in at Google, Folio sent you to `https://0.0.0.0:10000/…` ("This site can't be reached").** On Render the server only sees its own internal address, and Folio used it for the return trip. Folio now builds the address from `APP_URL` / `NEXT_PUBLIC_APP_URL`, then the forwarded host, then the Host header (ignoring `0.0.0.0`).
- The Google account was sometimes labelled "unknown Google account". It is now named after the account's primary calendar when Google does not share an email.
- The Calendar page now shows the result of connecting (connected or a plain-English reason) instead of silently ignoring it.
- Desktop: every Google Calendar route (status, calendars, events, sync) now accepts the desktop sign-in and answers with the right permission headers.

### Added
- **"Before you go to Google" page.** Google shows "Google hasn't verified this app" because Folio is open source and has not completed Google's review yet. Before anyone is sent to Google, Folio now explains why the warning appears, exactly what to click (*Advanced → Go to … (unsafe)*), what Folio can and cannot see, and how to disconnect. It appears on the web and in the desktop app.
- **A new face for Folio AI.** The assistant is now a small paper page with a folded corner in Folio's lavender (`src/components/folio-ai-mark.tsx`). It works in light and dark and respects "reduce motion". The Folio AI screen now shows the Folio logo once, in its header.
- **18 emotions for the assistant.** Besides idle, thinking, working, answering, done and error, it can now look happy, excited, in love, wink, calm, curious, listening, focused, surprised, confused, sleepy and sad. It reacts to what is happening: it listens while you type, narrows its eyes on a long message, is surprised when you reach the 4,000-character limit, looks curious while connecting, smiles when a reply is ready, winks when an action plan is waiting for you, is excited when every action worked, confused when only some did, and sad when something failed. When nothing is going on it follows the time of day (cheerful in the morning, calm in the evening, sleepy at night). Tap the assistant on the Folio AI home screen to say hi. The mood logic is in `src/lib/folio-ai/mascot-mood.ts`, with tests.
- **Documentation:** new `GOOGLE_CALENDAR.md`; new in-app docs sections ("Not verified" warning, Connecting from the desktop app); README, privacy page, terms page, website and onboarding text updated.
- Unit tests for the public-address logic (`src/lib/google-origin.test.ts`) and the mascot's moods (`src/lib/folio-ai/mascot-mood.test.ts`), added to the release pipeline.

### Removed
- **AI usage limits and counters.** Folio AI runs on your own provider key, so any limit is between you and your provider. The "AI usage" card, the "10,000 tokens / day" labels, the usage bar on the website, the daily allowance and the usage reservation routes are gone. Prompts are still capped at 4,000 characters per message. (`GET /api/ai/usage` stays as a fixed "nothing used" answer so desktop apps older than V1.5 keep working; existing usage tables are left untouched.)

## V1.4 — 2026-11-17

### Fixed
- **Desktop "My tasks" showed "You appear to be offline" and 0 tasks.** The Tasks page asked the website for its list instead of reading the copy stored on your computer. It now reads the local copy like Projects and Ideas do, so tasks appear instantly and work without internet.
- **Desktop Folio AI said it was offline and could not check an API key that works on the web.** The Folio AI services refused requests coming from the desktop app and never told Windows it was allowed to talk to them (the key check also sends custom key headers that needed approval). The AI routes (chat, conversations, tasks, usage, preferences, key check) and the workspace route now accept the desktop sign-in and answer with the right permission headers. AI actions started from the desktop (for example "create a project") also keep the desktop sign-in.
- **No scrolling in the Folio AI panel.** The panel was taller than the window with nothing allowed to scroll, so the bottom was cut off. The chats list, the conversation, and the side cards now scroll inside their own boxes; on small windows the whole screen scrolls.

### Changed
- **Folio AI now uses the real Folio logo** in the header, the chats sidebar and next to every assistant message (the old purple "AI" badge and robot face are gone).
- Routes that answer the desktop app now never fail silently: if one of them crashes, the app receives a plain-English message instead of a misleading "offline" notice.

## V1.3 — 2026-11-15

### Fixed
- **Release pipeline test failure** (`workspace-sync.test.ts`, "soft-deleted entities are hidden…"): the in-memory demo/test database now understands sub-queries (`groupBy`, `as`, and sub-query joins), which the Projects list uses. Real PostgreSQL was never affected.
- **Expired or missing sign-in returned a generic server error.** `/api/workspace` and the notification routes now answer HTTP 401 with "Your session has expired. Please sign in again." so the app can send you to the sign-in page, instead of 500 "couldn't be loaded".

## V1.2 — 2026-11-15

### Fixed
- **Projects page showed 0 projects / "We couldn't complete that request."** The database layer wrapped every query in a way that broke Drizzle sub-queries, so `/api/workspace/browse` crashed for projects and tasks. Fixed.
- **Desktop app "hanging" when the same account is open on web and desktop.** Two causes: (1) a single failed database connection permanently switched the server to an in-memory fallback, so sessions and data vanished until a restart; the server now retries, reconnects on its own and never swaps your data for a fake store. (2) The sync engine could wait forever on a stalled request, replaced the whole desktop workspace when a sign-in expired, and did not restart after signing in again. It now has timeouts, back-off retries, keeps your local data and asks you to sign in again with a small banner.
- **Sync push no longer loses changes silently.** Each change is applied in its own savepoint, so one bad change cannot roll back the rest.
- **Windows uninstall: "Folio is currently running… unable to kill Folio".** The program was installed as `app.exe` while the installer tried to close `Folio.exe`. It is now `folio.exe`, and the installer closes Folio in several independent ways (window close, process search by install folder including WebView2 helpers, `taskkill`) so it works with McAfee and other antivirus products. If Folio still cannot be closed, a plain-English dialog explains how to close it by hand and offers Retry.

### Changed
- **Folio AI now uses the same theme as the rest of Folio** in both light and dark. The separate "Synapse" palette and photo background were removed; the AI page follows the app-wide theme and its theme button switches the whole app.
- **Plain-English errors everywhere.** The "A little pause" screen is replaced by a clear message that says what happened, that your work is safe, and exactly what to try (with technical details tucked away for support). A broken view no longer takes down the whole app. API errors (database down, timeouts, expired sign-in, blocked requests) use simple sentences.
- Cargo package renamed `app` → `folio`; package metadata (description, author, license, repository) filled in.
- `tsconfig.json` no longer type-checks the unused `tests/` folder, so `npm run typecheck` is clean.

### Removed
- Unused `public/synapse-dusk.jpg`.
