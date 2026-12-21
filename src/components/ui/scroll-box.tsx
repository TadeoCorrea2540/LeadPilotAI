"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Scrolls sideways when its content doesn't fit. Only then is it a Tab stop, so
 * that keyboard users can reach the hidden part without extra stops elsewhere.
 */
export function ScrollBox({
  label = "Table, scrolls sideways",
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { label?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = React.useState(false);
  React.useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () =>
      setScrolls(
        box.scrollWidth > box.clientWidth && getComputedStyle(box).overflowX !== "visible",
      );
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={cn(
        "relative w-full overflow-x-auto focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
        className,
      )}
      {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": label } : {})}
      {...props}
    >
      {children}
    </div>
  );
}
