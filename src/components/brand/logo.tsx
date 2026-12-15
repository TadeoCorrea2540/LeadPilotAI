import { cn } from "@/lib/utils";
import { FACET_A, FACET_B, FACET_B_OPACITY, MARK_VIEWBOX, TILE_RADIUS, TRAIL } from "./mark";

type MarkProps = React.ComponentProps<"svg"> & {
  /** `tile` = mark on the brand tile (app icon); `glyph` = mark alone in currentColor. */
  variant?: "tile" | "glyph";
  title?: string;
};

/** The LeadPilot AI mark. Colors come from theme tokens, so it adapts to light/dark. */
export function LogoMark({ variant = "tile", title, className, ...props }: MarkProps) {
  const ink = variant === "tile" ? "fill-primary-foreground" : "fill-current";
  return (
    <svg
      viewBox={MARK_VIEWBOX}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      className={cn("size-8 shrink-0", className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {variant === "tile" ? (
        <rect width="32" height="32" rx={TILE_RADIUS} className="fill-primary" />
      ) : null}
      <path d={FACET_A} className={ink} />
      <path d={FACET_B} className={ink} fillOpacity={FACET_B_OPACITY} />
      {TRAIL.map((d) => (
        <circle key={d.cx} cx={d.cx} cy={d.cy} r={d.r} className={ink} fillOpacity={d.opacity} />
      ))}
    </svg>
  );
}

type LogoProps = {
  className?: string;
  /** Hide the wordmark and show only the icon (e.g. collapsed sidebar). */
  compact?: boolean;
  size?: "sm" | "md" | "lg";
};

const SIZES = {
  sm: { mark: "size-6", text: "text-[15px]" },
  md: { mark: "size-7", text: "text-base" },
  lg: { mark: "size-9", text: "text-xl" },
} as const;

/** Full wordmark: mark + "LeadPilot AI". Text uses theme tokens. */
export function Logo({ className, compact = false, size = "md" }: LogoProps) {
  const s = SIZES[size];
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark className={s.mark} title={compact ? "LeadPilot AI" : undefined} />
      {compact ? null : (
        <span className={cn("leading-none font-semibold tracking-tight text-foreground", s.text)}>
          LeadPilot<span className="ml-1 font-medium text-ai-strong">AI</span>
        </span>
      )}
    </span>
  );
}
