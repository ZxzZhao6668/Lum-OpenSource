export function formatMediaBatchPrice(unit: string, count: number) {
  if (count === 1) return unit;
  if (unit.endsWith("/批")) return `${unit}（最多 ${count} 批）`;
  const match = unit.match(/^(\d+(?:\.\d+)?)\s*(点|元|积分)(起)?$/);
  return match ? `${Number((Number(match[1]) * count).toFixed(6))} ${match[2]}${match[3] ?? ""}（${count} 张）` : `${count} × ${unit}`;
}
