"use client";

import { useId, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { ArrowRightLeft, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { moveLeadStageAction } from "@/app/app/pipeline/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { QualificationBadge } from "@/features/leads/qualification-badge";
import { STAGE_LABELS, type QualificationKey } from "@/features/leads/labels";
import { applyMove, groupByStage, timeInStage, type BoardLead } from "@/lib/pipeline/board";
import {
  asksForReason,
  isPipelineStage,
  MAX_REASON_LENGTH,
  neighborStage,
  PIPELINE_STAGES,
  type PipelineStage,
} from "@/lib/pipeline/stages";
import { cn } from "@/lib/utils";

type Move = { lead: BoardLead; to: PipelineStage; reason?: string };

const stageLabel = (stage: PipelineStage) => STAGE_LABELS[stage] ?? stage;

/** Left/right arrows jump a whole column while a card is picked up by keyboard. */
const columnCoordinates: KeyboardCoordinateGetter = (event, { context }) => {
  if (event.code !== "ArrowRight" && event.code !== "ArrowLeft") return undefined;
  event.preventDefault();
  const from = context.over?.id ?? context.active?.data.current?.stage;
  if (!isPipelineStage(from)) return undefined;
  const to = neighborStage(from, event.code === "ArrowRight" ? 1 : -1);
  if (!to) return undefined;
  // Columns are measured right after pick-up; a very quick key press can come first.
  const rect =
    context.droppableRects.get(to) ??
    context.droppableContainers.get(to)?.node.current?.getBoundingClientRect();
  // Coordinates are the card's top-left: place it inside the column, under its header.
  return rect ? { x: rect.left + 8, y: rect.top + 40 } : undefined;
};

/** Pointer: the column under the pointer. Keyboard: the column the card overlaps. */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

export function PipelineBoard({
  leads,
  canMove,
  now,
}: {
  leads: BoardLead[];
  canMove: boolean;
  /** Server render time, so "days in stage" matches between server and client. */
  now: string;
}) {
  const [optimistic, applyOptimistic] = useOptimistic(leads, (state, move: Move) =>
    applyMove(state, { leadId: move.lead.id, to: move.to, at: new Date().toISOString() }),
  );
  const [, startTransition] = useTransition();
  const [dragging, setDragging] = useState<BoardLead | null>(null);
  const [askingWhy, setAskingWhy] = useState<Move | null>(null);
  const columns = groupByStage(optimistic);
  const nowDate = new Date(now);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: columnCoordinates }),
  );

  function commit({ lead, to, reason }: Move, { undoable = true } = {}) {
    const from = lead.stage;
    startTransition(async () => {
      applyOptimistic({ lead, to });
      const result = await moveLeadStageAction({ leadId: lead.id, to, expected: from, reason });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`Moved ${lead.name} to ${stageLabel(to)}.`, {
        // Long enough to notice a wrong drop and undo it.
        duration: undoable ? 8_000 : undefined,
        action: undoable
          ? {
              label: "Undo",
              onClick: () =>
                commit({ lead: { ...lead, stage: to }, to: from }, { undoable: false }),
            }
          : undefined,
      });
    });
  }

  function requestMove(move: Move) {
    if (move.lead.stage === move.to) return;
    if (asksForReason(move.to)) setAskingWhy(move);
    else commit(move);
  }

  const find = (id: unknown) => optimistic.find((l) => l.id === id);

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const lead = find(active.id);
      return lead ? `Picked up ${lead.name} from ${stageLabel(lead.stage)}.` : undefined;
    },
    onDragOver: ({ active, over }) => {
      const lead = find(active.id);
      if (!lead || !over || !isPipelineStage(over.id)) return undefined;
      return `${lead.name} is over ${stageLabel(over.id)}.`;
    },
    onDragEnd: ({ active, over }) => {
      const lead = find(active.id);
      if (!lead) return undefined;
      if (!over || !isPipelineStage(over.id) || over.id === lead.stage) {
        return `${lead.name} stays in ${stageLabel(lead.stage)}.`;
      }
      return `${lead.name} dropped on ${stageLabel(over.id)}.`;
    },
    onDragCancel: ({ active }) => {
      const lead = find(active.id);
      return lead ? `Move cancelled. ${lead.name} stays in ${stageLabel(lead.stage)}.` : undefined;
    },
  };

  function onDragStart(event: DragStartEvent) {
    setDragging(find(event.active.id) ?? null);
  }

  function onDragEnd(event: DragEndEvent) {
    setDragging(null);
    const lead = find(event.active.id);
    const to = event.over?.id;
    if (lead && isPipelineStage(to)) requestMove({ lead, to });
  }

  return (
    <>
      <DndContext
        id="pipeline-board"
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable:
              "To move this lead, press Space or Enter, use the left and right arrow keys to choose a stage, then press Space or Enter again. Press Escape to cancel.",
          },
        }}
      >
        <div
          role="region"
          aria-label="Pipeline board"
          // relative: keeps sr-only text inside the scroll box (it would widen the page).
          className="relative -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:snap-none lg:px-0"
        >
          {PIPELINE_STAGES.map((stage) => (
            <Column key={stage} stage={stage} count={columns[stage].length}>
              {columns[stage].map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  now={nowDate}
                  canMove={canMove}
                  hidden={dragging?.id === lead.id}
                  onMove={(to) => requestMove({ lead, to })}
                />
              ))}
            </Column>
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging ? <CardBody lead={dragging} now={nowDate} lifted /> : null}
        </DragOverlay>
      </DndContext>
      <LostReasonDialog
        move={askingWhy}
        onCancel={() => setAskingWhy(null)}
        onConfirm={(reason) => {
          if (askingWhy) commit({ ...askingWhy, reason });
          setAskingWhy(null);
        }}
      />
    </>
  );
}

