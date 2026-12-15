import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { serverEnv } from "@/lib/env/server";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/** Development-only pages. Hidden in production unless ENABLE_DEV_PAGES=true. */
export default function DevLayout({ children }: LayoutProps<"/dev">) {
  const env = serverEnv();
  if (env.NODE_ENV === "production" && !env.ENABLE_DEV_PAGES) notFound();
  return children;
}
