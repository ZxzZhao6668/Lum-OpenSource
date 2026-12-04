# 在 Lum 画布使用 FlashVSR 视频超分

Lum 1.0.27 的视频节点可以从一段原片新建「视频超分」节点。打开「设置 → 媒体模型」，在「A7W · Seedance 2.5」中填写自己的 A7W API Key。手动安装的供应商文件是 `a7wSeedance25.ts`。

## 在画布上操作

1. 在已有视频的节点选择「超分」。画布建立一个关联原片的新视频节点。
2. 在新节点选择超分模型「FlashVSR」、输出分辨率和码率。默认档按原片宽高各放大 2 倍，固定档由平台按源片画幅输出。码率接受 1 至 20 的整数，默认 10。
3. 查看所选档位的单价后点「开始超分」。Lum 检查并上传当前 MP4，然后提交任务。这个供应商支持时长不超过 30 秒、文件不超过 200 MB 的 MP4。请选与源片尺寸相容的档位。
4. 节点显示上传、提交、上游任务状态和成片下载、校验。平台返回排队或处理中时，节点显示对应阶段。校验通过后，成片可从该节点继续连接下游。

| 档位 | 提交单价 | 最低计费时长 | 查询费用 |
| --- | --- | --- | --- |
| 宽高 2 倍、480P、720P、1080P | 8 点/秒 | 5 秒 | 每次 2 点 |
| 4K | 16 点/秒 | 5 秒 | 每次 2 点 |

Lum 按 20 秒间隔查询，默认最多自动查 12 次。达到上限或查询中断时，可在原节点手动复查同一任务一次。提交响应丢失且缺少上游任务号时，先到 A7W 检查接单记录，重新提交可能再次计费。按平台文档，任务失败退还提交费，已发生的查询费保留。[A7W FlashVSR 文档](https://api.a7w.cn/docs.html#/docs/flashvsr)

## 供应商如何适配这个节点

模型清单声明 `type: "video"` 和 `operation: "upscale"`。同一个 FlashVSR 模型用 `enhancementCapabilities.outputPresets` 声明各档分辨率，用 `bitRateRange` 声明码率边界，用 `unitPricing` 声明默认单价、最低计费时长和查询单价。每个分辨率可单独指定提交单价。节点把所选值放在 `enhancement.options.outputPreset` 和 `bitRate`。

| 操作 | A7W 接口 | 映射 |
| --- | --- | --- |
| 上传原片 | `POST /api/v1/upload` | 带 Bearer 鉴权，multipart 字段为 `file`。宿主核对文件长度和视频类型后使用临时公网地址。 |
| 提交 | `POST /api/v1/apps/flashvsr/submit` | 填 `input_url`、`bit_rate`、源片实测 `duration`。默认 2 倍档省略 `resolution`，固定档发送 `480p`、`720p`、`1080p` 或 `4k`。 |
| 查询 | `POST /api/v1/apps/flashvsr/query` | 提交返回的原始 `task_id` 原样用于查询，按 `pending`、`processing`、`completed`、`failed`、`cancelled` 区分状态，完成后取返回的 `video_url`。 |

按公开单价提交的供应商实现 `startVideoUpscale` 和 `resumeTask`。将任务回执保存成功后再轮询。实际需要上游估价的其他模型仍可提供 `prepareVideoUpscale` 和 `upscaleVideo`。
