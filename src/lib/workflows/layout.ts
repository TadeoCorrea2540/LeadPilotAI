export type Side = "top" | "right" | "bottom" | "left";

export type LaidOutNode = { index: number; x: number; y: number };
export type LaidOutEdge = { from: number; to: number; sourceSide: Side; targetSide: Side };

export const NODE_WIDTH = 232;
export const NODE_HEIGHT = 132;
const GAP_X = 56;
const GAP_Y = 48;

/** How many nodes fit side by side in a container this wide. */
export function columnsFor(width: number, count: number): number {
  const fit = Math.floor((width + GAP_X) / (NODE_WIDTH + GAP_X));
  return Math.max(1, Math.min(count, fit));
}

/**
 * Snake layout: rows alternate left→right and right→left, so every edge is
 * short and the diagram fits the width at full size instead of shrinking.
 */
export function serpentine(
  count: number,
  columns: number,
): { nodes: LaidOutNode[]; edges: LaidOutEdge[]; width: number; height: number } {
  const cols = Math.max(1, Math.min(columns, count));
  const nodes: LaidOutNode[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const pos = i % cols;
    const col = row % 2 === 0 ? pos : cols - 1 - pos;
    nodes.push({ index: i, x: col * (NODE_WIDTH + GAP_X), y: row * (NODE_HEIGHT + GAP_Y) });
  }
  const edges: LaidOutEdge[] = [];
  for (let i = 0; i + 1 < count; i++) {
    const a = nodes[i]!;
    const b = nodes[i + 1]!;
    if (a.y !== b.y) edges.push({ from: i, to: i + 1, sourceSide: "bottom", targetSide: "top" });
    else if (b.x > a.x) edges.push({ from: i, to: i + 1, sourceSide: "right", targetSide: "left" });
    else edges.push({ from: i, to: i + 1, sourceSide: "left", targetSide: "right" });
  }
  const rows = Math.ceil(count / cols);
  return {
    nodes,
    edges,
    width: cols * NODE_WIDTH + (cols - 1) * GAP_X,
    height: rows * NODE_HEIGHT + (rows - 1) * GAP_Y,
  };
}
