import type { Edge, Node } from "@vue-flow/core";

type Link = Pick<Edge, "id" | "source" | "target">;

// Follow each direction independently. Sharing an input does not make two shots depend on each other.
export function traceNodeRelations(root: string, edges: readonly Link[]) {
  const incoming = new Map<string, Link[]>(), outgoing = new Map<string, Link[]>();
  for (const edge of edges) {
    if (!incoming.has(edge.target)) incoming.set(edge.target, []);
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, []);
    incoming.get(edge.target)!.push(edge);
    outgoing.get(edge.source)!.push(edge);
  }
  const edgeIds = new Set<string>();
  function visit(index: Map<string, Link[]>, next: "source" | "target") {
    const seen = new Set([root]), queue = [root];
    for (const id of queue) {
      for (const link of index.get(id) ?? []) {
        edgeIds.add(link.id);
        if (!seen.has(link[next])) { seen.add(link[next]); queue.push(link[next]); }
      }
    }
    seen.delete(root);
    return seen;
  }
  const inputs = visit(incoming, "source"), uses = visit(outgoing, "target");
  return { inputs, uses, edgeIds, nodeIds: new Set([root, ...inputs, ...uses]) };
}

export function imageOutputPaths(node: Pick<Node, "data">) {
  const outputs: unknown[] = Object.values(node.data?.outputs ?? {});
  return outputs.flatMap(output => {
    const media = output as { dataType?: string; value?: { url?: unknown } } | null;
    const path = media?.value?.url;
    return media?.dataType === "IMAGE" && typeof path === "string" && path ? [path] : [];
  });
}

export function nodeModelLabel(node: Pick<Node, "data">) {
  const model = node.data?.model;
  if (typeof model !== "string") return "";
  try {
    const parsed: unknown = JSON.parse(model);
    if (Array.isArray(parsed) && parsed.length === 2 && parsed.every(part => typeof part === "string")) return parsed.join(" · ");
  } catch { /* Some nodes store a plain model name. */ }
  return model;
}

export interface ImageNodeLocation { canvasPath: string; nodeId: string; label: string }
export interface ProjectImageNavigation {
  find(directory: string, path: string, signal: AbortSignal): Promise<ImageNodeLocation[]>;
  locate(directory: string, path: string, match: ImageNodeLocation): Promise<void>;
}
