import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";

/**
 * Badges carry state. Status variants always pair color with a text label
 * (never color alone); use `dot` for a leading status dot.
 * `simulated` marks demo data and simulated external actions (spec §22).
 */
const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-md border border-transparent px-1.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary-hover",
        secondary: "bg-secondary text-secondary-foreground [a]:hover:bg-accent",
        outline: "border-border text-foreground [a]:hover:bg-muted",
        neutral: "border-border bg-muted text-muted-foreground",
        success: "border-success/25 bg-success-subtle text-success-strong",
        warning: "border-warning/30 bg-warning-subtle text-warning-strong",
        danger: "border-danger/25 bg-danger-subtle text-danger-strong",
        info: "border-info/25 bg-info-subtle text-info-strong",
        ai: "border-ai/25 bg-ai-subtle text-ai-strong",
        simulated: "border-dashed border-border-strong bg-transparent text-muted-foreground",
        destructive:
          "bg-destructive/10 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40",
        ghost: "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary-strong underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const DOT_COLOR: Partial<Record<NonNullable<BadgeVariant>, string>> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  ai: "bg-ai",
  neutral: "bg-muted-foreground",
  simulated: "bg-muted-foreground",
};

export type BadgeVariant = VariantProps<typeof badgeVariants>["variant"];

function Badge({
  className,
  variant = "default",
  asChild = false,
  dot = false,
  children,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean; dot?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";
  const dotColor = variant ? DOT_COLOR[variant] : undefined;

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    >
      {dot && dotColor && !asChild ? (
        <span aria-hidden className={cn("size-1.5 rounded-full", dotColor)} />
      ) : null}
      {children}
    </Comp>
  );
}

export { Badge, badgeVariants };
