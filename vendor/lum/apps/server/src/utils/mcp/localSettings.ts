import type { RequestHandler } from "express";
import { error } from "@/lib/responseFormat";
import { isLocalWorkspaceRequest } from "@/utils/workspace";

export const localModelSettings: RequestHandler = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!isLocalWorkspaceRequest(req)) {
    res.status(403).json(error("请从本机 Lum 管理模型连接。", null, 403));
    return;
  }
  next();
};
