import { seedanceImageBytesLimit, seedanceReferenceImageDimensionIssues, seedanceReferenceImageIssues } from "@lum/node-shared/mediaTypes";

function invalid(message: string): never {
  throw Object.assign(new Error(message), { status: 400 });
}

export async function prepareVideoReferenceImage(bytes: Buffer, name: string, seedance: boolean, maxBytes: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const metadata = await new Bun.Image(bytes).metadata().catch(() => undefined);
  signal?.throwIfAborted();
  if (!metadata?.width || !metadata.height) invalid("无法读取参考图宽高，请更换有效图片");
  if (seedance) {
    const issues = seedanceReferenceImageDimensionIssues(metadata);
    if (issues.length) invalid(`${metadata.width} × ${metadata.height} px，${issues.join("、")}`);
  }

  const limit = seedance ? seedanceImageBytesLimit : maxBytes;
  let jpeg: Buffer | undefined = metadata.format === "jpeg" ? bytes : undefined;
  if (!jpeg || jpeg.length > limit) {
    try {
      for (const quality of [95, 90, 86, 82]) {
        jpeg = await new Bun.Image(bytes).jpeg({ quality }).buffer();
        signal?.throwIfAborted();
        if (jpeg.length <= limit) break;
      }
    } catch {
      signal?.throwIfAborted();
      invalid("无法转换为 JPG，请选择可正常打开的图片");
    }
    const converted = jpeg && await new Bun.Image(jpeg).metadata().catch(() => undefined);
    signal?.throwIfAborted();
    if (!converted || converted.width !== metadata.width || converted.height !== metadata.height) {
      invalid("JPG 转换无法保持原图宽高，请更换参考图");
    }
  }
  if (!jpeg?.length) invalid("JPG 转换结果为空");
  if (seedance) {
    const issues = seedanceReferenceImageIssues({ ...metadata, sizeBytes: jpeg.length });
    if (issues.length) invalid(`JPG 检查未通过：${issues.join("、")}`);
  } else if (jpeg.length > limit) {
    invalid("JPG 参考图不能超过 100 MB");
  }
  return { type: "base64" as const, data: jpeg.toString("base64"), mimeType: "image/jpeg",
    name: name.replace(/\.[^./\\]+$/u, "") + ".jpg" };
}
