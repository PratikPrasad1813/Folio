import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader, PublicFooter, GITHUB_REPO_URL } from "@/components/public-site";
import { DESKTOP_APP_VERSION, RELEASE_LABEL } from "@/lib/desktop-downloads";
import { CLOUD_PROVIDER_NAMES, LOCAL_PROVIDER_NAMES } from "@/lib/folio-ai/provider-names";

export const metadata: Metadata = {
  title: `Terms of Service & EULA — Folio V${RELEASE_LABEL}`,
  description:
    `Comprehensive Terms of Service, End User License Agreement, Acceptable Use Policy, BYOK AI terms, third-party exceptions, warranty disclaimers, and limitations of liability for Folio V${RELEASE_LABEL}.`,
};

const SECTIONS = [
  ["acceptance", "1. Acceptance, Scope & Eligibility"],
  ["definitions", "2. Definitions & Open-Source Separation"],
  ["accounts", "3. Accounts, Sessions, Demo Workspace & Security Exceptions"],
  ["desktop", "4. Desktop App, Local SQLite, Sync Conflicts & Unsigned Binaries"],
  ["ai", "5. Folio AI, BYOK Credentials & Strict Non-Reliance"],
  ["integrations", "6. Google Calendar & Third-Party Service Exceptions"],
  ["reminders", "7. Reminders, Notifications & Non-Guarantee"],
  ["content", "8. Workspace Content, Backups, Export & Account Deletion"],
  ["acceptable-use", "9. Acceptable Use Policy & Prohibited Data"],
  ["ip", "10. Intellectual Property, Apache-2.0 & Feedback"],
  ["availability", "11. Availability, Modifications & Termination"],
  ["warranties", "12. Disclaimer of Warranties"],
  ["liability", "13. Limitation of Liability & Monetary Cap"],
  ["indemnification", "14. Indemnification"],
  ["disputes", "15. Governing Law, Pre-Suit Resolution & Class Waiver"],
  ["general", "16. Force Majeure, Export Compliance & General Clauses"],
] as const;

