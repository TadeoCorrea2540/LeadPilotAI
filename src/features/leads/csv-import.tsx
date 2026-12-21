"use client";

import { useId, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Download, FileUp, Loader2, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { importCsvAction, previewCsvAction } from "@/app/app/leads/import/actions";
import { CSV_MAX_BYTES, CSV_MAX_ROWS, FIELD_LABELS } from "@/lib/leads/csv-fields";
import { CSV_ROW_STATUS, CSV_TEMPLATE } from "./import-labels";

type Preview = Extract<Awaited<ReturnType<typeof previewCsvAction>>, { ok: true }>["preview"];
type Imported = Extract<Awaited<ReturnType<typeof importCsvAction>>, { ok: true }>["result"];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const noop = () => () => {};

/** Pick a CSV → row-by-row preview (nothing written) → import the valid rows. */
export function CsvImport() {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Imported | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // A file picked before hydration would be ignored: the picker works once React is ready.
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

  function reset() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    if (input.current) input.current.value = "";
  }

  function choose(selected: File | undefined) {
    setPreview(null);
    setResult(null);
    setError(null);
    if (!selected) return;
    if (selected.size > CSV_MAX_BYTES) {
      setError(`That file is larger than ${CSV_MAX_BYTES / 1024} KB.`);
      return;
    }
    startTransition(async () => {
      const text = await selected.text();
      setFile({ name: selected.name, text });
      const res = await previewCsvAction(text, selected.name);
      if (res.ok) setPreview(res.preview);
      else setError(res.message);
    });
  }

  function runImport() {
    if (!file) return;
    startTransition(async () => {
      const res = await importCsvAction(file.text, file.name);
      if (res.ok) {
        setResult(res.result);
        setPreview(null);
      } else setError(res.message);
    });
  }

  if (result) {
    const skipped = result.duplicates + result.invalid + result.skipped;
    return (
      <div className="grid gap-4" role="status" data-testid="csv-result">
        <div className="flex items-start gap-3 rounded-lg border border-success/25 bg-success-subtle p-4">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
          <div className="grid gap-1 text-sm">
            <p className="font-medium text-success-strong">
              Imported {plural(result.created, "lead")}.
            </p>
            <p className="text-muted-foreground">
              {skipped
                ? [
                    result.duplicates
                      ? `${plural(result.duplicates, "duplicate")} left alone`
                      : null,
                    result.invalid ? `${plural(result.invalid, "invalid row")} skipped` : null,
                    result.skipped ? `${plural(result.skipped, "row")} not imported` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Every valid row was imported."}{" "}
              They aren&apos;t qualified automatically: run qualification from each lead.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/app/leads">View leads</Link>
          </Button>
          <Button variant="outline" onClick={reset}>
            <RotateCcw aria-hidden />
            Import another file
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => choose(e.target.files?.[0])}
          disabled={pending || !hydrated}
          data-testid="csv-file"
        />
        <Button
          asChild
          variant={preview ? "outline" : "default"}
          aria-disabled={pending || !hydrated}
        >
          <label htmlFor={inputId} className="cursor-pointer">
            {pending && !preview ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <FileUp aria-hidden />
            )}
            {preview ? "Choose another file" : "Choose CSV file"}
          </label>
        </Button>
        <Button asChild variant="ghost">
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`}
            download="leadpilot-leads-template.csv"
          >
            <Download aria-hidden />
            Template
          </a>
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Up to {CSV_MAX_ROWS} rows and {CSV_MAX_BYTES / 1024} KB. Needs Name (or First name) and
        Email columns; Company, Website, Job title, Phone, Budget, Urgency and Message are optional.
        Comma, semicolon or tab separated.
      </p>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-danger/25 bg-danger-subtle px-3 py-2 text-sm text-danger-strong"
        >
          {error}
        </p>
      ) : null}

      {preview ? (
        <div className="grid gap-3" data-testid="csv-preview">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-medium break-all">{preview.fileName}</span>
            <span className="text-muted-foreground tabular-nums">
              {plural(preview.counts.total, "row")} · {preview.counts.ready} ready ·{" "}
              {preview.counts.invalid} invalid · {preview.counts.duplicates} duplicate
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Columns: {preview.columns.map((c) => FIELD_LABELS[c]).join(", ")}
            {preview.ignoredColumns.length
              ? ` · ignored: ${preview.ignoredColumns.join(", ")}`
              : null}
          </p>
          <div className="max-h-[28rem] overflow-auto rounded-lg border border-border">
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="w-14 text-right">Line</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Issue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.rows.map((row) => {
                  const status = CSV_ROW_STATUS[row.status]!;
                  return (
                    <TableRow key={row.line} data-status={row.status}>
                      <TableCell className="text-right text-muted-foreground tabular-nums">
                        {row.line}
                      </TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </TableCell>
                      <TableCell className="max-w-48 truncate">{row.name || "—"}</TableCell>
                      <TableCell className="max-w-64 truncate">{row.email || "—"}</TableCell>
                      <TableCell className="min-w-56 text-sm whitespace-normal text-muted-foreground">
                        {row.errors.join(" ") || "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={runImport} disabled={pending || preview.counts.ready === 0}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {preview.counts.ready
                ? `Import ${plural(preview.counts.ready, "lead")}`
                : "Nothing to import"}
            </Button>
            <p className="text-xs text-muted-foreground">
              Invalid and duplicate rows are skipped. Imported leads aren&apos;t qualified
              automatically.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
