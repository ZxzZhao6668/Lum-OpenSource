import { Router } from "express";
import providerSource from "@lum/providers/media/a7w" with { type: "text" };
import { error, success } from "@/lib/responseFormat";
import { t } from "@/lib/i18n";
import u from "@/utils";

export default Router().post("/", async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  res.set("Cache-Control", "no-store");
  if (!u.a7wAccount.savedApiKey()) return res.status(401).json(error(t`请先在 Lum 中绑定 A7W API Key`, null, 401));
  const source = String(providerSource);
  const current = await u.mediaProvider.getMediaProvider("a7w").catch(cause => {
    if (cause?.status === 404) return undefined;
    throw cause;
  });
  if (current) {
    if (current.source.replaceAll("\r\n", "\n") !== source.replaceAll("\r\n", "\n")) {
      return res.status(409).json(error(t`已存在同名 A7W 供应商，请在媒体模型中检查现有配置`, null, 409));
    }
  } else {
    await u.mediaProvider.addMediaProvider(source);
  }
  return res.json(success({ installed: true }));
});
