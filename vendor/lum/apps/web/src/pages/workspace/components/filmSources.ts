import { composeScriptMarkdown, normalizeScriptDocument } from "@lum/node-shared/scriptDocument";
import { normalizeShotDocument, shotsMarkdown } from "@lum/node-shot-script/shotData";
import { markdownDom } from "@lum/node-text/markdownContent";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import type { DocumentNode, DocumentNodeOptions } from "../panels/canvas/canvasFiles";
import { entryLabels } from "../panels/storyboard/boardAssetCatalog";
import { readBoardProjects, type BoardProject } from "../panels/storyboard/boardProject";
import { composeBoardVideoPrompt } from "../panels/storyboard/boardTimelineModel";

export type FilmSource = {
  id: string;
  label: string;
  kind: "剧本" | "脚本" | "文本" | "故事板";
  read: (signal: AbortSignal) => Promise<string>;
};

type ReadNodes = (directory: string, options?: DocumentNodeOptions) => Promise<DocumentNode[]>;
const nodeKinds = new Map<string, FilmSource["kind"]>([
  ["remote-scriptNode", "剧本"], ["remote-shotScriptNode", "脚本"], ["remote-textNode", "文本"],
]);

function plainText(markdown: string) {
  // 只取可见文字，保留对白换行与表格列间距，不解析图片资源。
  const dom = markdownDom(markdown);
  for (const link of dom.querySelectorAll("a")) if (link.textContent === link.getAttribute("href")) link.remove();
  for (const br of dom.querySelectorAll("br")) br.replaceWith("\n");
  for (const block of dom.querySelectorAll("p,div,li,blockquote,pre,h1,h2,h3,h4,h5,h6")) block.after("\n");
  for (const row of dom.querySelectorAll("tr")) row.replaceWith([...row.cells].map(cell => cell.textContent?.trim()).join(" · ") + "\n");
  return (dom.textContent ?? "")
    .replace(/data:(?:image|video|audio)\/\S+/gi, "")
    .replace(/\b(?:blob:)?(?:(?:https?|ftp|file):\/\/|www\.|assets[\\/]|[a-z]:[\\/])[^\s，。；！？）】]+/gi, "")
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function storyboardText(project: BoardProject, override?: string) {
  const parts = [project.synopsis.trim()];
  const style = override || project.stylePrompt.trim();
  if (style) parts.push("作品风格 · " + style);
  for (const asset of project.assetCatalog ?? []) {
    if (asset.kind !== "character" && asset.kind !== "scene" && asset.kind !== "prop") continue;
    const label = asset.kind === "scene" ? "场景" : entryLabels[asset.kind];
    const details = [asset.name.trim(), asset.prompt.trim(), asset.sceneScale?.anchors.trim()].filter(Boolean);
    if (details.length) parts.push(label + "：" + details.join(" · "));
  }
  for (const episode of project.episodes) {
    for (const scene of episode.scenes) {
      const shots = scene.shots.map(shot => {
        const body = composeBoardVideoPrompt(shot) || shot.imagePrompt?.trim();
        return body ? [shot.name, body].join("\n") : "";
      }).filter(Boolean);
      if (shots.length) parts.push([episode.name, scene.name].join(" · "), scene.openingBlocking?.trim() ?? "", ...shots);
    }
  }
  const body = parts.filter(Boolean).join("\n\n");
  return body ? plainText(project.title + "\n\n" + body) : "";
}

async function readCanvasText(directory: string, readNodes: ReadNodes, node: DocumentNode, signal: AbortSignal) {
  signal.throwIfAborted();
  const { canvasPath, nodeId, nodeType } = node;
  if (!nodeId || /[\\/:\x00-\x1f]/.test(nodeId) || nodeId === "." || nodeId === "..") throw Error("节点标识无效");
  const items = await readNodes(directory, { canvasPath, textNodeId: nodeId, signal });
  signal.throwIfAborted();
  const item = items.find(candidate => candidate.canvasPath === canvasPath && candidate.nodeId === nodeId && candidate.nodeType === nodeType);
  if (!item) throw Error("来源节点已移动或删除，请重新选择。");
  const kind = nodeKinds.get(nodeType ?? "");
  let markdown = item.textOutput;
  if (markdown === undefined || item.fileSnapshot !== undefined) {
    const name = kind === "剧本" ? "script.json" : kind === "脚本" ? "shots.json" : "content.md";
    const snapshot = item.fileSnapshot ?? (await useWorkspaceFiles(directory).readTextSnapshot("assets/" + nodeId + "/" + name, { signal })).text;
    signal.throwIfAborted();
    if (kind === "剧本") markdown = composeScriptMarkdown(normalizeScriptDocument(JSON.parse(snapshot)));
    else if (kind === "脚本") {
      const doc = normalizeShotDocument(JSON.parse(snapshot));
      markdown = doc.shots.length ? shotsMarkdown(doc) : doc.originalScript ?? "";
    } else markdown = snapshot;
  }
  const text = plainText(markdown);
  return kind === "剧本" && /^《[^\n]*》$/u.test(text) ? "" : text;
}

export async function listFilmSources(
  directory: string, readNodes: ReadNodes, currentWork: BoardProject | undefined, signal: AbortSignal,
  currentStyle?: () => string | undefined,
): Promise<{ sources: FilmSource[]; warnings: string[] }> {
  signal.throwIfAborted();
  const warnings: string[] = [], sources: FilmSource[] = [];
  let skipped = 0;
  const [canvas, boards] = await Promise.allSettled([
    Promise.resolve().then(() => readNodes(directory, { signal, onError: () => { skipped++; } })),
    readBoardProjects(directory, signal),
  ]);
  signal.throwIfAborted();
  if (canvas.status === "rejected") warnings.push("未能读取画布列表，请检查项目目录后重试。");
  else {
    if (skipped) warnings.push("有 " + skipped + " 个文件或目录无法读取，已跳过。");
    for (const node of canvas.value) {
      const kind = nodeKinds.get(node.nodeType ?? "");
      if (!kind) continue;
      const name = node.canvasPath.split("/").at(-1)!.replace(/\.json$/i, "");
      const title = node.label === node.nodeId ? "未命名" + kind : node.label;
      sources.push({
        id: JSON.stringify(["canvas", node.canvasPath, node.nodeId]), label: name + " · " + title, kind,
        read: signal => readCanvasText(directory, readNodes, node, signal),
      });
    }
  }
  if (boards.status === "rejected") warnings.push("未能读取已保存的故事板，请检查分镜作品文件。");
  const works = boards.status === "fulfilled" ? boards.value.filter(work => work.id !== currentWork?.id) : [];
  if (currentWork) works.unshift(currentWork);
  for (const work of works) {
    sources.push({
      id: JSON.stringify(["board", work.id]), label: work.title, kind: "故事板",
      async read(signal) {
        signal.throwIfAborted();
        return storyboardText(work, currentStyle?.());
      },
    });
  }
  const counts = new Map<string, number>();
  for (const source of sources) {
    const key = source.kind + source.label;
    const number = (counts.get(key) ?? 0) + 1;
    counts.set(key, number);
    if (number > 1) source.label += "（" + number + "）";
  }
  return { sources, warnings };
}
