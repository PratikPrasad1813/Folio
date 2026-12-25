import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader, PublicFooter, GITHUB_REPO_URL } from "@/components/public-site";
import { DESKTOP_APP_VERSION, RELEASE_LABEL } from "@/lib/desktop-downloads";
import { CLOUD_PROVIDER_NAMES, LOCAL_PROVIDER_NAMES } from "@/lib/folio-ai/provider-names";

export const metadata: Metadata = {
  title: `Privacy Policy — Folio V${RELEASE_LABEL}`,
  description:
    `Comprehensive Privacy Policy for Folio V${RELEASE_LABEL} detailing data collection, AES-256-GCM encryption, BYOK AI transfers, local-user mode, Folio AI on your computer, web search, Google Calendar Limited Use, retention schedules, account deletion, and exceptions.`,
};

const SECTIONS = [
  ["scope", "1. Scope, Controller & Self-Hosting Exception"],
  ["collection", "2. Information We Collect & Sources"],
  ["use-bases", "3. How We Use Data & Legal Bases"],
  ["ai-byok", "4. Folio AI, BYOK Keys & Third-Party Transfers"],
  ["google-oauth", "5. Google Calendar, OAuth & Limited Use Policy"],
  ["cookies-desktop", "6. Cookies, Local Storage, Desktop SQLite & Rate Limits"],
  ["demo-turnstile", "7. Demo Workspace, Turnstile & Email Features"],
  ["retention", "8. Data Retention & Expiry Schedule"],
  ["deletion-export", "9. Data Export, Account Deletion & Exceptions"],
  ["security", "10. Security Controls & Honest Limitations"],
  ["rights", "11. Your Privacy Rights & Statutory Exceptions"],
  ["international-children", "12. International Transfers, Children & Policy Updates"],
] as const;

