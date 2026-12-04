import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { removeMcpModelBinding } from "@/utils/mcp/modelBindings";

export default Router().post("/", localModelSettings, validateFields({id: z.uuid()}), (req, res) => {
  removeMcpModelBinding(req.body.id);
  res.json(success(null));
});
