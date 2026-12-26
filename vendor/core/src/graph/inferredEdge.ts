import type { ResourceEdge } from "./types.js";

/** Whether an edge is a best guess, which every renderer draws dashed. */
export const isInferredEdge = (edge: ResourceEdge): boolean =>
  edge.inferredCrossEngine === true || edge.inferred === true;
