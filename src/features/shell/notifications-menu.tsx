"use client";

import { useId, useTransition } from "react";
import Link from "next/link";
import { BellIcon, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { markNotificationsReadAction } from "@/app/app/actions";
import { cn } from "@/lib/utils";

export type NotificationView = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  timeAgo: string;
  read: boolean;
};

export function NotificationsMenu({
  unread,
  items,
}: {
  unread: number;
  items: NotificationView[];
}) {
  const titleId = useId();
  const [pending, startTransition] = useTransition();
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  function markAllRead() {
    startTransition(async () => {
      const result = await markNotificationsReadAction();
      if (!result.ok) toast.error(result.message);
    });
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} className="relative">
          <BellIcon aria-hidden />
          {unread > 0 ? (
            <span
              aria-hidden
              className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums"
            >
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        className="w-80 max-w-[calc(100vw-1.5rem)] p-0"
        aria-labelledby={titleId}
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <h2 id={titleId} className="text-sm font-semibold">
            Notifications
          </h2>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={unread === 0 || pending}
            onClick={markAllRead}
          >
            <CheckCheck aria-hidden />
            Mark all read
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            You&apos;re all caught up.
          </p>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto">
            {items.map((n) => {
              const content = (
                <div className="flex gap-2.5 px-3 py-2.5">
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      n.read ? "bg-transparent" : "bg-primary",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {n.title}
                      {n.read ? null : <span className="sr-only"> (unread)</span>}
                    </p>
                    {n.body ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</p>
                    ) : null}
                    <p className="mt-1 text-xs text-muted-foreground tabular-nums">{n.timeAgo}</p>
                  </div>
                </div>
              );
              return (
                <li key={n.id}>
                  {n.link ? (
                    <Link href={n.link} className="block transition-colors hover:bg-muted">
                      {content}
                    </Link>
                  ) : (
                    content
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
