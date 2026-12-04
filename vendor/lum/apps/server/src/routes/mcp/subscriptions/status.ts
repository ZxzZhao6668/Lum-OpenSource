import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { subscriptionStatus } from "@/utils/mcp/subscriptions";

export default Router().post("/", localModelSettings, async (_req, res) => res.json(success(await subscriptionStatus())));