export default function TermsPage() {
  return (
    <div className="public-site">
      <PublicHeader />
      <main className="lp-legal">
        <span className="lp-eyebrow">LEGAL AGREEMENT · FOLIO V{RELEASE_LABEL}</span>
        <h1>
          Terms of Service
          <br />
          <em>&amp; End User License Agreement.</em>
        </h1>
        <p className="legal-lead">
          These Terms of Service, End User License Agreement, and Acceptable Use Policy
          (collectively, these &ldquo;<strong>Terms</strong>&rdquo;) govern your access to and use
          of the Folio web application, APIs, Demo Workspace, documentation, and Folio Desktop
          client (version <code>{DESKTOP_APP_VERSION}</code>). Please read every section—including all explicit
          exceptions, exclusions, disclaimers, and liability limits—carefully before creating an
          account, installing the software, or using any feature.
        </p>

        <div className="legal-meta" role="note" aria-label="Document metadata">
          <span>
            <strong>Version:</strong> Folio V{RELEASE_LABEL} (<code>{DESKTOP_APP_VERSION}</code>)
          </span>
          <span>
            <strong>Effective Date:</strong> December 25, 2026
          </span>
          <span>
            <strong>Maintainer / Licensor:</strong> Pratik Prasad (Folio Open Source Project)
          </span>
          <span>
            <strong>Companion Policy:</strong>{" "}
            <Link href="/privacy">Privacy Policy</Link>
          </span>
        </div>

        <nav className="legal-toc" aria-label="Table of contents">
          <span className="legal-toc-title">TABLE OF CONTENTS</span>
          <ol>
            {SECTIONS.map(([id, title]) => (
              <li key={id}>
                <a href={`#${id}`}>{title.replace(/^\d+\.\s*/, "")}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="legal-callout">
          <p>
            <strong>Important Legal Notice:</strong> Folio V{RELEASE_LABEL} is provided free of charge, as
            open-source-backed software and a personal workspace service, on an{" "}
            <strong>&ldquo;AS IS&rdquo;</strong> and <strong>&ldquo;AS AVAILABLE&rdquo;</strong>{" "}
            basis. By clicking &ldquo;Create my workspace&rdquo;, &ldquo;Sign in&rdquo;, &ldquo;Try
            the demo workspace&rdquo;, connecting an OAuth provider, installing Folio Desktop, or
            otherwise accessing Folio, you legally bind yourself to these Terms and acknowledge
            every exception stated below. If you do not agree, do not access, install, or use
            Folio.
          </p>
        </div>

        <section id="acceptance">
          <h2>1. Acceptance, Scope &amp; Eligibility</h2>
          <p>
            1.1 <strong>Binding Contract.</strong> These Terms form a legally enforceable agreement
            between you (&ldquo;<strong>User</strong>&rdquo;, &ldquo;<strong>you</strong>&rdquo;, or
            &ldquo;<strong>your</strong>&rdquo;) and Pratik Prasad and the Folio project
            maintainers (&ldquo;<strong>Folio</strong>&rdquo;, &ldquo;<strong>we</strong>&rdquo;,
            &ldquo;<strong>us</strong>&rdquo;, or &ldquo;<strong>our</strong>&rdquo;) governing your
            use of the hosted Folio website, API endpoints, documentation (<code>/docs</code>), Demo
            Workspace, and compiled Folio Desktop applications for Windows, macOS, and Linux.
          </p>
          <p>
            1.2 <strong>Eligibility &amp; Age Exceptions.</strong> You represent and warrant that: (a)
            you are at least the age of legal majority in your jurisdiction (or at least 13 years
            old—16 in the EEA/UK where required, and 18 in India unless acting with verifiable
            parental or lawful guardian consent—and your parent or legal guardian has reviewed and
            agreed to these Terms on your behalf); (b) you have full legal capacity to enter into a
            binding contract; and (c) you are not barred from using software or online services
            under any applicable export-control, sanctions, or local law.{" "}
            <strong>Exception:</strong> Folio is not directed to children under 13 (or under the
            applicable digital consent threshold), and any account found to violate age eligibility
            may be terminated and deleted immediately without notice or liability.
          </p>
          <p>
            1.3 <strong>Single-Person Personal Workspace Scope.</strong> Folio V{RELEASE_LABEL} is engineered as
            a single-user personal workspace. It is not designed for multi-tenant enterprise team
            administration, role-based access control across coworkers, HIPAA/PCI-DSS regulated
            workloads, or mission-critical operational control.
          </p>
          <p>
            1.4 <strong>No Fiduciary, Advisory, or Agency Relationship.</strong> Nothing in these
            Terms or your use of Folio creates any partnership, joint venture, employment,
            fiduciary, attorney-client, physician-patient, or financial-advisory relationship between
            you and Folio or any contributor.
          </p>
        </section>

        <section id="definitions">
          <h2>2. Definitions &amp; Open-Source Separation</h2>
          <p>
            2.1 <strong>Source Code vs. Hosted Service &amp; Official Binaries.</strong> Folio&rsquo;s
            source code is published at{" "}
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer">
              github.com/PratikPrasad1813/FOLIO
            </a>{" "}
            under the <strong>Apache License, Version 2.0</strong> (see <code>LICENSE.txt</code>{" "}
            and <code>NOTICE</code>). Bundled fonts (<code>Instrument Serif</code> and{" "}
            <code>DM Sans</code>) are licensed separately under the SIL Open Font License 1.1, and
            third-party npm and Cargo dependencies remain under their respective authors&rsquo;
            licenses.
          </p>
          <p>
            2.2 <strong>Explicit Separation Exception.</strong> Your rights under the Apache-2.0
            license apply strictly to copying, modifying, and self-hosting the source code. They{" "}
            <strong>do not</strong> grant you any right to: (a) demand uptime, support, database
            storage, or API quota on our hosted deployment; (b) use the &ldquo;Folio&rdquo; name,
            logo, or visual marks in a way that implies official endorsement, except as expressly
            permitted for attribution under Apache-2.0 Section 6; or (c) hold us liable for any
            forked, modified, or third-party self-hosted deployment.
          </p>
          <p>
            2.3 <strong>Self-Hosted Instances Exception.</strong> If you or a third party deploy
            Folio on your own infrastructure (such as Vercel, Docker, or a private Node.js server
            with PostgreSQL), that operator is solely the service provider and data controller for
            that deployment. Folio has zero visibility into, control over, or legal responsibility
            for self-hosted databases, encryption keys (<code>FOLIO_ENCRYPTION_KEY</code>), OAuth
            apps, SMTP servers, backups, security configurations, or data losses on any
            self-hosted instance.
          </p>
        </section>

        <section id="accounts">
          <h2>3. Accounts, Sessions, Demo Workspace &amp; Security Exceptions</h2>
          <p>
            3.1 <strong>Account Methods &amp; Identity Isolation.</strong> You may register using an
            email address and password (8 to 128 characters, derived via <code>scrypt</code> with
            per-user salt) or authenticate via Google or GitHub OAuth (subject to verified email
            requirements). Folio never automatically merges accounts across providers merely because
            they share an email string; explicit provider linking occurs only while authenticated in
            your Settings.
          </p>
          <p>
            3.2 <strong>Your Credential Responsibilities.</strong> You are solely responsible for
            safeguarding your password, OAuth accounts, devices, web sessions, and desktop local
            databases. You agree to connect only email addresses, OAuth identities, and Google
            Calendars that you lawfully own or are authorized to control.
          </p>
          <p>
            3.3 <strong>Security, Rate-Limit &amp; Anti-Bot Exceptions:</strong>
          </p>
          <ul>
            <li>
              <strong>Session Lifetimes:</strong> Web browser sessions use <code>HttpOnly</code>,{" "}
              <code>SameSite=Lax</code> cookies valid for up to <strong>7 days</strong> (renewable
              while active). Desktop sessions issue Bearer tokens valid for up to{" "}
              <strong>90 days</strong> (capped at 20 concurrent tokens per account, with oldest
              tokens evicted automatically). Folio may revoke, expire, or invalidate any session at
              any time for security, maintenance, or policy enforcement without liability.
            </li>
            <li>
              <strong>Rate Limiting &amp; Turnstile Exceptions:</strong> Folio enforces
              database-backed rate limits (including 10 sign-ups per hour per client IP and 20
              authentication or account-deletion attempts per 15-minute window per visitor/account)
              and may enforce Cloudflare Turnstile verification on sign-up. Legitimate requests
              behind shared NATs, VPNs, corporate proxies, or misconfigured headers may be throttled
              or blocked, and if Turnstile is partially configured or unreachable, sign-up fails
              closed intentionally. Folio is not liable for blocked, delayed, or denied access.
            </li>
            <li>
              <strong>Email Features Exception:</strong> Outbound transactional emails (email
              verification and password recovery) are disabled in the public interface by default (
              <code>NEXT_PUBLIC_EMAIL_FEATURES_ENABLED</code>) and depend on operator SMTP
              configuration (<code>SMTP_URL</code>, <code>SMTP_FROM</code>, and HTTPS{" "}
              <code>APP_URL</code>). If email features are disabled, unconfigured, or blocked by
              mail providers, you may be unable to verify an address or recover a forgotten
              password; Folio assumes zero liability for undelivered emails or lost access caused by
              a forgotten password.
            </li>
            <li>
              <strong>Compromised Devices &amp; Misdirected Links:</strong> Folio is not liable for
              unauthorized access resulting from device theft, unlocked workstations, browser
              extensions, malware, keyloggers, leaked passwords, or your approval of a fraudulent
              desktop sign-in confirmation code on <code>/desktop-auth</code>.
            </li>
          </ul>
          <p>
            3.4 <strong>Demo Workspace Exceptions.</strong> Selecting &ldquo;Try the demo
            workspace&rdquo; provisions a disposable, unauthenticated throwaway account (provider{" "}
            <code>demo</code>, synthetic address matching <code>demo-*@example.invalid</code>)
            pre-populated with sample data. <strong>Strict Exceptions:</strong> (a) Demo workspaces
            automatically expire and are permanently deleted after <strong>24 hours</strong> (or
            sooner during maintenance); (b) Demo accounts cannot connect Google Calendar; (c) Demo
            accounts have no password recovery, no SLA, and no backup; and (d) you must never enter
            confidential, personal, financial, or production data into a Demo Workspace.
          </p>
        </section>

        <section id="desktop">
          <h2>4. Desktop App, Local SQLite, Sync Conflicts &amp; Unsigned Binaries</h2>
          <p>
            4.1 <strong>Local-First Architecture.</strong> Folio Desktop (built with Tauri v2,
            identifier <code>com.folio.workspace</code>) loads a bundled static interface and
            persists your workspace mirror, profile cache, and Bearer token in a local SQLite
            database (<code>folio.db</code>) with an outbox queue (<code>sync_queue</code>).
          </p>
          <p>
            4.2 <strong>Sync, Offline &amp; Conflict Exceptions:</strong>
          </p>
          <ul>
            <li>
              <strong>Last-Write-Wins (LWW) Overwrites:</strong> Synchronization between Folio
              Desktop and the server operates on a batch push (up to 200 mutations) and paginated
              server-cursor pull (<code>server_modified_at</code>) using Last-Write-Wins conflict
              resolution, with client timestamps capped at +5 minutes relative to server time. If you
              edit the same project, task, milestone, subtask, or idea on multiple devices offline or
              near-simultaneously, a newer edit (or deletion tombstone) will permanently overwrite
              or delete an earlier edit without a manual conflict-merge prompt. Folio is not liable
              for overwritten, reverted, or deleted work arising from LWW sync behavior or device
              clock discrepancies.
            </li>
            <li>
              <strong>Permanent Rejections &amp; Outbox Pruning:</strong> Mutations that fail
              permanently (e.g., invalid parent ownership, deleted entity, or schema constraint
              rejection) are discarded from <code>sync_queue</code> once the server confirms final
              rejection. Transient network or deadlock errors are retried, but indefinite offline
              operation without syncing carries risk of local data loss if your device fails.
            </li>
            <li>
              <strong>Account Switching &amp; Sign-Out Wipe:</strong> Signing out of Folio Desktop
              or signing in as a different account permanently wipes the local SQLite mirror (
              <code>folio.db</code>) to prevent cross-account data exposure. Any unsynced local
              changes present at that time are permanently lost.
            </li>
            <li>
              <strong>Server-Dependent Features Offline:</strong> Cloud AI providers, web search,
              Google Calendar and server reminder recalculation require an active internet connection
              and, with a Folio account, a valid server session. For a Folio local user, Folio AI on
              your computer can reply without internet. Desktop edits made offline do not automatically update server-side
              reminder schedules until synced and supported by the server.
            </li>
          </ul>
          <p>
            4.3 <strong>Unsigned Installers, OS Warnings &amp; Antivirus Exceptions.</strong>{" "}
            Official Folio Desktop V{RELEASE_LABEL} installers (Windows <code>.exe</code> / <code>.msi</code>,
            macOS <code>.dmg</code>, Linux <code>.deb</code> / <code>.AppImage</code>) are{" "}
            <strong>not commercially code-signed or Apple-notarized</strong>. Operating systems and
            security tools (such as Windows SmartScreen, macOS Gatekeeper, McAfee, Norton, or
            Windows Defender) may display publisher warnings, block execution, or interfere with
            SQLite file locks. You are solely responsible for downloading installers only from
            official GitHub Releases, verifying cryptographic SHA-256 checksums (
            <code>SHA256SUMS-*.txt</code>), and deciding whether to execute the binary. Folio is not
            liable for security warnings, blocked installs, antivirus false positives, or local
            system instability.
          </p>
          <p>
            4.4 <strong>Process Lifecycle &amp; Deep-Link Protocol Exceptions.</strong> To prevent
            hung background processes caused by antivirus scanners holding SQLite handles, Folio
            Desktop runs a 6-second exit watchdog after the main window closes. Force termination or
            abrupt OS power loss is at your own risk. The <code>folio://</code> custom URL scheme
            can be invoked by third-party software on your machine; while Folio validates strict
            64-character hex codes, single-use expiry (5 minutes), and browser confirmation codes on{" "}
            <code>/desktop-auth</code>, Folio cannot guarantee the security of your host operating
            system against local malware.
          </p>
          <p>
            4.5 <strong>Uninstallation Exception.</strong> Uninstalling Folio Desktop does not
            delete your cloud account. Local data deletion depends on your explicit choice (the
            Windows uninstaller data checkbox, <code>apt purge</code> on Linux, or deleting{" "}
            <code>Application Support/com.folio.workspace</code> on macOS). Once purged, local files
            are unrecoverable.
          </p>
        </section>

        <section id="ai">
          <h2>5. Folio AI, BYOK Credentials &amp; Strict Non-Reliance</h2>
          <p>
            5.1 <strong>The AI is one you choose.</strong> Folio AI runs on an API key that you
            obtain directly from a third-party AI provider ({CLOUD_PROVIDER_NAMES}) and configure in
            AI Settings, or, in the desktop app, on a model that runs on your own computer (see 5.5). In the desktop app&rsquo;s Folio
            local user mode your key stays on your computer and requests go straight from your
            computer to your provider, and you may instead use {LOCAL_PROVIDER_NAMES} on your own
            computer. Folio
            provides no central AI key, guarantees no model availability, and imposes no separate
            Folio AI subscription or usage meter.
          </p>
          <p>
            5.2 <strong>Key Vault Security &amp; Honest Infrastructure Exception.</strong> Saved AI
            API keys are sealed on the server using AES-256-GCM (HKDF-SHA-256 derived per-key
            encryption bound to your user ID and provider) and never returned in full to the browser
            or desktop client. <strong>Critical Exception:</strong> Because Folio&rsquo;s server
            must decrypt your key in memory to forward prompts to your chosen provider, any party
            with administrative control over both the deployment database and the server&rsquo;s{" "}
            <code>FOLIO_ENCRYPTION_KEY</code> environment variable can technically access
            decrypted keys at runtime. Additionally, if <code>FOLIO_ENCRYPTION_KEY</code> is lost
            or rotated without <code>FOLIO_ENCRYPTION_KEY_PREVIOUS</code>, previously saved keys
            cannot be decrypted and must be re-entered. You must set spending caps on your provider
            account, use scoped keys, and never store unrestricted production credentials in Folio.
          </p>
          <p>
            5.3 <strong>Third-Party AI Billing, Quotas &amp; Truncation Exceptions.</strong> All
            token fees, overages, rate limits, reasoning-token consumption, retry/plan-repair
            passes, and model deprecations are billed directly by and governed solely by your
            selected AI provider. Folio enforces per-request size guards (currently up to 8,000
            input characters, ~32,000 context tokens / 40,000 total request tokens, up to 8,192
            output tokens, 120-second first-token timeout, and 300-second stall timeout) which may
            truncate long conversations or fail gracefully without liability.
          </p>
          <p>
            5.4 <strong>AI Accuracy, Hallucination &amp; Human-Approval Mandate:</strong>
          </p>
          <ul>
            <li>
              <strong>Probabilistic &amp; Fallible Output:</strong> AI outputs, task estimates,
              schedules, deadlines, and structured action plans (including{" "}
              <code>create_task</code>, <code>create_project</code>, <code>decompose_goal</code>,
              and <code>plan_schedule</code>) are generated by third-party probabilistic models and{" "}
              <strong>may be inaccurate, incomplete, fabricated, biased, or destructive</strong>.
            </li>
            <li>
              <strong>Mandatory Review Before Approval:</strong> Workspace modifications proposed by
              Folio AI require your explicit confirmation. By approving an action plan (including
              deletions, rescheduling, or calendar edits), you adopt those actions as your own
              instruction. Folio is zero-percent liable for unintended edits, deletions, schedule
              conflicts, or corrupted plans resulting from approved AI actions.
            </li>
            <li>
              <strong>NO PROFESSIONAL ADVICE EXCEPTION:</strong> FOLIO AND FOLIO AI DO NOT PROVIDE
              LEGAL, MEDICAL, CLINICAL, MENTAL-HEALTH, FINANCIAL, INVESTMENT, TAX, ACCOUNTING,
              ENGINEERING, OR SAFETY ADVICE. NEVER USE FOLIO AI FOR EMERGENCY RESPONSE, MEDICAL
              DIAGNOSIS, LEGAL COMPLIANCE, OR HIGH-STAKES DECISION-MAKING.
            </li>
          </ul>
          <p>
            5.5 <strong>Folio AI and Folio AI Lite (desktop app).</strong> These are Google&rsquo;s
            open models with Folio&rsquo;s own instructions; Folio does not retrain them. Folio AI is
            built on Gemma 4 E2B (Apache 2.0 licence). Folio AI Lite is built on Gemma 3 1B: Gemma is
            provided under and subject to the{" "}
            <a href="https://ai.google.dev/gemma/terms" target="_blank" rel="noopener noreferrer">
              Gemma Terms of Use
            </a>
            , and by using it you agree to them, including the{" "}
            <a href="https://ai.google.dev/gemma/prohibited_use_policy" target="_blank" rel="noopener noreferrer">
              Gemma Prohibited Use Policy
            </a>
            . The model files and the engine that runs them are downloaded from third parties (Hugging
            Face and GitHub) when you ask for them. These models are small: they make more mistakes
            than large cloud models, and Folio AI Lite makes the most. How fast they are, and whether
            they run at all, depends on your computer.
          </p>
          <p>
            5.6 <strong>Web search.</strong> Web search uses your own Tavily or Brave Search key,
            under that service&rsquo;s terms, allowances and charges. Search results come from third
            parties and can be wrong, out of date or unsuitable. Check anything important at its
            source.
          </p>
        </section>

        <section id="integrations">
          <h2>6. Google Calendar &amp; Third-Party Service Exceptions</h2>
          <p>
            6.1 <strong>Optional Integration &amp; Scopes.</strong> Connecting Google Calendar is
            optional and separate from Google sign-in. Folio initially requests read-only scope (
            <code>calendar.readonly</code>) and only requests event write scope (
            <code>calendar.events</code>) if you separately opt in. Folio AI can use the calendar only
            as far as you allow in AI Settings, which starts at Off. A Folio local user&rsquo;s computer
            connects to Google directly. Undo after an AI plan removes the events that plan added; it
            does not restore events that were changed or deleted.
          </p>
          <p>
            6.2 <strong>Unverified App &amp; Provider Restriction Exceptions.</strong> Folio is an
            independent open-source project and has not completed Google&rsquo;s formal OAuth
            verification review. Consequently, Google may display an &ldquo;app isn&rsquo;t
            verified&rdquo; warning, limit access to listed test accounts (returning{" "}
            <code>403: access_denied</code>), revoke tokens, change API quotas, or suspend access at
            any time without notice. Folio makes no representation that Google verification will
            ever be granted or maintained.
          </p>
          <p>
            6.3 <strong>Real Calendar Modification &amp; Sync Exceptions.</strong> If you grant
            write permission, actions taken in Folio (including AI-approved plans or event edits)
            modify or delete real events in your Google Calendar. Folio is not liable for deleted
            meetings, duplicate events created across unstable network retries, ETag/conflict
            overwrites, bounded 400-day initial sync windows, partial-sync page ceilings, sync-token
            (<code>410</code>) resets, or timezone/midnight-boundary display discrepancies.
          </p>
          <p>
            6.4 <strong>Other Third-Party Services.</strong> Your use of GitHub OAuth, Google
            OAuth, Vercel or custom hosting, PostgreSQL providers (such as Neon), SMTP email relays,
            and Cloudflare Turnstile is governed exclusively by those providers&rsquo; own terms and
            privacy policies. Folio assumes zero responsibility for third-party outages, API
            breaking changes, pricing changes, or security incidents.
          </p>
        </section>

        <section id="reminders">
          <h2>7. Reminders, Notifications &amp; Non-Guarantee</h2>
          <p>
            7.1 <strong>Best-Effort Delivery Only.</strong> Reminders for due tasks, overdue items,
            projects, milestones, and Google Calendar events depend on user-configured timezones,
            quiet hours, active workspace sessions, or external cron execution of{" "}
            <code>/api/notifications/process</code> (such as GitHub Actions scheduled every 10
            minutes with <code>FOLIO_CRON_SECRET</code>).
          </p>
          <p>
            7.2 <strong>Critical Exceptions:</strong>
          </p>
          <ul>
            <li>
              If background cron scheduling is unconfigured, delayed by GitHub Actions or your host,
              or fails authentication, reminders are evaluated only while Folio is open in an active
              session.
            </li>
            <li>
              Quiet hours intentionally defer notifications until the quiet window ends.
            </li>
            <li>
              Missed calendar reminders are only caught up within a bounded lookback window (12
              hours), and bulk edits or offline desktop changes may not recompute server reminder
              timers immediately.
            </li>
            <li>
              <strong>Zero Reliance:</strong> Folio is <strong>not</strong> an alarm, safety,
              medical-alert, court-docketing, or mission-critical notification system. You waive all
              claims for missed deadlines, late filings, missed appointments, financial penalties, or
              consequential losses arising from delayed, duplicated, suppressed, or undelivered
              reminders.
            </li>
          </ul>
        </section>

        <section id="content">
          <h2>8. Workspace Content, Backups, Export &amp; Account Deletion</h2>
          <p>
            8.1 <strong>Your Ownership.</strong> As between you and Folio, you retain all right,
            title, and interest in and to your Workspace Content (projects, milestones, tasks,
            subtasks, ideas, notes, filters, and AI conversations).
          </p>
          <p>
            8.2 <strong>Operational License to Folio.</strong> You grant Folio a worldwide,
            non-exclusive, royalty-free, revocable license strictly to host, store, index, encrypt,
            synchronize, display, format, and transmit your Workspace Content solely as necessary to
            operate, secure, and deliver the Service and execute your explicit instructions (such as
            sending workspace snapshots to your configured BYOK AI provider or writing events to
            Google Calendar).
          </p>
          <p>
            8.3 <strong>No Backup Guarantee &amp; Export Tools.</strong> Folio is a live productivity
            workspace, <strong>not a disaster-recovery or archival vault</strong>. While Settings
            includes a client-side JSON export tool (<code>Export workspace</code>) and Folio
            Desktop maintains a local SQLite copy, Folio makes no guarantee against database
            corruption, hosting failure, accidental user deletion, or sync overwrites. You are
            solely responsible for maintaining independent backups of important records.
          </p>
          <p>
            8.4 <strong>Permanent Account Deletion &amp; Irreversibility Exceptions.</strong> You
            may delete your account at any time via <strong>Settings → Danger Zone → Delete
            account</strong> (after re-authentication and explicit confirmation). Deletion
            executes atomically in PostgreSQL across all user-owned tables and attempts best-effort
            revocation of stored Google refresh tokens. <strong>Exceptions:</strong>
          </p>
          <ul>
            <li>
              Account deletion is <strong>immediately permanent and irreversible</strong>; Folio
              cannot restore a deleted account under any circumstances.
            </li>
            <li>
              Infrastructure backups and write-ahead logs managed by underlying database/hosting
              providers (e.g., Neon, Vercel) expire solely on those providers&rsquo; automated
              retention schedules.
            </li>
            <li>
              Data already transmitted at your direction to third-party BYOK AI providers or Google
              Calendar (including Google Calendar events already synced to Google) remains subject
              to those third parties&rsquo; retention and deletion controls.
            </li>
            <li>
              Local desktop files (<code>folio.db</code>) remain on your personal hardware until you
              sign out, purge, or delete the local application folder.
            </li>
          </ul>
        </section>

        <section id="acceptable-use">
          <h2>9. Acceptable Use Policy &amp; Prohibited Data</h2>
          <p>
            9.1 <strong>Prohibited Conduct.</strong> You agree not to, and not to assist or permit
            others to:
          </p>
          <ul>
            <li>
              Use Folio for any unlawful, fraudulent, defamatory, harassing, infringing, or
              harmful purpose, or to store or transmit illegal material (including child sexual
              exploitation material, non-consensual intimate content, or terrorist content).
            </li>
            <li>
              Upload, inject, or distribute malware, ransomware, trojans, exploits, or malicious
              prompts intended to compromise Folio, its infrastructure, or third-party AI APIs.
            </li>
            <li>
              Probe, scan, fuzz, or test the vulnerability of Folio&rsquo;s hosted infrastructure
              outside responsible private disclosure under{" "}
              <a href="/.well-known/security.txt">security.txt</a> and <code>SECURITY.md</code>{" "}
              (without accessing other users&rsquo; data or degrading availability).
            </li>
            <li>
              Attempt to access another user&rsquo;s workspace, bypass authentication, forge{" "}
              <code>Origin</code> / <code>X-Forwarded-For</code> headers, defeat Turnstile or rate
              limits, conduct denial-of-service attacks, or perform unauthorized automated scraping.
            </li>
            <li>
              Abuse the Demo Workspace for automated compute, spam, persistent unauthorized storage,
              or commercial redistribution.
            </li>
          </ul>
          <p>
            9.2 <strong>Prohibited High-Risk &amp; Regulated Data Exception.</strong> Folio V{RELEASE_LABEL} is
            not certified under HIPAA, PCI-DSS, SOC 2, ISO 27001, FedRAMP, or ITAR. You agree{" "}
            <strong>not</strong> to store payment card primary account numbers (PAN/CVV),
            government-regulated Protected Health Information (PHI), classified state secrets, or
            unrelated sensitive government identifiers—especially inside Folio AI prompts. You bear
            100% of any regulatory, statutory, or third-party liability arising from storing
            prohibited data in Folio.
          </p>
        </section>

        <section id="ip">
          <h2>10. Intellectual Property, Apache-2.0 &amp; Feedback</h2>
          <p>
            10.1 <strong>Ownership.</strong> Except for your Workspace Content and open-source
            permissions expressly granted under the Apache License 2.0 (<code>LICENSE.txt</code>)
            and third-party font/package licenses (<code>NOTICE</code>), all rights, title, and
            interest in the Folio brand, domain names, hosted deployment, UI design, compiled
            binaries, and documentation belong to Pratik Prasad and respective contributors.
          </p>
          <p>
            10.2 <strong>Feedback &amp; Contributions.</strong> Any bug reports, feature ideas,
            comments, or pull requests you voluntarily submit may be used, modified, incorporated,
            and redistributed without restriction, attribution obligation (beyond Apache-2.0
            requirements where applicable), or compensation to you.
          </p>
        </section>

        <section id="availability">
          <h2>11. Availability, Modifications &amp; Termination</h2>
          <p>
            11.1 <strong>No SLA or Uptime Commitment.</strong> Folio provides no service-level
            agreement (SLA), guaranteed response time, or continuous availability promise. Hosted
            services may experience unscheduled downtime, database cold starts, serverless timeouts,
            or maintenance interruptions at any time.
          </p>
          <p>
            11.2 <strong>Right to Modify or Discontinue.</strong> We reserve the absolute right, at
            any time and without liability, to modify, throttle, restrict, suspend, or discontinue
            any feature, endpoint, Demo Workspace, or hosted deployment in whole or in part, with or
            without prior notice.
          </p>
          <p>
            11.3 <strong>Termination by Either Party.</strong> You may stop using Folio and delete
            your account at any time. We may suspend or terminate your access immediately, without
            notice or liability, if we reasonably believe you violated these Terms, triggered
            security/abuse controls, created legal risk, or if we discontinue the hosted service.
          </p>
        </section>

        <section id="warranties">
          <h2>12. Disclaimer of Warranties</h2>
          <div className="legal-caps">
            TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, FOLIO (INCLUDING THE WEBSITE, APIS,
            DEMO WORKSPACE, FOLIO DESKTOP, DOCUMENTATION, FOLIO AI FEATURES, AND CALENDAR
            INTEGRATIONS) IS PROVIDED STRICTLY &ldquo;AS IS&rdquo;, &ldquo;AS AVAILABLE&rdquo;, AND
            &ldquo;WITH ALL FAULTS&rdquo;, WITHOUT WARRANTY OF ANY KIND. FOLIO, ITS MAINTAINER
            (PRATIK PRASAD), AND ITS CONTRIBUTORS EXPRESSLY DISCLAIM ALL WARRANTIES AND CONDITIONS,
            WHETHER EXPRESS, IMPLIED, STATUTORY, OR ARISING FROM COURSE OF DEALING OR USAGE OF TRADE,
            INCLUDING WITHOUT LIMITATION ANY IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
            PARTICULAR PURPOSE, TITLE, QUIET ENJOYMENT, NON-INFRINGEMENT, ACCURACY, COMPLETENESS,
            RELIABILITY, UNINTERRUPTED OR ERROR-FREE OPERATION, SECURITY, VIRUS-FREE OPERATION, DATA
            DURABILITY, SYNC INTEGRITY, REMINDER DELIVERY, OR FITNESS OF AI OUTPUTS. NO ORAL OR
            WRITTEN STATEMENT IN DOCUMENTATION, GITHUB ISSUES, CHANGELOGS, OR CHAT SHALL CREATE ANY
            WARRANTY NOT EXPRESSLY STATED HEREIN.
          </div>
          <p>
            <strong>Jurisdictional Exception:</strong> Some jurisdictions do not allow the exclusion
            of certain implied warranties in consumer contracts; in those jurisdictions, implied
            warranties are excluded and limited to the shortest duration and narrowest scope
            permitted by mandatory law.
          </p>
        </section>

        <section id="liability">
          <h2>13. Limitation of Liability &amp; Monetary Cap</h2>
          <div className="legal-caps">
            TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL FOLIO, PRATIK
            PRASAD, OR ANY CONTRIBUTOR, MAINTAINER, AFFILIATE, HOSTING PROVIDER, OR LICENSOR BE
            LIABLE TO YOU OR ANY THIRD PARTY FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL,
            EXEMPLARY, ENHANCED, OR PUNITIVE DAMAGES WHATSOEVER—INCLUDING LOSS OF PROFITS, REVENUE,
            GOODWILL, DATA, WORKSPACE RECORDS, CALENDAR EVENTS, DEVICE FUNCTIONALITY, BUSINESS
            OPPORTUNITIES, OR THIRD-PARTY AI API CREDITS OR BILLING CHARGES, OR COST OF SUBSTITUTE
            GOODS OR SERVICES—ARISING OUT OF OR RELATING TO THESE TERMS OR YOUR USE OF OR INABILITY
            TO USE FOLIO, HOWEVER CAUSED AND UNDER ANY THEORY OF LIABILITY (CONTRACT, TORT,
            NEGLIGENCE, STRICT LIABILITY, STATUTE, OR OTHERWISE), EVEN IF ADVISED OF THE POSSIBILITY
            OF SUCH DAMAGES AND EVEN IF A LIMITED REMEDY FAILS OF ITS ESSENTIAL PURPOSE.
          </div>
          <div className="legal-caps">
            TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, THE TOTAL AGGREGATE LIABILITY OF
            FOLIO, PRATIK PRASAD, AND ALL CONTRIBUTORS FOR ALL CLAIMS COMBINED ARISING OUT OF OR
            RELATING TO THESE TERMS OR FOLIO SHALL NOT EXCEED ZERO U.S. DOLLARS ($0.00)—OR, SOLELY
            TO THE EXTENT A COURT OF COMPETENT JURISDICTION HOLDS A ZERO-DOLLAR CAP UNENFORCEABLE
            UNDER MANDATORY LAW, THE LESSER OF: (A) THE TOTAL FEES ACTUALLY PAID BY YOU DIRECTLY TO
            FOLIO FOR THE HOSTED SERVICE IN THE TWELVE (12) MONTHS PRECEDING THE EVENT GIVING RISE
            TO LIABILITY, OR (B) TEN U.S. DOLLARS ($10.00 / INR 850).
          </div>
          <p>
            <strong>Mandatory Statutory Carve-Out:</strong> Nothing in these Terms excludes or
            limits liability for death or personal injury caused by proven gross negligence or
            willful misconduct, fraud, or any other liability that cannot lawfully be excluded or
            limited under non-waivable statutory law in your jurisdiction.
          </p>
        </section>

        <section id="indemnification">
          <h2>14. Indemnification</h2>
          <p>
            To the maximum extent permitted by applicable law, you agree to defend, indemnify, and
            hold harmless Pratik Prasad, Folio maintainers, contributors, and affiliates from and
            against all claims, demands, actions, damages, losses, liabilities, fines, penalties,
            and reasonable legal fees and costs arising out of or relating to: (a) your Workspace
            Content, Prompts, or Calendar actions; (b) your breach or alleged breach of these Terms
            or the Acceptable Use Policy; (c) your violation of any applicable law or third-party
            right (including copyright, privacy, or third-party AI/Google/GitHub terms); (d) your
            use of another person&rsquo;s credentials, API keys, or calendars; or (e) your
            deployment, modification, or operation of a Self-Hosted Instance or custom build.
          </p>
        </section>

        <section id="disputes">
          <h2>15. Governing Law, Pre-Suit Resolution &amp; Class Waiver</h2>
          <p>
            15.1 <strong>Mandatory Informal Pre-Dispute Notice.</strong> Before initiating any
            lawsuit, arbitration, or regulatory complaint (except where prohibited by law), you
            agree to send written notice describing the dispute and requested relief via a private
            channel (such as a GitHub security/maintainer contact listed in{" "}
            <code>SECURITY.md</code>) and allow at least <strong>30 calendar days</strong> for good
            faith resolution.
          </p>
          <p>
            15.2 <strong>Governing Law &amp; Venue.</strong> These Terms and any dispute arising
            hereunder are governed by the substantive laws of <strong>India</strong>, excluding
            conflict-of-laws rules and the U.N. Convention on Contracts for the International Sale of
            Goods (CISG). Subject to any non-waivable mandatory consumer-protection venue rights in
            your home jurisdiction, you irrevocably submit to the exclusive jurisdiction of the
            competent courts in India.
          </p>
          <p>
            15.3 <strong>Class-Action Waiver &amp; Time Limit.</strong> To the fullest extent
            permitted by law: (a) all disputes must be brought solely in your individual capacity
            and not as a plaintiff or class member in any purported class, collective, consolidated,
            or representative proceeding; and (b) any claim arising out of or related to Folio must
            be filed within <strong>one (1) year</strong> after the cause of action accrues, or it
            is permanently barred (except where a longer period is non-waivable by statute).
          </p>
        </section>

        <section id="general">
          <h2>16. Force Majeure, Export Compliance &amp; General Clauses</h2>
          <ul>
            <li>
              <strong>Force Majeure:</strong> Folio shall have zero liability for delay, outage, or
              failure resulting from causes beyond reasonable control, including cloud/hosting/DB
              outages (e.g., Vercel, Neon, GitHub, Cloudflare), third-party AI or Google API
              failures, internet backbone/DNS disruptions, cyberattacks, DDoS events, power failures,
              natural disasters, epidemics, wars, labor disputes, or governmental/regulatory orders.
            </li>
            <li>
              <strong>Export &amp; Sanctions Compliance:</strong> You represent that you are not
              located in an embargoed jurisdiction or listed on any applicable restricted-party list
              and will not use Folio in violation of export-control laws.
            </li>
            <li>
              <strong>Changes to These Terms:</strong> We may update these Terms for future
              versions or operational/legal requirements by posting the revised text at{" "}
              <code>/terms</code> with an updated effective date. Continued use after an update
              constitutes acceptance; if you object, you must stop using Folio and delete your
              account.
            </li>
            <li>
              <strong>Severability &amp; No Waiver:</strong> If any provision of these Terms is held
              invalid or unenforceable, it shall be narrowed or reformed to the minimum extent
              necessary to be enforceable, and all remaining provisions shall remain in full force.
              Failure to enforce any right is not a waiver.
            </li>
            <li>
              <strong>Assignment &amp; Survival:</strong> You may not assign these Terms without
              written consent. Folio may assign these Terms in connection with project stewardship
              or transfer. Sections 2, 4.2–4.5, 5.2–5.4, 6–16 survive termination or account
              deletion.
            </li>
          </ul>
          <p>
            For how Folio collects, encrypts, processes, retains, and deletes personal data, review
            the <Link href="/privacy">Privacy Policy</Link>. For technical security and
            documentation details, see <Link href="/docs">Folio Docs</Link> and{" "}
            <a href="/.well-known/security.txt">security.txt</a>.
          </p>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
