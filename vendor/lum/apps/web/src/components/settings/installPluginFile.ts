import axios from "axios";
import { h } from "vue";
import { ElMessageBox } from "element-plus";
import cliSetup from "../../../../../packages/nodes/libtvImportNode/src/cliSetup.vue";

export function showNodeSetup(type: string, name: string) {
  if (type !== "node" || name !== "libtvImportNode") return;
  void ElMessageBox.alert(h(cliSetup), "首次使用需安装 LibTV 官方 CLI", {
    confirmButtonText: "知道了",
    closeOnPressEscape: true,
  }).catch(() => {});
}

export async function installPluginFile(type: "node" | "tool" | "skill" | "agent" | "ext", file: File, mode: boolean | "createOnly" = false) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error("请选择非空且不超过 20 MB 的插件文件");
  const payload = mode !== "createOnly" && (type === "skill" || type === "agent")
    ? { fileName: file.name, base64: await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(",", 2)[1]!);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      }) }
    : { fileName: file.name, source: await file.text() };
  const url = mode === "createOnly" ? "/api/plugins/create" : `/api/${type === "ext" ? "ext" : `${type}s`}/install`;
  const { data } = await axios.post(url, { ...payload, ...(mode === "createOnly" ? { type } : { force: mode }) }, { headers: { "x-lum-workspace": "1" } });
  if (data.code !== 200) throw new Error(data.message || "安装插件失败");
  const name = data.data?.name;
  if (typeof name !== "string" || !name.trim()) throw new Error("安装接口未返回有效的插件名称");
  if (mode !== "createOnly") showNodeSetup(type, name);
  window.dispatchEvent(new CustomEvent("lum:plugin-installed", { detail: { type, name } }));
  if (type === "ext") window.dispatchEvent(new CustomEvent("lum:ext-updated", { detail: { name } }));
  return name;
}
