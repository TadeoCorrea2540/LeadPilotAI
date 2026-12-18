import { Badge } from "@/components/ui/badge";
import type { BuildStatus } from "@/lib/marketing/content";
import { cn } from "@/lib/utils";

/** Page-width container shared by every landing section. */
export function Container({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div className={cn("mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8", className)} {...props} />
  );
}

/** A landing section with an eyebrow, a heading and an optional lead paragraph. */
export function Section({
  id,
  eyebrow,
  title,
  lead,
  children,
  className,
}: {
  id?: string;
  eyebrow: string;
  title: string;
  lead?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const headingId = `${id ?? eyebrow.toLowerCase().replace(/\W+/g, "-")}-title`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("scroll-mt-20 py-20 sm:py-24", className)}
    >
      <Container>
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-medium tracking-widest text-primary-strong uppercase">
            {eyebrow}
          </p>
          <h2
            id={headingId}
            className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl"
          >
            {title}
          </h2>
          {lead ? (
            <p className="mt-4 text-base text-pretty text-muted-foreground sm:text-lg">{lead}</p>
          ) : null}
        </div>
        <div className="mt-12">{children}</div>
      </Container>
    </section>
  );
}

/** "In development (M14)" for unbuilt features; nothing for available ones. */
export function StatusBadge({ status }: { status: BuildStatus }) {
  if (status.state === "available") return null;
  return (
    <Badge variant="simulated" title={`Planned for milestone ${status.milestone}`}>
      In development
    </Badge>
  );
}
