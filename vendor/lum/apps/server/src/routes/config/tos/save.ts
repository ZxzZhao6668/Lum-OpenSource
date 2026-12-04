import { Router } from "express";
import u from "@/utils";
import { success } from "@/lib/responseFormat";

export default Router().post("/", async (req, res) => {
  if (!u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅允许本机 Lum 页面管理 TOS 配置"), { status: 403 });
  res.set("Cache-Control", "no-store").json(success(await u.tosSettings.saveTosSettings(req.body)));
});
