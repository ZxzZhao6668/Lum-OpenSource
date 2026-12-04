import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { validateFields } from "@/lib/middleware";
import { modelBindingInput, saveMcpModelBinding } from "@/utils/mcp/modelBindings";

export default Router().post("/", localModelSettings, validateFields(modelBindingInput.shape), async (req, res) => res.json(success(await saveMcpModelBinding(req.body))));
