"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Archive,
  ArchiveRestore,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Plus,
  Search,
  SearchX,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  tableFeatures,
  useTable,
  type Column,
} from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toCsv } from "@/lib/csv";
import { cn } from "@/lib/utils";
import { setLeadsArchivedAction } from "@/app/app/leads/actions";
import {
  QUALIFICATION_META,
  SOURCE_LABELS,
  STAGE_LABELS,
  labelOf,
  type QualificationKey,
} from "./labels";
import { QualificationBadge, ScoreValue } from "./qualification-badge";

export type LeadTableRow = {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  company: string | null;
  source: string;
  qualification: QualificationKey;
  aiScore: number | null;
  scoreOverridden: boolean;
  scoreSimulated: boolean;
  pipelineStage: string;
  crmSyncStatus: string;
  receivedAt: string;
  lastActivityAt: string;
};

const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  columnVisibilityFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, datetime: sortFn_datetime },
});

const helper = createColumnHelper<typeof features, LeadTableRow>();

const inSet = (row: { getValue: (id: string) => unknown }, id: string, value: unknown) =>
  !Array.isArray(value) || value.length === 0 || value.includes(row.getValue(id));

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  // Fixed, so the server and a browser anywhere in the world write the same day.
  timeZone: "UTC",
});

const columns = helper.columns([
  helper.display({
    id: "select",
    header: ({ table }) => (
      <Checkbox
        aria-label="Select all leads on this page"
        checked={
          table.getIsAllPageRowsSelected()
            ? true
            : table.getIsSomePageRowsSelected()
              ? "indeterminate"
              : false
        }
        onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        aria-label={`Select ${row.original.fullName}`}
        checked={row.getIsSelected()}
        onCheckedChange={(v) => row.toggleSelected(!!v)}
      />
    ),
    enableSorting: false,
    enableHiding: false,
  }),
  helper.accessor("fullName", {
    header: "Lead",
    sortFn: "alphanumeric",
    enableHiding: false,
    cell: ({ row }) => (
      <div className="grid min-w-44 gap-0.5">
        <Link
          href={`/app/leads/${row.original.id}`}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          {row.original.fullName}
        </Link>
        <span className="truncate text-xs text-muted-foreground" title={row.original.email}>
          {row.original.email}
        </span>
      </div>
    ),
  }),
  helper.accessor("company", {
    header: "Company",
    sortFn: "alphanumeric",
    sortUndefined: "last",
    cell: ({ row }) => (
      <div className="grid min-w-36 gap-0.5">
        <span className="truncate" title={row.original.company ?? undefined}>
          {row.original.company ?? "—"}
        </span>
        {row.original.jobTitle ? (
          <span className="truncate text-xs text-muted-foreground" title={row.original.jobTitle}>
            {row.original.jobTitle}
          </span>
        ) : null}
      </div>
    ),
  }),
  helper.accessor("qualification", {
    header: "Qualification",
    filterFn: inSet,
    sortFn: "basic",
    cell: ({ getValue }) => <QualificationBadge value={getValue()} />,
  }),
  helper.accessor("aiScore", {
    header: "Score",
    sortFn: "basic",
    sortUndefined: "last",
    cell: ({ row }) => (
      <ScoreValue
        score={row.original.aiScore}
        overridden={row.original.scoreOverridden}
        simulated={row.original.scoreSimulated}
      />
    ),
  }),
  helper.accessor("pipelineStage", {
    header: "Stage",
    filterFn: inSet,
    sortFn: "basic",
    cell: ({ getValue }) => (
      <span className="whitespace-nowrap">{labelOf(STAGE_LABELS, getValue())}</span>
    ),
  }),
  helper.accessor("source", {
    header: "Source",
    filterFn: inSet,
    sortFn: "basic",
    cell: ({ getValue }) => (
      <span className="whitespace-nowrap">{labelOf(SOURCE_LABELS, getValue())}</span>
    ),
  }),
  helper.accessor("receivedAt", {
    header: "Received",
    sortFn: "datetime",
    cell: ({ getValue }) => (
      <time dateTime={getValue()} className="whitespace-nowrap text-muted-foreground tabular-nums">
        {dateFmt.format(new Date(getValue()))}
      </time>
    ),
  }),
  helper.accessor("lastActivityAt", {
    header: "Last activity",
    sortFn: "datetime",
    cell: ({ getValue }) => (
      <time dateTime={getValue()} className="whitespace-nowrap text-muted-foreground tabular-nums">
        {dateFmt.format(new Date(getValue()))}
      </time>
    ),
  }),
]);

