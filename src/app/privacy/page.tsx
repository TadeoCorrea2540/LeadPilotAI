import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { SOURCE_URL } from "@/features/marketing/site-footer";
import { serverEnv } from "@/lib/env/server";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What LeadPilot AI stores, who processes it, and how to delete it.",
};

/** Change this date whenever the text changes. Keep the text true to what the code does. */
const UPDATED = "December 22, 2026";

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

const List = ({ children }: { children: React.ReactNode }) => (
  <ul className="grid list-disc gap-2 pl-5">{children}</ul>
);

const link = "font-medium text-primary-strong underline underline-offset-3";

export default function PrivacyPage() {
  const { PRIVACY_CONTACT_EMAIL: contact, DEMO_TTL_HOURS: demoHours } = serverEnv();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="LeadPilot AI home" className="rounded-md">
          <Logo size="sm" />
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto grid w-full max-w-2xl gap-10 px-4 pt-10 pb-20 text-sm leading-relaxed sm:pt-16">
        <div className="grid gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Privacy</h1>
          <p className="text-muted-foreground">
            LeadPilot AI is a self-initiated portfolio project run by one person, not a company.
            This page says what it stores and what you can do about it. Last updated {UPDATED}.
          </p>
          <p>
            Please don&apos;t enter sensitive information, such as health, government ID or payment
            details. The app doesn&apos;t need it.
          </p>
        </div>

        <Part title="What is stored">
          <List>
            <li>
              <strong>Your account:</strong> name, email address and an encrypted (hashed) password.
              Nobody can read the password.
            </li>
            <li>
              <strong>Your workspace:</strong> the leads and companies you add, notes, scores, email
              drafts, meetings, conversations with the agent, settings and a history of actions.
            </li>
            <li>
              <strong>Website form messages:</strong> if you put a LeadPilot form on your site, what
              visitors send becomes a lead in your workspace. You decide what to ask them, and you
              are responsible for telling them how you use it.
            </li>
            <li>
              <strong>Demo sessions:</strong> a private copy of fictional data and whatever you type
              into it. No name or email is needed. It expires after {demoHours}{" "}
              {demoHours === 1 ? "hour" : "hours"} and is then deleted.
            </li>
            <li>
              <strong>Technical records:</strong> logs of what the app did and any errors, and a
              scrambled form of your IP address, used to limit repeated attempts. The hosting
              providers keep their own logs, which can include your IP address.
            </li>
          </List>
        </Part>

        <Part title="What it is used for">
          <p>
            Only to run the app for you. Your data is not sold, used for advertising or shared with
            other users. There are no analytics or tracking scripts.
          </p>
        </Part>

        <Part title="Who processes it">
          <List>
            <li>
              <strong>Supabase</strong> stores the database and handles sign-in. The data is in the
              United States.
            </li>
            <li>
              <strong>The hosting provider</strong> runs the app and receives each request.
            </li>
            <li>
              <strong>Anthropic (Claude), HubSpot and Google</strong> receive data only when those
              connections are turned on for this site. Then Claude receives the lead details a task
              needs, HubSpot receives qualified leads, and Google receives approved emails and
              confirmed meetings. Integrations, inside the app, shows which ones are on. While a
              connection is simulated, nothing is sent to it. Demo workspaces never use HubSpot or
              Google.
            </li>
          </List>
        </Part>

        <Part title="Cookies">
          <p>
            Only the ones needed to keep you signed in and remember your open workspace. Your light
            or dark theme is saved in your browser.
          </p>
        </Part>

        <Part title="How long it is kept, and how to delete it">
          <List>
            <li>
              Your account and workspace are kept until you delete them. To do that, open{" "}
              <Link href="/app/settings" className={link}>
                Settings
              </Link>{" "}
              and choose <strong>Delete account</strong>. Your account and the workspaces only you
              own are removed from the database right away.
            </li>
            <li>
              Provider logs and backups, if there are any, can last a little longer and expire on
              the provider&apos;s schedule. Anything already sent to a connected service has to be
              deleted there.
            </li>
            <li>To delete a demo sooner, choose Exit demo.</li>
          </List>
        </Part>

        <Part title="How it is protected">
          <p>
            Connections are encrypted, and database rules keep each workspace separate, so other
            users can&apos;t read yours. The person who runs the project can access the database to
            maintain it. No system is perfectly secure, and this project has no security
            certification.
          </p>
        </Part>

        <Part title="Questions and requests">
          <p>
            To see, correct or delete your data, or to ask a question,{" "}
            {contact ? (
              <>
                write to{" "}
                <a href={`mailto:${contact}`} className={link}>
                  {contact}
                </a>
                .
              </>
            ) : (
              <>
                contact the owner through the{" "}
                <a href={SOURCE_URL} target="_blank" rel="noreferrer" className={link}>
                  project page on GitHub
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                . Messages there are public, so don&apos;t include personal data.
              </>
            )}
          </p>
        </Part>
      </main>
    </div>
  );
}
