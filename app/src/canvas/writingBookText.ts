import type {ScriptBlock} from '../script/editor';
import {DOCUMENT_LIMITS} from '../writing/documentStore';

// 先保留未变的头尾和移动的原行，再为修改行复用原来的格式、段落和场次 ID。
function align<T extends {text:string}>(rows:T[], lines:string[]) {
  const result = new Array<T | undefined>(lines.length);
  let start = 0, end = rows.length, last = lines.length;
  while (start < end && rows[start].text === lines[start]) {
    result[start] = rows[start];
    start++;
  }
  while (end > start && last > start && rows[end-1].text === lines[last-1]) result[--last] = rows[--end];
  const available = new Map<string,T[]>();
  const used = new Set<T>();
  for (let i = end - 1; i >= start; --i) {
    const row = rows[i];
    if (!available.has(row.text)) available.set(row.text,[]);
    available.get(row.text)!.push(row);
  }
  for (let i = start; i < last; ++i) {
    const exact = available.get(lines[i])?.pop();
    if (exact) {result[i] = exact; used.add(exact);}
  }
  let pos = start;
  for (let i = start; i < last; ++i) {
    if (result[i]) continue;
    while (pos < end && used.has(rows[pos])) pos++;
    if (pos < end) result[i] = rows[pos++];
  }
  return result;
}

export function scriptBlocks(source:ScriptBlock[], text:string):ScriptBlock[] {
  if (!text) return [];
  if (text.length > DOCUMENT_LIMITS.totalText + DOCUMENT_LIMITS.blocks) throw Error('本章超过 200 万字，请拆分章节。');
  const lines = text.split('\n');
  if (lines.length > DOCUMENT_LIMITS.blocks || lines.some(line => line.length > DOCUMENT_LIMITS.blockText)) {
    throw Error('每章最多 1 万段，每段不超过 10 万字。请拆分过长的内容。');
  }
  // 旧编辑器的段内换行也显示为 \n，未拆开的连续片段应回到同一个原始块。
  const fragments = source.flatMap(block => block.text.split(/\r\n?|\n/).map(text => ({block,text})));
  const assigned = align(fragments,lines);
  const blocks:ScriptBlock[] = [];
  const reused = new Set<string>();
  for (const [i,line] of lines.entries()) {
    const old = assigned[i]?.block;
    if (old && assigned[i-1]?.block === old) {
      blocks[blocks.length-1].text += '\n' + line;
    } else if (old && !reused.has(old.id)) {
      reused.add(old.id);
      blocks.push({...old,text:line});
    } else {
      const heading = /^(?:\d+[.、]\s*)?(?:内外景|内景|外景|内外|内|外|INT\.?|EXT\.?)[：:\s]/i.test(line.trim());
      blocks.push({id:crypto.randomUUID(),type:heading ? 'scene' : 'action',text:line});
    }
  }
  return blocks;
}

const paragraph = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|TR)$/;
function outlineRows(html:string) {
  const inert = document.createElement('template');
  inert.innerHTML = html;
  const result:{text:string; node:Node}[] = [];
  let group:Node | undefined;
  for (const child of [...inert.content.childNodes]) {
    if (paragraph.test(child.nodeName)) {group = undefined;continue;}
    if (!group) {
      group = inert.content.ownerDocument.createElement('p');
      inert.content.insertBefore(group,child);
    }
    group.appendChild(child);
  }
  for (const node of inert.content.childNodes) {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('script,style,noscript,template,iframe,object,embed').forEach(el => el.remove());
    copy.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
    copy.querySelectorAll('p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr').forEach(el => el.append('\n'));
    result.push({text:(copy.textContent ?? '').replace(/\r\n?/g,'\n').replace(/\n$/,''),node});
  }
  return result;
}

export function readOutline(html:string) {
  return outlineRows(html).map(row => row.text).join('\n');
}

export function editOutline(html:string,text:string) {
  const rows = outlineRows(html);
  const lines = text.split('\n');
  const assigned = align(rows,lines);
  const template = document.createElement('template');
  for (const [i,line] of lines.entries()) {
    const original = assigned[i];
    const node = original?.node ?? template.content.ownerDocument.createElement('p');
    if (original?.text !== line) {
      if (original && original.text === node.textContent) {
        // 对有行内样式的段落，只替换实际改变的文字，保留周边的加粗、斜体等。
        const old = original.text;
        let start = 0, end = old.length, stop = line.length;
        while (start < end && line[start] === old[start]) start++;
        while (end > start && stop > start && line[stop-1] === old[end-1]) {end--;stop--;}
        const walker = template.content.ownerDocument.createTreeWalker(node,NodeFilter.SHOW_TEXT);
        let offset = 0, inserted = false;
        for (let leaf = walker.nextNode() as Text|null; leaf; leaf = walker.nextNode() as Text|null) {
          const next = offset + leaf.length;
          if (next >= start && offset <= end) {
            leaf.replaceData(Math.max(0,start-offset), Math.min(end,next)-Math.max(start,offset), inserted ? '' : line.slice(start,stop));
            inserted = true;
          }
          offset = next;
        }
        if (!inserted) node.textContent = line;
      } else node.textContent = line;
    }
    template.content.appendChild(node);
  }
  if (readOutline(template.innerHTML) !== text) throw Error('大纲排版较复杂，无法安全保存。请先下载备份，原稿未改动。');
  return template.innerHTML;
}
