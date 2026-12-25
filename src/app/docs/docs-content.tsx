import Link from "next/link";
import { DocsCodeBlock as CodeBlock } from "@/components/docs-code-block";
import { DocsExperience } from "@/components/docs-experience";
import { CLOUD_PROVIDER_COUNT, CLOUD_PROVIDER_NAMES, LOCAL_PROVIDER_NAMES } from "@/lib/folio-ai/provider-names";
import { RELEASE_LABEL } from "@/lib/desktop-downloads";

export const chapters = [
  {
    id: "architecture",
    title: "1. Architecture & philosophy",
    sections: [
      ["philosophy", "Less switching, more doing"],
      ["system-map", "System map"],
      ["workspace-runtime", "Workspace runtime"],
      ["api-contracts", "HTTP contracts"],
    ],
  },
  {
    id: "database",
    title: "2. Environment & database",
    sections: [
      ["environment", "Environment variables"],
      ["schema", "Core Drizzle schema"],
      ["migrations", "Migration lifecycle"],
      ["db-troubleshooting", "Fixing connection errors"],
    ],
  },
  {
    id: "security",
    title: "3. Authentication & deep links",
    sections: [
      ["sessions", "Sessions and credentials"],
      ["web-oauth", "Google and GitHub OAuth"],
      ["desktop-auth", "Desktop protocol handoff"],
      ["hardening", "What Folio checks on every request"],
      ["account-deletion", "Deleting your account"],
      ["email-features", "Email features"],
    ],
  },
  {
    id: "productivity",
    title: "4. Productivity engines",
    sections: [
      ["projects-milestones", "Projects and milestones"],
      ["task-management", "Kanban and dense task lists"],
      ["ideas", "Idea incubation"],
      ["search-filters", "Search, filters & saved views"],
      ["reminders", "Reminders & notifications"],
    ],
  },
  {
    id: "calendar-sync",
    title: "5. Google Calendar sync",
    sections: [
      ["google-warning", "“Not verified” warning"],
      ["desktop-google", "Connecting from the desktop app"],
      ["local-google", "Calendar without an account"],
      ["ai-calendar", "Folio AI and your calendar"],
      ["google-setup", "Google Cloud setup"],
      ["sync-engine", "Incremental synchronization"],
      ["sync-resilience", "Errors and recovery"],
    ],
  },
  {
    id: "ai",
    title: "6. Folio AI & BYOK providers",
    sections: [
      ["ambient-ai", "Context and trust boundaries"],
      ["prompt-design", "Planning prompts"],
      ["byok-api", "BYOK provider configuration and limits"],
      ["ai-models", "Models, attachments and thinking levels"],
      ["ai-local-user", "Folio local user (desktop)"],
      ["ai-ondevice", "Folio AI on your computer"],
      ["ai-search", "Web search"],
      ["ai-keys", "How your API key is protected"],
      ["ai-planning", "How Folio AI plans your work"],
      ["ai-reliability", "When a reply is slow or fails"],
    ],
  },
  {
    id: "desktop",
    title: "7. Tauri desktop client",
    sections: [
      ["tauri-architecture", "Local-first architecture"],
      ["desktop-signin", "Signing in from the app"],
      ["desktop-sync", "Offline use and sync"],
      ["tauri-config", "Configuration reference"],
      ["desktop-packaging", "Build, signing, release"],
      ["desktop-uninstall", "Installing & uninstalling"],
      ["desktop-stuck", "Will not open or uninstall"],
    ],
  },
  {
    id: "operations",
    title: "8. Hosting, reminders & releases",
    sections: [
      ["vercel-deploy", "Deploy on Vercel"],
      ["reminders-cron", "Reminders in the background"],
      ["self-hosting", "Run it on your own server"],
      ["releases", "Versions & releases"],
      ["dev-checks", "Local development & checks"],
      ["screenshots", "Product screenshots"],
      ["contributing", "Contributing & licence"],
      ["legal", "Legal, terms & privacy"],
      ["troubleshooting", "Plain-English fixes"],
    ],
  },
] as const;

const schemaCode = `import { sql } from "drizzle-orm";
import {
  boolean, index, integer, jsonb, pgTable, text, timestamp,
  uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import type { PersonalPreferences } from "@/lib/personalization";

export const users = pgTable("folio_users", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"),
  provider: text("provider").notNull().default("email"),
  weeklyGoal: integer("weekly_goal").notNull().default(12),
  authUserId: text("auth_user_id"),
  personal: jsonb("personal").$type<Partial<PersonalPreferences>>().notNull().default({}),
  onboardingStep: integer("onboarding_step").notNull().default(0),
  onboardingVersion: integer("onboarding_version").notNull().default(1),
  onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  welcomeEmailSentAt: timestamp("welcome_email_sent_at", { withTimezone: true }),
  guideDismissedAt: timestamp("guide_dismissed_at", { withTimezone: true }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("folio_users_auth_user_id_idx").on(table.authUserId),
]);

export const sessions = pgTable("folio_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
});

export const projects = pgTable("folio_projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  status: text("status").notNull().default("Planning"),
  priority: text("priority").notNull().default("Medium"),
  color: text("color").notNull().default("violet"),
  icon: text("icon").notNull().default("layout"),
  category: text("category").notNull().default("Personal"),
  startDate: text("start_date"),
  dueDate: text("due_date"),
  favorite: boolean("favorite").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("folio_projects_user_idx").on(table.userId),
  index("folio_projects_filter_idx").on(table.userId, table.archived, table.status, table.dueDate),
  index("folio_projects_search_idx").using("gin", sql\`to_tsvector('simple', \${table.name} || ' ' || \${table.description} || ' ' || \${table.category})\`),
]);

export const milestones = pgTable("folio_milestones", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  dueDate: text("due_date"),
  completed: boolean("completed").notNull().default(false),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("folio_milestones_user_idx").on(table.userId),
  index("folio_milestones_project_idx").on(table.projectId),
]);

export const tasks = pgTable("folio_tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  milestoneId: uuid("milestone_id").references(() => milestones.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  status: text("status").notNull().default("todo"),
  completed: boolean("completed").notNull().default(false),
  priority: text("priority").notNull().default("Medium"),
  startDate: text("start_date"),
  dueDate: text("due_date"),
  labels: text("labels").array().notNull(),
  estimateMinutes: integer("estimate_minutes"),
  notes: text("notes").notNull().default(""),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("folio_tasks_user_idx").on(table.userId),
  index("folio_tasks_filter_idx").on(table.userId, table.status, table.dueDate),
  index("folio_tasks_project_progress_idx").on(table.userId, table.projectId, table.completed),
  index("folio_tasks_search_idx").using("gin", sql\`to_tsvector('simple', \${table.title} || ' ' || \${table.description} || ' ' || \${table.notes})\`),
]);

export const subtasks = pgTable("folio_subtasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  completed: boolean("completed").notNull().default(false),
  completedAt: timestamp("completed_at"),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("folio_subtasks_user_idx").on(table.userId),
  index("folio_subtasks_task_idx").on(table.taskId),
]);

export const ideas = pgTable("folio_ideas", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  category: text("category").notNull().default("Personal"),
  color: text("color").notNull().default("yellow"),
  status: text("status").notNull().default("Just an idea"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("folio_ideas_user_idx").on(table.userId),
  index("folio_ideas_search_idx").using("gin", sql\`to_tsvector('simple', \${table.title} || ' ' || \${table.description} || ' ' || \${table.category})\`),
]);

export const googleAccounts = pgTable("folio_google_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  googleUserId: text("google_user_id").notNull(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  picture: text("picture"),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  accessTokenEnc: text("access_token_enc"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  scopes: text("scopes").array().notNull().default([]),
  writeEnabled: boolean("write_enabled").notNull().default(false),
  connectionError: text("connection_error"),
  lastSyncAt: timestamp("last_sync_at"),
  lastSyncStatus: text("last_sync_status").notNull().default("never"),
  lastSyncDetail: jsonb("last_sync_detail"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("folio_google_accounts_user_idx").on(table.userId),
]);

export const googleCalendars = pgTable("folio_google_calendars", {
  id: uuid("id").defaultRandom().primaryKey(),
  accountId: uuid("account_id").notNull().references(() => googleAccounts.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id").notNull(),
  summary: text("summary").notNull().default(""),
  description: text("description").notNull().default(""),
  backgroundColor: text("background_color"),
  primary: boolean("primary").notNull().default(false),
  selected: boolean("selected").notNull().default(true),
  visible: boolean("visible").notNull().default(true),
  syncToken: text("sync_token"),
  lastSyncedAt: timestamp("last_synced_at"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("folio_google_calendars_unique_idx").on(table.accountId, table.calendarId),
  index("folio_google_calendars_user_idx").on(table.userId),
]);

export const googleEvents = pgTable("folio_google_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accountId: uuid("account_id").notNull().references(() => googleAccounts.id, { onDelete: "cascade" }),
  calendarId: text("calendar_id").notNull(),
  googleEventId: text("google_event_id").notNull(),
  recurringEventId: text("recurring_event_id"),
  title: text("title").notNull().default(""),
  description: text("description").notNull().default(""),
  location: text("location").notNull().default(""),
  startAt: timestamp("start_at"),
  endAt: timestamp("end_at"),
  startDate: text("start_date"),
  endDate: text("end_date"),
  allDay: boolean("all_day").notNull().default(false),
  timezone: text("timezone"),
  status: text("status").notNull().default("confirmed"),
  htmlLink: text("html_link"),
  organizer: text("organizer"),
  attendees: integer("attendees").notNull().default(0),
  etag: text("etag"),
  googleUpdatedAt: timestamp("google_updated_at"),
  localDirty: boolean("local_dirty").notNull().default(false),
  localUpdatedAt: timestamp("local_updated_at"),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("folio_google_events_unique_idx").on(table.accountId, table.googleEventId),
  index("folio_google_events_user_idx").on(table.userId),
  index("folio_google_events_task_idx").on(table.taskId),
  index("folio_google_events_start_idx").on(table.startAt),
]);`;

const apiContracts = `GET /api/workspace
  200 { user, projects, tasks, subtasks, ideas, milestones, activities }
  401 { error }

POST | PATCH | DELETE /api/workspace
  Request: { kind: "projects" | "tasks" | "milestones" | "subtasks" | "ideas",
             id?: UUID, data?: object, action?: "convert", ids?: UUID[] }
  Success: { item, activity, projects, tasks, subtasks }
  Invalid input: 400 { error }; cross-origin: 403 { error }; missing item: 404

POST /api/auth
  Request: { action: "login" | "register", email, password, name?, next? }
  Success: { user }; session cookie is HTTP-only

GET /api/auth/session
  200 { user } | 401 { error }

GET /api/auth/oauth/google
GET /api/auth/oauth/github
  Redirects to provider consent; accepts safe next=... and desktop=1

GET /api/auth/oauth/{provider}/callback
  Validates provider state + browser cookie, exchanges code with PKCE,
  creates web session or a short-lived desktop handoff.

GET  /api/integrations/google
GET  /api/integrations/google/connect[?write=1][&upgrade=1][&ack=1][&handoff=<token>]
     Web: without ack=1 it sends people to /calendar?connect=google, which opens
     Folio's explanation page first; with ack=1 it redirects to Google.
     handoff=<token>: one-time link made for the desktop app (see below).
POST /api/integrations/google/connect-link
     Desktop (Bearer): returns { url } — a signed, single-use link (10 minutes)
     that the app opens in the system browser.
GET  /api/integrations/google/callback
     Finishes the connection. Web: back to /calendar?google=<outcome>.
     Desktop link: /google-connected?status=…&code=<outcome>.
GET  /api/integrations/google/calendars
POST /api/integrations/google/calendars
POST /api/integrations/google/events
PUT  /api/integrations/google/events
POST /api/integrations/google/sync[?full=1]
  Authenticated routes return JSON; mutating routes enforce same-origin checks.
  The desktop app calls them with its Bearer sign-in (CORS is answered for the
  desktop origins only).
GET  /api/ai/usage
  Kept only for desktop apps older than V1.5. Always returns "nothing used";
  Folio AI has no usage limits and stores no usage.

POST /api/auth/desktop/login | register          (desktop app, email and password)
  Success: { user, token, expiresAt }; token is a 90-day Bearer sign-in.

POST /api/auth/desktop/approve                   (same-origin, browser tab)
  Request: { code: 64 hex chars, approve: true | false }
  Success: { ok: true, approved: boolean }; confirms or declines the pending
  desktop sign-in after checking the 6-character match code on /desktop-auth.

GET  /api/auth/desktop/poll?flow=<flow id>       (desktop app)
  { ready: false } until the browser sign-in finishes, then { ready: true, code }.

POST /api/auth/desktop/exchange
  Request: { code: 64 lowercase hexadecimal characters }
  Success: { user, token, expiresAt, destination }; the one-time code is consumed
  atomically. Used or expired code: 401.

POST /api/sync/push                              (desktop, Bearer)
  Request: { mutations: [...] } (at most 200). Last write wins; each item is
  reported as applied, skipped or rejected. Deletes become tombstones.
GET  /api/sync/pull[?since=<ISO time>]           (desktop, Bearer)
  Everything the server changed after "since", including tombstones, plus
  server_time, has_more, the profile and recent activity. The cursor is the
  server's own clock, so an edit made offline and uploaded late still reaches
  every device. No "since" returns a full snapshot. While has_more is true,
  ask again with the new server_time (large workspaces arrive in pages).

GET  /api/search?q=...&scope=all|projects|tasks|ideas
GET  /api/workspace/browse?kind=tasks|projects&filters=<JSON>&limit=60&offset=0
GET | POST | DELETE /api/search/recent           (last eight searches)
GET | POST | DELETE /api/filters                 (saved filters, 30 per page)
  All owner-scoped, private and no-store; cross-origin requests are refused.

POST | GET /api/notifications/process
  With x-folio-cron-secret (or Bearer) = FOLIO_CRON_SECRET: processes every
  user's due reminders. With a signed-in session: only that user's.
  503 if no secret is configured; 401 for a wrong secret.

DELETE /api/account
  Same-origin, rate-limited, re-authenticated. Removes the account and all data.

GET /api/health
  { ok: true } when the database answers, otherwise 500 { ok: false }.`;

const environmentExample = `# Required by src/db/index.ts; local example only.
DATABASE_URL=postgresql://folio:folio@localhost:5432/folio
# Optional. Only if your provider gives a separate direct (unpooled) address, as Neon does.
DATABASE_URL_UNPOOLED=

# Generate a unique secret with: openssl rand -hex 32
# Use the generated value here; never commit this file.
FOLIO_ENCRYPTION_KEY=

# Public canonical app origin. Set APP_URL in production and use HTTPS.
APP_URL=http://localhost:3000
NEXT_PUBLIC_APP_URL=http://localhost:3000

# OAuth is optional during local development. Add the credentials from each
# provider console to enable its sign-in or calendar integration.
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=

# Calendar callback override is useful behind proxies; otherwise Folio derives
# /api/integrations/google/callback from the request origin.
GOOGLE_REDIRECT_URI=

# Optional operational settings
SMTP_URL=
SMTP_FROM=
# Long random value that allows the background reminder check (see chapter 8).
FOLIO_CRON_SECRET=`;

const sessionCode = `import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sessions } from "@/db/schema";

const scryptAsync = promisify(scrypt);
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE = "folio_session";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires,
  };
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await scryptAsync(password, salt, 64) as Buffer;
  return \`\${salt}:\${key.toString("hex")}\`;
}

export async function verifyPassword(password: string, stored: string) {
  const [salt, hash, extra] = stored.split(":");
  if (extra || !/^[a-f0-9]{32}$/i.test(salt || "") ||
      !/^[a-f0-9]{128}$/i.test(hash || "")) return false;
  const candidate = await scryptAsync(password, salt, 64) as Buffer;
  return timingSafeEqual(Buffer.from(hash, "hex"), candidate);
}

export async function createSession(userId: string) {
  await destroySession();
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_MS);
  await db.insert(sessions).values({
    userId,
    tokenHash: hashToken(token),
    expiresAt,
  });
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(expiresAt));
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }
  jar.set(SESSION_COOKIE, "", {
    ...cookieOptions(new Date(0)),
    maxAge: 0,
  });
}`;

