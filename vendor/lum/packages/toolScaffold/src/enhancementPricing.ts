import type { EnhancementCapabilities } from "@lum/providers";

export function hasDirectEnhancementPricing(capabilities?: Pick<EnhancementCapabilities, "unitPricing" | "routePricing" | "outputPresets">) {
  return !!(capabilities?.unitPricing || (capabilities?.routePricing && capabilities.outputPresets?.length));
}

export function enhancementShortEdgeFits(cap: Pick<EnhancementCapabilities, "dimensionMultiple" | "maxWidth" | "maxHeight" | "maxPixels" | "maxScale">,
  source: { width: number; height: number }, shortEdge: number) {
  const inputShort = Math.min(source.width, source.height);
  const multiple = cap.dimensionMultiple ?? 1;
  if (inputShort <= 0 || shortEdge < inputShort || shortEdge % multiple) return false;
  const scale = shortEdge / inputShort;
  const width = Math.round(source.width * scale / multiple) * multiple;
  const height = Math.round(source.height * scale / multiple) * multiple;
  return width >= source.width && height >= source.height && width <= cap.maxWidth && height <= cap.maxHeight && width * height <= cap.maxPixels
    && width / source.width <= cap.maxScale && height / source.height <= cap.maxScale
    && Math.abs(width * source.height - height * source.width) <= Math.max(source.width, source.height);
}

export function enhancementRouteRate(pricing: NonNullable<EnhancementCapabilities["routePricing"]>, source: { width: number; height: number }, presetId: string) {
  const pixels = source.width * source.height;
  if (!(source.width > 0 && source.height > 0 && Number.isSafeInteger(pixels))) return;
  const target = pricing.sourceTiers.find(tier => tier.id === presetId);
  let input: typeof target;
  for (const tier of pricing.sourceTiers) {
    if (pixels >= tier.minPixels && (!input || tier.minPixels > input.minPixels)) input = tier;
  }
  if (!input || !target || target.minPixels <= input.minPixels || !Object.hasOwn(pricing.rates, input.id)) return;
  const row = pricing.rates[input.id];
  if (row && Object.hasOwn(row, presetId)) return row[presetId];
}
