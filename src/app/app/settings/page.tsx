import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  EmailSettingsForm,
  ProfileForm,
  WorkspaceNameForm,
} from "@/features/settings/settings-forms";
import { DeleteAccount } from "@/features/settings/delete-account";
import { listMyWorkspaces, requireMember } from "@/lib/auth/session";
import { ROLE_LABELS, isRole } from "@/lib/auth/permissions";
import { getEmailSettings } from "@/services/email/drafts";
import { IdealCustomerForm } from "@/features/settings/ideal-customer-form";
import { getIdealCustomer } from "@/services/workspace/icp";
import { getProfile } from "@/services/workspace/profile";
import { listMembers } from "@/services/workspace/workspaces";
import { LeadWebhookDetails } from "@/features/settings/lead-webhook";
import { getLeadWebhookInfo } from "@/services/ingestion/webhook-settings";
import { CreateLeadForm, LeadFormSettings } from "@/features/settings/lead-form-settings";
import { getLeadForm, leadFormsConfigured } from "@/services/lead-forms/settings";
import {
  createLeadFormAction,
  deleteAccountAction,
  renameWorkspaceAction,
  rotateLeadFormKeyAction,
  updateLeadFormAction,
  revealLeadWebhookKeyAction,
  updateEmailSettingsAction,
  updateIdealCustomerAction,
  updateProfileAction,
} from "./actions";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, workspace and team." />
      <Suspense fallback={<SettingsSkeleton />}>
        <SettingsContent />
      </Suspense>
    </>
  );
}

async function SettingsContent() {
  const ctx = await requireMember("viewer");
  const [profile, members, email, leadForm, icp, workspaces] = await Promise.all([
    getProfile(ctx),
    listMembers(ctx),
    getEmailSettings(ctx),
    getLeadForm(ctx),
    getIdealCustomer(ctx),
    listMyWorkspaces(),
  ]);
  const canManage = ctx.can("workspace.manage");
  const webhook = getLeadWebhookInfo(ctx);
  return (
    <div className="grid max-w-3xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Profile</h2>
          </CardTitle>
          <CardDescription>
            {ctx.user.isAnonymous
              ? "You're using an anonymous demo session. Create an account to keep a profile."
              : `Signed in as ${ctx.user.email ?? "unknown email"}.`}
          </CardDescription>
        </CardHeader>
        {ctx.user.isAnonymous ? null : (
          <CardContent>
            <ProfileForm action={updateProfileAction} displayName={profile.displayName ?? ""} />
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <h2>Workspace</h2>
            {ctx.isDemo ? <Badge variant="simulated">Demo</Badge> : null}
          </CardTitle>
          <CardDescription>
            Your role here is {ROLE_LABELS[ctx.role]}.
            {ctx.isDemo
              ? " Demo workspaces are private to you and deleted automatically when they expire."
              : null}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <WorkspaceNameForm
            action={renameWorkspaceAction}
            name={ctx.workspace.name}
            canEdit={ctx.can("workspace.manage")}
          />
        </CardContent>
      </Card>

      <Card data-testid="ideal-customer-card">
        <CardHeader>
          <CardTitle>
            <h2>Ideal customer</h2>
          </CardTitle>
          <CardDescription>
            Who you sell to. Qualification compares each lead&apos;s company with this for profile
            fit, the largest part of the score (30 of 100). Left empty, no company counts as a
            match.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <IdealCustomerForm action={updateIdealCustomerAction} icp={icp} canEdit={canManage} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Email drafting</h2>
          </CardTitle>
          <CardDescription>
            What AI drafts may say about your product, and the tone they start in.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EmailSettingsForm
            action={updateEmailSettingsAction}
            offering={email.offering}
            defaultTone={email.defaultTone}
            canEdit={ctx.can("workspace.manage")}
          />
        </CardContent>
      </Card>

      <Card data-testid="lead-form-card">
        <CardHeader>
          <CardTitle>
            <h2>Website form</h2>
          </CardTitle>
          <CardDescription>
            A contact form for your site, with nothing to code: paste the embed code or share the
            link. Each message becomes a lead, checked for duplicates and qualified automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!leadFormsConfigured() ? (
            <p className="text-sm text-muted-foreground">
              Not configured on this deployment. Set{" "}
              <code className="font-mono text-xs">LEAD_WEBHOOK_SECRET</code> on the server to turn
              website forms on.
            </p>
          ) : leadForm ? (
            <LeadFormSettings
              key={leadForm.publicKey}
              form={leadForm}
              canManage={canManage}
              update={updateLeadFormAction}
              rotate={rotateLeadFormKeyAction}
            />
          ) : (
            <CreateLeadForm canManage={canManage} create={createLeadFormAction} />
          )}
        </CardContent>
      </Card>

      <Card data-testid="lead-webhook-card">
        <CardHeader>
          <CardTitle>
            <h2>Lead webhook</h2>
          </CardTitle>
          <CardDescription>
            Send leads from a form, n8n or another tool. Each request is signed: header{" "}
            <code className="font-mono text-xs">X-LP-Timestamp</code> (unix seconds),{" "}
            <code className="font-mono text-xs">X-LP-Signature</code> ={" "}
            <code className="font-mono text-xs">sha256=</code>HMAC-SHA256 of timestamp, a dot and
            the raw body, and a unique{" "}
            <code className="font-mono text-xs">X-LP-Idempotency-Key</code>, so a repeated delivery
            never creates a second lead. New leads are qualified automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {webhook.configured ? (
            <LeadWebhookDetails
              url={webhook.url}
              canReveal={webhook.canReveal}
              reveal={revealLeadWebhookKeyAction}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Not configured on this deployment. Set{" "}
              <code className="font-mono text-xs">LEAD_WEBHOOK_SECRET</code> on the server to turn
              lead webhooks on.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Members</h2>
          </CardTitle>
          <CardDescription>
            People with access to this workspace. Invitations are not available yet.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border">
            {members.map((m) => (
              <li key={m.userId} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0 truncate text-sm font-medium">
                  {m.displayName ?? (ctx.user.isAnonymous && m.isYou ? "Demo visitor" : "Member")}
                  {m.isYou ? (
                    <span className="font-normal text-muted-foreground"> (you)</span>
                  ) : null}
                </span>
                <Badge variant="outline">{isRole(m.role) ? ROLE_LABELS[m.role] : m.role}</Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {ctx.user.isAnonymous ? null : (
        <Card data-testid="delete-account-card">
          <CardHeader>
            <CardTitle>
              <h2>Delete account</h2>
            </CardTitle>
            <CardDescription>
              Permanently deletes your account and the workspaces only you own, with their leads,
              emails, meetings and activity. This can&apos;t be undone.{" "}
              <Link href="/privacy" className="underline underline-offset-3 hover:text-foreground">
                How your data is handled
              </Link>
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DeleteAccount
              action={deleteAccountAction}
              workspaces={workspaces.filter((w) => w.role === "owner").map((w) => w.name)}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div className="grid max-w-3xl gap-6" role="status" aria-busy aria-label="Loading settings">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-44 w-full" />
      ))}
    </div>
  );
}
