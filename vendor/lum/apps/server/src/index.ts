import { resolve } from "node:path";
import { createApp } from "./app";
import { appMetadata } from "../../../appMetadata";

const startTime = Date.now();
const realPort = Number((process.env.LUM_SERVER_PORT ?? process.env.TOONFLOW_SERVER_PORT) || 3000);
if (!Number.isInteger(realPort) || realPort < 1 || realPort > 65535) throw new Error("LUM_SERVER_PORT 必须是 1–65535 之间的整数");
// 源码位于 apps/server/src，生产构建位于 build/server，均从文件位置定位根目录。
const fromSource = import.meta.path.endsWith(".ts");
const appDirectory = resolve(import.meta.dirname, fromSource ? "../../.." : "../..");
const dataDirectory = (process.env.LUM_DATA_DIR ?? process.env.TOONFLOW_DATA_DIR) ?? resolve(appDirectory, "data");
const app = await createApp({
  webRoot: resolve(appDirectory, "build/web"),
  appVersion: appMetadata.version,
  dataDirectory,
  toolsRoot: resolve(appDirectory, "build/tools"),
  nodesRoot: resolve(appDirectory, "build/nodes"),
  extRoot: resolve(appDirectory, "build/ext"),
  mediaProvidersRoot: resolve(appDirectory, fromSource ? "packages/providers/src/media" : "build/providers/media"),
  // ACT: 暂不安装内置团队，随团队打包一同恢复。
  // agentsRoot: resolve(appDirectory, "build/agents"),

  skillsRoot: resolve(appDirectory, fromSource ? "packages/skills" : "build/skills"),
});
const { initializeMcpRuntime } = await import("./utils/mcp/runtime");
const { startMobileLinkRuntime } = await import("./utils/mobileLink");
// ACT: 本地集成实例默认仅监听回环地址，不向局域网开放工作区文件接口。
app.listen(realPort, (process.env.LUM_SERVER_HOST ?? process.env.TOONFLOW_SERVER_HOST) || "127.0.0.1", async (error?: Error) => {
  if (error) throw error;
  await initializeMcpRuntime(app, `http://127.0.0.1:${realPort}`, resolve(appDirectory, fromSource ? "packages/mcp/src/stdio.ts" : "build/mcp/stdio.js"));
  await startMobileLinkRuntime(app).catch(error => console.error("设备互联启动失败：", error));
  console.log(`[服务启动成功]: http://localhost:${realPort}`);
  console.log(`[启动耗时]: ${(Date.now() - startTime).toFixed(2)}ms`);
});
