import { computed, inject, nextTick } from "vue";
import { useNode, useVueFlow, type Edge, type Node } from "@vue-flow/core";

export interface ImportGraph {
  nodes: { id: string; kind: string; title?: string; text?: string; hasGenerationSettings?: boolean; parentId?: string; width?: number; height?: number; media?: { path: string; mimeType: string }; x?: number; y?: number }[];
  edges: { source: string; target: string }[];
}

function localMedia(input: ImportGraph["nodes"][number], kind: string) {
  const media = input.media;
  if (!media || !["audio", "video", "image"].includes(kind) || !media.mimeType.startsWith(kind + "/")) return;
  if (!media.path || /[:\\?#%\u0000-\u001f]/.test(media.path) || media.path.split("/").some(part => !part || part === "." || part === "..")) return;
  return media;
}

async function signatureHash(signature: unknown) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(signature)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

interface MissingMedia {
  sourceId: string;
  id: string;

}

const mappings = [
  { kind: "group", output: "", accepts: [] },
  { kind: "text", output: "text", accepts: ["text", "video", "image"] },
  { kind: "image", output: "image", accepts: ["image"] },
  { kind: "video", output: "video", accepts: [] },
  { kind: "audio", output: "audio", accepts: [] },
  { kind: "imageGeneration", output: "image", accepts: ["text", "image"] },
  { kind: "videoGeneration", output: "video", accepts: ["text", "image", "video", "audio"] },
  { kind: "audioGeneration", output: "audio", accepts: ["text", "image", "audio"] },
];

export function useImportGraph() {
  const { node } = useNode();
  const flow = useVueFlow();
  const batch = inject<(action: () => Promise<void>) => Promise<void>>("batchCanvasHistory");
  const persistence = inject<() => { save: () => Promise<void> } | undefined>("nodePersistence");
  const isActive = inject("nodeCanvasActive", () => true);
  let importing = false;

  function plan(graph: ImportGraph) {
    const mapped = new Map<string, { input: ImportGraph["nodes"][number]; mapping: typeof mappings[number] }>();
    const unsupportedKinds = new Set<string>();
    const incoming = new Set(graph.edges.map(edge => edge.target));
    let convertedTextNodes = 0;
    let emptyMediaNodes = 0;
    for (const input of graph.nodes) {
      const kind = input.kind.replace(/^remote-/i, "").replace(/node$/i, "").toLowerCase();
      const media = ["image", "video", "audio"].includes(kind);
      const generation = media && (input.hasGenerationSettings || !!input.text?.trim() || incoming.has(input.id));
      const textConversion = ["script", "storyboard"].includes(kind) && !!input.text?.trim();
      let destination = kind;
      if (generation) destination = kind + "generation";
      else if (kind === "prompt" || textConversion) destination = "text";
      const mapping = mappings.find(item => item.kind.toLowerCase() === destination);
      if (!mapping || !flow.nodeTypes?.value?.[mapping.kind === "group" ? "canvasGroup" : `remote-${mapping.kind}Node`]) unsupportedKinds.add(input.kind);
      else if (input.id && !mapped.has(input.id)) {
        mapped.set(input.id, { input, mapping });
        if (media && !generation && !localMedia(input, mapping.output)) emptyMediaNodes++;
        if (textConversion) convertedTextNodes++;
      }
    }
    const seen = new Set<string>();
    const audioMediaInputs = new Set<string>();
    const edges = graph.edges.filter(({ source, target }) => {
      const a = mapped.get(source);
      const b = mapped.get(target);
      const key = JSON.stringify([source, target]);
      if (!a || !b || source === target || !b.mapping.accepts.includes(a.mapping.output) || seen.has(key)) return false;
      if (b.mapping.kind === "audioGeneration" && ["image", "audio"].includes(a.mapping.output)) {
        if (audioMediaInputs.has(target)) return false;
        audioMediaInputs.add(target);
      }
      seen.add(key);
      return true;
    });
    return { mapped, edges, stats: { filledMedia: 0, addedNodes: mapped.size, addedEdges: edges.length, skippedNodes: graph.nodes.length - mapped.size,
      skippedEdges: graph.edges.length - edges.length, emptyMediaNodes, convertedTextNodes, unsupportedKinds: [...unsupportedKinds] } };
  }

  async function hashes({mapped, edges}: ReturnType<typeof plan>) {
    const signature = [
      [...mapped.values()].map(({ input, mapping }) => [input.id, mapping.kind, input.title || "", input.text || "", input.x, input.y, input.parentId, input.width, input.height, localMedia(input, mapping.output)?.path, localMedia(input, mapping.output)?.mimeType]),
      edges.map(({ source, target }) => [source, target]).sort(([a, b], [c, d]) => a.localeCompare(c) || b.localeCompare(d)),
    ];
    const [rows, links] = signature;
    const [key, legacyKey, emptyLegacyKey] = await Promise.all([
      signatureHash([rows.map(row => row.slice(0, -2)), links]),
      signatureHash(signature),
      signatureHash([rows.map(row => [...row.slice(0, -2), null, null]), links]),
    ]);
    return [key,legacyKey,emptyLegacyKey] as const;
  }
  function destinationOf(entry:MissingMedia) {
    const target = entry?.id && flow.findNode(entry.id);
    if (!target || target.data.libtvMediaOwner!==node.id || target.data.libtvMediaSource!==entry.sourceId) return;
    const match = mappings.find(m=>target.type==="remote-"+m.kind+"Node");
    if (!match || !["image","audio","video"].includes(match.output) || target.data.outputs?.[match.output]?.value?.url) return;
    return target;
  }
  const pending = computed(()=>Object.values<MissingMedia[]>(node.data.libtvMissingMedia || {}).flatMap(list=>
    !Array.isArray(list) ? [] : list.flatMap(entry=>{
      const target=destinationOf(entry);
      return target ? [{id:target.id, title:target.data.label || entry.sourceId}] : [];
    })));
  async function mediaPlan(graph:ImportGraph) {
    const mapping = plan(graph);
    const keys = await hashes(mapping);
    if (!isActive() || flow.findNode(node.id)!==node) throw Error("画布已切换");
    const known:string[] = node.data.libtvImported || [];
    const repeat = keys.some(key=>known.includes(key));
    const missing: MissingMedia[] = node.data.libtvMissingMedia?.[keys[0]] || [];
    const sources = repeat ? missing.flatMap(entry=>{
      const row=mapping.mapped.get(entry.sourceId);
      return row && destinationOf(entry)?.type==="remote-"+row.mapping.kind+"Node" ? [entry.sourceId] : [];
    }) : [...mapping.mapped.values()].filter(row=>["image","audio","video"].includes(row.mapping.output)).map(row=>row.input.id);
    return {repeat, ids:new Set(sources)};
  }

  async function importGraph(graph: ImportGraph, ownerId = node.id) {
    const context = persistence?.();
    if (!batch || !context || flow.findNode(ownerId) !== node) throw new Error("当前画布尚未就绪");
    if (importing) throw new Error("正在导入工作流");
    importing = true;
    try {
      const { mapped, edges, stats } = plan(graph);
      if (!mapped.size) return stats;
      const [key, legacyKey, emptyLegacyKey] = await hashes({ mapped, edges, stats });
      if (!isActive() || flow.findNode(ownerId) !== node) throw new Error("画布已切换");
      const known: string[] = node.data.libtvImported || [];
      if ([key, legacyKey, emptyLegacyKey].some(hash => known.includes(hash))) {
        await batch(async () => {
          const missing: MissingMedia[] = node.data.libtvMissingMedia?.[key] || [];
          const remaining: MissingMedia[] = [];
          for (const entry of missing) {
            const source = mapped.get(entry.sourceId);
            const destination = flow.findNode(entry.id);
            if (!source || !destination || destination.type !== `remote-${source.mapping.kind}Node`
              || destination.data.libtvMediaOwner !== ownerId || destination.data.libtvMediaSource !== entry.sourceId
              || destination.data.outputs?.[source.mapping.output]?.value?.url) continue;
            const media = localMedia(source.input, source.mapping.output);
            if (!media) { remaining.push(entry); continue; }
            destination.data.outputs ??= {};
            destination.data.outputs[source.mapping.output] = { dataType: source.mapping.output.toUpperCase(), value: { url: media.path, mimeType: media.mimeType } };
            stats.filledMedia++;
          }
          if (remaining.length !== missing.length) node.data.libtvMissingMedia = { ...node.data.libtvMissingMedia, [key]: remaining };
          if (!known.includes(key)) node.data.libtvImported = [...known, key];
        });
        await context.save();
        return { ...stats, addedNodes: 0, addedEdges: 0 };
      }
      const ids = new Map([...mapped.keys()].map(id => [id, crypto.randomUUID()]));
      const coords = [...mapped.values()].map(({ input }, i) => ({
        x: Number.isFinite(input.x) ? input.x! : i % 4 * 440,
        y: Number.isFinite(input.y) ? input.y! : Math.floor(i / 4) * 480,
      }));
      const left = coords.reduce((min, point) => Math.min(min, point.x), Infinity);
      const top = coords.reduce((min, point) => Math.min(min, point.y), Infinity);
      const start = flow.getNodes.value.reduce((right, item) => Math.max(right, item.computedPosition.x + (item.dimensions.width || 340)), node.computedPosition.x) + 80;
      const sourceRows = [...mapped.values()];
      const indexById = new Map(sourceRows.map(({ input }, i) => [input.id, i]));
      const parentById = new Map<string, string>();
      for (const { input } of sourceRows) {
        const parent = input.parentId;
        if (!parent || mapped.get(parent)?.mapping.kind !== "group") continue;
        let ancestor: string | undefined = parent;
        while (ancestor && ancestor !== input.id) ancestor = parentById.get(ancestor);
        if (!ancestor) parentById.set(input.id, parent);
      }
      const ordered = new Set<string>();
      for (const { input } of sourceRows) {
        const chain: string[] = [];
        let id: string | undefined = input.id;
        while (id && !ordered.has(id)) {
          chain.push(id);
          id = parentById.get(id);
        }
        for (const member of chain.reverse()) ordered.add(member);
      }
      const nodes: Node[] = [...ordered].map(sourceId => {
        const { input, mapping } = mapped.get(sourceId)!;
        const point = coords[indexById.get(sourceId)!];
        const parent = parentById.get(sourceId);
        const origin = parent ? coords[indexById.get(parent)!] : { x: left - start, y: top - node.computedPosition.y };
        const position = { x: point.x - origin.x, y: point.y - origin.y };
        const base = { id: ids.get(sourceId)!, position, ...(parent ? { parentNode: ids.get(parent)!, expandParent: false } : {}) };
        if (mapping.kind === "group") {
          const width = Number.isFinite(input.width) && input.width! > 0 ? input.width : 640;
          const height = Number.isFinite(input.height) && input.height! > 0 ? input.height : 480;
          return { ...base, type: "canvasGroup", connectable: false, style: { width: `${width}px`, height: `${height}px` },
            data: { label: input.title || "分组" } };
        }
        const media = localMedia(input, mapping.output);
        const text = input.text || "";
        // Text nodes render Markdown. Keep imported embed syntax visible without loading referenced media.
        const documentText = text.replaceAll("<", "&lt;").replace(/!(?=\[)/g, "&#33;");
        const data = mapping.kind === "text" ? { textSnapshot: documentText, outputs: { text: { dataType: "STRING", value: documentText } } }
          : mapping.kind.endsWith("Generation") ? { prompt: text, promptModel: text.split("\n").map(line => [{ type: "Write", text: line }]) } : {};
        return { ...base, type: `remote-${mapping.kind}Node`,
          data: { ...data, ...(media ? { outputs: { [mapping.output]: { dataType: mapping.output.toUpperCase(), value: { url: media.path, mimeType: media.mimeType } } } } : {}), ...(input.title ? { label: input.title } : {}) } };
      });
      const connections: Edge[] = edges.map(({ source, target }) => ({
        id: crypto.randomUUID(), source: ids.get(source)!, target: ids.get(target)!,
        sourceHandle: mapped.get(source)!.mapping.output, targetHandle: "in",
      }));
      await batch(async () => {
        try {
          flow.addNodes(nodes);
          await nextTick();
          if (!isActive() || flow.findNode(ownerId) !== node) throw new Error("画布已切换");
          if (nodes.some(item => !flow.findNode(item.id))) throw new Error("画布未接收全部节点");
          flow.addEdges(connections);
          await nextTick();
          if (!isActive() || flow.findNode(ownerId) !== node) throw new Error("画布已切换");
          const actualEdges = new Set(flow.edges.value.map(edge => edge.id));
          stats.addedEdges = connections.filter(edge => actualEdges.has(edge.id)).length;
          stats.skippedEdges = graph.edges.length - stats.addedEdges;
          const missing: MissingMedia[] = [];
          for (const { input, mapping } of mapped.values()) {
            if (!["image", "audio", "video"].includes(mapping.output) || localMedia(input, mapping.output)) continue;
            const destination = flow.findNode(ids.get(input.id)!)!;
            destination.data.libtvMediaOwner = ownerId;
            destination.data.libtvMediaSource = input.id;
            missing.push({ sourceId: input.id, id: destination.id });
          }
          if (missing.length) node.data.libtvMissingMedia = { ...node.data.libtvMissingMedia, [key]: missing };
          node.data.libtvImported = [...(node.data.libtvImported || []), key];
        } catch (error) {
          flow.removeEdges(connections.map(edge => edge.id));
          flow.removeNodes(nodes.map(item => item.id), true, false);
          throw error;
        }
      });
      await context.save();
      await nextTick();
      const visibleIds = nodes.map(item => item.id).filter(id => flow.findNode(id));
      if (visibleIds.length && isActive() && flow.findNode(ownerId) === node) {
        flow.updateNodeInternals(visibleIds);
        await flow.fitView({ nodes: visibleIds, padding: 0.2, maxZoom: 1, duration: 0 });
      }
      return stats;
    } finally { importing = false; }
  }

  return { mediaPlan, pending, previewGraph: (graph: ImportGraph) => plan(graph).stats, importGraph };
}
