import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { readFile, writeAtomic } from "@lum/file";
import { installNewBuiltins } from "@/utils/plugins/initialize";

export const bundledMediaProviderFiles = ["a7w.ts", "a7wSeedance25.ts", "starcubeTopaz.ts", "valeClouds.ts", "lingjing.ts", "yunwenke.ts"] as const;

// Refresh the unmodified distribution file on upgrade; user edits and intentionally removed files stay user-owned.
export async function installBundledMediaProviders(directory: string, sourceDirectory: string) {
  await installNewBuiltins(directory, sourceDirectory, bundledMediaProviderFiles);
  const previousRevisions = {
    "yunwenke.ts": [
      "8b53e6d8335453f4e967770a32ae5725c6bc7af41beec0498235d4b86ff41b84",
      "60cd78598391e72d9996ddb9bf8db2907565be2f1a75f3916ecebd178c57c1ec",
      "8e16211a6b1bff064ae8e94cb93285e2dce3f96b81ee6107980050e27d4e04d5",
      "366c09ada4ed177aa41d61719c7ebfe27f564848ff07b69c46a380cc6924224a",
    ],
    "lingjing.ts": [
      "b82793646d47302707c7ec7cbf6b5be68b907fe7ede374ff89409e869111444a",
      "c11b80e957f2525fa5dc9c9cbecf052105b83d4eb3aa043028606c61efba496c",
      "61fe4f9d0961dc01867655faed2d0d835c7b6041597a2a473f7567914e44aa43",
    ],
    "valeClouds.ts": [
      "be86fd08fa522b657acd02ab967b6f6f8b9040b09d8432ed82966e75f84d5e8f",
      "92e5e045f8153af8e73b6c67c024b973edff71e505494c3cdd9299b5b2683427",
    ],
    "a7wSeedance25.ts": [
      "94d87af4afaea4508252f2c6ba9cbf328318072f2de833690e5ed6f3168c2122",
      "e52a5ddfcf1261539ae0609f1819221e3a596032e3acd36ba4a3c5bc3811f29a",
      "728a1aa62b8de3da5ee357cbc740736d5348759fd3932c1c64932cb863007b92",
      "501974a97caed417bddfd35c830819e3049458bcecc77a69310f12cb4d26d6c3",
      "52ee1954649741119ec4f93b286d356ece6b29eda36e5249c7d752c5a3b0447e",
      "77d772d56f1bcfd6ae854c1a8ec9cd8034fdb8edf6909d1e1936255ebf69469d",
    ],
    "starcubeTopaz.ts": ["bb8ff811ce7270da1be4be294bffd54cbd89403ef244e60840ab2e85036f039b"],
  };
  for (const [name, previous] of Object.entries(previousRevisions)) {
    const target = resolve(directory, name);
    const installed = await readFile(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!installed || !previous.includes(createHash("sha256").update(installed).digest("hex"))) continue;
    const update = await readFile(resolve(sourceDirectory, name));
    if (!installed.equals(update)) await writeAtomic(target, update);
  }
}
