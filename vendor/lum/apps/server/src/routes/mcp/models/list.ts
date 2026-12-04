import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { savedMcpModelBindings } from "@/utils/mcp/modelBindings";

export default Router().get("/", localModelSettings, validateFields({serverId: z.uuid().optional()}, "query"), (req, res) =>
  res.json(success(savedMcpModelBindings(req.query.serverId as string | undefined))));
