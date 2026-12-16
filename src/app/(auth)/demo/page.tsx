import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Building2, CalendarCheck, Clock, MailCheck } from "lucide-react";
import { serverEnv } from "@/lib/env/server";
import { AuthCard } from "@/features/auth/auth-card";
import { StartDemoForm } from "@/features/demo/start-demo-form";

export const metadata: Metadata = { title: "Live demo" };

const included = (ttlHours: number) => [
  { icon: Building2, text: "50 fictional leads across 18 fictional companies" },
  { icon: Bot, text: "AI qualification with labeled sample outputs and score breakdowns" },
  { icon: MailCheck, text: "Email approvals and CRM sync — every external action is simulated" },
  { icon: CalendarCheck, text: "Meetings, pipeline and workflow history to explore" },
  { icon: Clock, text: `Your own private copy, deleted automatically after ${ttlHours} hours` },
];

export default function DemoPage() {
  const items = included(serverEnv().DEMO_TTL_HOURS);
  return (
    <AuthCard
      title="Explore the live demo"
      description="No account or email needed. You get a private workspace you can change freely and reset at any time."
      footer={
        <span>
          Prefer your own workspace?{" "}
          <Link href="/sign-up" className="font-medium text-primary-strong hover:underline">
            Create an account
          </Link>
        </span>
      }
    >
      <ul className="mb-5 grid gap-2.5 text-sm">
        {items.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-2.5">
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <StartDemoForm />
    </AuthCard>
  );
}
