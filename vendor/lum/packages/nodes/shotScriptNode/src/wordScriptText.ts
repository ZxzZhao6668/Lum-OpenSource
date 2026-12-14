/** Word 段落经 anydoc 转为 Markdown 后，用于逐镜导入时还原标点的字面值。 */
export function wordScriptText(markdown: string) {
  let fence = "";
  return markdown.split("\n").map(line => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
      return line;
    }
    if (marker) { fence = marker; return line; }
    const tableRow = /^\s*\|.*\|\s*$/.test(line);
    // 表格还需按未转义的竖线分列，保留 \| 和 \\ 供单元格解析时还原。
    return line.replace(/\\([\\[\]#*_`~|.>)+=!-])/g, (escaped, char: string) =>
      tableRow && (char === "|" || char === "\\") ? escaped : char);
  }).join("\n");
}
