import { Router } from "express";
import { parse } from "@babel/parser";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const requestedUse = z.enum(["图片生成", "视频生成", "音频生成", "视频编辑", "视频增强"]);
const inputSchema = z.strictObject({
  source: z.string().min(1).max(2 * 1024 * 1024),
  generated: z.boolean().optional(),
  targets: z.array(requestedUse).max(5).optional(),
});

function declaredServiceOrigins(source: string) {
  const origins = new Set<string>();
  const module = parse(source, { sourceType: "module", plugins: ["typescript"] });
  for (const item of module.program.body) {
    if (item.type !== "VariableDeclaration" || item.kind !== "const") continue;
    for (const binding of item.declarations) {
      if (binding.id.type !== "Identifier" || !/^(?:api_?(?:base(?:_?url)?|url|endpoint)|base_?url)$/i.test(binding.id.name) || binding.init?.type !== "StringLiteral") continue;
      try {
        const url = new URL(binding.init.value);
        if (["http:", "https:"].includes(url.protocol)) origins.add(url.origin);
      } catch { /* Relative endpoints do not identify an API host. */ }
    }
  }
  return [...origins];
}

export default Router().post("/", validateFields(inputSchema.shape), (req, res) => {
  u.mcpControl.assertAppRequest(req);
  const { source, generated, targets } = inputSchema.parse(req.body);
  const provider = u.mediaProvider.validateMediaProviderSource(source, generated);
  if (generated && targets?.length) {
    const uses = new Set<string>(provider.models.map(model => {
      if (model.type === "video" && model.operation === "upscale") return "视频增强";
      if (model.type === "video" && model.operation === "edit") return "视频编辑";
      return ({ image: "图片生成", video: "视频生成", audio: "音频生成", text: "文本" })[model.type];
    }));
    const missing = targets.filter(target => !uses.has(target));
    if (missing.length) throw Object.assign(new Error("适配文件缺少已选择的画布功能：" + missing.join("、") + "。请核对接口资料和模型 operation。"), { status: 422 });
  }
  res.set("Cache-Control", "no-store").json(success(generated ? { ...provider, declaredServiceOrigins: declaredServiceOrigins(source) } : provider));
});