const tauriConfig = `{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Folio",
  "version": "3.2.0",
  "identifier": "com.folio.workspace",
  "build": {
    "beforeBuildCommand": "npm run build:desktop",
    "beforeDevCommand": "npm run dev",
    "devUrl": "http://localhost:3000",
    "frontendDist": "../out"
  },
  "app": {
    "windows": [{
      "title": "Folio - Management Studio",
      "width": 1280,
      "height": 820,
      "minWidth": 900,
      "minHeight": 600,
      "resizable": true,
      "dragDropEnabled": false,
      "theme": "Dark",
      "url": "index.html"
    }],
    "security": { "csp": null }
  },
  "bundle": {
    "active": true,
    "targets": "all",
    "publisher": "Folio",
    "license": "Apache-2.0",
    "category": "Productivity",
    "icon": [
      "icons/32x32.png", "icons/128x128.png", "icons/128x128@2x.png",
      "icons/icon.icns", "icons/icon.ico"
    ],
    "windows": { "nsis": { "installMode": "currentUser" } },
    "macOS": { "minimumSystemVersion": "10.15" }
  },
  "plugins": { "deep-link": { "desktop": { "schemes": ["folio"] } } }
}`;

const rustDeepLink = `#[cfg(desktop)]
use std::time::Duration;
#[cfg(desktop)]
use tauri::{Emitter, Manager};

// Seconds Folio is given to shut down cleanly after its window closes.
#[cfg(desktop)]
const SHUTDOWN_GRACE_SECONDS: u64 = 6;

// Brings the window to the front, or opens a fresh one if none exists.
#[cfg(desktop)]
fn bring_up_main_window(app: &tauri::AppHandle) -> bool { /* ... */ }

// Ends the program shortly after the main window is gone.
#[cfg(desktop)]
fn start_exit_watchdog(app: tauri::AppHandle) {
  let _ = std::thread::Builder::new()
    .name("folio-exit-watchdog".into())
    .spawn(move || {
      std::thread::sleep(Duration::from_secs(SHUTDOWN_GRACE_SECONDS));
      if app.get_webview_window("main").is_none() {
        std::process::exit(0);
      }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let mut builder = tauri::Builder::default();
  #[cfg(desktop)]
  {
    builder = builder.plugin(tauri_plugin_single_instance::init(
      |app, args, _cwd| {
        // Work happens on its own thread so the window system is never blocked.
        let app = app.clone();
        let deep_link = args.into_iter().find(|arg| arg.starts_with("folio://"));
        let _ = std::thread::Builder::new()
          .name("folio-second-launch".into())
          .spawn(move || {
            let created = bring_up_main_window(&app);
            if let Some(url) = deep_link {
              if created { std::thread::sleep(Duration::from_secs(3)); }
              let _ = app.emit("deep-link://new-url", vec![url]);
            }
          });
      },
    ));
    builder = builder.on_window_event(|window, event| {
      if let tauri::WindowEvent::Destroyed = event {
        if window.label() == "main" {
          start_exit_watchdog(window.app_handle().clone());
        }
      }
    });
  }
  builder
    .plugin(tauri_plugin_deep_link::init())
    .plugin(tauri_plugin_opener::init())
    // Local-first storage: the SQLite copy of the workspace (folio.db).
    .plugin(tauri_plugin_sql::Builder::default().build())
    .setup(|app| {
      #[cfg(all(debug_assertions, any(target_os = "linux", target_os = "windows")))]
      {
        use tauri_plugin_deep_link::DeepLinkExt;
        app.deep_link().register_all()?;
      }
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}`;

const desktopListener = `"use client";

import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { desktopExchangeHandoffCode, isNetworkError } from "@/lib/desktop/auth-store";

export function DesktopDeepLinkListener() {
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const handledCodes = new Set<string>();

    const exchangeCode = async (code: string) => {
      if (handledCodes.has(code)) return;
      handledCodes.add(code);
      try {
        // Posts the code to /api/auth/desktop/exchange and stores the user and
        // the 90-day token locally. The session gate then shows the workspace.
        await desktopExchangeHandoffCode(code);
      } catch (error) {
        // Offline is expected and silent; a definite refusal is shown on the sign-in screen.
        if (!isNetworkError(error)) {
          window.dispatchEvent(new CustomEvent("folio:desktop-handoff-error", {
            detail: { message: error instanceof Error ? error.message : "Desktop sign-in could not be completed." },
          }));
        }
      }
    };

    const handleUrls = (urls: string[]) => {
      for (const rawUrl of urls) {
        try {
          const url = new URL(rawUrl);
          const code = url.searchParams.get("code");
          if (url.protocol === "folio:" && url.hostname === "auth" &&
              code && /^[a-f0-9]{64}$/.test(code)) {
            void exchangeCode(code);
          }
        } catch {
          // A malformed link can never carry a valid code, so it is ignored.
        }
      }
    };

    void (async () => {
      const { getCurrent, onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
      unlisten = await onOpenUrl(handleUrls);
      if (disposed) { unlisten(); return; }
      const currentUrls = await getCurrent();
      if (currentUrls) handleUrls(currentUrls);
    })().catch(() => { /* never fatal: email sign-in still works */ });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  return null;
}`;

const Callout = ({
  kind,
  title,
  children,
}: {
  kind: "Note" | "Warning" | "Tip";
  title: string;
  children: React.ReactNode;
}) => {
  const tones = {
    Note: "border-sky-400/40 bg-sky-400/[0.07] text-sky-100",
    Warning: "border-amber-400/40 bg-amber-400/[0.07] text-amber-100",
    Tip: "border-violet-400/40 bg-violet-400/[0.07] text-violet-100",
  };
  return (
    <aside className={`my-6 rounded-xl border-l-2 px-5 py-4 ${tones[kind]}`}>
      <strong className="mb-1 block text-sm">{kind}: {title}</strong>
      <div className="text-sm leading-7 text-slate-300">{children}</div>
    </aside>
  );
};

function ChapterTitle({ number, title, lead }: { number: string; title: string; lead: string }) {
  return (
    <header className="mb-10 border-b border-slate-800 pb-8">
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-violet-300">
        Chapter {number}
      </p>
      <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">{title}</h2>
      <p className="mt-4 max-w-3xl text-base leading-8 text-slate-400">{lead}</p>
    </header>
  );
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h3 id={id} className="mb-4 scroll-mt-24 text-xl font-semibold tracking-tight text-white">
      {children}
    </h3>
  );
}

export type ChapterId = (typeof chapters)[number]["id"];