function Column({
  stage,
  count,
  children,
}: {
  stage: PipelineStage;
  count: number;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const headingId = useId();
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      data-stage={stage}
      className={cn(
        "flex w-[min(80vw,18rem)] shrink-0 snap-start flex-col gap-2 rounded-lg border border-border bg-muted/50 p-2 transition-colors lg:w-auto lg:min-w-[14.5rem] lg:flex-1 lg:basis-0 2xl:min-w-[13.5rem]",
        isOver && "border-primary bg-accent",
      )}
    >
      <header className="flex items-center justify-between gap-2 px-1.5 pt-1">
        <h2 id={headingId} className="text-sm font-medium">
          {stageLabel(stage)}
        </h2>
        <span
          data-stage-count
          className="rounded-md bg-background px-1.5 text-xs font-medium text-muted-foreground tabular-nums"
        >
          {count}
          <span className="sr-only"> {count === 1 ? "lead" : "leads"}</span>
        </span>
      </header>
      {count ? (
        <ul className="grid gap-2">{children}</ul>
      ) : (
        <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          No leads in this stage
        </p>
      )}
    </section>
  );
}

function LeadCard({
  lead,
  now,
  canMove,
  hidden,
  onMove,
}: {
  lead: BoardLead;
  now: Date;
  canMove: boolean;
  hidden: boolean;
  onMove: (to: PipelineStage) => void;
}) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners } = useDraggable({
    id: lead.id,
    data: { stage: lead.stage },
    disabled: !canMove,
  });
  return (
    <li ref={setNodeRef} data-lead={lead.id} className={cn(hidden && "opacity-40")}>
      <CardBody
        lead={lead}
        now={now}
        actions={
          canMove ? (
            <div className="flex shrink-0 items-center">
              <button
                ref={setActivatorNodeRef}
                type="button"
                {...attributes}
                {...listeners}
                aria-label={`Drag ${lead.name}`}
                className="inline-flex size-7 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
              >
                <GripVertical aria-hidden className="size-4" />
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move ${lead.name} to…`}>
                    <ArrowRightLeft aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuLabel>Move to</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioGroup
                    value={lead.stage}
                    onValueChange={(value) => {
                      if (isPipelineStage(value)) onMove(value);
                    }}
                  >
                    {PIPELINE_STAGES.map((stage) => (
                      <DropdownMenuRadioItem key={stage} value={stage}>
                        {stageLabel(stage)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null
        }
      />
    </li>
  );
}

function CardBody({
  lead,
  now,
  actions,
  lifted,
}: {
  lead: BoardLead;
  now: Date;
  actions?: React.ReactNode;
  lifted?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid gap-2 rounded-md border border-border bg-card p-3 text-sm",
        lifted && "rotate-1 shadow-lg",
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <div className="grid min-w-0 gap-0.5">
          <Link
            href={`/app/leads/${lead.id}`}
            className="truncate font-medium hover:underline focus-visible:underline"
          >
            {lead.name}
          </Link>
          <span
            className="truncate text-xs text-muted-foreground"
            title={lead.company ?? undefined}
          >
            {lead.company ?? "—"}
          </span>
        </div>
        {actions}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <QualificationBadge value={lead.qualification as QualificationKey} />
        {lead.score !== null ? (
          <span>
            Score <span className="font-medium text-foreground tabular-nums">{lead.score}</span>
          </span>
        ) : null}
        <span className="ml-auto" title={`In this stage since ${lead.stageSince.slice(0, 10)}`}>
          {timeInStage(lead.stageSince, now)}
        </span>
      </div>
    </div>
  );
}

function LostReasonDialog({
  move,
  onCancel,
  onConfirm,
}: {
  move: Move | null;
  onCancel: () => void;
  onConfirm: (reason: string | undefined) => void;
}) {
  const id = useId();
  return (
    <Dialog open={move !== null} onOpenChange={(open) => (open ? null : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark {move?.lead.name} as lost</DialogTitle>
          <DialogDescription>
            The reason is saved in the lead&apos;s timeline and the audit log. Its AI qualification
            doesn&apos;t change.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
            onConfirm(reason || undefined);
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor={id}>Reason (optional)</Label>
            <Textarea
              id={id}
              name="reason"
              rows={3}
              maxLength={MAX_REASON_LENGTH}
              placeholder="For example: chose another vendor, no budget this year"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit">Move to Lost</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
