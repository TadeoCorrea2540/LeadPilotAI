"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType,
} from "recharts";
import { axisTicks, type AcquisitionPoint, type ScoreBin } from "@/lib/analytics/metrics";
import { WARM_THRESHOLD } from "@/lib/scoring";

/** Shared chart furniture: hairline grid, recessive axes, theme tokens only. */
const axisTick = { fill: "var(--muted-foreground)", fontSize: 12 };
const HEIGHT = 240; // includes the x-axis band; lazy-charts.tsx reserves the same (h-60)

function yAxis(max: number) {
  const ticks = axisTicks(max);
  return {
    ticks,
    domain: [0, ticks.at(-1)!] as [number, number],
    allowDecimals: false,
    tick: axisTick,
    tickLine: false,
    axisLine: false,
    width: 40,
  };
}

function TooltipBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-36 gap-1 rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

function Row({ value, label, swatch }: { value: string; label: string; swatch?: string }) {
  return (
    <p className="flex items-center gap-2">
      {swatch ? <span className="h-0.5 w-3 rounded-full" style={{ background: swatch }} /> : null}
      <span className="font-semibold tabular-nums">{value}</span>
      <span className="text-muted-foreground">{label}</span>
    </p>
  );
}

export function AcquisitionChart({ data }: { data: AcquisitionPoint[] }) {
  const content = ({ active, payload }: TooltipContentProps<TooltipValueType, string | number>) => {
    const point = active ? (payload?.[0]?.payload as AcquisitionPoint | undefined) : undefined;
    if (!point) return null;
    return (
      <TooltipBox title={point.label}>
        <Row
          value={String(point.leads)}
          label={point.leads === 1 ? "lead" : "leads"}
          swatch="var(--chart-1)"
        />
        <Row value={String(point.qualified)} label="qualified (Hot or Warm)" />
      </TooltipBox>
    );
  };
  return (
    <ResponsiveContainer
      width="100%"
      height={HEIGHT}
      initialDimension={{ width: 640, height: HEIGHT }}
    >
      <BarChart
        data={data}
        margin={{ top: 8, right: 4, bottom: 0, left: -12 }}
        barCategoryGap="20%"
        accessibilityLayer={false}
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey="label"
          tick={axisTick}
          tickLine={false}
          axisLine={{ stroke: "var(--chart-axis)" }}
          interval="preserveStartEnd"
          minTickGap={24}
        />
        <YAxis {...yAxis(Math.max(...data.map((d) => d.leads)))} />
        <Tooltip
          content={content}
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          isAnimationActive={false}
        />
        <Bar
          dataKey="leads"
          fill="var(--chart-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={24}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Emphasis: the bins that qualify in the accent, the rest as context. */
export function ScoreChart({ data }: { data: ScoreBin[] }) {
  const content = ({ active, payload }: TooltipContentProps<TooltipValueType, string | number>) => {
    const bin = active ? (payload?.[0]?.payload as ScoreBin | undefined) : undefined;
    if (!bin) return null;
    return (
      <TooltipBox title={`Score ${bin.label}`}>
        <Row value={String(bin.count)} label={bin.count === 1 ? "lead" : "leads"} />
      </TooltipBox>
    );
  };
  return (
    <ResponsiveContainer
      width="100%"
      height={HEIGHT}
      initialDimension={{ width: 420, height: HEIGHT }}
    >
      <BarChart
        data={data}
        margin={{ top: 8, right: 4, bottom: 0, left: -12 }}
        barCategoryGap="12%"
        accessibilityLayer={false}
      >
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey="from"
          tick={axisTick}
          tickLine={false}
          axisLine={{ stroke: "var(--chart-axis)" }}
          interval={0}
        />
        <YAxis {...yAxis(Math.max(...data.map((d) => d.count)))} />
        <Tooltip
          content={content}
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          isAnimationActive={false}
        />
        <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
          {data.map((bin) => (
            <Cell
              key={bin.from}
              fill={bin.from >= WARM_THRESHOLD ? "var(--chart-1)" : "var(--chart-axis)"}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
