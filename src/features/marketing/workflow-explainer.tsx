"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WorkflowStepKey } from "@/lib/marketing/content";
import { cn } from "@/lib/utils";

export type ExplainerStep = {
  key: WorkflowStepKey;
  title: string;
  body: string;
  /** Badge for unbuilt steps, rendered on the server. */
  badge: React.ReactNode;
  /** The illustration for this step, rendered on the server. */
  visual: React.ReactNode;
};

/** How long each step stays on screen while playing. */
export const STEP_MS = 4500;

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(onChange: () => void) {
  const mql = window.matchMedia(reducedMotionQuery);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}
const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true, // server: don't autoplay
  );

/**
 * The lead's journey as a tab list. It advances on its own while visible,
 * unless the visitor prefers reduced motion, pauses it, or picks a step;
 * hovering or focusing it holds the current step.
 */
export function WorkflowExplainer({ steps }: { steps: ExplainerStep[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [visible, setVisible] = useState(false);
  const reducedMotion = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting), {
      threshold: 0.35,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const playing = !paused && !reducedMotion;
  const running = playing && visible && !held;

  useEffect(() => {
    if (!running) return;
    const t = window.setTimeout(() => setIndex((i) => (i + 1) % steps.length), STEP_MS);
    return () => window.clearTimeout(t);
  }, [running, index, steps.length]);

  const select = (i: number) => {
    setIndex(i);
    setPaused(true);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const keys: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowRight: index + 1,
      ArrowUp: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: steps.length - 1,
    };
    const next = keys[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const i = (next + steps.length) % steps.length;
    select(i);
    root.current?.querySelector<HTMLButtonElement>(`#explainer-tab-${steps[i]!.key}`)?.focus();
  };

  const current = steps[index]!;

  return (
    <div
      ref={root}
      className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-10"
      data-workflow-explainer
      data-playing={running ? "true" : "false"}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      <div className="grid content-start gap-3">
        <div
          role="tablist"
          aria-label="Steps of the lead workflow"
          aria-orientation="vertical"
          className="grid gap-1"
          onKeyDown={onKeyDown}
        >
          {steps.map((s, i) => {
            const selected = i === index;
            return (
              <button
                key={s.key}
                type="button"
                role="tab"
                id={`explainer-tab-${s.key}`}
                aria-selected={selected}
                aria-controls="explainer-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => select(i)}
                className={cn(
                  "group relative flex items-center gap-3 overflow-hidden rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                  selected
                    ? "border-border bg-card font-medium shadow-xs"
                    : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-md border font-mono text-xs tabular-nums transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : i < index
                        ? "border-primary/40 text-primary-strong"
                        : "border-border",
                  )}
                  aria-hidden
                >
                  {i + 1}
                </span>
                <span className="flex-1">{s.title}</span>
                {s.badge}
                {selected && running ? (
                  <span
                    key={`${s.key}-${index}`}
                    aria-hidden
                    className="explainer-progress absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary"
                    style={{ animationDuration: `${STEP_MS}ms` }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
        {reducedMotion ? null : (
          <Button
            variant="ghost"
            size="sm"
            className="w-fit text-muted-foreground"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
          >
            {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
            {paused ? "Play steps" : "Pause steps"}
          </Button>
        )}
      </div>
      <div
        id="explainer-panel"
        role="tabpanel"
        aria-labelledby={`explainer-tab-${current.key}`}
        tabIndex={0}
        className="grid rounded-lg border border-border bg-card p-5 sm:p-6"
      >
        {/* Every step sits in the same grid cell, so the panel keeps the height
            of the tallest one and nothing below it moves as the steps change. */}
        {steps.map((s, i) => {
          const active = i === index;
          return (
            <div
              key={s.key}
              aria-hidden={!active}
              data-step={s.key}
              className={cn(
                "col-start-1 row-start-1 grid content-start gap-5",
                active ? "animate-in duration-300 fade-in-0 slide-in-from-bottom-1" : "invisible",
              )}
            >
              <div className="grid gap-2">
                <p className="font-mono text-xs text-muted-foreground tabular-nums">
                  Step {i + 1} of {steps.length}
                </p>
                <h3 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
                  {s.title}
                  {s.badge}
                </h3>
                <p className="max-w-prose text-pretty text-muted-foreground">{s.body}</p>
              </div>
              <div inert className="select-none">
                {s.visual}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
