# Changelog

Folio versions follow `V<major>.<minor>`: every release bumps the minor number (V1.1 → V1.2 → V1.3 …) and a major release moves to the next whole number (V2).
The version lives in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `package.json` and `src/lib/desktop-downloads.ts` (installer file names).

## V3.0 — 2026-12-10

The pre-launch hardening release: Folio ran a full security audit (67 checks) and fixed everything it found, cleaned up the UI bugs found in review, rewrote the legal pages, and added one-click demo workspaces. Installers and the website are version `3.0.0`.

### Security
- **Fail-closed secrets in production.** Folio now refuses to run in production if the encryption keys are missing or weak (it previously fell back to a key derived from the database URL). Existing encrypted tokens can be rotated with `FOLIO_ENCRYPTION_KEY_PREVIOUS`.
- **Full security headers on every page and API route:** an enforcing Content-Security-Policy (plus a report-only policy that sends reports to `/api/csp-report`), HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, a strict Referrer-Policy, and a closed-by-default Permissions-Policy.
- **CSRF hardening.** Cookie-authenticated mutations now require a same-origin `Origin` header (or same-origin fetch metadata); requests without either are rejected with a plain-English 403. Desktop Bearer requests are unaffected.
- **Bot protection on sign-up:** a honeypot field plus optional Cloudflare Turnstile (set the two `TURNSTILE_*` keys to enable it), both server-side. Bots get a fake “success” so they learn nothing.
- **New rate limits:** demo-workspace creation and Folio AI generation (60 requests / 15 minutes per account) join the existing sign-in limits.
- **CI on every push and pull request** (`.github/workflows/ci.yml`): lint, typecheck, build, unit tests, desktop-sync checks, and auth / account-deletion / email-flag / AI integration tests against a real Postgres service.
- **Build safety:** `ignoreBuildErrors` is now `false` — a type error fails the build instead of shipping.
- Removed dead code (`auth-landing.tsx`) and fixed the middleware, which protected a path the app doesn't have.
- Dependency audit: the critical `cross-spawn` advisory and eight moderates fixed (`npm audit fix`, no breaking changes); four moderate advisories remain in dev-only tooling (drizzle-kit chain) and do not affect the shipped app.
- `SECURITY.md` and `/.well-known/security.txt` now tell researchers how to report issues.

### Fixed (UI review)
- Calendar: removed the duplicated “All events” filter and the second “New event” button.
- Task details: the Project and Milestone selects no longer clip their labels (wider label column + hover tooltips), and the Notes box no longer cuts off its last line while typing.
- Landing showcase: the Folio AI tab’s chat input is no longer cropped (stage images now fit their frames instead of a forced 3:2 crop), and tab screenshots are preloaded so switching tabs doesn’t flash an empty stage.
- Landing hero: the Diwali sparkle no longer overlaps the recorded video’s Delete button.
- Workflows calendar card: month cells clip cleanly instead of letting “+N more” spill over the cell border; DIWALI badge has room to breathe.
- Dark landing header: an explicit colour rule guarantees the “Sign in” link stays readable.
- **Folio AI panel remount:** the AI panel was keyed to remount the moment workspace data finished loading, which silently orphaned in-flight AI tasks — conversation state (and the chat you were mid-way through) could reset between messages. The panel now mounts once per account and only resets when the account actually changes.

### Added
- **One-click demo workspace** on the sign-in and sign-up screens: a fresh example workspace, no account needed, automatically purged after ~24 hours (rate-limited per network).
- **Terms of Service and Privacy Policy rewritten** as full, detailed documents (liability, AI/BYOK specifics, Google API disclosures, retention, your rights, contact).
- Data-export and account-deletion commitments are stated honestly in the legal pages (export on request until self-serve ships).

### Changed
- Package renamed from `nextjs-postgresql-template` to `folio`.
- Screenshot capture tooling no longer leaks its environment into other scripts.
- **Development hot-reload:** `allowedDevOrigins` in `next.config.ts` (extendable with `ALLOWED_DEV_ORIGINS`, comma-separated hostnames) so Next 16 accepts HMR WebSocket connections from `127.0.0.1` and preview/proxy hosts instead of blocking them with a 403 and silently detaching hot-reload.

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
