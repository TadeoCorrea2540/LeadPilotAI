/** Shapes of the dashboard's activity panels (read by services, shown by features). */

export type RecentLead = {
  id: string;
  name: string;
  company: string | null;
  source: string;
  qualification: string;
  score: number | null;
  receivedAt: string;
};

export type Recommendation = {
  leadId: string;
  name: string;
  company: string | null;
  score: number | null;
  qualification: string;
  stage: string;
  action: string;
  isSimulated: boolean;
  createdAt: string;
};

export type UpcomingMeeting = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  provider: string;
  lead: { id: string; name: string } | null;
};

export type RecentRun = {
  id: string;
  workflowKey: string;
  status: string;
  startedAt: string;
  durationMs: number | null;
  isSimulated: boolean;
  lead: string | null;
};

export type PendingAction = {
  kind: "approve_draft" | "confirm_delivery" | "review_lead" | "review_run";
  id: string;
  title: string;
  detail: string;
  href: string;
  at: string;
};

export type IntegrationHealth = {
  provider: string;
  mode: string;
  status: string;
  lastSyncAt: string | null;
  lastError: string | null;
};

export type DashboardActivity = {
  recentLeads: RecentLead[];
  recommendations: Recommendation[];
  meetings: UpcomingMeeting[];
  runs: RecentRun[];
  pending: { items: PendingAction[]; total: number };
  integrations: IntegrationHealth[];
};
