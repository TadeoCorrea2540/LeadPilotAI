import { cn } from "@/lib/utils";
import { CATEGORY_META, CATEGORY_ORDER } from "./categories";
import type { NodeCategory } from "@/lib/workflows/catalog";

export function CategoryLegend({ only, className }: { only?: NodeCategory[]; className?: string }) {
  const categories = only ? CATEGORY_ORDER.filter((c) => only.includes(c)) : CATEGORY_ORDER;
  return (
    <ul
      aria-label="Step types"
      className={cn("flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground", className)}
    >
      {categories.map((c) => {
        const meta = CATEGORY_META[c];
        return (
          <li key={c} className="flex items-center gap-1.5">
            <meta.Icon className={cn("size-3.5", meta.icon)} aria-hidden />
            {meta.label}
          </li>
        );
      })}
    </ul>
  );
}
