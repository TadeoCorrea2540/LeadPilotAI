"use client";

import "@xyflow/react/style.css";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { ArrowRight, CircleCheck, CircleDashed, CircleX, Loader2, MinusCircle } from "lucide-react";
import type { WorkflowNode } from "@/lib/workflows/catalog";
import { columnsFor, NODE_HEIGHT, NODE_WIDTH, serpentine, type Side } from "@/lib/workflows/layout";
import { formatDuration, type NodeRunState, type StepStats } from "@/lib/workflows/stats";
import { cn } from "@/lib/utils";
import { CATEGORY_META } from "./categories";

type StepNodeData = {
  node: WorkflowNode;
  state: NodeRunState;
  stats: StepStats | null;
  nextHref: string | null;
  nextName: string | null;
};
type StepNode = Node<StepNodeData, "step">;

const SIDES: Record<Side, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

const STEP_STATUS = {
  succeeded: { Icon: CircleCheck, className: "text-success", label: "Succeeded" },
  failed: { Icon: CircleX, className: "text-danger", label: "Failed" },
  skipped: { Icon: MinusCircle, className: "text-muted-foreground", label: "Skipped" },
  running: { Icon: Loader2, className: "text-info animate-spin", label: "Running" },
} as const;

function StatusMark({ state }: { state: NodeRunState }) {
  if (state.kind !== "step") {
    return state.kind === "not_reached" ? (
      <CircleDashed className="size-4 text-muted-foreground" aria-label="Not reached" />
    ) : null;
  }
  const meta = STEP_STATUS[state.status as keyof typeof STEP_STATUS] ?? STEP_STATUS.skipped;
  return <meta.Icon className={cn("size-4", meta.className)} aria-label={meta.label} />;
}

function Footer({ data }: { data: StepNodeData }) {
  const { state, stats, nextHref, nextName } = data;
  if (nextHref) {
    return (
      <Link
        href={nextHref}
        className="nodrag nopan inline-flex items-center gap-1 font-medium text-primary-strong underline-offset-4 hover:underline"
      >
        Open {nextName}
        <ArrowRight className="size-3" aria-hidden />
      </Link>
    );
  }
  if (state.kind === "not_recorded") return <span>Not timed per run</span>;
  if (state.kind === "not_reached") return <span>Not reached in this run</span>;
  if (state.status === "failed") {
    return (
      <span className="truncate text-danger-strong" title={state.error ?? undefined}>
        Failed{state.error ? `: ${state.error}` : ""}
      </span>
    );
  }
  return (
    <span className="tabular-nums">
      {formatDuration(state.durationMs)}
      {stats?.avgMs !== null && stats?.avgMs !== undefined
        ? ` · avg ${formatDuration(stats.avgMs)}`
        : ""}
    </span>
  );
}

function StepNodeView({ data }: NodeProps<StepNode>) {
  const meta = CATEGORY_META[data.node.category];
  const failed = data.state.kind === "step" && data.state.status === "failed";
  return (
    <div
      className={cn(
        "relative flex h-full flex-col gap-1 overflow-hidden rounded-lg border bg-card py-2.5 pr-3 pl-4 text-card-foreground shadow-xs",
        failed ? "border-danger/50" : "border-border",
        data.state.kind === "not_reached" && "opacity-70",
      )}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      data-category={data.node.category}
      data-step={data.node.id}
    >
      <span className={cn("absolute inset-y-0 left-0 w-1", meta.stripe)} aria-hidden />
      {(["top", "right", "bottom", "left"] as const).flatMap((side) => [
        <Handle
          key={`s-${side}`}
          id={`s-${side}`}
          type="source"
          position={SIDES[side]}
          isConnectable={false}
          className="opacity-0!"
        />,
        <Handle
          key={`t-${side}`}
          id={`t-${side}`}
          type="target"
          position={SIDES[side]}
          isConnectable={false}
          className="opacity-0!"
        />,
      ])}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          <meta.Icon className={cn("size-3.5", meta.icon)} aria-hidden />
          {meta.label}
        </span>
        <StatusMark state={data.state} />
      </div>
      <p className="text-sm leading-tight font-medium">{data.node.label}</p>
      <p className="line-clamp-2 text-xs leading-snug text-muted-foreground">
        {data.node.description}
      </p>
      <div className="mt-auto flex min-w-0 text-xs text-muted-foreground">
        <Footer data={data} />
      </div>
    </div>
  );
}

const nodeTypes = { step: StepNodeView };

const PADDING = 24;

/**
 * The box is sized in CSS from its own width, so the server-rendered page
 * already has the final height and nothing jumps when the diagram mounts.
 * Breakpoints match `columnsFor`: n columns need n × 288 - 8 px.
 */
const HEIGHT_CLASS =
  "h-(--rows-1) @min-[568px]:h-(--rows-2) @min-[856px]:h-(--rows-3) @min-[1144px]:h-(--rows-4) @min-[1432px]:h-(--rows-5) @min-[1720px]:h-(--rows-6)";

function heightVars(count: number): React.CSSProperties {
  return Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((columns) => [
      `--rows-${columns}`,
      `${serpentine(count, columns).height + PADDING * 2}px`,
    ]),
  );
}

/**
 * Read-only diagram: no dragging, connecting, panning or zooming. The snake
 * layout fits the container at full size, so the page scrolls normally.
 */
export function WorkflowDiagram({
  nodes,
  states,
  stats,
  links,
  label,
}: {
  nodes: WorkflowNode[];
  states: Record<string, NodeRunState>;
  stats: Record<string, StepStats>;
  /** Hand-off targets: workflow key → name. */
  links: Record<string, string>;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const columns = width ? columnsFor(width - PADDING * 2, nodes.length) : 1;
  const layout = useMemo(() => serpentine(nodes.length, columns), [nodes.length, columns]);

  const flowNodes: StepNode[] = useMemo(
    () =>
      nodes.map((node, i) => ({
        id: node.id,
        type: "step",
        position: { x: layout.nodes[i]!.x, y: layout.nodes[i]!.y },
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        draggable: false,
        selectable: false,
        connectable: false,
        focusable: false,
        data: {
          node,
          state: states[node.id] ?? { kind: "not_recorded" },
          stats: stats[node.id] ?? null,
          nextHref: node.next ? `/app/workflows/${node.next}` : null,
          nextName: node.next ? (links[node.next] ?? null) : null,
        },
      })),
    [nodes, layout, states, stats, links],
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      layout.edges.map((e) => ({
        id: `${nodes[e.from]!.id}->${nodes[e.to]!.id}`,
        source: nodes[e.from]!.id,
        target: nodes[e.to]!.id,
        sourceHandle: `s-${e.sourceSide}`,
        targetHandle: `t-${e.targetSide}`,
        type: "smoothstep",
        selectable: false,
        focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      })),
    [layout, nodes],
  );

  return (
    <div className="@container">
      <div
        ref={ref}
        role="group"
        aria-label={label}
        className={cn("workflow-diagram w-full", HEIGHT_CLASS)}
        style={heightVars(nodes.length)}
      >
        {width ? (
          <ReactFlow
            key={columns}
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            // Placed by hand: fitView measures too early while the page is still loading.
            viewport={{ x: Math.max(0, (width - layout.width) / 2), y: PADDING, zoom: 1 }}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            panOnDrag={false}
            panOnScroll={false}
            zoomOnScroll={false}
            zoomOnPinch={false}
            zoomOnDoubleClick={false}
            preventScrolling={false}
          />
        ) : null}
      </div>
    </div>
  );
}
