"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

/** Shows a one-time toast for a redirect result, then drops the query flag from the URL. */
export function FlashToast({ kind, message }: { kind: "success" | "error"; message: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    if (kind === "success") toast.success(message);
    else toast.error(message);
    router.replace(pathname, { scroll: false });
  }, [kind, message, pathname, router]);
  return null;
}
