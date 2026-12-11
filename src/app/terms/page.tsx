import type { Metadata } from "next";
import Link from "next/link";
import { PublicHeader, PublicFooter } from "@/components/public-site";

export const metadata: Metadata = {
  title: "Terms — Folio",
  description: "Terms of service for using the Folio personal workspace, Folio AI, and connected integrations.",
};

const CONTACT_EMAIL = "pratikprasad1813@gmail.com";

export default function TermsPage() {
  return (
    <div className="public-site">
      <PublicHeader />
      <main className="lp-legal">
        <span className="lp-eyebrow">A FEW SHARED EXPECTATIONS</span>
        <h1>
          A thoughtful workspace.
          <br />
          <em>Thoughtfully used.</em>
        </h1>
        <p className="legal-lead">
          These Terms of Service (“Terms”) govern your use of Folio — the website, the hosted workspace, the desktop
          application, and Folio AI (together, the “Service”). By creating an account, opening a demo workspace,
          downloading the desktop app, or otherwise using the Service, you agree to these Terms. If you do not agree,
          do not use the Service.
        </p>

        <section>
          <h2>1. Who may use Folio</h2>
          <ul>
            <li>You must be at least 16 years old (or the minimum age required in your country) to use Folio.</li>
            <li>If you are under the age of majority where you live, you may use Folio only with the consent of a parent or guardian who agrees to these Terms on your behalf.</li>
            <li>You must be able to form a legally binding contract under the law of your jurisdiction. If you use Folio on behalf of an organization, you confirm that you have authority to bind that organization, and “you” then includes that organization.</li>
            <li>You may not use Folio if you are barred from doing so under applicable export-control, sanctions, or similar laws, or if you have previously been suspended or removed from the Service.</li>
          </ul>
        </section>

        <section>
          <h2>2. Your account</h2>
          <ul>
            <li><strong>You are responsible for your credentials.</strong> Keep your password and any sign-in provider (Google/GitHub) accounts secure. Folio never sees your password in readable form (it is stored only as a salted scrypt hash), but you are responsible for what happens through your account.</li>
            <li><strong>One person, one account.</strong> Share your account only if you accept responsibility for everything done through it. Team/organization features are not offered in this version.</li>
            <li><strong>Accurate information.</strong> Provide a real email address you control. You are responsible for keeping it current so you can receive security and service messages.</li>
            <li><strong>Demo workspaces are temporary.</strong> The “Explore the demo workspace” option creates a real but disposable account with example data. Demo accounts are purged automatically about 24 hours after creation, with all their data, and may be limited or removed if abused. Do not store anything you need in a demo.</li>
            <li><strong>Account suspension.</strong> We may suspend or terminate accounts that violate these Terms, create risk for other users, evade rate limits, or are used for prohibited activity (section 4).</li>
            <li><strong>Account deletion.</strong> You may delete your account at any time from Settings. Deletion is immediate and irreversible: your profile, workspace, conversations, connections, and stored AI keys are removed. Keep an export of anything you want to keep before deleting.</li>
          </ul>
        </section>

        <section>
          <h2>3. Your content and license</h2>
          <ul>
            <li><strong>You own your content.</strong> Projects, tasks, ideas, notes, files, calendar selections, prompts, and everything else you put into Folio remain yours (and your licensors’). Folio claims no ownership over your work.</li>
            <li><strong>Limited license to operate the Service.</strong> You grant Folio a non-exclusive, worldwide, royalty-free license to host, store, reproduce, transmit, display, and otherwise process your content solely as needed to operate, secure, fix, and improve the Service — for example, to render your workspace, sync changes between your devices, run Folio AI actions you request, and comply with law. This license ends when your content is deleted from our systems (subject to the backup wind-down in section 9 and legal retention duties).</li>
            <li><strong>Your responsibility.</strong> You are solely responsible for your content, for backing it up, and for the consequences of sharing or publishing it. You confirm you have all rights needed to upload the content you provide.</li>
            <li><strong>Feedback.</strong> If you send suggestions or feedback, we may use it without restriction or obligation to you.</li>
          </ul>
        </section>

        <section>
          <h2>4. Acceptable use — what you must not do</h2>
          <p>You agree not to use Folio to:</p>
          <ul>
            <li>break any applicable law, regulation, or another person’s rights;</li>
            <li>upload or distribute malware, ransomware, or any malicious code;</li>
            <li>phish, scam, steal credentials, or facilitate identity fraud;</li>
            <li>access or attempt to access another person’s workspace, or probe, scan, or breach any system without authorization;</li>
            <li>circumvent, disable, or interfere with security features, rate limits, access controls, or usage limits;</li>
            <li>use bots, scrapers, or automation to consume the Service in a way that degrades it for others, except through documented APIs and integrations;</li>
            <li>spam, harass, stalk, or send unsolicited bulk messages through any Folio feature;</li>
            <li>host, stream, or distribute content that is illegal, infringing, or that exploits minors;</li>
            <li>resell, sublicense, or provide the Service to third parties as a service, or white-label Folio without written permission;</li>
            <li>misrepresent your identity or affiliation, or use Folio to deceive others;</li>
            <li>introduce content that is designed to manipulate or attack other users of the Service (for example, prompt-injection payloads aimed at Folio AI actions).</li>
          </ul>
          <p>
            We may investigate suspected violations and remove content or suspend accounts where we reasonably believe
            these rules were broken. Automated enforcement may be imperfect; if we take action against your account in
            error, contact us and we will review it.
          </p>
        </section>

        <section>
          <h2>5. Folio AI — important exceptions</h2>
          <ul>
            <li><strong>Bring your own key.</strong> Folio AI runs on the AI provider and API key <em>you</em> connect. Your provider’s terms, privacy policy, rate limits, model availability, and any billing for your key apply to every AI request. Folio does not sell AI subscriptions in this version and does not count or cap your AI usage.</li>
            <li><strong>AI output is not advice.</strong> Models can be wrong, incomplete, outdated, biased, or offensive. Plans, dates, priorities, summaries, and any other output are suggestions — not professional advice (legal, medical, financial, engineering, or otherwise). Review everything before acting on it.</li>
            <li><strong>You approve the actions.</strong> Folio AI proposes workspace changes; the existing validation and confirmation flow applies before anything is written. You are responsible for reviewing each action plan, especially anything that deletes, moves, or re-dates real work — and for any real-world consequences of following it.</li>
            <li><strong>Prompts leave Folio.</strong> To answer you, Folio sends your prompt, recent conversation, and a snapshot of relevant workspace data (projects, tasks, ideas, and — if you connected Google Calendar — upcoming events) to your AI provider, which processes it under its own terms. Do not put passwords, API keys, government identifiers, or unnecessary sensitive data into prompts.</li>
            <li><strong>Provider outages are not Folio outages.</strong> If your provider is slow, down, changes models, changes prices, or changes its data-use policies, Folio features that depend on it may fail or change with it. We do not control and do not warrant any third-party model.</li>
            <li><strong>No promise of accuracy or uptime for AI.</strong> To the maximum extent permitted by law, Folio AI is provided “as is,” without warranties of accuracy, reliability, or fitness for a particular purpose.</li>
          </ul>
        </section>

        <section>
          <h2>6. Third-party services</h2>
          <ul>
            <li>Folio works with third parties such as Google (sign-in, Google Calendar), GitHub (sign-in), email delivery providers, and hosting/database providers. Each is governed by its own terms and privacy policy; Folio is not responsible for their acts, omissions, outages, or changes.</li>
            <li><strong>Google Calendar changes are real.</strong> If you grant write access, Folio can create, modify, or delete events in <em>your</em> Google Calendar. You are responsible for reviewing changes and for the accuracy of anything Folio writes there. Disconnecting in Settings stops future access but does not undo past changes in Google.</li>
            <li><strong>OAuth connections.</strong> “Continue with Google/GitHub” delegates authentication to those providers. Their account-recovery and security practices apply to that step.</li>
            <li><strong>Open-source code.</strong> The Folio source code is distributed under the Apache License 2.0 (see <code>LICENSE.txt</code>). That license governs the <em>code</em>; these Terms govern the <em>Service</em>. Where the two conflict for the hosted Service, these Terms control.</li>
          </ul>
        </section>

        <section>
          <h2>7. The Service is free — no payments, no refunds</h2>
          <ul>
            <li>Folio is offered free of charge in this version. There are no paid plans, no in-app purchases, and no auto-renewing subscriptions. Folio does not collect payment card details and never will for the free tier.</li>
            <li>Because nothing is charged, there are no refunds — nothing has been taken. If a future version introduces paid features, they will be described and priced before you are charged, and separate payment terms will apply to them only.</li>
            <li>Your AI provider may charge you directly for your own API key. Those charges are between you and your provider; Folio cannot refund, dispute, or control them.</li>
          </ul>
        </section>

        <section>
          <h2>8. Availability — “as is” and “as available”</h2>
          <ul>
            <li><strong>The Service is provided “as is” and “as available.”</strong> To the maximum extent permitted by law, Folio disclaims all warranties, express or implied, including merchantability, fitness for a particular purpose, title, and non-infringement.</li>
            <li><strong>No uninterrupted access.</strong> We do not warrant that Folio will be uninterrupted, timely, secure, error-free, or free of harmful components, or that defects will be corrected. Maintenance, updates, hosting failures, network problems, force majeure, and third-party outages may make the Service unavailable at times.</li>
            <li><strong>Features change.</strong> Folio evolves. We may add, change, or remove features, interfaces, limits, or integrations at any time — including things you rely on. We may also discontinue the Service entirely with reasonable notice where practicable.</li>
            <li><strong>Preview features.</strong> Anything labeled preview, beta, experimental, or similar (including Folio AI in this version) carries enhanced risk of changes, bugs, and removal, and is excluded from any warranty or service-level commitment.</li>
            <li><strong>Geographic and device limits.</strong> Availability may vary by region, browser, operating system, or desktop platform. We do not warrant compatibility with every device or configuration.</li>
          </ul>
        </section>

        <section>
          <h2>9. Your data, exports, and backups</h2>
          <ul>
            <li><strong>You must back up your own work.</strong> Folio is a convenience, not an archive. Keep independent copies of anything important. We are not liable for lost, corrupted, or inaccessible data.</li>
            <li><strong>Exports.</strong> A self-serve export is on our roadmap; until it ships, we will provide a machine-readable export of your workspace on request by email (see Contact). Requests may require proof of account ownership.</li>
            <li><strong>Deletion timing.</strong> Deleting your account or content removes it from active systems promptly. Copies may persist in encrypted, rotating database backups for a limited operational window (typically up to 30 days) before they age out, and in legal records where retention is required. Data is never selectively restored from backups after an account deletion except to restore the account itself at your request.</li>
            <li><strong>Demo data.</strong> Demo workspaces are deleted automatically about 24 hours after creation; no backup, export, or recovery is promised for them.</li>
          </ul>
        </section>

        <section>
          <h2>10. Security</h2>
          <ul>
            <li>Folio uses industry-standard measures — hashed passwords, encrypted tokens and AI keys at rest (AES-256-GCM), HTTP-only cookies, CSRF protections, rate limiting, security headers, and access scoping to the signed-in user.</li>
            <li><strong>No system is perfectly secure.</strong> We do not warrant that the Service is immune to intrusion, data breach, or unauthorized access. You use the Service with that understanding.</li>
            <li>If you believe you have found a security issue, please report it responsibly (see Contact) rather than exploiting it publicly.</li>
          </ul>
        </section>

        <section>
          <h2>11. Limitation of liability</h2>
          <p>
            To the maximum extent permitted by applicable law, and regardless of any failure of essential purpose:
          </p>
          <ul>
            <li>neither Folio nor its authors, contributors, hosting providers, or affiliates will be liable for any indirect, incidental, special, consequential, exemplary, or punitive damages, or for any loss of profits, revenue, goodwill, data, or business opportunity, even if advised of the possibility of such damages;</li>
            <li>your sole and exclusive remedy for any dissatisfaction with the Service is to stop using it and, where applicable, delete your account;</li>
            <li>Folio’s total aggregate liability for all claims arising out of or relating to the Service or these Terms will not exceed the greater of (a) the amount you paid Folio in the twelve months before the claim — which is <strong>zero dollars ($0.00)</strong>, because the Service is free — or (b) fifty U.S. dollars ($50.00);</li>
            <li>the limitations apply to the fullest extent permitted by law, and to any liability that cannot be excluded or limited (such as liability for fraud or willful misconduct where the law so requires).</li>
          </ul>
          <p>
            Some jurisdictions do not allow certain warranty exclusions or liability limits; in those places, Folio’s
            liability is limited to the minimum extent permitted, and the above exclusions apply to the extent allowed.
          </p>
        </section>

        <section>
          <h2>12. Indemnity</h2>
          <p>
            You agree to defend, indemnify, and hold harmless Folio and its contributors, authors, hosting providers,
            and affiliates from and against any claims, damages, losses, liabilities, costs, and expenses (including
            reasonable legal fees) arising out of or related to: (a) your content; (b) your use of the Service;
            (c) your violation of these Terms or another person’s rights; or (d) your violation of any law. This
            obligation survives deletion of your account and use of the Service.
          </p>
        </section>

        <section>
          <h2>13. Suspension and termination</h2>
          <ul>
            <li>You may stop using Folio at any time and delete your account from Settings.</li>
            <li>We may suspend, restrict, or terminate your access at any time, with or without notice, if we reasonably believe you have violated these Terms, created a security or legal risk, abused automated systems (including rate limits or demo creation), or if required by law.</li>
            <li>We may also discontinue the Service entirely. Where reasonable, we will give notice and a chance to export your data (section 9).</li>
            <li>Sections that by their nature should survive termination — including your content license (for copies already in lawful processing), indemnity, liability limits, disclaimers, and dispute terms — survive.</li>
          </ul>
        </section>

        <section>
          <h2>14. Changes to these Terms</h2>
          <ul>
            <li>We may update these Terms as Folio changes. The “Last updated” date at the bottom will change when we do.</li>
            <li>For material changes, we will give reasonable notice (for example, an in-app notice or email). Continued use after the effective date constitutes acceptance.</li>
            <li>If you do not accept a change, stop using the Service and delete your account before the change takes effect.</li>
          </ul>
        </section>

        <section>
          <h2>15. Dispute resolution</h2>
          <ul>
            <li><strong>Informal first.</strong> Before filing a claim, contact us (Contact section) and try to resolve it informally for at least 30 days. Most issues are misunderstandings that a conversation fixes.</li>
            <li><strong>Governing law.</strong> These Terms are governed by the laws of India, without regard to conflict-of-laws rules, except where your mandatory consumer protections require otherwise.</li>
            <li><strong>Courts.</strong> Subject to the informal process, the courts of Rajasthan, India have exclusive jurisdiction, and you consent to their personal jurisdiction — except that either party may seek qualifying relief in small-claims court where permitted.</li>
            <li><strong>Class-action waiver.</strong> To the extent permitted by law, you and Folio agree that disputes will be resolved individually and not as a plaintiff or member of any class or representative action. If this waiver is unenforceable in your jurisdiction, it does not apply there.</li>
            <li><strong>Limitation period.</strong> Any claim must be filed within one year after it arose, to the extent the law allows.</li>
            <li><strong>Exceptions.</strong> Nothing in these Terms limits either party’s right to seek injunctive relief for intellectual-property or unauthorized-access claims, or any rights that cannot be waived under applicable law.</li>
          </ul>
        </section>

        <section>
          <h2>16. General</h2>
          <ul>
            <li><strong>Severability.</strong> If any part of these Terms is held unenforceable, it will be modified to the minimum extent necessary, and the rest stays in effect.</li>
            <li><strong>No waiver.</strong> Failure to enforce a provision is not a waiver of it.</li>
            <li><strong>Entire agreement.</strong> These Terms, together with the <Link href="/privacy">Privacy Policy</Link>, are the entire agreement about the Service and supersede prior agreements about it.</li>
            <li><strong>Assignment.</strong> You may not transfer these Terms without our consent; we may transfer them in connection with a reorganization, merger, or sale of the Service.</li>
            <li><strong>Headings.</strong> Headings are for convenience only and do not affect interpretation.</li>
            <li><strong>Force majeure.</strong> Neither party is liable for failures caused by events beyond reasonable control (natural disasters, war, terrorism, riots, embargoes, acts of government, internet or power failures, epidemics, or similar).</li>
          </ul>
        </section>

        <section>
          <h2>17. Contact</h2>
          <p>
            Questions, legal notices, security reports, data requests, or complaints: email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> or open a private report on the Folio GitHub
            repository (<a href="https://github.com/PratikPrasad1813/Folio" target="_blank" rel="noreferrer">github.com/PratikPrasad1813/Folio</a>).
            We respond to well-formed requests in a reasonable time, but we are a small project and cannot promise
            instant replies.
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
