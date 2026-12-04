import type { BoardProject, BoardShot } from "./boardProject";

const sourceBatchLimit = 12000;
const sourceBatchBlocks = 12;
const sourceNameLimit = 120;
const sourceBreakWindow = 500;

export function storyText(shot?: BoardShot) {
  return shot ? [shot.prompt, ...shot.segments.flatMap(frame => [frame.scene, frame.dialogue])].filter(Boolean).join("\n") : "";
}

function codePointBoundary(text: string, end: number) {
  const before = text.charCodeAt(end - 1);
  const after = text.charCodeAt(end);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff ? end - 1 : end;
}

function sourceName(name: string) {
  const text = name.trim().replace(/\s+/gu, " ");
  return text.slice(0, codePointBoundary(text, sourceNameLimit));
}

function sourceBodyEnd(text: string, start: number, capacity: number) {
  const end = Math.min(start + capacity, text.length);
  if (end === text.length) return end;
  const windowStart = Math.max(start, end - sourceBreakWindow);
  const tail = text.slice(windowStart, end);
  const breakAt = Math.max(tail.lastIndexOf("\n"), tail.lastIndexOf("。"), tail.lastIndexOf("；"));
  return breakAt >= 0 ? windowStart + breakAt + 1 : codePointBoundary(text, end);
}

export function boardAssetSource(project: BoardProject) {
  const chunks: string[] = [];
  let batch = "";
  let batchBlocks = 0;
  let sceneCount = 0;
  let shotCount = 0;

  function append(block: string) {
    if (batch && (batch.length + 2 + block.length > sourceBatchLimit || batchBlocks === sourceBatchBlocks)) {
      chunks.push(batch);
      batch = "";
      batchBlocks = 0;
    }
    batch += batch ? "\n\n" + block : block;
    batchBlocks++;
  }

  for (const episode of project.episodes) {
    for (const scene of episode.scenes) {
      const previousShotCount = shotCount;
      const context = `剧集：${sourceName(episode.name)}；场次：${sourceName(scene.name)}`;
      for (const shot of scene.shots) {
        const text = storyText(shot).trim();
        if (!text) continue;
        shotCount++;
        const heading = `${context}；镜头：${sourceName(shot.name)}\n`;
        const capacity = sourceBatchLimit - heading.length;
        // ACT: 优先保留整镜，超长镜头再按句尾拆分，并让每段保有场次与镜头上下文。
        let start = 0;
        while (start < text.length) {
          const end = sourceBodyEnd(text, start, capacity);
          append(heading + text.slice(start, end));
          start = end;
        }
      }
      if (shotCount > previousShotCount) sceneCount++;
    }
  }
  if (batch) chunks.push(batch);
  return chunks.length ? { chunks, sceneCount, shotCount } : undefined;
}
