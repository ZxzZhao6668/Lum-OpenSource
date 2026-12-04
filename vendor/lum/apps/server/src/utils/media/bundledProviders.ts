import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { readFile, writeAtomic } from "@lum/file";
import { installNewBuiltins } from "@/utils/plugins/initialize";

export const bundledMediaProviderFiles = ["a7w.ts", "a7wSeedance25.ts"] as const;

// Refresh the unmodified distribution file on upgrade; user edits and intentionally removed files stay user-owned.
export async function installBundledMediaProviders(directory: string, sourceDirectory: string) {
  await installNewBuiltins(directory, sourceDirectory, bundledMediaProviderFiles);
  const name = "a7wSeedance25.ts";
  const target = resolve(directory, name);
  const installed = await readFile(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!installed || createHash("sha256").update(installed).digest("hex") !== "501974a97caed417bddfd35c830819e3049458bcecc77a69310f12cb4d26d6c3") return;
  const update = await readFile(resolve(sourceDirectory, name));
  if (!installed.equals(update)) await writeAtomic(target, update);
}
