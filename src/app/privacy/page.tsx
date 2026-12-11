import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader, PublicFooter } from "@/components/public-site";

export const metadata: Metadata = {
  title: "Privacy — Folio",
  description: "How Folio collects, uses, stores, and deletes your account, workspace, calendar, and AI data.",
};

const CONTACT_EMAIL = "pratikprasad1813@gmail.com";

export default function PrivacyPage() {
  return (
    <div className="public-site">
      <PublicHeader />
      <main className="lp-legal">
        <span className="lp-eyebrow">THE IMPORTANT BITS</span>
        <h1>
          Your work is personal.
          <br />
          <em>Here’s how we handle it.</em>
        </h1>
        <p className="legal-lead">
          This Privacy Policy explains what Folio collects, why, who can see it, how long we keep it, and the choices
          you have. It covers the website, hosted workspace, desktop app, and Folio AI — the “Service”. It describes
          what this version actually does; it makes no promises about certifications or services we don’t provide.
        </p>

        <section>
          <h2>1. What we collect</h2>
          <p><strong>Account data</strong> — when you register (email, password hash, name) or sign in with Google or GitHub, we store your provider identifier and verified provider email, plus your sign-in timestamps.</p>
          <p><strong>Profile and preferences</strong> — display name, theme, notification preferences, saved filters, and any optional profile answers (for example, preferred form of address, country, or gender). Optional answers are used only for personalization — never for eligibility, access decisions, pricing (we have none), or profiling for advertising.</p>
          <p><strong>Workspace content</strong> — everything you create in Folio: projects, tasks, subtasks, milestones, ideas, notes, labels, activity entries, search history, and conversation history with Folio AI. This is stored in the deployment’s PostgreSQL database, scoped to your account.</p>
          <p><strong>Connection data</strong> — if you connect Google Calendar, we store the calendar account’s email/name and OAuth tokens (encrypted at rest), plus a local mirror of the calendars and events you chose to display. If you connect AI providers, we store your API key encrypted, and only its last four characters are ever shown back to you.</p>
          <p><strong>Technical data</strong> — standard server logs (IP address, request time, pages requested, error information). We use IP addresses for rate limiting and abuse prevention only. We do not use advertising trackers, fingerprinting, or third-party analytics pixels.</p>
          <p><strong>Demo workspaces</strong> — if you open a demo, we create a throwaway account with example content and a random non-routable email. It is deleted automatically about 24 hours later, along with everything in it.</p>
        </section>

        <section>
          <h2>2. What we do NOT do</h2>
          <ul>
            <li>We do <strong>not</strong> sell, rent, or trade your personal data — to anyone, for any price.</li>
            <li>We do <strong>not</strong> run advertising, retargeting, or cross-site tracking on Folio.</li>
            <li>We do <strong>not</strong> read your workspace content to market to you or to train AI models. Your content is processed only to provide the features you use (and, for AI, sent to <em>your</em> chosen provider — see section 5).</li>
            <li>We do <strong>not</strong> share your content with other Folio users. Every backend request is scoped to the signed-in account.</li>
            <li>We do <strong>not</strong> sell, publish, or expose your password (it is stored only as a salted scrypt hash) or your AI provider keys (encrypted, never returned to the browser).</li>
            <li>We do <strong>not</strong> require location, contacts, microphone, camera, or advertising identifiers. The camera/microphone entries in our Permissions-Policy are closed by default; we never ask for them.</li>
          </ul>
        </section>

        <section>
          <h2>3. Why we process it (legal bases)</h2>
          <ul>
            <li><strong>To provide the Service you asked for</strong> (contract): sign-in, syncing your workspace across devices, rendering your calendar, saving your settings.</li>
            <li><strong>Legitimate interests</strong>: keeping the Service secure (rate limiting, fraud/abuse prevention, logging), fixing bugs, and understanding aggregate reliability — always balanced against your rights.</li>
            <li><strong>Consent</strong>: optional connections (Google Calendar, AI providers, optional profile answers) and, where cookies require it, your choice. You can withdraw consent by disconnecting the integration or clearing optional preferences.</li>
            <li><strong>Legal obligations</strong>: responding to lawful requests and retaining records where the law requires it.</li>
          </ul>
          <p>
            If you are in the UK/EEA, Folio is the data controller for this processing. You may lodge a complaint with
            your local supervisory authority; we would appreciate the chance to address your concern first.
          </p>
        </section>

        <section>
          <h2>4. Folio AI and your AI provider (BYOK)</h2>
          <ul>
            <li><strong>Your key, your provider.</strong> Folio AI works by sending requests to the AI provider <em>you</em> configure with <em>your own</em> API key (for example, Anthropic, OpenAI, Google, or an OpenAI-compatible endpoint we support). Your provider processes the request under its own privacy policy and data-use settings — review them.</li>
            <li><strong>What is sent:</strong> your prompt, the recent conversation, and a snapshot of relevant workspace data — your projects, milestones, open tasks, ideas, and, if you connected Google Calendar, roughly the next week of events. System instructions that shape Folio AI’s behavior are also sent. Nothing else from your account is transmitted to the model provider.</li>
            <li><strong>Where keys live:</strong> your API key is stored server-side, encrypted with AES-256-GCM tied to your account, is never returned to the browser or desktop app (only the last four characters are displayed), is never written to logs, and is deleted when you remove it or delete your account.</li>
            <li><strong>Your responsibility:</strong> avoid putting passwords, API keys, government IDs, health details, or other unnecessary sensitive information into prompts — once a prompt is sent to your provider, Folio cannot retrieve or delete it from them.</li>
            <li><strong>No model training by Folio:</strong> Folio does not train models on your content. Whether your provider retains or trains on prompts depends on <em>their</em> settings and terms — use your provider’s zero-retention options if you need them.</li>
            <li><strong>AI action plans</strong> are proposals written into your workspace only after the existing validation and confirmation flow runs; Folio AI does not execute arbitrary code.</li>
          </ul>
        </section>

        <section>
          <h2>5. Google Calendar and Google sign-in</h2>
          <ul>
            <li><strong>Scopes.</strong> Calendar connection requests only the scopes needed to read the calendars you select (and, if you enable write access, to create/modify events you ask for). Google sign-in uses basic identity scopes (email, profile). We do not request Gmail, Drive, or contact scopes.</li>
            <li><strong>Google API Services User Data Policy.</strong> Calendar data obtained through Google APIs is used only to provide the calendar features inside Folio, is not transferred to others, and is not used for advertising. We comply with the Google API Services User Data Policy, including its Limited Use requirements.</li>
            <li><strong>Encryption.</strong> Calendar OAuth tokens are stored encrypted (AES-256-GCM) server-side and are never sent to your browser.</li>
            <li><strong>Revocation.</strong> You can disconnect in Settings, which deletes our stored tokens and event mirror (it does not delete events in Google). You can also revoke Folio’s access at any time at <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">myaccount.google.com/permissions</a>.</li>
            <li><strong>Write access is optional.</strong> If you allow writes, Folio can change your real Google events — review changes carefully; we are not responsible for what happens in your Google Calendar after a sync you enabled.</li>
          </ul>
        </section>

        <section>
          <h2>6. Who we share it with (subprocessors)</h2>
          <p>We share only what is necessary, with these categories of service providers — each processing data under their own terms:</p>
          <ul>
            <li><strong>Hosting &amp; database</strong> — the infrastructure that runs Folio and stores PostgreSQL data (for the public site, a cloud host such as Vercel and a managed Postgres provider).</li>
            <li><strong>Email delivery</strong> — if email features are enabled by the deployment, your address and message content (verification, reset, notifications) are passed to the SMTP/email provider.</li>
            <li><strong>Sign-in providers</strong> — Google and GitHub authenticate you; we receive only the identifiers described in section 1.</li>
            <li><strong>AI providers</strong> — only if and when you connect one (section 4).</li>
            <li><strong>Cloudflare</strong> — optional Turnstile bot protection on sign-up; Cloudflare processes the challenge response under its own policy.</li>
          </ul>
          <p>
            We do not otherwise disclose personal data except: (a) with your consent; (b) to comply with a valid legal
            process or law; (c) to protect the rights, safety, and property of Folio, its users, or the public; or (d)
            as part of a reorganization or acquisition, in which case this policy continues to protect your data.
          </p>
        </section>

        <section>
          <h2>7. Retention and deletion</h2>
          <ul>
            <li><strong>Account data</strong> — kept while your account exists. Deleting your account from Settings removes your profile, workspace, conversations, connections, and AI keys from active systems promptly.</li>
            <li><strong>Backups</strong> — encrypted database backups rotate for a limited operational window (typically up to 30 days) before aging out; deleted data is not restored from backups except to restore the account itself if you change your mind during that window.</li>
            <li><strong>Server logs</strong> — retained briefly (typically no more than 30 days) for security and debugging, then deleted or aggregated.</li>
            <li><strong>Rate-limit records</strong> — hashed identifiers with short expiry windows (about 15 minutes of active counting).</li>
            <li><strong>Demo accounts</strong> — deleted automatically about 24 hours after creation.</li>
            <li><strong>Legal retention</strong> — where the law requires keeping something (for example, records of lawful requests), we retain only that, only as long as required.</li>
          </ul>
        </section>

        <section>
          <h2>8. Your rights</h2>
          <p>Depending on where you live, you may have the right to:</p>
          <ul>
            <li><strong>Access</strong> — ask what personal data we hold about you;</li>
            <li><strong>Rectification</strong> — correct inaccurate data (much of it you can edit yourself in Settings/preferences);</li>
            <li><strong>Erasure</strong> — delete your account and data (self-serve in Settings, or by email);</li>
            <li><strong>Portability</strong> — receive your data in a machine-readable format: we will provide a JSON export of your workspace on request by email until self-serve export ships;</li>
            <li><strong>Objection / restriction</strong> — object to processing based on legitimate interests, or ask us to restrict processing while a dispute is resolved;</li>
            <li><strong>Withdraw consent</strong> — for optional processing (disconnect integrations, clear optional profile answers);</li>
            <li><strong>Complaint</strong> — to your local data-protection authority.</li>
          </ul>
          <p>
            To exercise any right, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. We may need to
            verify you are the account owner before acting (for example, by confirming from the email on the
            account). We do not charge for reasonable requests and respond within the time your law requires.
          </p>
        </section>

        <section>
          <h2>9. Cookies and local storage</h2>
          <ul>
            <li><strong>Strictly necessary:</strong> the <code>folio_session</code> cookie keeps you signed in. It is HTTP-only (JavaScript cannot read it), SameSite, and Secure on HTTPS deployments. The Service cannot function without it; no consent banner is required for strictly necessary cookies in most jurisdictions.</li>
            <li><strong>Local storage:</strong> your browser stores your visual theme, view preferences, and recent-search entries on your device only. The desktop app stores its session and workspace mirror in a local database file inside the app’s own data directory — not in shared browser storage.</li>
            <li><strong>No advertising or analytics cookies</strong> are set by Folio.</li>
          </ul>
        </section>

        <section>
          <h2>10. Security</h2>
          <ul>
            <li>Measures include: scrypt password hashing; hashed, expiring session and reset tokens; AES-256-GCM encryption for OAuth tokens and AI keys; HTTP-only cookies; CSRF origin checks; rate limiting on authentication, demo creation, and AI endpoints; strict security headers (CSP, HSTS, X-Frame-Options); per-user query scoping; and CI that runs lint, types, builds, and security-relevant tests on every change.</li>
            <li><strong>No method of transmission or storage is 100% secure.</strong> We work to protect your data but cannot guarantee absolute security. If a breach affecting your personal data occurs, we will notify you and the authorities as required by applicable law.</li>
            <li>Report security issues responsibly to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> rather than publishing them; we will acknowledge and work on a fix.</li>
          </ul>
        </section>

        <section>
          <h2>11. Children</h2>
          <p>
            Folio is not directed at children under 13 (or the higher minimum age where required), and we do not
            knowingly collect their data. If you believe a child has created an account, contact us and we will delete
            it.
          </p>
        </section>

        <section>
          <h2>12. International transfers</h2>
          <p>
            Folio’s hosting and subprocessors may process data in countries other than your own. Where data is
            transferred internationally, we rely on the provider’s contractual safeguards (such as standard
            contractual clauses where required). By using Folio, you understand that your data may be processed in
            those locations under the protections described here and each provider’s terms.
          </p>
        </section>

        <section>
          <h2>13. Changes to this policy</h2>
          <p>
            We will update this page when our practices change; the “Last updated” date below will change. For
            material changes, we will give reasonable notice (in-app or by email). Continued use after the effective
            date means you accept the updated policy.
          </p>
        </section>

        <section>
          <h2>14. Contact</h2>
          <p>
            Privacy questions, data requests, or complaints: email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>, or reach the project on GitHub (
            <a href="https://github.com/PratikPrasad1813/Folio" target="_blank" rel="noreferrer">github.com/PratikPrasad1813/Folio</a>).
            For the rules governing use of the Service, see the <Link href="/terms">Terms of Service</Link>.
          </p>
          <p className="legal-lead" style={{ marginTop: 18 }}>
            Last updated: 10 December 2026 (Folio 3.0).
          </p>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
