// Published OFA-Sys checkpoints. Both distribution sources carry the same SHA-256.
const releases = [
  { id: "rn50", label: "RN50 · 轻量版", arch: "RN50", repo: "chinese-clip-rn50", fileName: "clip_cn_rn50.pt", bytes: 308316425, sha256: "b196ee3ee528b70be1158ab1aafb1d2f1c801ad2d9ffb3bae31b0d305f82fc88" },
  { id: "vitBase16", label: "ViT-B/16 · 基础版", arch: "ViT-B-16", repo: "chinese-clip-vit-base-patch16", fileName: "clip_cn_vit-b-16.pt", bytes: 753196934, sha256: "5997ef32c50de18f3ac06eb5d746c324a639053c3bed8f2986f97ebb22b2ecde" },
  { id: "vitLarge14", label: "ViT-L/14 · 大型版", arch: "ViT-L-14", repo: "chinese-clip-vit-large-patch14", fileName: "clip_cn_vit-l-14.pt", bytes: 1625135766, sha256: "26a0d4ac248fcea33e8c1e32c22a80def0fe9b1770b429129dfcc04bcd978d28" },
];

export const clipModels = releases.map(model => ({
  ...model,
  urls: [
    `https://www.modelscope.cn/models/AI-ModelScope/${model.repo}/resolve/master/${model.fileName}`,
    `https://huggingface.co/OFA-Sys/${model.repo}/resolve/main/${model.fileName}`,
  ],
}));
