import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { getMcpModelTools } from "@/utils/mcp/servers";

export default Router().get("/", localModelSettings, validateFields({serverId: z.uuid()}, "query"), async (req, res) => {
  const tools = await getMcpModelTools(req.query.serverId as string);
  res.json(success(tools.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema }))));
});