export function DocsChapterContent({ chapterId }: { chapterId: ChapterId }) {
  return (
    <DocsExperience key={chapterId} chapters={chapters} activeChapterId={chapterId}>
        <main className="min-w-0">
          <article className="space-y-24">
            {chapterId === "architecture" && (
            <section id="architecture" className="scroll-mt-24">
              <ChapterTitle number="01" title="Architecture, Philosophy & Unified Workspace Engine" lead="Folio puts the information and actions needed for a personal workday into one coherent workspace. Its architectural center is a server-owned, user-scoped data model with a responsive client that can render multiple ways of working over the same entities." />
              <SectionTitle id="philosophy">Less switching, more doing</SectionTitle>
              <p className="leading-8">The product thesis is “Less switching, more doing.” A common workday spreads planning across a notes tool, an issue tracker, a calendar, and an AI chat. The resulting four-tab productivity tax is not only the time to change windows: it is the repeated cost of re-establishing context, reconciling dates, and deciding which copy of a plan is authoritative. Folio combines projects, tasks, milestones, ideas, calendar events, and an optional AI assistant around a single personal workspace.</p>
              <p className="mt-4 leading-8">This is a product boundary, not a claim that every external tool disappears. Google Calendar remains an integration; the app’s workspace remains the canonical home for Folio project and task data. External event mirrors add schedule context without turning a calendar provider into a source of project status. The interface favors progressive disclosure: a high-level overview for orientation, project views for outcomes, Kanban and list surfaces for execution, and an idea inbox for uncommitted thoughts.</p>
              <Callout kind="Tip" title="Keep one source of truth per responsibility">
                A project owns scope and health; a task owns execution state; a milestone groups deliverables; a Google mirror owns provider event identity and sync state. Cross-link those records rather than duplicating their lifecycles.
              </Callout>

              <SectionTitle id="system-map">System map</SectionTitle>
              <p className="mb-4 leading-8">The diagram separates browser rendering, server-side application logic, persistence, external OAuth/calendar services, and the optional desktop host. Next.js 16 and React Server Components support server rendering; client components handle interactions that need browser state. Turbopack is available through the Next.js development/build toolchain, not a separate data service.</p>
              <CodeBlock language="architecture diagram" code={`┌────────────────────────────── Folio client ──────────────────────────────┐
│ Browser: React 19 / Next.js 16 App Router                                │
│ Server Components + route handlers     Client Components + local state  │
│        │ workspace/API requests                     │ UI events          │
└────────┼────────────────────────────────────────────┼───────────────────┘
         ▼                                            │
┌──────────────────────── Next.js server ──────────────┼───────────────────┐
│ Auth/session boundary · route handlers · domain logic · Drizzle ORM     │
│ Validation · user ownership filters · transactions · integrations       │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ SQL
                               ▼
                     ┌─────────────────────┐
                     │ PostgreSQL          │
                     │ Folio-owned tables  │
                     │ Drizzle migrations  │
                     └─────────────────────┘

Google OAuth / Calendar API ◄──── encrypted server-side integration
BYOK AI provider           ◄──── authenticated server route; your own key, no Folio usage limit

┌──────────────────────── Tauri v2 desktop ───────────────────────────────┐
│ Rust host + native WebView (WebView2 / WKWebView / WebKitGTK)           │
│ Bundled interface (out/) + local SQLite copy of your workspace          │
│ Sync engine ◄──► /api/sync/push and /api/sync/pull on the Folio server  │
└─────────────────────────────────────────────────────────────────────────┘
                                      ▲
                       folio://auth?code=... one-time handoff`}/>
              <p className="leading-8">The desktop app is local-first. Its window opens a bundled static copy of the interface (<code>out/index.html</code>, built by <code>npm run build:desktop</code>) and reads and writes a local SQLite database, so it works without a connection. A background sync engine exchanges changes with the same Folio server the website uses, and the desktop app signs in with its own token rather than a browser cookie. Server-only features such as Folio AI and Google Calendar call the website’s API. Chapter 7 describes the desktop app in full.</p>

              <SectionTitle id="workspace-runtime">Workspace runtime and state changes</SectionTitle>
              <p className="leading-8">The workspace loader fetches a user’s projects, tasks, subtasks, ideas, milestones, recent activities, and timezone preference in parallel. Each SQL query scopes by the authenticated user ID. The client hook maintains a typed workspace snapshot and performs interactive updates so controls can respond quickly; API success is the authority for durable state. The safe optimistic-update pattern is: capture the prior value, apply the anticipated state, send the mutation, merge the returned canonical row and related timestamps, and restore the prior value with a visible error if the request fails.</p>
              <ol className="my-5 list-decimal space-y-2 pl-6 leading-7">
                <li>Read the current session on the server; do not trust a client-supplied user ID.</li>
                <li>Load the workspace aggregate with bounded activity history and cache disabled for private responses.</li>
                <li>Apply local interaction state (selection, drag preview, filters) independently from persisted state.</li>
                <li>Mutate using the resource kind and validated payload; enforce ownership in the write predicate.</li>
                <li>Return the updated entity and side effects so the client converges on server state.</li>
              </ol>
              <p className="leading-8">The application uses route handlers for JSON APIs; do not document or introduce unimplemented server actions as if they were the current mutation interface. When adding a server action, apply the same authorization, validation, transaction, and error-surfacing rules as the existing routes.</p>

              <SectionTitle id="api-contracts">HTTP contracts and error semantics</SectionTitle>
              <p className="mb-3 leading-8">The contracts below summarize the current high-level public shape. Individual handlers may add resource-specific validation and optional fields; consult the route implementation before relying on a narrow shape in an integration.</p>
              <CodeBlock language="http contract" code={apiContracts}/>
              <Callout kind="Warning" title="User ownership is not implied by UUID secrecy">
                Every data operation must include the authenticated user predicate, even if identifiers are unguessable. Mutating JSON endpoints must reject cross-origin requests and return explicit 4xx/5xx responses rather than success-shaped empty data.
              </Callout>
              <h4 className="mt-7 text-base font-semibold text-white">Choosing the rendering boundary</h4>
              <p className="mt-3 leading-8">Keep static product explanation, legal information, and documentation on the server-rendered path wherever interaction does not require browser state. Use client components for stateful controls—drag previews, keyboard focus, AI response streaming, search dialogs, and theme-aware interactions—not as a blanket wrapper around data fetching. This reduces the amount of JavaScript that must hydrate and makes the server the natural place to enforce authentication before sensitive workspace data is serialized.</p>
              <p className="mt-3 leading-8">A route handler should own the HTTP boundary and delegate business rules to domain modules when a behavior is reused. Keep provider-specific payload parsing near the integration boundary, translate it to Folio’s internal types, then return a stable application shape. This avoids leaking external API naming conventions into every view. For private workspace responses, set non-cacheable response semantics unless the caching layer is explicitly keyed by authenticated identity and has been tested against cross-user leakage.</p>
              <div className="docs-request-steps my-6">
                <span>REQUEST LIFECYCLE</span>
                <ol>
                  <li><b>01</b> Session lookup</li>
                  <li><b>02</b> Validate input</li>
                  <li><b>03</b> Scope by owner</li>
                  <li><b>04</b> Commit mutation</li>
                  <li><b>05</b> Reconcile client</li>
                </ol>
              </div>
            </section>
            )}

            {chapterId === "database" && (
            <section id="database" className="scroll-mt-24">
              <ChapterTitle number="02" title="Environment Configuration, Database Schema & Migrations" lead="Folio uses PostgreSQL as the durable workspace store and Drizzle ORM as the typed query and schema layer. A base SQL bootstrap establishes original tables; the ordered Drizzle journal applies incremental changes." />
              <SectionTitle id="environment">Environment variables</SectionTitle>
              <p className="leading-8"><code>DATABASE_URL</code> is required by the PostgreSQL pool. <code>FOLIO_ENCRYPTION_KEY</code> protects persisted Google OAuth credentials, the AI keys people save in AI Settings, and signed state; use a random, stable secret of at least 32 characters in production and keep a protected backup. Changing the key makes previously encrypted credentials unreadable and requires users to reconnect. Production OAuth-provider checks also require an HTTPS <code>APP_URL</code> and a correctly sized encryption key.</p>
              <CodeBlock language=".env.local" code={environmentExample}/>
              <div className="my-6 overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">Variable</th><th className="p-3">Purpose and handling</th></tr></thead>
                  <tbody className="divide-y divide-slate-800">
                    {[
                      ["DATABASE_URL", "PostgreSQL connection string used by the server pool and migration tools. Keep it server-only."],
                      ["DATABASE_URL_UNPOOLED", "Optional direct (non-pooled) address. Used only for jobs that hold a lock across several statements: creating or updating tables, and the reminder scheduler. Neon’s Vercel integration sets it for you."],
                      ["FOLIO_ENCRYPTION_KEY", "Stable secret for AES-256-GCM token sealing and HMAC state signing. Generate randomly; never expose with NEXT_PUBLIC_."],
                      ["FOLIO_ENCRYPTION_KEY_PREVIOUS", "Optional. Old secret(s), comma-separated, kept while rotating FOLIO_ENCRYPTION_KEY so saved AI keys keep opening and are sealed again with the new secret."],
                      ["APP_URL", "Canonical HTTPS origin in production; used by OAuth provider readiness checks, outbound URLs, and the Google Calendar redirect and return links. Set it on any host that runs behind a proxy so redirects never use the server’s internal address."],
                      ["NEXT_PUBLIC_APP_URL", "Public app origin used for selected redirect construction. Anything with this prefix is bundled for clients; never put secrets here."],
                      ["TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY", "Optional. Turns on Cloudflare Turnstile (a free, privacy-friendly human check) on the sign-up page. Both must be set; if only one is set, sign-up stays closed on purpose instead of running without the check."],
                      ["FOLIO_TRUSTED_PROXY_HOPS", "Optional. How many proxies sit in front of Folio when it is not on Vercel (default 1). Folio uses it to find a visitor’s real address for rate limits, so a made-up X-Forwarded-For header cannot get around them."],
                      ["GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET", "OAuth web-client credentials used by Google Calendar connect and Google sign-in."],
                      ["GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET", "OAuth app credentials for GitHub sign-in."],
                      ["GOOGLE_REDIRECT_URI", "Optional explicit Google Calendar callback URI when proxy headers cannot provide the correct public origin."],
                      ["SMTP_URL / SMTP_FROM", "Optional mail transport and sender identity for email features."],
                      ["FOLIO_CRON_SECRET", "Optional secret that allows the scheduled reminder check (POST /api/notifications/process). Send it as an x-folio-cron-secret header or a Bearer token. Without it, reminders are only evaluated while someone has Folio open."],
                      ["CRON_SECRET", "Optional alias that Vercel Cron sends as a Bearer token on a Pro plan. Folio accepts it in place of FOLIO_CRON_SECRET."],
                      ["NEXT_PUBLIC_FOLIO_API_URL", "Desktop build only. The website address the desktop app talks to. It defaults to https://folio-management-studio.vercel.app; set it as a GitHub Actions variable to point a build at your own deployment."],
                      ["NEXT_PUBLIC_EMAIL_FEATURES_ENABLED", "Set to true to show email verification and password recovery in the interface. Off by default (see Email features in chapter 3)."],
                    ].map(([name, description]) => <tr key={name}><th className="whitespace-nowrap p-3 align-top font-mono text-xs text-violet-200">{name}</th><td className="p-3 leading-6 text-slate-400">{description}</td></tr>)}
                  </tbody>
                </table>
              </div>

              <SectionTitle id="schema">Core Drizzle schema (as implemented)</SectionTitle>
              <p className="leading-8">The following is the complete Drizzle definition for the requested core records, Google account/token table, calendar cache, and event mirror, including their declared indexes. Folio names these actual tables <code>folio_google_accounts</code>, <code>folio_google_calendars</code>, and <code>folio_google_events</code> rather than generic <code>accounts</code> and <code>calendar_events</code>. The live source of truth remains <code>src/db/schema.ts</code>; that module also defines auth identities and flows, activity, reminders, notifications, AI, and auxiliary tables not duplicated in this excerpt. Dates intended as date-only values are strings in <code>YYYY-MM-DD</code> form to avoid accidental timezone shifts.</p>
              <CodeBlock language="typescript · src/db/schema.ts" code={schemaCode}/>
              <p className="leading-8">A few schema choices are deliberate. Projects and tasks carry <code>userId</code> so reads and writes can enforce tenant ownership. Removing a user cascades through user-owned records. Removing a project or milestone leaves its tasks intact by nulling the optional link; removing a task removes its subtasks. Task status has four application values (<code>todo</code>, <code>in_progress</code>, <code>in_review</code>, <code>done</code>) and the legacy boolean <code>completed</code> is kept consistent by application logic. Ordering belongs to subtask rows via <code>position</code>; Kanban columns are status buckets, not separately persisted column records.</p>
              <Callout kind="Note" title="Additional schema details">
                Calendar state is spread across <code>folio_google_accounts</code>, <code>folio_google_calendars</code>, and <code>folio_google_events</code>. Each provider event is idempotently keyed by account and Google event ID; per-calendar sync tokens support incremental updates. See the Google Calendar chapter for conflict fields and behavior.
              </Callout>

              <SectionTitle id="migrations">Migration lifecycle and verification</SectionTitle>
              <p className="leading-8">The repository bootstrap applies two layers in order: idempotent base SQL from <code>src/db/base-schema-statements.json</code>, then migrations from <code>drizzle/</code> via Drizzle’s migrator. It holds a PostgreSQL advisory lock while applying both layers. The Neon-managed <code>neon_auth</code> namespace is not created or migrated by Folio. Avoid running schema push against production as an unreviewed deployment shortcut.</p>
              <CodeBlock language="powershell / shell" code={`# Install dependencies from the lockfile first.
npm install

# Apply the app's base schema and ordered migration journal.
npm run db:init

# Read-only comparison of live PostgreSQL columns against Drizzle definitions.
npm run db:verify

# Run the repository's migration runner explicitly when operating on a
# pre-existing installation; use the documented app script.
npm run db:migrate

# Inspect a proposed Drizzle migration before applying it.
npx drizzle-kit generate

# Development-only schema push. Review target DATABASE_URL before running.
npx drizzle-kit push`}/>
              <p className="leading-8">Use <code>drizzle-kit generate</code> to create a reviewed migration from schema changes. Commit the generated SQL, inspect foreign keys and indexes, and apply it through the deployment’s controlled migration step. <code>drizzle-kit push</code> is a development convenience that may apply schema changes directly and is not equivalent to a reviewed, replayable migration. After changes, run <code>npm run db:verify</code>; it is read-only and reports missing Folio tables/columns and the applied journal count. For a fresh install, <code>npm run db:init</code> is the canonical bootstrap in this repository.</p>
              <Callout kind="Warning" title="Protect production data">
                Take a tested database backup before destructive DDL. Review migrations for data loss, lock duration, nullability backfills, and rollback strategy. Always verify which database the environment points to before executing a write command.
              </Callout>
              <h4 className="mt-7 text-base font-semibold text-white">Data ownership, indexes, and query shape</h4>
              <p className="mt-3 leading-8">A user-owned row should be queried with both its primary identifier and authenticated <code>userId</code>; a foreign key proves referential integrity but does not by itself prove the current caller owns a referenced project. When accepting a task’s project or milestone ID, verify that the referenced record belongs to the same user inside the transaction. This closes the gap between a valid UUID and an authorized relationship. Cascades keep deletion predictable, while <code>set null</code> preserves user work when an optional parent is removed.</p>
              <p className="mt-3 leading-8">Indexes are chosen for the access paths the UI uses: per-user filters, status and due-date views, project progress calculations, and full-text search. PostgreSQL GIN indexes improve search and filtering at the cost of additional write amplification and storage; avoid creating overlapping indexes without measuring query plans. When list sizes grow, add bounded pagination and a stable order key rather than returning an unbounded workspace snapshot. Keep multi-row operations—idea conversion, task status plus completion timestamp, and provider sync cursor advancement—inside a database transaction where partial success would leave inconsistent state.</p>
              <Callout kind="Tip" title="Back up both data and secrets">
                A recoverable deployment needs a PostgreSQL backup and the matching encryption key stored separately in a protected secret manager. A database restore without its token-encryption key can restore Folio records but cannot recover Google refresh credentials.
              </Callout>

              <SectionTitle id="db-troubleshooting">Fixing connection errors</SectionTitle>
              <p className="leading-8">Run <code>npm run db:check</code> at any time. It contacts <code>DATABASE_URL</code>, prints where it is pointing (provider, host and database, never the password) and, if it fails, the exact cause and the fix. The sign-in and sign-up pages show the same explanation as a notice instead of crashing when the database cannot be reached.</p>
              <div className="my-6 overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">Message</th><th className="p-3">Likely cause and fix</th></tr></thead>
                  <tbody className="divide-y divide-slate-800">
                    {[
                      ["password authentication failed for user", "The server answered but refused the password in DATABASE_URL. Copy the full connection string again from your provider (Neon: Dashboard, then Connect, then Copy). It may be a placeholder, an old password, or a reset role. If the password has special characters, encode them first: @ becomes %40, # becomes %23, % becomes %25, ? becomes %3F and / becomes %2F."],
                      ["ECONNREFUSED, or a timeout", "Nothing is listening at that host and port. Start your local PostgreSQL (for example with Docker) or point DATABASE_URL at a hosted database, and check any IP allow-list."],
                      ["relation \"folio_users\" does not exist", "You connected, but the tables were never created. Run npm run db:init, then npm run db:verify."],
                    ].map(([message, fix]) => <tr key={message}><th className="p-3 align-top text-left font-mono text-xs text-violet-200">{message}</th><td className="p-3 leading-6 text-slate-400">{fix}</td></tr>)}
                  </tbody>
                </table>
              </div>
              <p className="leading-8">After changing an environment file, restart the server: Next.js reads it only at startup. Then <code>npm run db:check</code> should print that it connected and the credentials were accepted. Never run screenshots or destructive tests against a production database; both refuse to start unless the database is a dedicated local one.</p>
            </section>
            )}

            {chapterId === "security" && (
            <section id="security" className="scroll-mt-24">
              <ChapterTitle number="03" title="Authentication, Security & Custom Protocol Deep Linking" lead="Folio keeps provider credentials on the server, uses short-lived OAuth flows and opaque browser sessions, and gives the desktop client a single-use handoff code rather than a reusable browser cookie." />
              <SectionTitle id="sessions">Session lifecycle and credential protection</SectionTitle>
              <p className="leading-8">Password credentials are derived with Node’s <code>scrypt</code> using a per-password random salt and a 64-byte output. Stored form is <code>salt:derived-key</code> in hex. Verification validates both encoded lengths before comparing equal-length byte buffers with <code>timingSafeEqual</code>. Session creation generates 32 cryptographically random bytes, returns the raw token only to the browser cookie, and persists its SHA-256 hash in <code>folio_sessions</code>. The cookie is <code>HttpOnly</code>, <code>SameSite=Lax</code>, path-wide, and <code>Secure</code> in production. Its seven-day expiry is checked against the database for each authenticated request.</p>
              <CodeBlock language="typescript · lifecycle excerpt" code={sessionCode}/>
              <p className="leading-8">Logout deletes the current token hash and expires the cookie. Renewal updates a still-live session; expired sessions are not resurrected. OAuth state is random, bound to an HttpOnly browser cookie, stored hashed with a ten-minute flow expiry, and consumed atomically on callback. Provider exchange uses PKCE S256. These controls are complementary: state/browser binding prevents cross-browser callback substitution; PKCE binds the authorization code exchange; the persisted one-time flow prevents replay.</p>
              <Callout kind="Warning" title="Never log raw credentials">
                Do not log passwords, raw session tokens, OAuth authorization codes, refresh tokens, encryption keys, or the complete callback query. Store only derived or encrypted forms where the feature requires persistence.
              </Callout>

              <SectionTitle id="web-oauth">Google and GitHub OAuth walkthrough</SectionTitle>
              <ol className="my-5 list-decimal space-y-2 pl-6 leading-7">
                <li>The browser visits <code>/api/auth/oauth/google</code> or <code>/api/auth/oauth/github</code>. Folio validates provider configuration and rate-limits the attempt.</li>
                <li>The server creates random state, a separate browser-binding value, and a PKCE verifier; it stores hashes and an encrypted verifier in <code>auth_flows</code> with a short expiry.</li>
                <li>The provider redirects back to <code>/api/auth/oauth/{`{provider}`}/callback</code>. Folio checks state, browser binding, provider, expiry, and (for account linking) the existing session.</li>
                <li>Folio exchanges the one-time code server-to-server with the PKCE verifier and verifies provider identity. Google requires a verified email; GitHub resolves a verified address through its email endpoint.</li>
                <li>Identity resolution links only under explicit rules; Folio does not automatically merge unrelated accounts that happen to share an email.</li>
                <li>Web sign-in creates a normal session; desktop sign-in creates an expiring handoff record and redirects to the custom protocol.</li>
              </ol>
              <p className="leading-8">Google sign-in uses <code>openid email profile</code>; Google Calendar authorization is a separate integration flow described later. OAuth credentials belong in server environment variables only. In production, register exact HTTPS callback URLs in provider consoles and set the canonical app origin correctly.</p>

              <SectionTitle id="desktop-auth">Desktop deep link: browser to one-time session handoff</SectionTitle>
              <p className="leading-8">Email and password sign-in happens inside the desktop app against <code>/api/auth/desktop/login</code> and <code>/register</code>; no browser cookie is created. Google and GitHub cannot run inside an embedded window, so the app builds the provider address with <code>desktop=1</code> and a random flow id and opens it in the user’s system browser with <code>openUrl</code> from <code>@tauri-apps/plugin-opener</code>. After the provider confirms the person, the callback creates a random 256-bit hex code, stores only its hash with a <strong>five-minute</strong> expiry, and redirects the browser to <code>/desktop-auth?code=...</code>. That page opens <code>folio://auth?code=...</code>, and Tauri’s deep-link plugin delivers the URL to the app. The app also polls <code>/api/auth/desktop/poll</code> with its flow id, so a blocked link does not stop the sign-in. Either way the app posts the code to <code>/api/auth/desktop/exchange</code>, which deletes the matching unexpired row and mints a 90-day desktop token in one step, so a stolen or replayed code cannot be used a second time. The single-instance plugin focuses the running window and forwards a second-launch URL instead of opening a competing copy. The full walk-through, including what the browser page shows, is in chapter 7.</p>
              <CodeBlock language="rust · src-tauri/src/lib.rs" code={rustDeepLink}/>
              <p className="leading-8">Two details in this file keep the app dependable. A second launch (for example a <code>folio://</code> link or a taskbar click) always ends with a visible window: <code>bring_up_main_window</code> reuses the existing one or opens a new one. And once the main window is gone, <code>start_exit_watchdog</code> ends the program after six seconds, because the SQL plugin closes the local database on exit and that wait can last forever on a computer with real-time antivirus scanning. Without it an invisible process stays alive and makes the taskbar icon, Alt + Tab and the uninstaller misbehave. <code>npm run check:desktop</code> fails if either piece is removed.</p>
              <CodeBlock language="typescript · deep-link listener excerpt" code={desktopListener}/>
              <p className="leading-8">The listener accepts only <code>folio://auth</code> with a 64-character lowercase hex code before contacting the exchange endpoint, which validates the request JSON, hashes the code, checks expiry, and consumes the handoff in one SQL delete-returning operation. The destination it returns is chosen on the server from an allowlisted set of workspace paths; never navigate to a raw user-provided URL. The <code>/desktop-auth</code> page is marked <code>noindex</code> and sends no referrer, because its address can hold a one-time code.</p>
              <Callout kind="Note" title="The protocol is an input boundary">
                Custom URL schemes can be invoked by other local applications. Treat every URL as untrusted input, enforce a strict path/host/parameter allowlist, keep handoff codes short-lived and one-time, and never place a long-lived session token in a deep link.
              </Callout>
              <h4 className="mt-7 text-base font-semibold text-white">Security review checklist for auth changes</h4>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
                <li>Normalize email addresses before account lookup and enforce database uniqueness to handle simultaneous sign-ups.</li>
                <li>Rate-limit credential and provider flows without using raw email addresses or session secrets as limiter keys.</li>
                <li>Keep redirect destinations on an explicit allowlist; reject protocol-relative URLs, backslashes, control characters, and external hosts.</li>
                <li>Check cookie flags and HTTPS proxy configuration in the deployed environment, not only in local development.</li>
                <li>Return clear user-facing failures while keeping provider response bodies and secrets out of logs.</li>
                <li>Test expiry, cancellation, replay, account-link mismatch, and second-instance launch as first-class flow branches.</li>
              </ul>
              <p className="mt-3 leading-8">The session token is a bearer credential: possession grants the associated account’s authority. Hashing it at rest limits exposure from database reads, but does not replace TLS, cookie protections, authorization checks, or session invalidation. Rotate sessions on authentication boundaries, expire them server-side, and make account deletion and recovery invalidate existing credentials. If adding a new OAuth provider, validate the provider’s identity token or fetch profile through its authenticated API; a matching email string without a verified-email guarantee is not proof of identity.</p>

              <SectionTitle id="hardening">What Folio checks on every request (V3.0)</SectionTitle>
              <p className="leading-8">Folio 3.0 is a hardening release. This is what the server does for every request, so you know what to expect and what to keep configured when you host it yourself. It lists checks, not guarantees: no website can be called “100% secure”.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-7">
                <li><strong>Same-site only.</strong> A request that changes anything (<code>POST</code>, <code>PATCH</code>, <code>PUT</code>, <code>DELETE</code>) must come from Folio’s own site, or carry the desktop app’s Bearer token. A request with no <code>Origin</code> header is only allowed when the browser says it is same-origin.</li>
                <li><strong>Real visitor address.</strong> Rate limits use the address your host reports (on Vercel, <code>x-real-ip</code>). Elsewhere Folio counts <code>FOLIO_TRUSTED_PROXY_HOPS</code> proxies from the end of <code>X-Forwarded-For</code>, so a made-up header cannot hide an attacker.</li>
                <li><strong>No guessed links.</strong> Emails and sign-in links are built from <code>APP_URL</code> in production, never from the <code>Host</code> header. If <code>APP_URL</code> is missing in production, Folio sends no email rather than a link that could point somewhere else.</li>
                <li><strong>Desktop sign-in needs your approval.</strong> A link that starts a desktop sign-in must be approved by the person who started it, in the browser they started it in, before the app receives a session. Connecting Google Calendar shows a confirmation page first, and a demo workspace can never connect one.</li>
                <li><strong>Browser protections.</strong> Every page is sent with a Content-Security-Policy, <code>X-Frame-Options: DENY</code>, <code>X-Content-Type-Options</code>, a strict Referrer-Policy, a Permissions-Policy that switches off camera, microphone, location and payments, and (in production) HSTS. The policy still allows inline scripts because Next.js needs them; a nonce-based policy is a future step.</li>
                <li><strong>No weak fallback key.</strong> In production, if no encryption key is set, Folio refuses to connect accounts or save AI keys instead of using a made-up key. Set <code>FOLIO_ENCRYPTION_KEY</code> on every host.</li>
                <li><strong>Sign-up protection.</strong> Sign-ups are limited to ten an hour per address and can require Cloudflare Turnstile (set <code>TURNSTILE_SITE_KEY</code> and <code>TURNSTILE_SECRET_KEY</code>). If Turnstile is half-configured, sign-up closes instead of running unprotected.</li>
                <li><strong>Demo workspace.</strong> “Try the demo workspace” on the sign-in and sign-up pages creates a throwaway account (provider <code>demo</code>, address <code>demo-…@example.invalid</code>) with sample data. It signs out after 24 hours and a scheduled clean-up deletes it, and only accounts matching that exact pattern are ever deleted this way.</li>
                <li><strong>Reporting a problem.</strong> See <code>SECURITY.md</code> and <code>/.well-known/security.txt</code>.</li>
              </ul>

              <SectionTitle id="account-deletion">Deleting your account</SectionTitle>
              <p className="leading-8">Anyone can erase their account and everything in it: <strong>Settings, then Account, then Danger Zone, then Delete account</strong>. A dialog lists what will go: projects and milestones, tasks and sub-tasks, ideas, connected Google Calendar accounts and their encrypted credentials, Folio AI conversations, saved AI keys and preferences, and the account itself with its passwords, linked sign-ins and sessions. The button stays disabled until you type your email address (or <em>delete my account</em>) and, for password accounts, your current password. Accounts that signed in only with Google or GitHub confirm with the typed email.</p>
              <p className="mt-4 leading-8">On the server, <code>DELETE /api/account</code> takes the user from the session cookie, never from the request, checks same-origin, rate-limits the attempt and revokes the Google Calendar refresh token on a best-effort basis. It then deletes every child table in dependency order, followed by the user row, inside a single transaction, so a failure rolls everything back. Every statement is scoped to that user, and shared tables such as the scheduler log and rate limits are never touched. Afterwards the session cookie is cleared and the browser returns to the home page with a short confirmation; an old session receives 401.</p>

              <SectionTitle id="email-features">Email features</SectionTitle>
              <p className="leading-8">Email verification and password recovery are fully built on the server, but they are hidden in the interface unless <code>NEXT_PUBLIC_EMAIL_FEATURES_ENABLED</code> is <code>true</code> (the default is off). The switch only affects what people see: the <em>Forgot your password?</em> link, <code>/recover</code>, verification prompts and <code>/verify-email</code> show a calm notice instead. The server routes keep working, with single-use recovery links that last 30 minutes and verification links that last 24 hours.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li>An address counts as verified only when a valid verification link is used, or when the provider itself says so: Google’s <code>email_verified</code> claim, or GitHub’s verified-email list, never the public profile email. A password reset never verifies an address.</li>
                <li>No page or action requires a verified email.</li>
                <li>Email errors are generic and never show mail settings. A failed delivery is never recorded as sent.</li>
                <li>To turn the features on: set <code>SMTP_URL</code> and <code>SMTP_FROM</code> (port 465 uses implicit TLS; 587 and 25 use STARTTLS), try it on a staging copy, then set the flag and redeploy, because <code>NEXT_PUBLIC_</code> values are fixed at build time.</li>
              </ul>
              <p className="mt-4 leading-8">Folio sends mail over ordinary SMTP with Nodemailer, so any provider works. With <strong>Resend</strong>, use its SMTP relay. You need a domain you own, verified with the DKIM and SPF records Resend shows you (DMARC is recommended), and <code>SMTP_FROM</code> must use that domain. Set these as server variables only, never as <code>NEXT_PUBLIC_</code>. If SMTP is not set up, Folio skips sending quietly and sign-up and sign-in still work.</p>
              <CodeBlock language=".env · Resend example" code={`SMTP_URL="smtps://resend:YOUR_RESEND_API_KEY@smtp.resend.com:465"
SMTP_FROM="Folio <hello@mail.your-domain.example>"`}/>
              <p className="mt-4 leading-8">In local development, <code>http://localhost:3000/dev/emails</code> opens an <strong>email preview studio</strong>. It shows all six email templates in desktop (640 px), mobile (375 px) and plain-text views, checks the buttons and links, and tries awkward names such as a missing, very long or special-character name.</p>
            </section>
            )}

            {chapterId === "productivity" && (
            <section id="productivity" className="scroll-mt-24">
              <ChapterTitle number="04" title="Core Productivity Engines" lead="Projects, milestones, tasks, subtasks, and ideas share a typed data foundation but have distinct state transitions. The interface can change representation without changing the owner of the underlying record." />
              <SectionTitle id="projects-milestones">Projects, milestones, progress, and health</SectionTitle>
              <p className="leading-8">A project records name, description, workflow status, priority, category, dates, appearance, favorite state, and archive state. Milestones represent checkpoints within the project. Tasks can reference a project and optionally a milestone. The present progress helper counts tasks assigned to a project and computes <code>round(done / total × 100)</code>; it returns zero when no tasks exist. Milestone progress counts tasks assigned to that milestone and returns 100% when the milestone itself is explicitly completed, even when it has no child tasks. Otherwise it uses the same rounded fraction, or zero for an empty milestone.</p>
              <CodeBlock language="typescript · progress semantics" code={`function projectProgress(projectId: string, tasks: Task[]) {
  const items = tasks.filter(task => task.projectId === projectId);
  const done = items.filter(task => task.completed).length;
  return { total: items.length, done,
    percent: items.length ? Math.round(done / items.length * 100) : 0 };
}

function milestoneProgress(milestone: Milestone, tasks: Task[]) {
  const items = tasks.filter(task => task.milestoneId === milestone.id);
  const done = items.filter(task => task.completed).length;
  return { total: items.length, done,
    percent: milestone.completed ? 100 :
      items.length ? Math.round(done / items.length * 100) : 0 };
}`}/>
              <p className="leading-8">Health is a derived presentation metric, not a persisted project status. The project UI combines completion, date proximity, overdue work, and project state for a quick signal; keep this derivation explainable and make thresholds consistent across cards and detail views. Project lifecycle values are Planning, In progress, On hold, and Completed. Archiving is a separate boolean so a completed or paused project can remain available without cluttering active views.</p>
              <p className="mt-4 leading-8">Archival should remain an explicit user action unless a future policy is defined. The current schema has an <code>archived</code> boolean and no scheduled retention rule; do not silently auto-archive records based only on age or completion. If an automatic archive policy is introduced, expose its criteria, preserve an audit trail, and make restoration straightforward.</p>

              <SectionTitle id="task-management">Dual task management: Kanban and dense list</SectionTitle>
              <p className="leading-8">The task board and task list are two projections over the same task entity. The board groups tasks into workflow buckets: To do, In progress, In review, and Completed. During a drag, the browser may display a temporary position preview, but a successful drop must persist the resulting status through the workspace API. Task ordering in the current schema is not represented by a general task-position field; do not infer stable manual ordering across reloads. If durable within-column ranking is needed, add an explicit order key and migration before claiming it.</p>
              <p className="mt-4 leading-8">The high-density list is for scanning and keyboard-driven work. A reliable interaction model keeps focus visible, scopes shortcuts to the list (and ignores editable inputs), separates selection from completion, and reports bulk failures. Typical commands include arrow-key movement between rows, Enter to open a selected task, and a documented completion shortcut. Do not trigger destructive bulk actions without a clear selection and confirmation. Batch mutations use the task-only bulk API branch, validate every UUID, constrain writes to the authenticated user, and return the changed records for reconciliation.</p>
              <div className="my-5 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5"><h4 className="font-semibold text-white">Kanban interaction contract</h4><ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-400"><li>Keep the current task ID stable while dragging.</li><li>Show a local preview; persist only the intended status change on drop.</li><li>On network or validation failure, restore the previous lane and announce the error.</li><li>Support a non-drag path for keyboard and assistive-technology users.</li></ul></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5"><h4 className="font-semibold text-white">Dense list interaction contract</h4><ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-400"><li>Maintain one active row and an independent selected set.</li><li>Keep shortcuts away from text fields and dialogs.</li><li>Batch only supported task operations; display partial or total failures clearly.</li><li>Preserve query, filters, and selection intentionally after mutations.</li></ul></div>
              </div>
              <p className="leading-8">Task records support priority, start and due dates, labels, notes, estimates, completion time, optional project/milestone links, and subtasks. The legacy <code>completed</code> boolean is kept in sync with <code>status === &quot;done&quot;</code>; mutations must update both to avoid inconsistent readers. A subtask’s <code>position</code> provides ordered checklist display and can be reindexed after drag or insert.</p>

              <SectionTitle id="ideas">Idea incubator and promotion</SectionTitle>
              <p className="leading-8">Ideas reduce the activation cost of capturing an unfinished thought. They have lightweight metadata (title, description, category, color, status, timestamp) and three current workflow labels: Just an idea, Exploring, and Ready to start. Promotion is a deliberate transition, not an automatic AI side effect: the workspace route locks the idea row, creates a Planning project using the idea’s title, description, category, and color, deletes the original idea, records an activity entry, and commits the related database work as a transaction. The conversion operation is safe to retry only insofar as the source idea still exists; on a second request the server returns a not-found/validation response instead of creating a duplicate.</p>
              <p className="mt-4 leading-8">The current conversion does not automatically invent milestones or subtasks; the new project begins as a formal container for the user to plan. A future enhancement can ask Folio AI to propose an execution tree, but should preview proposed content and require confirmation before creating records. This preserves the useful distinction between idea capture and commitment.</p>
              <Callout kind="Tip" title="Keep capture friction low">
                An idea can remain intentionally incomplete. Avoid requiring a due date, project, or task breakdown at capture time; make the transition to structured work progressive and reversible where the data model allows it.
              </Callout>
              <h4 className="mt-7 text-base font-semibold text-white">Consistency rules worth preserving</h4>
              <p className="mt-3 leading-8">Treat <code>status</code> as the workflow vocabulary and keep the compatibility <code>completed</code> flag synchronized in every write path, including bulk edits, AI proposals, imports, and task conversion. Set and clear <code>completedAt</code> at the same time as the status transition. These values answer different questions: status explains the workflow stage; the timestamp records when completion occurred. Reopening a task should not leave a stale completion timestamp that analytics can mistake for a current completion.</p>
              <p className="mt-3 leading-8">Progress percentages are useful summaries but can hide blocked work and unequal task sizes. They count tasks equally in the current helper, so a one-minute checkbox and a multi-day deliverable each contribute one unit. If weighted progress is introduced, define the weight source and behavior for tasks without estimates, then label the metric clearly. Health should combine a small number of explainable signals and remain derived so that changing a deadline does not require a separate consistency migration.</p>
              <p className="mt-3 leading-8">For larger workspaces, compute view projections from indexed server queries rather than repeatedly scanning all tasks in every component. Keep keyboard navigation in a roving-focus model, announce status changes to screen readers, and provide buttons or menus as alternatives to drag-only operations. On concurrent edits, the API response is canonical; stale client snapshots should be reconciled or refreshed rather than written back wholesale.</p>

              <SectionTitle id="search-filters">Search, filters &amp; saved views</SectionTitle>
              <p className="leading-8"><strong>Global search</strong> opens from the header search button or with <kbd>Ctrl</kbd> + <kbd>K</kbd> (<kbd>Cmd</kbd> + <kbd>K</kbd> on a Mac). It looks through projects, tasks and ideas at once, or one kind at a time, and shows status, priority, project and the matching snippet with your words highlighted. Use the arrow keys to move, <kbd>Enter</kbd> to open and <kbd>Esc</kbd> to close. Titles rank above matches that are only in the notes, and task notes, labels and project names are searchable. Folio keeps your last eight searches, which you can remove one by one or clear. Half-typed words are not saved.</p>
              <p className="mt-4 leading-8"><strong>Filters</strong> work on the Tasks and Projects pages and apply as you change them. Tasks can be filtered by status, priority, project (or none), labels, a due-date range, overdue, today, this week, upcoming, completed and no due date. Projects can be filtered by status, priority, progress range, start and deadline ranges, overdue, due this week, no deadline and archived. Choices inside one filter (for example two statuses) mean <em>either</em>; separate filters mean <em>and</em>. You can sort by created, updated, due date, priority or name, and empty dates always stay last.</p>
              <p className="mt-4 leading-8"><strong>Saved filters</strong> keep a query, its filters and its sort order under a name. Save one, reapply it from the Saved menu, or delete it. You can keep up to 30 per page, and a duplicate name gets a friendly message. Switching between Board, List and Calendar (or Grid and List for projects) keeps your filters. Results load 60 at a time with <em>Load more</em> and an accurate total.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>On the web</strong>, <code>GET /api/search</code> and <code>GET /api/workspace/browse</code> run every condition, sort and count in PostgreSQL, using full-text matching with a plain substring fallback. Input is debounced by 220 ms, an older answer can never replace a newer one, and every query is parameterised, bounded and limited to the signed-in person’s own records. Recent searches and saved filters have their own routes (<code>/api/search/recent</code>, <code>/api/filters</code>).</li>
                <li><strong>On the desktop</strong>, the same screens search and filter the local SQLite copy, so they work offline and give the same results.</li>
                <li>Relative dates such as <em>today</em> and <em>this week</em> (Monday to Sunday) use the timezone saved in your notification settings, falling back to UTC.</li>
                <li>Folio does not search Google Calendar events or notifications, and there is no assignee filter, because tasks belong to one person.</li>
              </ul>

              <SectionTitle id="reminders">Reminders &amp; notifications</SectionTitle>
              <p className="leading-8">Folio can remind you about a task at a time you choose, about tasks that are due soon or overdue, about projects and milestones, and about Google Calendar events. Choose what you want, your timezone and your quiet hours under <strong>Settings, then Notifications &amp; reminders</strong>. Reminders appear in the bell menu in the top bar.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>No duplicates.</strong> Every reminder is recorded once. Even if you clear a notification, the same reminder is never created again.</li>
                <li><strong>Quiet hours.</strong> A reminder that falls inside your quiet hours waits and is sent when they end, unless you finished or cancelled the task or event in the meantime.</li>
                <li><strong>Catching up.</strong> After downtime, reminders that came due while Folio was unreachable are created on the next check, including missed calendar reminders from the last twelve hours.</li>
                <li><strong>Honest status.</strong> The settings panel tells you whether the background check is set up. Until it is, it says so, and reminders are only worked out while someone has Folio open. It shows when the check last ran.</li>
              </ul>
              <p className="mt-4 leading-8">Setting up the background check takes one secret and two GitHub settings; the steps are in chapter 8 under <em>Reminders in the background</em>. Behind the scenes each check is protected by a database lock, so two overlapping runs never create the same reminder twice.</p>
            </section>
            )}

            {chapterId === "calendar-sync" && (
            <section id="calendar-sync" className="scroll-mt-24">
              <ChapterTitle number="05" title="Native Google Calendar Bi-Directional Synchronization" lead="Calendar integration is an explicit, revocable OAuth capability. Folio first requests calendar read access; event-write access is a separate incremental grant. For an account, the server stores encrypted credentials and a bounded mirror of selected calendars and events; for a Folio local user, the desktop app keeps the key on the computer and talks to Google itself." />
              <SectionTitle id="google-warning">“Google hasn’t verified this app”: why it appears and how to continue</SectionTitle>
              <p className="leading-8">When you connect Google Calendar, Google shows a warning screen before its permission page. The cause is Google’s app review, called <strong>verification</strong>. An app that asks to read people’s calendars has to pass it, and Folio is an independent open-source project that has not completed it yet. Until an app is verified, Google puts this screen in front of it for every account, whatever the app actually does. The screen is about the review status; it does not mean Google found a problem. Folio’s code is public, so you can read exactly what it does and which permissions it asks for in <code>src/lib/google.ts</code>.</p>
              <p className="mt-4 leading-8">Because the screen worries people who do not know why it appears, Folio never sends anyone to Google without explaining it first. Pressing <strong>Connect Google Calendar</strong> opens a page that says what Google will show, which buttons to press, what Folio can and cannot see, and how to undo it. Nothing is sent to Google until you press <strong>Continue to Google</strong> (web) or <strong>Continue in my browser</strong> (desktop).</p>
              <h4 className="mt-7 text-base font-semibold text-white">What to click</h4>
              <ol className="my-4 list-decimal space-y-2 pl-6 leading-7">
                <li>In Folio, open <strong>Calendar</strong> (or <strong>Settings → Integrations</strong>) and choose <strong>Connect Google Calendar</strong>.</li>
                <li>Read Folio’s page, then press <strong>Continue to Google</strong>.</li>
                <li>On Google’s screen, choose the account whose calendar you want to see in Folio.</li>
                <li>Google says <strong>“Google hasn’t verified this app”</strong>. Click the small <strong>Advanced</strong> link near the bottom. Do not press <strong>Back to safety</strong>; that cancels the connection.</li>
                <li>Click <strong>Go to your-folio-address (unsafe)</strong>. Google adds “unsafe” to every app it has not reviewed.</li>
                <li>Read the permission list and press <strong>Continue</strong> (or <strong>Allow</strong>). You return to Folio and your events appear after a moment.</li>
              </ol>
              <div className="my-6 overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">Permission</th><th className="p-3">When it is asked</th><th className="p-3">What it allows</th></tr></thead>
                  <tbody className="divide-y divide-slate-800">
                    <tr><th className="whitespace-nowrap p-3 align-top font-mono text-xs text-violet-200">calendar.readonly</th><td className="p-3 leading-6 text-slate-400">Always, when you connect</td><td className="p-3 leading-6 text-slate-400">See your calendars and their events. Nothing is changed.</td></tr>
                    <tr><th className="whitespace-nowrap p-3 align-top font-mono text-xs text-violet-200">calendar.events</th><td className="p-3 leading-6 text-slate-400">Only if you turn on event writing later; Google asks separately</td><td className="p-3 leading-6 text-slate-400">Create and edit events from Folio.</td></tr>
                    <tr><th className="whitespace-nowrap p-3 align-top text-xs text-slate-300">Everything else</th><td className="p-3 leading-6 text-slate-400">Never</td><td className="p-3 leading-6 text-slate-400">Folio does not ask for Gmail, Drive, contacts, or your password.</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="leading-8">To disconnect, open <strong>Settings → Integrations → Manage connection → Disconnect</strong>. To remove access from Google’s side, open <code>myaccount.google.com/permissions</code>, choose Folio, and remove access. Nothing in your Google Calendar is deleted either way. Everything else in Folio works without Google Calendar, so skipping the connection costs nothing.</p>
              <Callout kind="Note" title="“Access blocked” instead of the warning">
                If Google shows <strong>“Access blocked: Folio has not completed the Google verification process”</strong> or <strong>Error 403: access_denied</strong>, the Google Cloud project is in <em>Testing</em> mode and your Google account is not on its test-user list. This is a project setting, not something you did wrong. On the hosted app, open an issue on GitHub and ask to be added. If you host Folio yourself, add the account under <strong>Google Auth platform → Audience → Test users</strong>, or publish the consent screen.
              </Callout>
              <Callout kind="Tip" title="For people who host Folio themselves">
                The warning cannot be removed from Folio’s side; only Google’s review (or keeping the project private to listed test users or one Workspace organization) changes it. The explanation page lives in <code>src/components/integrations/google-connect-notice.tsx</code> and shows your own address, taken from the browser, so a self-hosted copy explains itself correctly. Do not promise people a verification date; Google decides that.
              </Callout>

              <SectionTitle id="desktop-google">Connecting from the desktop app</SectionTitle>
              <p className="leading-8">The desktop app has no Google session of its own, and Google does not allow sign-in inside an embedded window, so the connection is finished in the system browser and the app notices when it is done. Before V1.5 the button opened an address inside the app that did not exist there, which sent people to the overview page; that path is gone.</p>
              <ol className="my-4 list-decimal space-y-2 pl-6 leading-7">
                <li>The app shows the same explanation page, then calls <code>POST /api/integrations/google/connect-link</code> with its Bearer sign-in.</li>
                <li>The server returns <code>{`{ url }`}</code>: a link signed with <code>FOLIO_ENCRYPTION_KEY</code> that carries the account, the purpose, and a one-time id. It is valid for 10 minutes and works once; the id is recorded when it is first used.</li>
                <li>The app opens the link in the default browser. The browser goes through Google (including the warning above) and Folio’s callback finishes the connection for that account.</li>
                <li>The browser shows <code>/google-connected</code>, which says whether it worked and opens <code>folio://google</code> to bring the app forward. The page only shows fixed messages chosen by a short outcome code, never text taken from the address.</li>
                <li>Meanwhile the app checks the connection every 3 seconds for up to 10 minutes, and again when the window regains focus or the deep link arrives. When it sees <em>Connected</em> it closes the explanation page and starts the first sync.</li>
              </ol>
              <p className="leading-8">Redirects use the public address of the site: <code>NEXT_PUBLIC_APP_URL</code> or <code>APP_URL</code> first, then the forwarded host, then the <code>Host</code> header (ignoring <code>0.0.0.0</code>), and only then the request address. This matters on hosts such as Render, where the server sees its own internal address (<code>0.0.0.0:10000</code>); earlier versions could send people back to that unreachable address after Google.</p>

              <SectionTitle id="local-google">Google Calendar without an account (Folio local user)</SectionTitle>
              <p className="leading-8">A Folio local user can connect Google Calendar too, and nothing about it goes to Folio’s server or database. The desktop app does the whole job itself:</p>
              <ol className="my-4 list-decimal space-y-2 pl-6 leading-7">
                <li>Choose <strong>Connect Google Calendar</strong>, read the explanation and continue. Google opens in your usual web browser.</li>
                <li>After you allow it, Google sends a one-time code back to <strong>this computer only</strong>: a temporary address on <code>127.0.0.1</code> that Folio listens on for at most ten minutes, protected with a random check value and PKCE. The browser then says you can close the page.</li>
                <li>The lasting Google key is kept in the computer’s password store (Windows Credential Manager, macOS Keychain or the Linux secret service, with a private file as the fallback when none exists).</li>
                <li>Events are read from Google and written to Google directly from your computer.</li>
              </ol>
              <p className="leading-8">To disconnect, use <strong>Settings → Integrations → Manage connection → Disconnect Google Calendar</strong>. <strong>Delete my data</strong> also removes the key and asks Google to forget the permission. Your events in Google Calendar are not deleted. Calendar reminders are the one thing that still needs an account, because they are worked out by the server.</p>
              <Callout kind="Note" title="If it says this copy has no Google connection">
                A desktop app can only offer this if it was built with a Google <em>Desktop app</em> client (see <em>Google Cloud configuration</em> below). Without one, the calendar screens say so, and the rest of Folio works as before.
              </Callout>

              <SectionTitle id="ai-calendar">Folio AI and your calendar</SectionTitle>
              <p className="leading-8">Folio AI cannot see your calendar until you allow it. Open the Folio AI panel, then <strong>AI Settings → Google Calendar</strong>, and choose:</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Off</strong> (the starting choice): Folio AI is not shown your events and cannot change them.</li>
                <li><strong>Read</strong>: it sees the events of the coming week and plans around them, but changes nothing.</li>
                <li><strong>Read and write</strong>: it can also add, move and delete events. You must also have allowed event writing on Google’s screen; if you connected for reading only, the panel offers <strong>Allow adding events</strong>.</li>
              </ul>
              <p className="mt-4 leading-8">With <strong>Read and write</strong> you can ask, for example, <em>“Plan my day tomorrow”</em>. Folio AI puts time blocks in the free gaps and shows every event, with its time, on a plan card. <strong>Nothing changes until you press Approve.</strong> Events it adds go into your main calendar, carry the note “Added by Folio AI”, and appear in Folio’s Calendar as well as in Google Calendar. Afterwards the card has <strong>Undo calendar events</strong>, which removes the events that plan added. Undo does not bring back events a plan changed or deleted, so check the card before approving those.</p>
              <p className="mt-4 leading-8">With a cloud AI, the events Folio AI is shown are sent to your provider with your message. With Folio AI on your computer, they are not sent to any AI company. The choice is checked again when a plan is carried out, so an AI that asks for something you did not allow is refused.</p>

              <SectionTitle id="google-setup">Google Cloud configuration and scopes</SectionTitle>
              <ol className="my-5 list-decimal space-y-2 pl-6 leading-7">
                <li>Create a Google Cloud project, enable Google Calendar API, and configure the OAuth consent screen with an accurate app name, privacy policy, support contact, and requested scopes.</li>
                <li>Create a Web application OAuth client and register the exact redirect URI <code>https://your-host/api/integrations/google/callback</code> (or the configured <code>GOOGLE_REDIRECT_URI</code>).</li>
                <li>Set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> on the server only. Use HTTPS in production and keep provider credentials out of client bundles.</li>
                <li>On initial connect, Folio requests <code>https://www.googleapis.com/auth/calendar.readonly</code>. When the user enables writes, it requests the incremental <code>https://www.googleapis.com/auth/calendar.events</code> scope separately.</li>
                <li>Publish the consent screen or add test accounts as required by the project’s publishing state and Google’s current verification policy. Until the app is verified, people will see Google’s “not verified” screen (explained above).</li>
                <li>For the desktop app’s local user, also create an OAuth client of type <strong>Desktop app</strong> in the same project. Set <code>NEXT_PUBLIC_FOLIO_GOOGLE_DESKTOP_CLIENT_ID</code> and <code>NEXT_PUBLIC_FOLIO_GOOGLE_DESKTOP_CLIENT_SECRET</code> when you build the desktop app. For releases built by GitHub, add them under the repository’s <strong>Settings → Secrets and variables → Actions → Variables</strong>.</li>
              </ol>
              <p className="leading-8">These two values are built into the app, so anyone who has the app can read them. Google’s guidance for installed apps expects this and does not treat a desktop client’s secret as confidential; PKCE and the one-time local address protect the sign-in. Never put the web client’s <code>GOOGLE_CLIENT_SECRET</code> there.</p>
              <p className="leading-8">Read-only first is a least-privilege product decision. The scope change is reflected in <code>writeEnabled</code>; event create/update endpoints refuse writes if permission has not been granted. Explain the scope at the point of consent and provide a disconnect action that revokes provider access and clears local secrets.</p>

              <SectionTitle id="sync-engine">Incremental delta sync and conflict model</SectionTitle>
              <p className="leading-8">A Folio account has one Google account record, one record per selected calendar, and mirrored events. First sync and explicit full sync read up to a bounded 400-day history. Subsequent runs use each calendar’s Google <code>syncToken</code>; response pages are processed idempotently and the final token is persisted. Google event identity is uniquely indexed by account and event ID, allowing the same page to be replayed without duplicate mirror rows. A 410 response means the sync token is invalid; the engine discards incremental assumptions and restarts a full sync.</p>
              <p className="mt-4 leading-8">Token refresh happens one minute before access-token expiry to reduce races with outgoing API requests. Refresh and access credentials are encrypted with AES-256-GCM before database persistence. All-day event end dates follow Google’s exclusive-end convention; timed event instants preserve timezone metadata where available. Canceled events are handled as provider deletions. Calendar metadata refresh is cosmetic: if it fails, it must not block event synchronization.</p>
              <p className="mt-4 leading-8">Event records include <code>localDirty</code> and <code>localUpdatedAt</code> to mark local edits awaiting push. A production conflict policy should compare provider ETags/updated timestamps and local dirty state, then report both versions when neither side can safely win. Never silently overwrite a dirty local edit with a remote snapshot. Folio task deadlines remain task dates; a calendar event may link to a task, but the two records are not automatically interchangeable.</p>
              <CodeBlock language="sync state machine" code={`Connect (read-only consent)
  └─ persist encrypted refresh token
      └─ discover calendars → selected calendar rows
          └─ full sync (no syncToken; bounded history)
              ├─ upsert provider event mirrors by stable event ID
              └─ persist nextSyncToken per calendar

Later sync
  ├─ refresh access token if expiry is within 60 seconds
  ├─ request delta pages with syncToken
  ├─ apply adds / changes / cancellations idempotently
  └─ persist the new syncToken after all pages succeed

HTTP 410 on a sync token → full resync; expired refresh token → mark
connection revoked, clear access token, and ask the user to reconnect.`}/>

              <SectionTitle id="sync-resilience">Rate limits, revocation, offline behavior</SectionTitle>
              <p className="leading-8">A Google 401/invalid-grant response is not a transient sync error: mark the integration as requiring reauthorization and remove unusable access-token material. Network failures should be surfaced as a retryable status without erasing the last known event mirror. Apply bounded exponential backoff with jitter for transient 429/5xx responses; respect provider retry hints and avoid multiplying retries across request layers. A per-calendar failure can produce a partial result while successful calendars finish. A manual “sync now” request returns a summary of additions, updates, removals, conflicts, and errors.</p>
              <p className="mt-4 leading-8">Offline mode means local reads and user edits can continue when the browser has cached workspace data; it does not mean server-backed changes have synchronized. Queueing writes requires an explicit durable outbox, idempotency keys, ordering rules, and a visible pending/error state. Do not report offline changes as synchronized until the server confirms them. Rate-limited operations should be deferred rather than retried in a tight loop.</p>
              <p className="mt-4 leading-8">The sync loop is bounded to a maximum number of pages per calendar so a malformed or unusually large response cannot keep one request alive forever. When that ceiling is reached, preserve the last fully committed sync token and return a partial result; a subsequent sync can continue from a safe cursor. Advance the saved token only after all pages belonging to that delta have been applied. Record per-calendar outcomes and counts so an operator can distinguish “no changes” from “not attempted” and “partially failed”. Never delete unseen events after an incomplete page sequence: absence is only meaningful after a complete full-sync window.</p>
              <p className="mt-4 leading-8">For write-back, persist a stable mapping between the Folio object and Google event ID before reporting success. Retry creates with an idempotency strategy to avoid duplicate events if the provider accepted a request but the response was lost. When updating, send the known ETag using conditional requests where supported; a precondition failure signals that the remote version changed and should enter conflict handling rather than being overwritten blindly. Keep time semantics explicit: date-only deadlines are not UTC instants, recurring event instances need a stable recurring-event relationship, and all-day end dates are exclusive.</p>
              <Callout kind="Warning" title="Credential rotation has operational impact">
                Keep the encryption key stable across deploys. If it is lost or rotated without a migration, stored refresh tokens cannot be opened; the safe recovery is to ask users to reconnect, not to guess or log the secret.
              </Callout>
            </section>
            )}

            {chapterId === "ai" && (
            <section id="ai" className="scroll-mt-24">
              <ChapterTitle number="06" title="Folio AI & BYOK providers" lead={`Folio AI streams responses from the user's own key, from any of ${CLOUD_PROVIDER_COUNT} AI providers, through an authenticated server route (or straight from the device for Folio local users), or answers on your own computer with Folio AI (desktop app). It holds no central provider credential, and applies consequential workspace edits only through validated, reviewable actions.`} />
              <SectionTitle id="ambient-ai">Ambient context and privacy boundary</SectionTitle>
              <p className="leading-8">Useful context can include active project goals, unfinished tasks, due dates, recent activity, and upcoming calendar events. Assemble only the smallest relevant subset for the user’s request, with explicit limits on record count and character length. Remove unrelated personal fields and never include session cookies, OAuth credentials, or hidden system metadata. Context should carry stable IDs when proposing actions so the executor can resolve and validate targets rather than trusting model-generated names.</p>
              <p className="mt-4 leading-8">Folio sends the current prompt and a bounded subset of relevant workspace context from the authenticated server route to the AI provider the user connected in AI Settings ({CLOUD_PROVIDER_NAMES}). Conversation history, task progress, and Folio usage accounting remain associated with the signed-in Folio account. The server holds no shared provider credential; each request carries the user&rsquo;s own key in authenticated headers. This paragraph is about cloud providers: tell users clearly that prompts are sent to their chosen provider, avoid putting secrets in prompts, and do not describe cloud replies as private or on-device. Folio AI on your computer is different and has its own section below.</p>
              <p className="mt-4 leading-8">Action proposals should be structured, schema-validated, previewable, and idempotent where possible. Treat model output as untrusted text, not executable code. Every action must pass ordinary authorization and domain checks; the model never gets direct database access or permission to bypass confirmation.</p>

              <SectionTitle id="prompt-design">Task decomposition and estimation prompts</SectionTitle>
              <p className="leading-8">Strong prompts state the task, available context, output schema, constraints, and uncertainty. Request a small plan rather than an exhaustive speculative backlog. For estimation, ask for a range or confidence and the assumptions that dominate it. Keep inference output bounded by configured input/output limits; preserve a clear refusal path when required context is missing.</p>
              <CodeBlock language="prompt template · task decomposition" code={`System:
You help the signed-in user plan work inside Folio. Use only the context below.
Do not claim to have edited workspace data. Return a concise proposal that the
user can review. If the goal is ambiguous, ask one focused question.

User goal:
{{goal}}

Relevant projects and tasks:
{{bounded_workspace_context}}

Return JSON matching:
{
  "summary": "string",
  "tasks": [
    { "title": "string", "description": "string",
      "priority": "Urgent|High|Medium|Low|None",
      "estimateMinutes": "integer or null",
      "dependsOn": ["earlier task index"]
    }
  ],
  "assumptions": ["string"],
  "openQuestions": ["string"]
}
Rules: create actionable steps; avoid invented dates, owners, or integrations;
keep the plan to a useful minimum; explain uncertainty instead of false precision.`}/>
              <CodeBlock language="prompt template · time estimation" code={`Estimate the effort for the single work item below.
Return a low-to-high duration range in minutes, confidence (low|medium|high),
and up to three explicit assumptions. Do not convert an uncertain estimate
into a calendar commitment.

Work item: {{task_title}}
Description: {{task_description}}
Known constraints: {{relevant_context}}

Output JSON only:
{ "lowMinutes": 0, "highMinutes": 0, "confidence": "low|medium|high",
  "assumptions": ["..."] }`}/>

              <SectionTitle id="byok-api">BYOK provider configuration and limits</SectionTitle>
              <p className="leading-8">Folio AI is bring-your-own-key: the server holds no central provider credential and there is no AI-key environment variable at all. Each user opens <strong>AI Settings</strong> in the Folio AI panel, picks a provider ({CLOUD_PROVIDER_NAMES}), and pastes their own API key. The key is saved on Folio’s server, encrypted (see <em>How your API key is protected</em> below), and is never kept in the browser. <strong>Test connection</strong> sends one tiny message and says in plain English whether the key, the model and the provider all work, and <strong>Refresh list</strong> asks the provider which models the key can use. Requests without a saved key fail with 400 <code>api_key_required</code> and the message “Please add your API key in AI Settings.” Never commit a real key or read one from a <code>NEXT_PUBLIC_</code> variable.</p>
              <CodeBlock language="key endpoints (signed-in users only)" code={`GET    /api/ai/keys                 // { vaultReady, active, keys[] } - provider, model and last 4 characters only
PUT    /api/ai/keys                 // { provider, apiKey?, model?, makeActive? } - saves (or just switches model / active provider)
DELETE /api/ai/keys?provider=google // removes that provider's key
POST   /api/ai/keys/test            // { provider, model?, apiKey? } -> { ok, latencyMs } or { ok: false, message }
POST   /api/ai/keys/models          // { provider, apiKey? } -> { models: [{ id, label }] }`}/>
              <p className="mt-4 leading-8">The <code>/api/ai/generate</code> route authenticates the Folio user, accepts only a bounded message context, requires an active owned task, and atomically claims that task before contacting the user’s provider. This makes the provider request one-shot per task, preventing duplicate retries from generating extra upstream calls. The route converts the provider’s native stream into provider-neutral server-sent events for the browser, propagates cancellation, and passes on the token counts the provider reports so the chat can show how long a reply is. A structured companion endpoint, <code>/api/ai/plan</code>, calls <code>executeWorkspaceAI</code> in <code>src/lib/folio-ai/byok-service.ts</code> to return a validated JSON plan with an <code>intent</code> of <code>create_task</code>, <code>create_project</code>, <code>decompose_goal</code>, or <code>plan_schedule</code>.</p>
              <p className="mt-4 leading-8">Folio does not count or limit AI usage. Every request runs on the person’s own provider key, so rate limits and billing are between that person and their provider. Folio only keeps a single request a sensible size (see <code>src/lib/folio-ai/config.ts</code>): a prompt is capped at 8,000 characters, conversation context is bounded to the most recent 16 messages (24,000 characters), a request fits within a 32,000-token context window (40,000 total request tokens including up to 8,192 output tokens, falling back through a 4,096 / 2,048 token ladder if a model caps output lower), and <code>GET /api/ai/usage</code> is kept only so desktop apps older than V1.5 keep working; it always answers “nothing used, no limit” and stores nothing.</p>
              <p className="mt-4 leading-8">Prompts, bounded workspace context, and generated text are sent to the user’s chosen provider for inference. Conversation messages and task progress are stored by Folio for the signed-in user. Follow the provider’s current data-use terms; do not promise that third-party processing is private or on-device. Keep credentials and unrelated sensitive data out of prompts. Cloud AI does not depend on WebGPU, local model downloads, or a device-memory threshold, so the same interface can be used from mobile browsers.</p>
              <p className="mt-4 leading-8">Streaming responses are partial until the server closes the stream. Preserve incomplete output, never execute a partial action plan, and only invoke workspace actions after the complete response passes the existing action-plan validation and user confirmation flow. When a prompt or its context will not fit the configured budget, ask the user to start a new chat or split the request into smaller prompts. Automatic scrolling must pause as soon as the user scrolls away from the newest message.</p>

              <SectionTitle id="ai-models">Models, attachments and thinking levels</SectionTitle>
              <p className="leading-8">The model list is never typed into Folio by hand. When a key is saved, <strong>Refresh list</strong> asks the provider which models that key can use, so a model the provider adds appears and a model it retires drops off. Folio then reads what each model can do from a public, openly maintained directory (models.dev) and only offers what is true: the <strong>attach</strong> button appears only when the model accepts files (pictures, PDFs, sound or text), and the <strong>thinking</strong> control appears only when the model has thinking levels, showing the levels that model really has. If the directory cannot be reached, Folio still works from the provider&rsquo;s own list and simply hides the extras.</p>
              <p className="mt-4 leading-8">Attached files travel with the request to the provider. Folio does not keep them: a copy stays on the device for follow-up questions, and only the file names are saved with the chat. At most 5 files can be attached to one message, and the total size stays under what hosted servers accept per request. Folio checks these limits before sending and explains them in plain words.</p>
              <p className="mt-4 leading-8"><strong>Sarvam AI</strong> is the provider built in India. AI Settings suggests it, because it is low cost, billed in rupees and focused on Indian languages. Read its privacy terms before you use it, as with any provider.</p>

              <SectionTitle id="ai-local-user">Folio local user (desktop)</SectionTitle>
              <p className="leading-8">The first time the desktop app opens, a person can sign in with email, Google or GitHub to sync with the web, or choose <strong>Folio local user</strong>. A local user has no account: projects, tasks, ideas, the profile and AI chats live in the app&rsquo;s SQLite database on that computer only, and nothing is queued for sync. Internet is needed only for Folio AI, and the request goes <strong>straight from the computer to the AI provider</strong>: the key is read from the computer&rsquo;s password store (Windows Credential Manager, macOS Keychain or the Linux secret service, with a private file as the fallback when none exists), so no Folio server ever sees the key, the chat or the workspace. The same engine that serves signed-in users (reply streaming, action plans and their review step, search and the plain-English provider errors) runs on the device through a local API layer, so replies behave the same in both modes.</p>
              <p className="mt-4 leading-8">A local user gets the same first-run questions (time zone, country and so on) as an account, and Google Calendar works too (see <em>Calendar without an account</em> in chapter 5). Only reminders need an account, so local users see a clear note there. Signing in to an account later never moves work silently: the app asks whether to add the work on this computer to the account. <strong>Delete my data</strong> in Settings erases the local database, attached-file copies and saved keys, and disconnects Google Calendar.</p>
              <p className="mt-4 leading-8">{LOCAL_PROVIDER_NAMES} are optional. If one is installed and running, a local user can pick it and no provider receives their prompts. If it is not installed, the app says so in plain words and points to the cloud providers, which Folio AI works fine with.</p>

              <SectionTitle id="ai-ondevice">Folio AI on your computer (desktop app)</SectionTitle>
              <p className="leading-8">The desktop app can run an AI on your own computer: no key, no account, and no internet after the download. Open <strong>AI Settings → Folio AI on this computer</strong>, download a model, then press <strong>Use this</strong>.</p>
              <div className="my-6 overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">Model</th><th className="p-3">Built on</th><th className="p-3">Download</th><th className="p-3">Memory needed</th><th className="p-3">Can it read pictures?</th></tr></thead>
                  <tbody className="divide-y divide-slate-800">
                    <tr><th className="whitespace-nowrap p-3 text-violet-200">Folio AI</th><td className="p-3 text-slate-400">Google Gemma 4 E2B (Apache 2.0)</td><td className="p-3 text-slate-400">About 4 GB</td><td className="p-3 text-slate-400">About 6 GB</td><td className="p-3 text-slate-400">Yes</td></tr>
                    <tr><th className="whitespace-nowrap p-3 text-violet-200">Folio AI Lite</th><td className="p-3 text-slate-400">Google Gemma 3 1B (Gemma Terms of Use)</td><td className="p-3 text-slate-400">About 0.8 GB</td><td className="p-3 text-slate-400">About 3 GB</td><td className="p-3 text-slate-400">No</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="leading-8">Folio does not retrain these models; it gives them its own instructions. Both are small. They make more mistakes than large cloud models, and Lite makes the most, so it asks you to confirm that you understand this before it downloads. Folio still checks every change and asks you to approve it. Both keep to your work in Folio: if you ask about something else, they answer briefly and bring you back.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Computers.</strong> A 64-bit Windows, Mac or Linux computer. Folio tells you if yours has too little memory. The first start can take a minute.</li>
                <li><strong>What is downloaded.</strong> The engine that runs the model (llama.cpp, from GitHub) and the model files (from Hugging Face). Folio checks each file before using it, and a stopped download carries on where it left off. The engine runs as a small helper program that only this computer can reach.</li>
                <li><strong>PDF files and pictures.</strong> Folio AI reads the words in a PDF (up to 12 MB) and can read pictures. A small model has little room, so a long file is cut: roughly 4 to 6 pages for Folio AI and 1 to 2 for Lite. It tells you when part was left out. A scanned PDF has no words to read; attach its pages as pictures to Folio AI instead.</li>
                <li><strong>Privacy.</strong> Your messages are answered on your computer and are not sent to any AI company. If you are signed in to an account, chats and changes are still saved to it as usual.</li>
                <li><strong>Removing it.</strong> Press <strong>Remove files</strong> in AI Settings. If you uninstall Folio, tick <strong>Delete the application data</strong>, or the large model files stay on your disk.</li>
              </ul>

              <SectionTitle id="ai-search">Web search</SectionTitle>
              <p className="leading-8">Folio AI can look up current things, such as news, prices or opening hours, if you add your own search key from <strong>Tavily</strong> or <strong>Brave Search</strong> in <strong>AI Settings → Web search</strong>. It works with cloud AI and with Folio AI on your computer. Without a key, Folio AI cannot search the web.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Only the search words leave.</strong> The AI writes a few words to search for; your projects, chats and files are not sent to the search service. Search words can contain details from your question, so do not ask it to search for secrets.</li>
                <li><strong>Where the search runs.</strong> With an account and a cloud AI, Folio’s server makes the search and keeps your search key encrypted like your AI key. As a local user, or with Folio AI on your computer, your computer searches directly and keeps the key in its password store, so a key added on the website is not used there.</li>
                <li><strong>Limits.</strong> At most two searches for one reply. The search service’s own free allowance, price and terms apply.</li>
              </ul>

              <SectionTitle id="ai-keys">How your API key is protected</SectionTitle>
              <p className="leading-8">Your key is the one secret in Folio AI that costs real money if it leaks, so it is treated like a password.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Encrypted before it is stored.</strong> The key is sealed with AES-256-GCM. Each saved key gets its own encryption key (HKDF-SHA-256 from the server’s <code>FOLIO_ENCRYPTION_KEY</code> and a fresh random salt) and a fresh random IV. The database only ever holds the sealed value, never the key.</li>
                <li><strong>Tied to your account.</strong> Your user id and the provider are part of the seal, so a stored value copied to another account or provider will not open.</li>
                <li><strong>Never sent back.</strong> After you save it, Folio shows only the last four characters (for example <code>••••••••ab12</code>). The browser and the desktop app never hold the key, and chat requests carry no key; the server opens it just long enough to call your provider.</li>
                <li><strong>Moved out of old storage.</strong> Folio before V1.8 kept the key in the browser. The first time you open Folio AI after updating, any key still stored there is moved into the encrypted store and then removed from the browser.</li>
                <li><strong>Yours to remove.</strong> <strong>Remove key</strong> deletes it for good, and deleting your account deletes every saved key.</li>
              </ul>
              <p className="mt-4 leading-8"><strong>Running your own Folio.</strong> Set <code>FOLIO_ENCRYPTION_KEY</code> to a random secret of 32 or more characters (<code>openssl rand -base64 32</code>) and keep it out of the database and out of source control. Without it a production server refuses to save AI keys and says so in AI Settings. To change the secret later, put the new one in <code>FOLIO_ENCRYPTION_KEY</code> and the old one in <code>FOLIO_ENCRYPTION_KEY_PREVIOUS</code> (several, separated by commas): saved keys keep working and are sealed again with the new secret the next time they are used. If the old secret is dropped without doing this, people are asked to paste their key again; nothing else is lost.</p>
              <p className="mt-4 leading-8"><strong>The honest limit.</strong> Folio’s server has to open your key to call your provider, so anyone who controls both the server’s secret and its database could read it. That is why the secret lives in the server’s environment and not in the database. Use a key with a spending limit where your provider allows one, and rotate it if you suspect it leaked.</p>

              <SectionTitle id="ai-planning">How Folio AI plans your work</SectionTitle>
              <p className="leading-8">Folio AI behaves like a project manager who can use every part of Folio. For each reply the server gives the model two things: a general planning guide, and a fresh snapshot of your workspace. The snapshot has today’s date and time in your timezone, every active project with its milestones and progress, your open tasks (overdue first) with their sub-tasks, what you finished this week, your ideas, how busy each coming day is, and the next seven days of Google Calendar events if you allowed Folio AI to read your calendar. Nothing is cached in the browser, so the web app and the desktop app give the same answers.</p>
              <p className="mt-4 leading-8">The model decides what to do. Ask a question and it answers. Describe a goal (“I’m building an app called Orion”, “I have a test tomorrow”) and it works out how big the job is, then proposes a plan: a project, milestones for the bigger phases, tasks and sub-tasks with priorities, deadlines, estimates and labels, research or decision tasks at the start when something is unknown, and work spread across the days you really have. It can also edit, move, complete, reopen or delete what already exists, set reminders, manage calendar events (if you allowed it) and report on your workload. There is no list of topics or fixed answers behind this: the guide teaches how to plan, and the model reasons about your request and your workspace.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Questions only when they matter.</strong> If one missing fact would change the plan, Folio AI asks a short multiple-choice question. Tap an answer, choose <em>Something else</em> to type your own, or press <em>You decide</em>. It does not ask about things it can work out itself.</li>
                <li><strong>You approve before anything changes.</strong> The plan appears as a project with its milestones and tasks, with dates and priorities. Plans that delete something need an extra tick.</li>
                <li><strong>Plans run inside the server.</strong> Approving a plan does not call the site’s own web address, so it works the same on Vercel or your own server. A step that cannot run is skipped with a plain reason, and the other steps still run.</li>
                <li><strong>A broken plan is repaired.</strong> If the model writes a plan that is cut off or has a mistake, Folio finishes or repairs it, asking again only for the broken steps, up to twice, before showing you anything. If some steps still cannot be used, you see the good ones with a note about what is missing. If none can, you see a short message and nothing is changed.</li>
              </ul>

              <SectionTitle id="ai-reliability">When a reply is slow or fails</SectionTitle>
              <p className="leading-8">A reply comes from the person’s own provider, so Folio watches it in three ways and always ends with a plain message instead of a spinner that never stops.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>The server vouches for the task.</strong> While <code>/api/ai/generate</code> is streaming a reply, this server counts that reply as alive: the task checker never closes it, and the server also refreshes the task’s check-in every 10 seconds itself. A late or blocked check-in from the browser can no longer end a working reply. A task is closed as “lost contact” only when its reply is really over and nothing has checked in for 60 seconds, for example when the tab was closed.</li>
                <li><strong>A provider that stays silent is given two minutes.</strong> If it sends nothing in that time, the request ends with “Your AI provider is taking too long to answer” and a Retry button.</li>
                <li><strong>Provider errors reach the screen.</strong> A rejected key, a rate limit or an empty reply is sent as a short message and the stream is closed normally, so the browser shows the message instead of a generic “network error”.</li>
              </ul>
              <p className="mt-4 leading-8"><strong>Retry task</strong> starts a new request for the same message. Earlier versions refused it with “This task has already started an AI request”; the earlier mark is now cleared when you retry.</p>
              <p className="mt-4 leading-8"><strong>Every provider, not just Gemini.</strong> The checks above apply to every provider alike, and each provider’s failures are explained in plain English: a key the provider did not accept, no credit left, a used-up quota, a model that does not exist, a provider outage, or a dropped connection. Only the size settings depend on the model.</p>
              <p className="mt-4 leading-8"><strong>Models that think first.</strong> Google’s Gemini 3 and 4 and OpenAI’s GPT-5 and o-series think before they answer, and the provider counts that thinking toward the length limit. For these Folio asks for a lighter thinking level (<code>{'reasoning_effort: "low"'}</code>) and a limit of 4,096 tokens, so the model does not spend everything it is allowed on thinking and write no reply. If a model refuses the thinking option, Folio asks again without it. Other models keep the 1,024-token limit.</p>
              <p className="mt-4 leading-8"><strong>Still stuck?</strong> Open AI Settings and press <strong>Test connection</strong>. It tests the key, the model and the provider on their own, away from the chat, and says which one is the problem. If you run your own Folio, each reply also leaves one line in the server log (<code>reply started</code>, <code>reply finished</code> with how long the first word took, or <code>reply failed</code> with the reason); it never contains your key.</p>
            </section>
            )}

            {chapterId === "desktop" && (
            <section id="desktop" className="scroll-mt-24">
              <ChapterTitle number="07" title="The Desktop App (Tauri v2)" lead="Folio Desktop is a small native shell around the same interface as the website. It starts from files on your computer, keeps your workspace in a local SQLite database and syncs with the website in the background, so it keeps working with the internet switched off." />
              <SectionTitle id="tauri-architecture">Local-first, not a window onto the website</SectionTitle>
              <p className="leading-8">The window does not load the website. It opens a bundled copy of the interface, <code>out/index.html</code>, which <code>npm run build:desktop</code> produces. That script runs <code>next build</code> with <code>NEXT_PUBLIC_DESKTOP_BUILD=1</code> and <code>output: &quot;export&quot;</code>. A static export cannot contain server routes or server-rendered pages, so the script moves the web-only parts (the API, sign-in and sign-up pages, docs, download, privacy and terms) aside, builds, and puts everything back, even when the build fails. It also sets aside any other page that declares a dynamic setting such as <code>force-dynamic</code>, which a static export cannot contain. Your working folder is never left changed.</p>
              <p className="mt-4 leading-8">Tauri’s Rust process owns the native window and the plugins: deep links (<code>folio://</code>), the system opener, single-instance, SQL and logging in development. The interface itself is drawn by the operating system’s WebView (WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux), so the installer stays small.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Reads are local.</strong> Projects, milestones, tasks, sub-tasks and ideas live in <code>folio.db</code> in the app’s config folder (tables <code>local_projects</code>, <code>local_tasks</code>, <code>local_milestones</code>, <code>local_subtasks</code>, <code>local_ideas</code>). Every screen reads from it, so lists open instantly and work offline. Search and filters run on the same local copy.</li>
                <li><strong>Writes are local first.</strong> A change is saved to SQLite and added to an outbox table, <code>sync_queue</code>, that the sync engine sends later. Nothing waits for the network.</li>
                <li><strong>Cloud features use the website’s API.</strong> The interface calls relative addresses such as <code>/api/ai/...</code>. A small fetch bridge rewrites them to the Folio server and adds the app’s sign-in token, so those screens need no special code. The address is the first of: a per-computer override saved as <code>folio.desktop.apiBase</code>, <code>NEXT_PUBLIC_FOLIO_API_URL</code> set when the app was built, or <code>https://folio-management-studio.vercel.app</code>. An address Folio no longer runs on, such as the old Render one, is skipped.</li>
              </ul>
              <Callout kind="Note" title="Dragging cards on the desktop app">
                Tauri’s own file-drop handler replaces the web view’s drag handler on Windows, which stops the browser’s drag and drop. Without a fix, the Kanban board, the Ideas board and the task calendar would not react when you drag a card. Folio sets <code>dragDropEnabled</code> to <code>false</code> on the window and does not use file drops anywhere. The release check (<code>npm run check:desktop</code>) fails if that setting is ever removed. You can also move a card without dragging: focus it and press Shift with the left or right arrow, or use <strong>Move to</strong> in its menu.
              </Callout>

              <SectionTitle id="desktop-signin">Signing in from the app</SectionTitle>
              <p className="leading-8"><strong>Email and password</strong> are typed into the app’s own sign-in screen and sent straight to Folio’s server over HTTPS (<code>/api/auth/desktop/login</code> and <code>/api/auth/desktop/register</code>). The server answers with a 90-day sign-in token, which the app keeps in its local database. No web cookie is created. <strong>Google and GitHub</strong> do not allow sign-in inside an embedded window, so those two go through your normal browser, and the app takes over when you are done. The provider’s password and secrets never reach the app.</p>
              <ol className="my-5 list-decimal space-y-2 pl-6 leading-7">
                <li>Choosing Google or GitHub generates a secret and flow id in the desktop app and opens that provider’s sign-in, through Folio, in your default browser.</li>
                <li>When the provider confirms you, the server creates a one-time code (64 hex characters) in a pending state. Only its hash is stored, and it expires after five minutes.</li>
                <li>The browser lands on <code>/desktop-auth</code>, which displays a 6-character confirmation match code and asks you to confirm that it matches Folio Desktop. Nothing is signed in until you click <strong>The code matches, sign in</strong>, which calls <code>POST /api/auth/desktop/approve</code> (same-origin) and opens <code>folio://auth?code=...</code>. On this path no web session cookie is created, so the browser stays signed out and only the app is signed in.</li>
                <li>The app also asks <code>GET /api/auth/desktop/poll?flow=...</code> every two seconds for up to ten minutes, so it signs in once approved even when the browser is not allowed to launch the deep link. Whichever arrives first wins.</li>
                <li>The app sends both the one-time <code>code</code> and its local <code>secret</code> to <code>/api/auth/desktop/exchange</code>. The server verifies that the handoff was approved for that exact flow, deletes the code atomically, and returns your profile and a 90-day sign-in token, which the app keeps in its local database. Sending the code again fails with “This sign-in code expired or was already used.”</li>
              </ol>
              <p className="leading-8">Declining on <code>/desktop-auth</code> (or opening a link someone else sent you) deletes the pending handoff immediately so nothing is signed in. Any failure or timeout is explained in plain English so you can start a fresh sign-in from Folio Desktop.</p>
              <p className="leading-8">The Rust side and the listener code are shown in chapter 3, under <em>Desktop protocol handoff</em>.</p>
              <Callout kind="Note" title="The protocol is an input boundary">
                Other programs on the computer can open a <code>folio://</code> link. The app only accepts <code>folio://auth</code> with a 64-character hex code, the code is one-time and short-lived, and a long-lived token is never placed in a link. A second launch focuses the running window instead of opening a second copy.
              </Callout>

              <SectionTitle id="desktop-sync">Offline use and sync</SectionTitle>
              <p className="leading-8">The sync engine is a background worker. It never sits in front of what you see, and it never shows an error window for a lost connection.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>When it runs.</strong> At launch, every 60 seconds, and when the operating system reports that the network is back. One round runs at a time.</li>
                <li><strong>Push.</strong> The outbox is sent to <code>/api/sync/push</code> in batches of 200. Entries the server has dealt with, whether applied, skipped or refused, are removed from the outbox.</li>
                <li><strong>Pull.</strong> <code>/api/sync/pull?since=...</code> returns what changed on the server. The newer edit wins (last write wins); a deletion arrives as a marker (<code>deleted_at</code>) and the app removes the row from its local copy.</li>
                <li><strong>Offline.</strong> A dropped connection is caught quietly. The status turns grey (offline) and the outbox waits in SQLite until the network returns. Nothing is lost.</li>
                <li><strong>An expired sign-in never erases data.</strong> The top bar asks you to sign in again, and everything you already have keeps working. Only <strong>Sign out</strong> clears the session.</li>
                <li><strong>A different account.</strong> If you sign in as someone else, the local copy is wiped first, so one person’s data can never appear for another.</li>
                <li><strong>New accounts.</strong> A brand-new account goes through the same ten-step welcome as the web. Each step is saved even if Folio’s server cannot be reached, and is sent once you are back online.</li>
              </ul>
              <p className="mt-4 leading-8">Folio AI, Google Calendar and other server features need the internet and use the same sign-in token. They stop with a short plain-English message when offline; the rest of the app is unaffected.</p>

              <SectionTitle id="tauri-config">tauri.conf.json reference</SectionTitle>
              <p className="leading-8">This is the real window and bundle configuration, shortened. <code>frontendDist</code> points at the static export and <code>beforeBuildCommand</code> builds it. The Content Security Policy is still <code>null</code>; because the app now loads only its own bundled files this is a smaller risk than before, but a strict policy is still worth adding before the app loads anything remote.</p>
              <CodeBlock language="json · src-tauri/tauri.conf.json" code={tauriConfig}/>

              <SectionTitle id="desktop-packaging">Cross-platform packaging, signing, and releases</SectionTitle>
              <p className="leading-8">Releases are built by GitHub Actions, not by Vercel, and the desktop folder is left out of the website upload by <code>.vercelignore</code>. The workflow in <code>.github/workflows/release.yml</code> starts when a tag beginning with <code>v</code> is pushed, or when you run it by hand.</p>
              <ol className="my-5 list-decimal space-y-2 pl-6 leading-7">
                <li><strong>Verify.</strong> One Ubuntu job runs lint, the Vercel ignore check, the desktop settings check, the offline-sync tests, the unit tests and a full <code>build:desktop</code>. If any of them fails, nothing is built.</li>
                <li><strong>Build.</strong> Windows, Linux and macOS build in parallel with <code>tauri-action</code>. On a version tag it publishes the files to a GitHub release; on a manual run it builds them as a pre-release.</li>
              </ol>
              <CodeBlock language="installer file names (V = version)" code={`Windows   Folio_V_x64-setup.exe     Folio_V_x64_en-US.msi
macOS     Folio_V_universal.dmg     (Apple Silicon and Intel)
Linux     folio_V_amd64.deb         Folio_V_amd64.AppImage

# Each platform also publishes SHA256SUMS-<platform>.txt`}/>
              <p className="leading-8">The Download page builds its links from the version written in <code>src/lib/desktop-downloads.ts</code>, so the version there must match the tag. <code>npm run check:desktop</code> fails if <code>package.json</code>, <code>tauri.conf.json</code>, <code>Cargo.toml</code> and <code>desktop-downloads.ts</code> disagree.</p>
              <Callout kind="Warning" title="The installers are not code-signed yet">
                Windows SmartScreen can show a “Windows protected your PC” warning for a publisher it has not seen before, and macOS may ask you to confirm the first launch. Check the SHA-256 file next to the download if you want to be sure the file is intact. Code signing and a Microsoft Store listing are planned; until then, do not turn off your security tools to run Folio.
              </Callout>
              <h3 className="mt-8 text-lg font-semibold text-white">Release checklist</h3>
              <ul className="mt-4 list-disc space-y-2 pl-6 leading-7 text-slate-400">
                <li>Change the version in all four places and add a CHANGELOG entry. Never reuse a version number.</li>
                <li>Run <code>npm run lint</code>, <code>npm run typecheck</code>, <code>npm run build</code> and <code>npm run build:desktop</code>.</li>
                <li>Push the tag, wait for all three platform jobs to finish, and open the release to see every installer and checksum file.</li>
                <li>Install on a clean computer and confirm sign-in with Google, GitHub and email returns to the app.</li>
                <li>Turn the network off and confirm you can still create a task, drag a card on the Kanban board and see it sync after reconnecting.</li>
                <li>Install over the previous version and confirm your data and sign-in are still there.</li>
              </ul>

              <SectionTitle id="desktop-uninstall">Installing &amp; uninstalling</SectionTitle>
              <p className="leading-8">Folio’s installer carries the Folio icon and shows the licence, terms and privacy text during setup. On Windows it installs for the current user only (no administrator prompt), adds a Start menu entry and registers the <code>folio://</code> link. Linux gets a <code>.deb</code> or a portable AppImage; macOS gets a drag-to-Applications disk image for macOS 10.15 or newer. <strong>Uninstalling never deletes your Folio account.</strong> Synced data stays in the cloud and returns when you sign back in.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Windows.</strong> Settings, then Apps, then Folio, then Uninstall. The uninstaller closes a running Folio for you, removes the app, shortcuts and registry entries, and offers a <strong>Delete the application data</strong> box. Leave it empty to keep your local workspace for a later reinstall. Tick it to remove <code>%APPDATA%\com.folio.workspace</code> (the database and saved sign-in) and the web view profile in <code>%LOCALAPPDATA%\com.folio.workspace</code>.</li>
                <li><strong>Linux.</strong> <code>sudo apt remove folio</code> keeps your local data in <code>~/.config/com.folio.workspace</code>. <code>sudo apt purge folio</code> removes the app and that data.</li>
                <li><strong>macOS.</strong> Drag Folio from Applications to the Trash. Local data stays in <code>~/Library/Application Support/com.folio.workspace</code> until you delete it.</li>
              </ul>
              <Callout kind="Tip" title="Works with McAfee, Norton and Windows Security">
                Before it replaces or removes files, the installer closes Folio in three independent ways: a normal window close, then a search for any process running from Folio’s install folder (including its web view helpers), then Windows’ own <code>taskkill</code>. This does not depend on any antivirus product. If something still refuses to close, a plain-English window explains how to close Folio by hand and offers <strong>Retry</strong> instead of failing.
              </Callout>
              <SectionTitle id="desktop-stuck">If Folio will not open or will not uninstall</SectionTitle>
              <p className="leading-8">Before V2.1, closing the window could leave an invisible Folio process running. While it was alive, clicking Folio on the taskbar, pressing Alt + Tab and starting Folio again all did nothing (the new copy handed over to the invisible one and quit), and the uninstaller said “Folio is running… unable to close Folio”. The cause is the local database: when Folio exits it closes the database first, and on some computers, usually with real-time antivirus scanning such as McAfee, that step can wait forever. <strong>From V2.1 Folio ends itself six seconds after its window closes</strong>, and starting Folio again always opens a window, even if an earlier copy was still shutting down. Nothing is lost, because every change is saved to the local database as it happens.</p>
              <p className="mt-3 leading-8"><strong>If it is already stuck (an older version, or a copy that started before you updated):</strong></p>
              <ol className="mt-2 list-decimal space-y-2 pl-6 leading-8">
                <li>Press <code>Ctrl + Shift + Esc</code> to open Task Manager, click <strong>More details</strong>, then open the <strong>Details</strong> tab.</li>
                <li>Right-click every <code>folio.exe</code> (or <code>app.exe</code> from a very old build) and choose <strong>End process tree</strong>. Also end any “Microsoft Edge WebView2” entry that belongs to Folio.</li>
                <li>Prefer a command? Open Command Prompt and run <code>taskkill /F /T /IM folio.exe</code> (and <code>taskkill /F /T /IM app.exe</code> if you installed a version before 1.2).</li>
                <li>Now uninstall, or install the newest version over the top. The V2.1 installer closes Folio by itself, and from then on the problem does not come back.</li>
              </ol>
              <Callout kind="Tip" title="Using McAfee?">
                If a scan keeps slowing Folio down or blocking the installer, add these three folders to McAfee’s real-time scan exclusions: <code>%LOCALAPPDATA%\Folio</code> (the program), <code>%APPDATA%\com.folio.workspace</code> (your local database) and <code>%LOCALAPPDATA%\com.folio.workspace</code> (the web view profile). They only hold Folio’s own files. This is optional with V2.1 and newer, because Folio no longer waits on the scan when it closes.
              </Callout>
              <p className="leading-8"><strong>Stuck on an old build?</strong> Versions before 1.2 installed the program as <code>app.exe</code> and could stop with “Folio is currently running… unable to kill Folio”. Close it by hand with the steps above, then install the new version over it. From 1.2 the program is <code>folio.exe</code> and the installer handles this itself.</p>
            </section>
            )}

            {chapterId === "operations" && (
            <section id="operations" className="scroll-mt-24">
              <ChapterTitle number="08" title="Hosting, Reminders & Releases" lead="Everything you need to run Folio yourself or ship a new version: deploying the website on Vercel, getting reminders to fire while nobody has Folio open, publishing the desktop app, and fixing the problems people hit most often." />

              <SectionTitle id="vercel-deploy">Deploy on Vercel</SectionTitle>
              <p className="leading-8">Folio’s website and API are one Next.js app. On Vercel that is a single service called <code>app</code>, described by <code>vercel.json</code>. The desktop app is built by GitHub Actions instead, so <code>.vercelignore</code> leaves out <code>/src-tauri/</code>, <code>/desktop/</code> and <code>/.github/</code>.</p>
              <CodeBlock language="json · vercel.json" code={`{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "services": {
    "app": { "root": ".", "framework": "nextjs" }
  },
  "rewrites": [
    { "source": "/(.*)", "destination": { "service": "app" } }
  ]
}`}/>
              <ol className="my-5 list-decimal space-y-2 pl-6 leading-7">
                <li>In Vercel choose <strong>Add New, then Project</strong>, and import your fork or <code>PratikPrasad1813/FOLIO</code>. Leave the build settings alone; <code>vercel.json</code> provides them.</li>
                <li><strong>Add a database.</strong> The simplest way is the Neon integration in the Vercel Marketplace. It adds <code>DATABASE_URL</code> (pooled, for everyday requests) and <code>DATABASE_URL_UNPOOLED</code> (direct). Folio uses the direct address only for the few jobs that hold a lock across several statements, which are creating or updating tables and the reminder scheduler. With your own PostgreSQL, set <code>DATABASE_URL</code> and, if your provider offers both, the direct one too. Folio creates and updates its own tables the first time it runs.</li>
                <li>Add the variables below and deploy. Variables that start with <code>NEXT_PUBLIC_</code> are baked in at build time, so redeploy after changing one.</li>
              </ol>
              <div className="my-6 overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">Variable</th><th className="p-3">What it is for</th></tr></thead>
                  <tbody className="divide-y divide-slate-800">
                    {[
                      ["DATABASE_URL, DATABASE_URL_UNPOOLED", "PostgreSQL, as described above."],
                      ["FOLIO_ENCRYPTION_KEY", "Locks every saved AI key and Google token. Use the same value on every host. Make one with openssl rand -hex 32. If you change it on purpose, keep the old value in FOLIO_ENCRYPTION_KEY_PREVIOUS."],
                      ["APP_URL, NEXT_PUBLIC_APP_URL", "Your public address, for example https://folio.example.com. Sign-in with Google or GitHub and the Calendar connection need the exact address. If both are empty, Folio uses the address Vercel gives the deployment, which is fine for a first test."],
                      ["FOLIO_CRON_SECRET", "A long random value that allows the background reminder check."],
                      ["TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY", "Optional. Adds a free human check (Cloudflare Turnstile) to the sign-up page."],
                      ["GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET", "Google sign-in and Google Calendar."],
                      ["GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET", "Sign-in with GitHub."],
                      ["SMTP_URL, SMTP_FROM, NEXT_PUBLIC_EMAIL_FEATURES_ENABLED", "Optional. Only if you want to send email."],
                    ].map(([name, description]) => <tr key={name}><th className="whitespace-nowrap p-3 align-top font-mono text-xs text-violet-200">{name}</th><td className="p-3 leading-6 text-slate-400">{description}</td></tr>)}
                  </tbody>
                </table>
              </div>
              <p className="leading-8"><strong>Sign-in addresses.</strong> When the site moves to a new address, add it in each provider’s console and keep the old one until you have switched over. In your GitHub OAuth app, set the callback to <code>https://YOUR-HOST/api/auth/oauth/github/callback</code>. In your Google OAuth client, add both <code>https://YOUR-HOST/api/auth/oauth/google/callback</code> and <code>https://YOUR-HOST/api/integrations/google/callback</code> as authorised redirect URIs.</p>
              <p className="mt-4 leading-8"><strong>Folio AI on Vercel</strong> needs nothing beyond <code>FOLIO_ENCRYPTION_KEY</code>, because each person brings their own provider key. A reply may run for up to 300 seconds and running an approved plan up to 120 seconds, which fits Vercel’s defaults. A normal reply takes a few seconds.</p>
              <p className="mt-4 leading-8"><strong>Check it works.</strong> Open <code>https://YOUR-HOST/api/health</code>; it should answer <code>{'{"ok":true}'}</code>. Then create an account, make a project and a task, open Folio AI, save your key in AI Settings and press <strong>Test connection</strong>. For reminders, run the workflow described next and look for a green tick.</p>

              <SectionTitle id="reminders-cron">Reminders in the background</SectionTitle>
              <p className="leading-8">Reminders are created by one endpoint, <code>/api/notifications/process</code>. Something has to call it regularly. Vercel’s free (Hobby) plan allows a cron job only once a day and fails the whole deployment if a schedule runs more often, which is why <code>vercel.json</code> has no <code>crons</code> entry. Folio ships a GitHub Actions workflow instead, <code>.github/workflows/reminders.yml</code>. It calls your site every 10 minutes and works with any host.</p>
              <ol className="my-5 list-decimal space-y-2 pl-6 leading-7">
                <li>Make a long random secret and set it as <code>FOLIO_CRON_SECRET</code> on your server.</li>
                <li>In your GitHub repository open <strong>Settings, then Secrets and variables, then Actions</strong>. Add a <strong>variable</strong> named <code>FOLIO_APP_URL</code> with your site address, and a <strong>secret</strong> named <code>FOLIO_CRON_SECRET</code> with the same value as on the server.</li>
                <li>Open <strong>Actions, then Folio reminders, then Run workflow</strong>. A green run means the endpoint answered.</li>
              </ol>
              <p className="leading-8">Until both values exist the workflow does nothing and does not fail. GitHub may start a scheduled run a few minutes late, which is fine for reminders. The workflow sends the secret in an <code>x-folio-cron-secret</code> header. Folio also accepts <code>Authorization: Bearer ...</code>, so any scheduler can call it:</p>
              <CodeBlock language="shell · any scheduler" code={`curl -fsS -X POST "https://YOUR-HOST/api/notifications/process" \\
  -H "x-folio-cron-secret: $FOLIO_CRON_SECRET"`}/>
              <Callout kind="Tip" title="On a Vercel Pro plan">
                You can use Vercel Cron instead. It sends <code>GET</code> with <code>Authorization: Bearer ...</code>, and Folio accepts that: set the Vercel variable <code>CRON_SECRET</code> to the same value as <code>FOLIO_CRON_SECRET</code>, and follow Vercel’s current documentation for where the <code>crons</code> entry goes when <code>services</code> is used.
              </Callout>

              <SectionTitle id="self-hosting">Run it on your own server</SectionTitle>
              <p className="leading-8">You need Node.js 22 and a PostgreSQL database. The website builds as a standalone server, which Next.js cannot start with <code>next start</code>, so Folio provides its own launcher.</p>
              <CodeBlock language="shell" code={`git clone https://github.com/PratikPrasad1813/FOLIO.git
cd FOLIO
cp .env.example .env.local  # fill in DATABASE_URL, FOLIO_ENCRYPTION_KEY, APP_URL
                            # (on a server you can set them as real environment variables instead)
npm ci
npm run db:init             # creates or updates the tables; safe to run again
npm run build
npm start                   # serves on PORT (default 3000), listening on 0.0.0.0`}/>
              <p className="leading-8"><code>npm start</code> checks that the build exists, copies <code>public/</code> and <code>.next/static</code> next to the standalone server (Next.js does not do this itself), starts it, and passes shutdown signals through so rolling deploys stop cleanly. Put it behind an HTTPS reverse proxy, set <code>APP_URL</code> to the public address so redirects never use the server’s internal one, and schedule the reminder call from a normal cron job.</p>

              <SectionTitle id="releases">Versions &amp; releases</SectionTitle>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong>Numbering.</strong> Folio versions read <code>V&lt;major&gt;.&lt;minor&gt;</code>. Every release raises the minor number (V2.0, V2.1, V3.0 and so on) and a major release moves to the next whole number. A version number is never reused. Installers use the three-part form, so V3.0 ships as <code>3.0.0</code>.</li>
                <li><strong>Where the version is written.</strong> <code>package.json</code>, <code>src-tauri/tauri.conf.json</code>, <code>src-tauri/Cargo.toml</code> and <code>src/lib/desktop-downloads.ts</code>. The installer file names on the Download page come from the last one. <code>npm run check:desktop</code> fails if they disagree.</li>
                <li><strong>Changelog.</strong> Every release has an entry in <code>CHANGELOG.md</code> describing what was fixed, changed and added in plain language.</li>
                <li><strong>Folio AI files.</strong> Folio only downloads an engine or model file whose exact fingerprint is listed in <code>src-tauri/engine-manifest.json</code>. Before a release that offers Folio AI on the computer, run <strong>Actions → Folio AI files → Run workflow</strong> and merge the pull request it opens. Until then, the app says these models are not available in this version.</li>
                <li><strong>Publishing the desktop app.</strong> Push a tag such as <code>v3.2.0</code>. The release workflow verifies the code, builds the Windows, macOS and Linux installers and attaches them, with checksums, to a GitHub release. The website deploys separately from the main branch.</li>
              </ul>

              <SectionTitle id="dev-checks">Local development &amp; checks</SectionTitle>
              <CodeBlock language="shell" code={`npm run dev               # http://localhost:3000
npm run lint              # code style and React rules
npm run typecheck         # TypeScript, no output files
npm run build             # production build of the website
npm run build:desktop     # static export for the desktop app
npm run check:desktop     # desktop window settings and matching versions
npm run test:desktop-sync # local SQLite and offline search tests
npm run db:check          # can Folio reach the database? prints the cause if not
npm run db:verify         # read-only: do the live tables match the code?`}/>
              <p className="leading-8">The release workflow also runs the unit tests with <code>npx tsx --test</code> over the files named <code>*.test.ts</code> in <code>src/lib</code>. The scripts <code>test:auth</code> (sign-in, sessions, OAuth, CSRF), <code>test:account-deletion</code>, <code>test:email-flag</code> and <code>test:ai-tasks</code>, and <code>node scripts/test-vip-experience.mjs</code> (email templates and welcome journey) create disposable users in a real database. Run them only against a dedicated local test database, never your live one:</p>
              <CodeBlock language="shell" code={`FOLIO_SCREENSHOT_MODE=local \\
SCREENSHOT_DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/folio_screenshots' \\
npm run test:auth`}/>

              <SectionTitle id="screenshots">Product screenshots</SectionTitle>
              <p className="leading-8">The pictures on the landing page come from the real app. <code>npm run screenshots</code> starts a private local server, creates a made-up user in a dedicated local PostgreSQL database called <code>folio_screenshots</code>, captures twenty 1440 by 1000 images into <code>public/screenshots/</code> (a light and a dark set) and then deletes the made-up user. It refuses to run against a remote or production database, and nothing runs during a normal build.</p>
              <CodeBlock language="shell" code={`# one-time: npx playwright install chromium, then createdb folio_screenshots
FOLIO_SCREENSHOT_MODE=local \\
SCREENSHOT_DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/folio_screenshots' \\
FOLIO_SCREENSHOT_THEME=light \\
npm run screenshots
# use FOLIO_SCREENSHOT_THEME=dark for the dark set

# Optional
#   FOLIO_SCREENSHOT_ONLY="folio-ai,dashboard"   capture only these screens
#   FOLIO_SCREENSHOT_SERVER=production           capture from a production build (run npm run build first)`}/>
              <p className="leading-8">The demo workspace is a fictional Mumbai design studio, and Folio AI is shown with a made-up, saved key, so no real account, calendar or AI key is ever used. The images are only published after every capture and the cleanup have succeeded; if a run fails, the existing images stay.</p>

              <SectionTitle id="contributing">Contributing &amp; licence</SectionTitle>
              <p className="leading-8">Folio is free and open source under the <strong>Apache License 2.0</strong> (<code>LICENSE.txt</code> and <code>NOTICE</code>). The Instrument Serif and DM Sans fonts keep their own SIL Open Font License, and npm and Cargo packages keep their authors’ licences. Pull requests are welcome.</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li>Fork the repository, make a branch, and keep each pull request about one thing.</li>
                <li>Run <code>npm run lint</code>, <code>npm run typecheck</code> and <code>npm run build</code> before opening it. Code must pass all three with no warnings.</li>
                <li>Write every error a person can see in plain English, say what to do next, and never show a raw code, stack trace or secret.</li>
                <li>Never commit a real key, token or password. Use placeholders in examples.</li>
                <li>If you change behaviour, update the matching chapter of these docs and add a line to <code>CHANGELOG.md</code>.</li>
                <li>For a security problem, please do not post details or credentials in a public issue. Open a private security advisory on the GitHub repository (Security tab, then Report a vulnerability) or contact the maintainer directly.</li>
              </ul>

              <SectionTitle id="legal">Legal, terms &amp; privacy</SectionTitle>
              <p className="leading-8">Folio V{RELEASE_LABEL} publishes complete, source-grounded legal documentation covering the hosted web service, APIs, Demo Workspace, and compiled Desktop installers:</p>
              <ul className="mt-3 list-disc space-y-2 pl-6 leading-8">
                <li><strong><Link href="/terms" className="text-violet-300 underline underline-offset-4">Terms of Service &amp; EULA</Link> (<code>/terms</code>).</strong> Covers eligibility, open-source vs. hosted service separation, session &amp; demo workspace rules, desktop SQLite &amp; Last-Write-Wins sync conflict exceptions, unsigned binary warnings, BYOK AI billing &amp; non-reliance, Google Calendar unverified-app &amp; write exceptions, best-effort reminder non-guarantees, Acceptable Use, warranty disclaimers, liability caps, indemnification, and governing law.</li>
                <li><strong><Link href="/privacy" className="text-violet-300 underline underline-offset-4">Privacy Policy</Link> (<code>/privacy</code>).</strong> Documents every collected field, legal bases, BYOK AI &amp; Google Calendar (Limited Use) transfers, cookie &amp; local SQLite storage paths, concrete token/demo/rate-limit retention tables, client-side JSON export (<strong>Settings → Export workspace</strong>), atomic account deletion (<code>DELETE /api/account</code>), and infrastructure backup exceptions.</li>
                <li><strong>Desktop Installer Agreement (<code>src-tauri/installer/TERMS_AND_PRIVACY.txt</code>).</strong> Bundled directly inside Windows, macOS, and Linux installer metadata so desktop users review the Apache-2.0 license, terms, privacy summary, and exceptions prior to installation.</li>
                <li><strong>Self-Hosted Operator Responsibility.</strong> Anyone deploying a fork or self-hosted instance of Folio is the independent operator and data controller for that deployment—responsible for its <code>DATABASE_URL</code>, <code>FOLIO_ENCRYPTION_KEY</code>, <code>APP_URL</code>, OAuth credentials, SMTP setup, backups, and legal disclosures.</li>
                <li><strong>Security Reporting.</strong> Vulnerability disclosures belong in private advisories per <code>SECURITY.md</code> and <code>/.well-known/security.txt</code>.</li>
              </ul>

              <SectionTitle id="troubleshooting">Plain-English fixes</SectionTitle>
              <div className="my-6 overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="p-3">What you see</th><th className="p-3">What it means and what to do</th></tr></thead>
                  <tbody className="divide-y divide-slate-800">
                    {[
                      ["“Database is unavailable”, or sign-in shows a database notice", "Folio cannot reach PostgreSQL. Check DATABASE_URL and that the database accepts connections from your host. Run npm run db:check for the exact reason."],
                      ["“Error 400: redirect_uri_mismatch” from Google or GitHub", "The address you are using is not registered with the provider. Add the exact callback address from the Vercel section above, set APP_URL and NEXT_PUBLIC_APP_URL, and redeploy."],
                      ["Google says “hasn’t verified this app”", "Folio is independent and has not completed Google’s review yet. Click Advanced, then Go to the app, then Continue. See the Google Calendar chapter."],
                      ["Vercel: “Module not found: Can’t resolve '@/lib/desktop/...'”", "The upload is missing site code. Every line of .vercelignore must start with a slash, for example /desktop/. Run node scripts/check-vercelignore.mjs to see what is hidden."],
                      ["Vercel deployment fails with a cron error", "A crons entry in vercel.json runs more often than once a day, which the free plan refuses. Remove it and use the GitHub reminders workflow."],
                      ["Saved AI keys stop working after a move", "FOLIO_ENCRYPTION_KEY is different from the one that locked them. Put the old value back, or ask people to save their keys again."],
                      ["Reminders never arrive", "Check that FOLIO_APP_URL (variable) and FOLIO_CRON_SECRET (secret) exist in GitHub, that the secret matches the server, and that the Folio reminders workflow shows a green run. Settings, then Notifications, shows when it last ran."],
                      ["The desktop app does not take over after signing in with Google", "Switch to the app window; it checks every two seconds. If your browser asked to open Folio, choose Open. The sign-in page has an Open Folio Desktop button and a link to download the app."],
                      ["Windows says “Windows protected your PC”", "The installer is not code-signed yet. Choose More info, then Run anyway only if you downloaded it from the official GitHub release, and compare its SHA-256 with the checksum file there."],
                      ["The Kanban board will not let me drag a card in the desktop app", "Update to V2.0 or later, which turns off Tauri’s file-drop handler. Until then, focus the card and press Shift with the left or right arrow, or use Move to in the card’s menu."],
                      ["Clicking Folio on the taskbar or pressing Alt + Tab does nothing, or the uninstaller says “Folio is running… unable to close Folio”", "An invisible Folio process from an older version is still alive. Press Ctrl + Shift + Esc, open the Details tab, end every folio.exe (End process tree), then uninstall or install the newest version over it. V2.1 and newer end themselves six seconds after the window closes, so it does not come back. The steps are in chapter 7, “Will not open or uninstall”."],
                    ].map(([problem, fix]) => <tr key={problem}><th className="p-3 align-top text-left text-sm font-semibold text-slate-200">{problem}</th><td className="p-3 leading-6 text-slate-400">{fix}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </section>
            )}
          </article>

          <footer className="mt-24 border-t border-slate-800 pt-8 text-sm leading-7 text-slate-500">
            Keep this manual aligned with executable code. The schema source is <code>src/db/schema.ts</code>, server handlers live under <code>src/app/api</code>, integration logic lives under <code>src/lib</code>, and desktop configuration and Rust plugins live under <code>src-tauri</code>. When behavior changes, update the corresponding chapter and test the actual contract.
          </footer>
        </main>
    </DocsExperience>
  );
}