export default function PrivacyPage() {
  return (
    <div className="public-site">
      <PublicHeader />
      <main className="lp-legal">
        <span className="lp-eyebrow">PRIVACY &amp; DATA GOVERNANCE · FOLIO V{RELEASE_LABEL}</span>
        <h1>
          Your work is personal.
          <br />
          <em>Here&rsquo;s exactly how it&rsquo;s handled.</em>
        </h1>
        <p className="legal-lead">
          Folio is built around an account-scoped personal workspace with zero third-party
          advertising trackers and zero data brokering. This Privacy Policy describes—precisely and
          exhaustively, grounded in Folio V{RELEASE_LABEL}&rsquo;s source code—what data is collected, how it
          is encrypted and processed, when it leaves our servers, how long it is kept, and every
          technical or legal exception that applies.
        </p>

        <div className="legal-meta" role="note" aria-label="Document metadata">
          <span>
            <strong>Version:</strong> Folio V{RELEASE_LABEL} (<code>{DESKTOP_APP_VERSION}</code>)
          </span>
          <span>
            <strong>Effective Date:</strong> December 25, 2026
          </span>
          <span>
            <strong>Source Audit:</strong> <code>src/db/schema.ts</code> &amp;{" "}
            <code>src/lib/*</code>
          </span>
          <span>
            <strong>Companion Terms:</strong>{" "}
            <Link href="/terms">Terms of Service</Link>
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

        <section id="scope">
          <h2>1. Scope, Data Controller &amp; Self-Hosting Exception</h2>
          <p>
            1.1 <strong>What This Policy Covers.</strong> This Privacy Policy governs personal
            information processed through the official hosted Folio web service, APIs, Demo
            Workspace, and Folio Desktop application (<code>com.folio.workspace</code>).
          </p>
          <p>
            1.2 <strong>Hosted Service vs. Self-Hosted Deployment Exception.</strong> Folio&rsquo;s
            source code is open source under the Apache License 2.0 at{" "}
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer">
              github.com/PratikPrasad1813/FOLIO
            </a>
            . On the official hosted deployment, the project maintainer (Pratik Prasad) acts as the
            primary service operator. <strong>Crucial Exception:</strong> If you use Folio on a
            self-hosted server or third-party deployment operated by you, your employer, or another
            entity, <strong>that deployment operator</strong> is the independent data controller
            responsible for its PostgreSQL database, <code>FOLIO_ENCRYPTION_KEY</code>, OAuth
            clients, SMTP relay, backups, logs, and privacy notices. We have no access to, control
            over, or liability for data processed on self-hosted instances.
          </p>
          <p>
            1.3 <strong>No Sale &amp; No Behavioral Advertising.</strong> Folio does not sell,
            rent, or trade your personal information or workspace content, and does not embed
            third-party advertising pixels, cross-site tracking SDKs, or ad-targeting cookies.
          </p>
        </section>

        <section id="collection">
          <h2>2. Information We Collect &amp; Sources</h2>
          <p>
            2.1 <strong>Account &amp; Profile Information.</strong> When you create an account or
            update <Link href="/preferences">your preferences</Link>, Folio stores:
          </p>
          <ul>
            <li>
              <strong>Required Identity Fields:</strong> Display name (up to 80 characters),
              normalized email address (up to 254 characters), authentication provider identifier (
              <code>email</code>, <code>google</code>, <code>github</code>, or <code>demo</code>),
              and—for email accounts—a memory-hard <code>scrypt</code> password hash (per-user
              random 16-byte salt + 64-byte derived key; plaintext passwords are never stored).
            </li>
            <li>
              <strong>OAuth Provider Metadata:</strong> Verified email status and provider subject
              IDs from Google (<code>openid email profile</code>) or GitHub (authenticated user ID
              and verified email list).
            </li>
            <li>
              <strong>Optional Personalization Fields:</strong> Preferred greeting/address mode,
              optional gender (self-described or selected), optional country, timezone, locale,
              date/time formatting, week-start day, weekly task goal, task density, theme preference,
              work-use categories, and Folio AI persona settings (assistant name, presentation, and
              tone). Optional demographic fields are used solely to personalize your interface and
              never affect eligibility, pricing, or access.
            </li>
          </ul>
          <p>
            2.2 <strong>Workspace &amp; Activity Content.</strong> Folio stores the content you
            create or import: projects, milestones, tasks, subtasks, labels, notes, ideas, activity
            history, notification preferences, notification delivery records, up to 8 recent search
            queries, up to 30 saved filters per page, and Folio AI conversation threads and message
            histories. All database queries enforce authenticated <code>userId</code> ownership.
          </p>
          <p>
            2.3 <strong>Technical, Security &amp; Abuse-Prevention Telemetry.</strong> To protect
            the service from brute-force attacks, CSRF, and automated abuse, Folio processes request
            origins, HTTP security signals, and visitor IP addresses (derived from Vercel&rsquo;s{" "}
            <code>x-real-ip</code> or configured <code>FOLIO_TRUSTED_PROXY_HOPS</code>).{" "}
            <strong>Privacy Minimization:</strong> Rate-limit buckets (<code>auth_rate_limits</code>
            ) and server security log lines (<code>[folio:security]</code>) store{" "}
            <strong>SHA-256 hashed</strong> (and in logs, truncated 12-character hex prefix) forms
            of IP/account keys rather than raw IP addresses or raw passwords. Underlying hosting
            infrastructure (such as Vercel edge logs or reverse proxies) may separately record
            standard HTTP access metadata under their own policies.
          </p>
          <p>
            2.4 <strong>Public Landing Page Exception.</strong> Screenshots, showcase panels, and
            product tour videos on the public home page use a dedicated synthetic example workspace
            (e.g., &ldquo;Aarav Sharma&rdquo;) and never display private user data.
          </p>
        </section>

        <section id="use-bases">
          <h2>3. How We Use Data &amp; Legal Bases</h2>
          <p>
            Where data-protection frameworks such as the GDPR, UK GDPR, India&rsquo;s Digital
            Personal Data Protection Act (DPDP Act), or CCPA/CPRA apply, Folio processes personal
            data solely under the following legal bases and purposes:
          </p>
          <ul>
            <li>
              <strong>Performance of Service / Contract:</strong> Authenticating your web or desktop
              sessions, persisting and syncing your workspace across devices, executing search and
              filters, generating notifications/reminders, and exporting or deleting your data.
            </li>
            <li>
              <strong>Explicit Consent / User Direction:</strong> Connecting optional Google
              Calendar scopes, enabling Calendar event writes, sending prompts and workspace
              snapshots to your chosen BYOK AI provider, and saving optional profile fields (such
              as gender or country). You may withdraw consent at any time by clearing optional
              fields, removing your AI key, disconnecting Google Calendar, or deleting your account.
            </li>
            <li>
              <strong>Legitimate Interests &amp; Security:</strong> Rate limiting, CSRF/same-origin
              enforcement, Cloudflare Turnstile bot verification, debugging server failures without
              exposing secrets, and enforcing our <Link href="/terms">Terms of Service</Link>.
            </li>
            <li>
              <strong>Legal Obligations (Exception):</strong> Preserving or disclosing limited
              records only if strictly compelled by a valid, binding court order, subpoena, or
              applicable statutory mandate—to the extent technically available and not already
              permanently erased.
            </li>
          </ul>
        </section>

        <section id="ai-byok">
          <h2>4. Folio AI, BYOK Keys &amp; Third-Party Transfers</h2>
          <p>
            4.1 <strong>Bring-Your-Own-Key (BYOK) Data Flow.</strong> Folio ships no central AI
            provider key. When you configure an API key in AI Settings (for {CLOUD_PROVIDER_NAMES})
            and send a message in Folio AI, our authenticated
            server route (<code>/api/ai/generate</code> or <code>/api/ai/plan</code>) transmits to
            your chosen provider:
          </p>
          <ul>
            <li>Your current prompt (capped at 8,000 characters);</li>
            <li>
              Up to 16 recent conversation messages (bounded to 24,000 context characters and within
              a 32,000-token context / 40,000-token total request window); and
            </li>
            <li>
              A live workspace snapshot read at request time: today&rsquo;s date/time in your
              timezone, active projects and milestone progress, open tasks (overdue first) and
              subtasks, recent weekly completions, ideas, daily workload counts, and—only if you
              allowed Folio AI to read your Google Calendar in AI Settings (it is off until you do)—the
              next 7 days of calendar events; and
            </li>
            <li>
              Any pictures, PDFs, sound or text files you attach to that message, and only when the
              model you picked accepts them. Folio does not keep attached files: they travel with
              the request, a copy stays on your own device for follow-up questions, and only the
              file names are saved with the chat.
            </li>
          </ul>
          <p>
            4.2 <strong>How Your API Key Is Encrypted &amp; Protected.</strong> Your API key is
            sealed server-side using <strong>AES-256-GCM</strong> with a unique key derived via{" "}
            <strong>HKDF-SHA-256</strong> from the server&rsquo;s{" "}
            <code>FOLIO_ENCRYPTION_KEY</code> and a fresh random salt and IV, authenticated against
            your user ID and provider ID. Only the last four characters (e.g.,{" "}
            <code>••••••••ab12</code>) are displayed in the interface. The plaintext key is never
            sent back to the browser or desktop client and is decrypted in server memory solely to
            authorize your own requests. (Legacy keys saved locally in browsers prior to V1.8 are
            migrated into the encrypted server vault and purged from browser storage upon opening
            Folio AI.)
          </p>
          <p>
            4.3 <strong>Critical BYOK Privacy Exceptions:</strong>
          </p>
          <ul>
            <li>
              <strong>Third-Party AI Processing:</strong> With a cloud provider, the AI does{" "}
              <strong>not</strong> run on your device or privately on Folio&rsquo;s server. Your prompts and workspace snapshot leave
              Folio and are processed by your selected AI provider under that provider&rsquo;s own
              privacy policy, retention logs, safety monitoring, and API data-use terms.
            </li>
            <li>
              <strong>Do Not Include Secrets in Prompts:</strong> Never paste passwords, government
              IDs, bank/payment details, medical records, or third-party confidential data into AI
              prompts.
            </li>
            <li>
              <strong>Server Operator Decryption Capability:</strong> Because the server must decrypt
              your API key to send requests to your provider, anyone controlling both the database
              and <code>FOLIO_ENCRYPTION_KEY</code> can technically read it. Use provider spending
              limits and revocable keys.
            </li>
            <li>
              <strong>No Retrospective Deletion at AI Providers:</strong> Deleting a conversation or
              your Folio account erases records from Folio&rsquo;s PostgreSQL database, but cannot
              delete copies already transmitted to your external AI provider.
            </li>
          </ul>
          <p>
            4.4 <strong>Folio Local User (desktop app).</strong> If you open the desktop app and
            choose <em>Folio local user</em>, you have no Folio account and Folio&rsquo;s servers
            receive none of your data. Your projects, tasks, ideas, profile and AI chats are stored
            in a database on your computer only. Your AI key is kept in your computer&rsquo;s
            password store (Windows Credential Manager, macOS Keychain or the Linux secret
            service), or, if the computer has none, in a private file in the app&rsquo;s data
            folder. When you use Folio AI, the app sends your prompt, the workspace snapshot above
            and any attached files <strong>straight from your computer to your chosen AI
            provider</strong>; nothing passes through Folio. The provider&rsquo;s own privacy terms
            apply to that request exactly as in 4.3. Google Calendar works without an account (see
            5.6). Reminders need a Folio account. If you later sign in to an account, the app asks
            before it adds any of your local work to it.
          </p>
          <p>
            4.5 <strong>Local AI apps (optional).</strong> In the desktop app you may instead point
            Folio AI at {LOCAL_PROVIDER_NAMES} running on your own computer. Folio then talks to
            that app on your computer and no AI provider receives your prompts. These apps are
            optional and are not part of Folio.
          </p>
          <p>
            4.6 <strong>Model lists.</strong> To show which models each provider currently offers,
            and what each can do (attachments, thinking levels), Folio asks the provider for its
            model list with your key and reads a public, openly maintained model directory
            (models.dev). Those requests contain no part of your workspace, prompts or files.
          </p>
          <p>
            4.7 <strong>Folio AI on your computer (desktop app).</strong> <em>Folio AI</em> and{" "}
            <em>Folio AI Lite</em> are AI models that run on your own computer. While one of them is
            selected, your prompts, the workspace snapshot, attached files and calendar events are
            read by the model on your computer and are not sent to any AI provider. To set one up,
            the app downloads the engine that runs it (llama.cpp, from GitHub) and the model files
            (from Hugging Face). Those services receive your IP address, as with any download, and no
            part of your workspace. If you have a Folio account, your AI chats are still saved to your
            account as usual, so they appear on your other devices.
          </p>
          <p>
            4.8 <strong>Web search (optional).</strong> Folio AI can search the web only if you add
            your own search key (Tavily or Brave Search) in AI Settings. The AI writes a few search
            words from your request, and only those words are sent to that service, under its own
            terms. Search words can contain details from what you asked, so do not ask it to search
            for secrets. With a Folio account and a cloud AI, Folio&rsquo;s server makes the search and
            keeps your search key encrypted in the same way as your AI key. As a Folio local user, or
            with Folio AI on your computer, the search goes straight from your computer and the key is
            kept in your computer&rsquo;s password store.
          </p>
        </section>

        <section id="google-oauth">
          <h2>5. Google Calendar, OAuth &amp; Limited Use Policy</h2>
          <p>
            5.1 <strong>Separate Least-Privilege Scopes.</strong> Signing in with Google uses only{" "}
            <code>openid email profile</code>. Connecting Google Calendar is a completely separate,
            optional step that first requests read-only scope (
            <code>https://www.googleapis.com/auth/calendar.readonly</code>) and requests event-write
            scope (<code>https://www.googleapis.com/auth/calendar.events</code>) only if you
            explicitly opt in. Folio never requests Gmail, Google Drive, Contacts, or your Google
            password.
          </p>
          <p>
            5.2 <strong>Token Encryption &amp; Bounded Mirror.</strong> OAuth flows use PKCE (S256)
            and browser-bound state. Google refresh and access tokens are encrypted at rest with
            AES-256-GCM in <code>folio_google_accounts</code>. Selected calendars and events (up to
            a bounded 400-day initial history, tracked via incremental Google <code>syncToken</code>
            ) are mirrored in PostgreSQL solely to display your schedule alongside tasks, include
            upcoming week context when you invoke Folio AI with calendar permission, and create,
            change or delete events you approve. (This mirror is for people with a Folio account; see
            5.6 for Folio local users.)
          </p>
          <p>
            5.3 <strong>Google API Services User Data Policy (Limited Use).</strong> Folio&rsquo;s
            use and transfer to any other app of information received from Google APIs adheres to
            the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements:
          </p>
          <ul>
            <li>
              Google Calendar data is used strictly to provide or improve user-facing workspace and
              calendar features visible in Folio.
            </li>
            <li>Folio does not use Google Calendar data to develop, improve or train AI models.</li>
            <li>
              Google data is never transferred or sold to data brokers, advertisers, or third parties,
              except to the AI provider you configured when you have allowed Folio AI to read your
              calendar, or as required for security/legal compliance.
            </li>
            <li>
              Human access to Google data does not occur unless you affirmatively request support
              debugging, or it is strictly necessary for security investigation or legal compliance.
            </li>
          </ul>
          <p>
            5.4 <strong>Disconnection &amp; Google-Side Revocation Exceptions.</strong> Disconnecting
            in <strong>Settings → Integrations</strong> deletes Folio&rsquo;s stored Google account
            record, encrypted tokens, and mirrored events, and attempts best-effort token revocation
            with Google—without deleting real events in your Google Calendar. You may also revoke
            access anytime at{" "}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noopener noreferrer"
            >
              myaccount.google.com/permissions
            </a>
            .
          </p>
          <p>
            5.5 <strong>What Folio AI may do with your calendar.</strong> You choose in AI Settings:
            <em> Off</em> (the starting choice), <em>Read</em>, or <em>Read and write</em>. With Off,
            Folio AI is shown no events and can do nothing to your calendar. With Read it can see
            events but not change them. With Read and write it can propose adding, moving and deleting
            events; nothing happens until you approve the plan. Events Folio AI adds say
            &ldquo;Added by Folio AI&rdquo; and carry a hidden mark saying so, and you can undo the
            events a plan added.
          </p>
          <p>
            5.6 <strong>Google Calendar for a Folio local user.</strong> Without a Folio account, your
            computer signs in to Google itself, in your own browser, and talks to Google directly.
            The lasting Google key is kept in your computer&rsquo;s password store (or in a private file
            if there is none). Events are read from Google when needed and are not copied to
            Folio&rsquo;s servers or database. Disconnecting, or &ldquo;Delete my data&rdquo;, removes the
            key from your computer and asks Google to withdraw the permission.
          </p>
        </section>

        <section id="cookies-desktop">
          <h2>6. Cookies, Local Storage, Desktop SQLite &amp; Rate Limits</h2>
          <p>
            6.1 <strong>Strictly Necessary Cookies Only.</strong> Folio sets no advertising or
            analytics cookies. Web authentication uses an opaque session cookie (
            <code>folio_session</code>) marked <code>HttpOnly</code>, <code>SameSite=Lax</code>,
            path <code>/</code>, and <code>Secure</code> in HTTPS/production environments. Only its
            SHA-256 hash is persisted in PostgreSQL (<code>folio_sessions</code>). OAuth flows also
            set short-lived <code>HttpOnly</code> browser-binding state cookies.
          </p>
          <p>
            6.2 <strong>Browser Local Storage.</strong> Your browser stores non-sensitive UI
            settings locally—such as theme choice (<code>folio-theme</code>), view preferences, and
            optional desktop API endpoint override (<code>folio.desktop.apiBase</code>).
          </p>
          <p>
            6.3 <strong>Folio Desktop Local Storage &amp; Sync.</strong> Folio Desktop stores your
            workspace mirror, profile cache, sync outbox (<code>sync_queue</code>), and Bearer
            session token in a local SQLite database (<code>folio.db</code>) on your computer:
          </p>
          <ul>
            <li>
              <strong>Windows:</strong> <code>%APPDATA%\com.folio.workspace</code> (database and
              session) and <code>%LOCALAPPDATA%\com.folio.workspace</code> (WebView2 profile).
            </li>
            <li>
              <strong>Linux:</strong> <code>~/.config/com.folio.workspace</code> and{" "}
              <code>~/.local/share/com.folio.workspace</code>.
            </li>
            <li>
              <strong>macOS:</strong> <code>~/Library/Application Support/com.folio.workspace</code>.
            </li>
          </ul>
          <p>
            <strong>Exception:</strong> Because <code>folio.db</code> resides unencrypted on your
            local filesystem under your OS user profile, anyone with administrative or physical
            access to your unlocked OS user account (or unencrypted disk backups) could inspect local
            data. We recommend full-disk encryption (BitLocker, FileVault, or LUKS) and an OS lock
            screen. Uninstalling the app leaves local data intact unless you check the delete-data
            option (Windows), run <code>apt purge</code> (Linux), or manually remove the folder
            (macOS).
          </p>
        </section>

        <section id="demo-turnstile">
          <h2>7. Demo Workspace, Turnstile &amp; Email Features</h2>
          <ul>
            <li>
              <strong>Demo Workspace:</strong> Clicking &ldquo;Try the demo workspace&rdquo; creates
              a temporary account (<code>demo-*@example.invalid</code>) with sample records and no
              real email or password. It signs out and is permanently deleted automatically after{" "}
              <strong>24 hours</strong>. Do not store personal or sensitive information in a Demo
              Workspace.
            </li>
            <li>
              <strong>Cloudflare Turnstile (Optional):</strong> Where the deployment operator sets{" "}
              <code>TURNSTILE_SITE_KEY</code> and <code>TURNSTILE_SECRET_KEY</code>, Cloudflare
              Turnstile runs on <code>/signup</code> to distinguish people from automated bots.
              Turnstile evaluates browser signals and your IP address directly under Cloudflare&rsquo;s
              Privacy Policy.
            </li>
            <li>
              <strong>Email Features (Optional):</strong> On deployments where SMTP and{" "}
              <code>NEXT_PUBLIC_EMAIL_FEATURES_ENABLED</code> are active, Folio transmits
              transactional emails (welcome, email verification, password reset, security notices)
              through the configured SMTP provider (e.g., Resend) using your name and email address.
              When unconfigured or disabled, no outbound emails are sent.
            </li>
          </ul>
        </section>

        <section id="retention">
          <h2>8. Data Retention &amp; Expiry Schedule</h2>
          <p>
            Folio retains personal and security records according to the concrete lifetimes below,
            subject to the deletion and backup exceptions in Section 9:
          </p>
          <div className="legal-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Data Category</th>
                  <th>Storage Location</th>
                  <th>Retention / Expiry Rule</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Account, Profile &amp; Workspace Content</td>
                  <td>PostgreSQL (<code>folio_*</code> tables)</td>
                  <td>Retained until you delete individual items or delete your account.</td>
                </tr>
                <tr>
                  <td>Web Session Tokens</td>
                  <td><code>folio_sessions</code> (SHA-256) &amp; cookie</td>
                  <td>7 days (renewable while active); deleted immediately on sign-out or account deletion.</td>
                </tr>
                <tr>
                  <td>Desktop Bearer Tokens</td>
                  <td><code>folio_sessions</code> &amp; local SQLite</td>
                  <td>90 days (max 20 tokens/user; oldest evicted); wiped locally on sign-out or account switch.</td>
                </tr>
                <tr>
                  <td>Desktop OAuth Handoff Codes</td>
                  <td><code>desktop_auth_handoffs</code> (hashed)</td>
                  <td>5 minutes, single-use (deleted atomically upon exchange or decline).</td>
                </tr>
                <tr>
                  <td>OAuth PKCE Flows</td>
                  <td><code>auth_flows</code> (hashed/encrypted)</td>
                  <td>10 minutes, single-use (consumed atomically on callback).</td>
                </tr>
                <tr>
                  <td>Password Reset / Email Verification</td>
                  <td><code>password_resets</code> / <code>email_verifications</code></td>
                  <td>30 minutes (password reset); 24 hours (email verification); single-use.</td>
                </tr>
                <tr>
                  <td>Demo Workspace Accounts</td>
                  <td>PostgreSQL (<code>provider = &quot;demo&quot;</code>)</td>
                  <td>Maximum 24 hours, then automatically erased by scheduled cleanup.</td>
                </tr>
                <tr>
                  <td>Hashed Rate-Limit Counters</td>
                  <td><code>auth_rate_limits</code></td>
                  <td>15-minute or 1-hour windows; expired rows pruned automatically after ~1 day.</td>
                </tr>
                <tr>
                  <td>Desktop Local Database</td>
                  <td><code>folio.db</code> on your device</td>
                  <td>Until sign-out, account switch, or explicit local data purge/deletion.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section id="deletion-export">
          <h2>9. Data Export, Account Deletion &amp; Exceptions</h2>
          <p>
            9.1 <strong>Self-Service Export.</strong> You can download a JSON snapshot of your
            workspace data (<code>folio-workspace-YYYY-MM-DD.json</code>) at any time from{" "}
            <strong>Settings → Export workspace</strong>. On Folio Desktop, your workspace mirror is
            also stored locally in <code>folio.db</code>.
          </p>
          <p>
            9.2 <strong>Self-Service Permanent Account Deletion.</strong> You can permanently erase
            your account at any time in <strong>Settings → Danger Zone → Delete account</strong>.
            After re-entering your password (if set) and typing your email or &ldquo;delete my
            account&rdquo;, <code>DELETE /api/account</code> revokes your Google Calendar refresh
            token on a best-effort basis, deletes every user-owned record across all workspace,
            calendar, notification, filter, search, AI conversation, AI key, OAuth identity, and
            session tables inside a single atomic PostgreSQL transaction, and clears your active
            session cookie.
          </p>
          <p>
            9.3 <strong>Deletion &amp; Retention Exceptions:</strong>
          </p>
          <ul>
            <li>
              <strong>Infrastructure Provider Backups &amp; Logs:</strong> Automated point-in-time
              database backups, write-ahead logs, and edge/HTTP logs held by underlying hosting or
              PostgreSQL providers (e.g., Vercel, Neon) are not modified immediately by{" "}
              <code>DELETE /api/account</code> and instead age out automatically on each
              infrastructure provider&rsquo;s fixed retention cycle.
            </li>
            <li>
              <strong>Shared Security Rate-Limit Hashes:</strong> Ephemeral, one-way hashed
              rate-limit counters (<code>auth_rate_limits</code>) are shared across requests and are
              not user-linked; they expire automatically on their short TTL.
            </li>
            <li>
              <strong>External Providers &amp; Offline Devices:</strong> Deletion in Folio cannot
              erase prompts previously transmitted to your BYOK AI provider, events already synced
              to Google Calendar, or cached data inside an offline Folio Desktop installation until
              that device next connects (receiving 401/sign-out) or you clear its local folder.
            </li>
          </ul>
        </section>

        <section id="security">
          <h2>10. Security Controls &amp; Honest Limitations</h2>
          <p>
            Folio implements defense-in-depth protections including HTTPS/TLS in production,{" "}
            <code>scrypt</code> password hashing, SHA-256 hashed session tokens, AES-256-GCM
            encryption for stored Google tokens and BYOK AI keys, strict owner-scoped SQL
            predicates, same-origin CSRF checks, Content-Security-Policy,{" "}
            <code>X-Frame-Options: DENY</code>, HSTS, and dependency auditing.
          </p>
          <p>
            <strong>Honest Security Exception:</strong> No software, network transmission, or cloud
            database is 100% immune to vulnerabilities, zero-day exploits, misconfiguration, or
            compromise of upstream providers. As stated in <Link href="/terms">our Terms</Link>,
            Folio provides no absolute security guarantee. If you discover a security vulnerability,
            please report it privately before public disclosure via{" "}
            <a href="/.well-known/security.txt">/.well-known/security.txt</a> or{" "}
            <a
              href={`${GITHUB_REPO_URL}/security/advisories/new`}
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub Security Advisories
            </a>{" "}
            per <code>SECURITY.md</code>.
          </p>
        </section>

        <section id="rights">
          <h2>11. Your Privacy Rights &amp; Statutory Exceptions</h2>
          <p>
            Depending on your jurisdiction (including the EEA/UK under GDPR, India under the DPDP
            Act, or California under CCPA/CPRA), you may have rights to access, export, correct,
            restrict, or delete your personal data, and to withdraw consent without penalty. Most
            rights can be exercised directly inside Folio (editing profile/preferences, removing AI
            keys, disconnecting Google Calendar, exporting JSON in Settings, or deleting your
            account in Danger Zone).
          </p>
          <p>
            <strong>Statutory &amp; Practical Exceptions:</strong> Requests submitted outside the
            in-app tools are subject to: (a) strict identity verification (we will never disclose or
            erase data without verifiable proof of account ownership); (b) technical impossibility
            where data is irreversibly anonymized/hashed (such as truncated log hashes) or hosted on
            a third-party self-hosted server; (c) legal holds or mandatory retention obligations;
            and (d) protection of other individuals&rsquo; rights and system security.
          </p>
        </section>

        <section id="international-children">
          <h2>12. International Transfers, Children &amp; Policy Updates</h2>
          <p>
            12.1 <strong>International Data Transfers.</strong> Hosted infrastructure (such as
            Vercel, Neon PostgreSQL, GitHub, Google, Cloudflare, and your chosen BYOK AI provider)
            may process data in the United States, European Union, India, or other regions where
            those providers operate data centers. By using the hosted Service or connecting external
            providers, you acknowledge and consent to these cross-border transmissions subject to
            applicable safeguards.
          </p>
          <p>
            12.2 <strong>Children&rsquo;s Privacy Exception.</strong> Folio is not intended for
            children under 13 (or the higher minimum digital consent age in your country, including
            16 in applicable EEA member states or 18 in India without verifiable parental consent).
            We do not knowingly collect personal data from children below that threshold. If we
            learn an account belongs to an ineligible minor, we reserve the right to delete it
            promptly.
          </p>
          <p>
            12.3 <strong>Updates to This Policy.</strong> We may update this Privacy Policy to reflect
            changes in Folio&rsquo;s architecture, providers, or legal requirements by updating this
            page and its effective date. Continued use of Folio after an update takes effect
            constitutes acknowledgment of the updated policy. Also read our{" "}
            <Link href="/terms">Terms of Service</Link> and{" "}
            <Link href="/docs/security">Authentication &amp; Security Docs</Link>.
          </p>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