const COLUMN_LABELS: Record<string, string> = {
  company: "Company",
  qualification: "Qualification",
  aiScore: "Score",
  pipelineStage: "Stage",
  source: "Source",
  receivedAt: "Received",
  lastActivityAt: "Last activity",
};

/** Search matches name, email, company or job title (evaluated once per row, on the name column). */
function matchesSearch(
  row: { original: LeadTableRow },
  _columnId: string,
  value: unknown,
): boolean {
  const q = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!q) return true;
  const r = row.original;
  return [r.fullName, r.email, r.company, r.jobTitle].some((f) => f?.toLowerCase().includes(q));
}

function SortHeader({
  column,
  label,
}: {
  column: Column<typeof features, LeadTableRow, unknown>;
  label: string;
}) {
  if (!column.getCanSort()) return <>{label}</>;
  const sorted = column.getIsSorted();
  const Icon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={column.getToggleSortingHandler()}
      className="-mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      aria-label={`Sort by ${label}${sorted ? (sorted === "asc" ? ", ascending" : ", descending") : ""}`}
    >
      {label}
      <Icon
        className={cn("size-3.5", sorted ? "text-foreground" : "text-muted-foreground/60")}
        aria-hidden
      />
    </button>
  );
}

function downloadCsv(rows: LeadTableRow[], filename: string) {
  const csv = toCsv(
    [
      "Name",
      "Email",
      "Company",
      "Job title",
      "Qualification",
      "Score",
      "Score overridden",
      "Stage",
      "Source",
      "Received",
    ],
    rows.map((r) => [
      r.fullName,
      r.email,
      r.company,
      r.jobTitle,
      QUALIFICATION_META[r.qualification].label,
      r.aiScore,
      r.scoreOverridden ? "yes" : "no",
      labelOf(STAGE_LABELS, r.pipelineStage),
      labelOf(SOURCE_LABELS, r.source),
      r.receivedAt,
    ]),
  );
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function LeadsTable({
  rows,
  view,
  canWrite,
  canExport,
}: {
  rows: LeadTableRow[];
  view: "active" | "archived";
  canWrite: boolean;
  canExport: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>({
    lastActivityAt: false,
  });
  const table = useTable({
    features,
    columns,
    data: rows,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "receivedAt", desc: true }],
      pagination: { pageIndex: 0, pageSize: 25 },
    },
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: matchesSearch,
    getColumnCanGlobalFilter: (column) => column.id === "fullName",
    enableSortingRemoval: false,
  });

  const selectedIds = Object.keys(table.state.rowSelection).filter(
    (id) => table.state.rowSelection[id],
  );
  const filtered = table.getFilteredRowModel().rows;
  const page = table.state.pagination;
  const hasFilters = !!table.state.globalFilter || table.state.columnFilters.length > 0;
  const qualificationFilter =
    (table.getColumn("qualification")?.getFilterValue() as string[] | undefined)?.[0] ?? "all";
  const stageFilter =
    (table.getColumn("pipelineStage")?.getFilterValue() as string[] | undefined)?.[0] ?? "all";

  function archive(ids: string[]) {
    startTransition(async () => {
      const result = await setLeadsArchivedAction(ids, view === "active");
      if (result.ok) {
        toast.success(result.message);
        table.resetRowSelection(true);
      } else toast.error(result.message);
    });
  }

  if (rows.length === 0) {
    return (
      <Empty className="border border-border bg-card py-14">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Users aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{view === "archived" ? "No archived leads" : "No leads yet"}</EmptyTitle>
          <EmptyDescription>
            {view === "archived"
              ? "Leads you archive appear here and can be restored."
              : "Add a lead by hand, import a CSV or connect a form to the lead webhook in Settings."}
          </EmptyDescription>
        </EmptyHeader>
        {view === "active" && canWrite ? (
          <EmptyContent>
            <Button asChild>
              <Link href="/app/leads/new">
                <Plus aria-hidden />
                New lead
              </Link>
            </Button>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={(table.state.globalFilter as string | undefined) ?? ""}
            onChange={(e) => table.setGlobalFilter(e.target.value)}
            placeholder="Search name, email or company"
            aria-label="Search leads"
            className="pl-8"
          />
        </div>
        <Select
          value={qualificationFilter}
          onValueChange={(v) =>
            table.getColumn("qualification")?.setFilterValue(v === "all" ? undefined : [v])
          }
        >
          <SelectTrigger className="w-40" aria-label="Filter by qualification">
            <SelectValue>
              {qualificationFilter === "all"
                ? "All qualifications"
                : QUALIFICATION_META[qualificationFilter as QualificationKey].label}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All qualifications</SelectItem>
            {(Object.keys(QUALIFICATION_META) as QualificationKey[]).map((k) => (
              <SelectItem key={k} value={k}>
                {QUALIFICATION_META[k].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={stageFilter}
          onValueChange={(v) =>
            table.getColumn("pipelineStage")?.setFilterValue(v === "all" ? undefined : [v])
          }
        >
          <SelectTrigger className="w-40" aria-label="Filter by stage">
            <SelectValue>
              {stageFilter === "all" ? "All stages" : labelOf(STAGE_LABELS, stageFilter)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All stages</SelectItem>
            {Object.entries(STAGE_LABELS).map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              table.setGlobalFilter("");
              table.resetColumnFilters(true);
            }}
          >
            <X aria-hidden />
            Clear
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Columns3 aria-hidden />
                Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {table
                .getAllLeafColumns()
                .filter((c) => c.getCanHide())
                .map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={c.getIsVisible()}
                    onCheckedChange={(v) => c.toggleVisibility(!!v)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {COLUMN_LABELS[c.id] ?? c.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {canExport ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  filtered.map((r) => r.original),
                  `leads-${view}.csv`,
                )
              }
              disabled={filtered.length === 0}
            >
              <Download aria-hidden />
              Export
            </Button>
          ) : null}
        </div>
      </div>

      {selectedIds.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm"
          role="region"
          aria-label="Bulk actions"
        >
          <span className="font-medium tabular-nums">{selectedIds.length} selected</span>
          <div className="ml-auto flex flex-wrap gap-2">
            {canExport ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadCsv(
                    rows.filter((r) => table.state.rowSelection[r.id]),
                    `leads-selected.csv`,
                  )
                }
              >
                <Download aria-hidden />
                Export selected
              </Button>
            ) : null}
            {canWrite ? (
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => archive(selectedIds)}
              >
                {view === "active" ? <Archive aria-hidden /> : <ArchiveRestore aria-hidden />}
                {view === "active" ? "Archive" : "Restore"}
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={() => table.resetRowSelection(true)}>
              Clear selection
            </Button>
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={cn(header.column.id === "select" && "w-10")}
                    aria-sort={
                      header.column.getIsSorted() === "asc"
                        ? "ascending"
                        : header.column.getIsSorted() === "desc"
                          ? "descending"
                          : undefined
                    }
                  >
                    {header.isPlaceholder ? null : typeof header.column.columnDef.header ===
                      "string" ? (
                      <SortHeader column={header.column} label={header.column.columnDef.header} />
                    ) : (
                      <table.FlexRender header={header} />
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {filtered.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX aria-hidden />
              </EmptyMedia>
              <EmptyTitle>No leads match</EmptyTitle>
              <EmptyDescription>Try a different search or clear the filters.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="tabular-nums" aria-live="polite">
          {filtered.length === rows.length
            ? `${rows.length} ${rows.length === 1 ? "lead" : "leads"}`
            : `${filtered.length} of ${rows.length} leads`}
        </span>
        <div className="flex items-center gap-2">
          <Select value={String(page.pageSize)} onValueChange={(v) => table.setPageSize(Number(v))}>
            <SelectTrigger size="sm" className="w-28" aria-label="Rows per page">
              <SelectValue>{page.pageSize} / page</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {[10, 25, 50, 100].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} / page
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="tabular-nums">
            Page {table.getPageCount() === 0 ? 0 : page.pageIndex + 1} of {table.getPageCount()}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
            aria-label="Previous page"
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
            aria-label="Next page"
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>
      {rows.length >= 1000 ? (
        <Badge variant="warning" className="w-fit">
          Showing the 1,000 most recent leads
        </Badge>
      ) : null}
    </div>
  );
}
