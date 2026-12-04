import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { localModelSettings } from "@/utils/mcp/localSettings";
import { geminiInstallStatus } from "@/utils/mcp/geminiInstaller";

export default Router().get("/", localModelSettings, (_req, res) => res.json(success(geminiInstallStatus())));
