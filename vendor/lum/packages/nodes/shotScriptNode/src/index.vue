<template>
  <nodeSkeleton
    v-bind="nodeProps"
    v-model:bottomVisible="node.selected"
    :topVisible="node.selected"
    topWidth="max-content"
    :bottomWidth="560"
    :style="{ width: '300px' }">
    <template #top>
      <el-card class="shotToolbar" shadow="never" :bodyStyle="{ padding: '6px' }">
        <el-button v-if="requestBoardImport" text :disabled="!canApplyToBoard" :loading="applyingToBoard" @click.stop="applyToBoard">应用到故事板</el-button>
        <el-button text :icon="IconRefresh" :disabled="!canGenerate || generating || importing || scriptInUse" @click="resetToChoose">{{ shots.mode === "original" ? "重新导入原稿" : "重新生成" }}</el-button>
        <el-button text :icon="IconLayoutGrid" :disabled="!stepsDone || !!batching" :loading="batching === 'image'" @click="batchImages">批量生成分镜</el-button>
        <el-button text :disabled="!canGenerate || !shots.shots.length || !!batching" @click="gridOpen = true">宫格分镜</el-button>
        <el-button text :icon="IconPlayerPlay" :disabled="!stepsDone || !!batching" :loading="batching === 'video'" @click="batchVideos">批量生成视频</el-button>
        <el-dropdown trigger="click" :disabled="!hasBatch" @command="runGroup">
          <el-button text :icon="IconPlayerTrackNext" :disabled="!hasBatch">整组执行<icon-chevron-down :size="14" /></el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="assets" :disabled="!shots.batch.assetGroupId">生成资产组</el-dropdown-item>
              <el-dropdown-item command="images" :disabled="!Object.keys(shots.batch.imageNodes).length">生成分镜图组</el-dropdown-item>
              <el-dropdown-item command="videos" :disabled="!Object.keys(shots.batch.videoNodes).length">生成视频组</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-divider direction="vertical" />
        <el-button :tag="downloadUrl ? 'a' : 'button'" :href="downloadUrl || undefined" :download="`${nodeProps.label || '分镜脚本'}.md`" text :icon="IconDownload" title="下载镜头表" aria-label="下载" :disabled="!downloadUrl" @click.stop />
      </el-card>
    </template>
    <div class="shotCard">
      <el-alert v-if="file.state.error" :title="file.state.error" type="error" :closable="false" showIcon />
      <analysisProgress v-if="analysis.stage" v-bind="analysis" @cancel="cancelAnalysis" />
      <template v-else-if="generating">
        <div class="cardIcon"><icon-list-details :size="36" stroke="1.25" /></div>
        <div class="skeletonRows"><s v-for="n in 9" :key="n" /></div>
        <div class="progress">生成中 {{ progress }}%… <el-button text size="small" @click="cancelGeneration">取消</el-button></div>
      </template>
      <template v-else-if="!shots.shots.length">
        <div class="cardIcon"><icon-list-details :size="36" stroke="1.25" /></div>
        <p class="tryLabel">尝试：</p>
        <button type="button" class="modeOption nodrag" :disabled="!canSubmit || (!sourceScript && !hasDocuments)" @pointerdown.stop @click.stop="startMode('script')"><icon-file-text :size="16" />{{ hasDocuments && !sourceScript ? "文档生成分镜脚本" : "剧本生成分镜脚本" }}</button>
        <button type="button" class="modeOption nodrag" :disabled="!sourceScript" @pointerdown.stop @click.stop="startMode('character')"><icon-user :size="16" />角色生成分镜脚本</button>
        <button type="button" class="modeOption nodrag" @pointerdown.stop @click.stop="startMode('manual')"><icon-pencil :size="16" />自己编写分镜脚本</button>
        <p v-if="!sourceScript && !hasDocuments" class="hint">连接文本或剧本节点，也可以在下方添加文档。</p>
      </template>
      <template v-else>
        <div class="cardIcon"><icon-list-details :size="36" stroke="1.25" /></div>
        <ol class="steps">
          <li v-for="step in stepItems" :key="step.index" :class="{ done: step.done }"><span>{{ step.done ? "✓" : step.index }}</span>{{ step.label }}</li>
        </ol>
        <el-button v-if="gridStatus" text size="small" class="nodrag" @click.stop="gridOpen = true">{{ gridStatus }} →</el-button>
        <el-button v-if="directorStatus" text size="small" class="nodrag" @click.stop="openDirector">{{ directorStatus }} →</el-button>
        <p v-if="!gridStatus && !directorStatus" class="cardMeta">{{ shots.episodeTitle || "自编脚本" }} · {{ shots.shots.length }} 镜 · {{ totalDuration(shots.shots) }} 秒</p>
        <el-button class="openButton nodrag" @dblclick.stop @click.stop="openWorkbench()">打开脚本节点 →</el-button>
      </template>
    </div>
    <template #bottom>
      <el-card class="promptCard" shadow="never" :bodyStyle="{ padding: '10px 12px' }">
        <div class="documentRow nodrag nopan" @pointerdown.stop>
          <input ref="documentInput" type="file" accept=".txt,.md,.doc,.docx" hidden @change="attachDocument" />
          <el-button size="small" text :disabled="generating || attaching || importing" :loading="attaching" @click="documentInput?.click()">{{ data.sourceDocument ? "更换文档" : "添加文档" }}</el-button>
          <el-button size="small" :disabled="!file.ready.value || !hasDocuments || attaching || generating || importing || scriptInUse" :loading="importing && !analysis.stage" title="从 TXT、Markdown、Word 或连接的文本中逐镜导入" @click="importOriginal()">按原稿导入</el-button>
          <el-button size="small" :disabled="!file.ready.value || !hasDocuments || attaching || generating || importing || scriptInUse" :loading="!!analysis.stage" @click="importOriginal(true)">AI 分析并导入</el-button>
          <span v-for="item in linkedTexts" :key="item.source" class="documentName" :title="item.name">{{ item.name }}{{ item.text.trim() ? "" : "（暂无正文）" }}</span>
          <el-button v-if="writingContext" text size="small" @click="writingOpen = true">编剧资料{{ writingContext.assets.length ? ' · ' + writingContext.assets.length + ' 项资产' : '' }}</el-button>
          <span v-if="data.sourceDocument" class="documentName" :title="data.sourceDocument.name">{{ data.sourceDocument.name }}</span>
          <el-button v-if="data.sourceDocument" text size="small" :icon="IconX" aria-label="移除文档" :disabled="generating || attaching || importing" @click="delete data.sourceDocument" />
        </div>
        <el-input v-model="request" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" resize="none" placeholder="描述剧情片段、故事，为你生成分镜脚本（可留空，直接按所选集生成）" aria-label="分镜要求" />
        <div class="promptFooter">
          <el-select :modelValue="textModel.selected.value ? data.model : ''" size="small" class="modelSelect" filterable placeholder="文本模型" :disabled="!!directorStatus" :loading="textModel.loading.value" @update:modelValue="textModel.choose($event)">
            <el-option-group v-for="provider in textModel.groups.value" :key="provider.id" :label="provider.label">
              <el-option v-for="item in provider.models" :key="item.modelId" :label="item.label" :value="JSON.stringify([item.providerId, item.modelId])" />
            </el-option-group>
          </el-select>
          <el-select v-if="textModel.reasoningLevels.value.length" :modelValue="textModel.thinkingLevel.value || 'auto'" size="small" class="thinkingSelect" aria-label="推理挡位" :disabled="!!directorStatus" @update:modelValue="textModel.chooseThinking($event === 'auto' ? '' : $event)">
            <el-option value="auto" label="推理：默认" />
            <el-option v-for="level in textModel.reasoningLevels.value" :key="level" :label="`推理：${thinkingLevelLabels[level] ?? level}`" :value="level" />
          </el-select>
          <el-select v-if="sourceScript?.episodes.length" v-model="episodeIndex" size="small" class="episodeSelect" aria-label="选择集">
            <el-option v-for="(episode, index) in sourceScript.episodes" :key="episode.id" :label="episode.title" :value="index" />
          </el-select>
          <el-select v-if="pendingMode === 'character'" v-model="characters" size="small" multiple collapseTags placeholder="选择角色" class="episodeSelect">
            <el-option v-for="item in sourceCharacters" :key="item" :label="item" :value="item" />
          </el-select>
          <span class="spacer" />
          <el-button class="sendButton" :icon="IconArrowUp" :loading="generating" :disabled="!canSubmit" title="生成分镜脚本" aria-label="生成分镜脚本" @click="generateShots(sourceScript && pendingMode === 'character' ? 'character' : 'script')" />
        </div>
      </el-card>
    </template>
  </nodeSkeleton>

  <el-dialog v-model="workbench" fullscreen appendToBody class="shotWorkbench" :showClose="false" :closeOnPressEscape="!directorId" @closed="file.touch(true).catch(() => {})">
    <template #header>
      <div class="workbenchHeader">
        <strong class="title">{{ nodeProps.label }}</strong>
        <ol class="stepTabs">
          <li v-for="step in stepItems" :key="step.index" :class="{ active: shots.step === step.index, done: step.done }" @click="setStep(step.index)">
            <span class="dot">{{ step.done && shots.step !== step.index ? "✓" : step.index }}</span>
            <span><b>{{ step.label }}</b><small>{{ step.detail }}</small></span>
          </li>
        </ol>
        <el-button v-if="shots.originalScript && !analysis.stage" text :disabled="importing || generating || synthesizing || !!batching || scriptInUse" @click="importOriginal(true, true)">AI 分析原稿参数</el-button>
        <el-button v-if="shots.originalScript" text @click="originalOpen = true">对照原稿</el-button>
        <span class="batchHint">{{ doneCount }}/3 · {{ stepsDone ? (step2Done ? '可批量生成' : '部分资产无图，提交前核对') : '请核对镜头和提示词' }}</span>
        <el-button text :icon="IconX" aria-label="关闭" @click="workbench = false" />
      </div>
    </template>
    <analysisProgress v-if="analysis.stage" v-bind="analysis" compact @cancel="cancelAnalysis" />
    <div class="workbenchBody">
      <shotTable v-if="shots.step === 1" ref="tableEditor" :document="shots" @change="changed" @direct="directorId = $event" @viewPrompt="viewPrompt" />
      <assetBoard v-else-if="shots.step === 2" :document="shots" :busy="assetBusy" :canvasImages="canvasImages" :assetPrompt="assetPrompt"
        :canReadBoard="!!readBoardAssetSources" :canPlaceImages="!!placeScriptAssetImages" :locked="!file.ready.value || directorBusy || scriptInUse || applyingToBoard"
        :transferring="assetTransfer" @pullImages="pullBoardImages()" @placeImages="placeAssetImages"
        :imageSettings="imageSettings" :imageModels="media.imageModels.value" :defaultImageModel="media.defaultImageModel.value"
        @change="changed" @generateAll="openGenerateAll" @generate="generateAsset" @upload="uploadAsset" @jump="jumpToAsset" @library="assetToLibrary" @remove="removeAsset" />
      <promptBoard v-else :document="shots" :busy="promptBusy" :running="synthesizing" :stale="shotIsStale" :focusShot="focusShot" :textModel="textModel" @confirm="confirmPrompt" @change="changed" @synthesize="synthesize" />
    </div>
    <footer class="workbenchFooter">
      <el-select :modelValue="projectRatio" aria-label="分镜画幅" style="width:96px" :disabled="directorBusy || singleJobs.size > 0 || gridJobs.size > 0" @update:modelValue="shots.ratio = $event; changed()">
        <el-option v-for="ratio in shotRatios" :key="ratio" :value="ratio" :label="ratio" />
      </el-select>
      <el-button v-if="shots.step === 1 || directorStatus" :disabled="!shots.shots.length" @click="openDirector">{{ directorStatus || '逐镜导演' }}</el-button>
      <el-button :disabled="!shots.shots.length || !file.ready.value" :type="sceneLink.stale.value ? 'warning' : undefined" @click="stageOpen = true">
        AI 片场{{ sceneLink.stale.value ? ' · ' + sceneLink.stale.value + ' 镜待核' : sceneLink.count.value ? ' · ' + sceneLink.count.value + ' 镜' : '' }}
      </el-button>
      <el-button v-if="sceneLink.count.value || sceneReviewPanel?.active || sceneReviewPanel?.autoEnabled" @click="reviewOpen = true">
        {{ sceneReviewPanel?.active ? '场景检查中' : '场景检查' }}{{ sceneReviewPanel?.issueCount ? ' · ' + sceneReviewPanel.issueCount + ' 张偏差' : '' }}
      </el-button>
      <el-dropdown v-if="shots.step === 1" trigger="click" :disabled="directorBusy || singleJobs.size > 0 || !shots.shots.length" @command="studioAction">
        <el-button :loading="previsBusy">导演工具 ▾</el-button>
        <template #dropdown><el-dropdown-menu>
          <el-dropdown-item command="all">AI 分析全部镜头</el-dropdown-item>
          <el-dropdown-item command="design">AI 设计未编排镜头</el-dropdown-item>
          <el-dropdown-item command="previs">整组白模预演</el-dropdown-item>
          <el-dropdown-item command="read" :disabled="!previs.linked.value">从白模取回机位与走位</el-dropdown-item>
        </el-dropdown-menu></template>
      </el-dropdown>
      <el-checkbox v-if="shots.step !== 2" v-model="withPictures" :disabled="directorBusy || singleJobs.size > 0" title="仅在点击 AI 设计或智能合成时，向所选语言模型发送本镜最多 3 张已绑定的资产图">AI 读资产图</el-checkbox>
      <el-button v-if="requestBoardImport" :disabled="!canApplyToBoard" :loading="applyingToBoard" @click="applyToBoard">应用到故事板</el-button>
      <el-button v-if="shots.step === 1" :disabled="!file.ready.value || !shots.shots.length || generating" @click="openBlocking">人物站位与走位</el-button>
      <el-button v-if="shots.step === 1 && (shots.blocking || hasPlateDirection)" :disabled="!!batching || savingBlocking" @click="createEndBoards">创建尾帧分镜</el-button>
      <el-button :disabled="!shots.shots.length || (!gridStatus && (!canGenerate || !!batching))" @click="gridOpen = true">{{ gridStatus || '宫格分镜' }}</el-button>
      <el-button v-if="shots.step > 1" @click="setStep((shots.step - 1) as 1 | 2)">← 上一步</el-button>
      <span class="spacer" />
      <el-button v-if="shots.step < 3" type="primary" @click="setStep((shots.step + 1) as 2 | 3)">下一步：{{ shots.step === 1 ? "准备资产" : "合成提示词" }} →</el-button>
      <template v-else>
        <el-button :disabled="!stepsDone || !!batching" @click="workbench = false; batchImages()">批量生成分镜</el-button>
        <el-button type="primary" :disabled="!stepsDone || !!batching" @click="workbench = false; batchVideos()">批量生成视频</el-button>
      </template>
    </footer>
  </el-dialog>

  <shotDirector v-if="activeDirection && workbench" :key="directorId" :shot="activeDirection" :index="directionIndex"
    :count="shots.shots.length" :model="textModel.selected.value?.label || ''" :disabled="directorBusy" :withPictures="withPictures"
    :canReview="!!shots.batch.videoNodes[directorId]" :singleJob="singleJobs.get(directorId)" :singleCount="singleJobs.size"
    @design="startSingleDesign" @stopSingle="singleJobs.get($event)?.controller.abort()" @background="workbench = false"
    :batch="batchStatus" :revision="directorRevision"
    @batch="startDesignBatch" @stop="stopDesignBatch" @adoptBatch="adoptDesignBatch"
    @save="saveDirection" @close="directorId = ''" @move="directorId = shots.shots[directionIndex + $event]?.id || ''"
    @previs="createPrevis([directorId])" @review="reviewShot = activeDirection" />
  <shotReview v-if="reviewShot" :shot="reviewShot" :document="shots" :ownerId="id" @close="reviewShot = undefined" />
  <scenePlanner v-if="stageOpen" :link="sceneLink" :locked="directorBusy || !!gridJobs.size || !!singleJobs.size" @close="stageOpen = false"
    @locate="locateSceneNode" @review="stageOpen = false; reviewOpen = true" @previs="stageOpen = false; createPrevis($event)" />
  <sceneReview v-if="reviewMounted && file.ready.value" ref="sceneReviewPanel" :visible="reviewOpen" :rows="reviewRows"
    :directory="persistence?.()?.directory ?? ''" :ai="ai" :model="textModel.selected.value" :thinkingLevel="textModel.thinkingLevel.value"
    :store="reviewStore" :persist="persistReview" @close="reviewOpen = false" @locate="locateSceneNode" @redo="redoSceneImage" />
  <el-dialog v-model="originalOpen" title="导入时的原稿" appendToBody width="min(860px, 94vw)">
    <pre class="originalScriptText">{{ shots.originalScript }}</pre>
  </el-dialog>
  <el-dialog v-if="writingContext" v-model="writingOpen" title="来自写作的编剧资料" appendToBody width="min(680px, 94vw)">
    <pre class="originalScriptText">{{ writingReference }}</pre>
    <template #footer>
      <el-button @click="writingOpen = false">关闭</el-button>
      <el-button v-if="writingContext.assets.length && shots.shots.length" type="primary"
        :disabled="!file.ready.value || importing || generating || scriptInUse || synthesizing || !!batching" @click="addWritingAssets">补充缺少的资产</el-button>
    </template>
  </el-dialog>
  <blockingEditor v-if="blockingDraft" :document="shots" :initial="blockingDraft" :saving="savingBlocking" :suggest="suggestBlocking"
    :getPlate="sceneLink.plate" :readFrame="readBlockingFrame" :directory="blockingDirectory"
    :model="textModel.selected.value" :thinking="textModel.thinkingLevel.value || undefined"
    :frameChoices="blockingFrames" @close="!savingBlocking && (blockingDraft = undefined)" @apply="saveBlocking" />

  <storyboardGridDialog v-if="gridOpen || gridAnalysis.running.length || gridAnalysis.drafts" v-model:visible="gridOpen" :shots="shots.shots" :grid="gridSettings"
    :imageModels="media.imageModels.value" :defaultImageModel="media.defaultImageModel.value" :modelsLoading="media.loading.value" :projectRatio="projectRatio"
    :model="textModel.selected.value?.label || ''" :stale="shotIsStale" @analysis="gridAnalysis = $event"
    :busy="!!batching" :allowGenerate="file.ready.value && !savingBlocking && !generating && !importing" :available="gridAvailable" :readFrame="readGridImage" :suggest="suggestGrid"
    :chain="gridChain" :jobs="gridJobs" @confirmFirst="confirmGridFirst" @stop="stopGrid" @background="gridOpen = false; workbench = false"
    @save="saveGrid" @generate="batchGridImages" />

  <el-dialog :modelValue="!!sourceChoices.length" title="选择故事板作品" width="min(480px, 94vw)" appendToBody @close="sourceChoices = []">
    <p>选择一个作品，用已采用的同类同名图片补齐空缺。已有图片会保留。</p>
    <div class="sourceChoices">
      <el-button v-for="source in sourceChoices" :key="source.id" :disabled="!source.images.length || !!assetTransfer" @click="pullBoardImages(source.id)">
        {{ source.title }}{{ sourceChoices.some(item => item.id !== source.id && item.title === source.title) ? ' · ' + source.id.slice(-6) : '' }} · {{ source.images.length }} 张图
      </el-button>
    </div>
  </el-dialog>
  <el-dialog v-model="generateAll.visible" title="一键生成所有资产" width="min(960px, calc(100vw - 32px))" appendToBody>
    <div class="generateList">
      <label v-for="item in generateAll.items" :key="item.asset.id" class="generateItem">
        <el-checkbox v-model="item.checked" />
        <div>
          <strong>{{ item.asset.name }} <el-tag size="small">{{ assetKindLabels[item.asset.kind] }}</el-tag></strong>
          <el-input v-model="item.prompt" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" size="small" />
        </div>
      </label>
    </div>
    <template #footer>
      <span class="generateFooter">
        <el-checkbox :modelValue="generateAll.items.every(item => item.checked)" @change="(value: unknown) => generateAll.items.forEach(item => item.checked = !!value)">已选 {{ generateAll.items.filter(item => item.checked).length }}/{{ generateAll.items.length }}</el-checkbox>
        <span class="spacer" />
        <imageSettingsBar :settings="imageSettings" :models="media.imageModels.value" :fallback="media.defaultImageModel.value" />
        <el-button @click="generateAll.visible = false">取消</el-button>
        <el-button type="primary" :loading="generateAll.busy" :disabled="!generateAll.items.some(item => item.checked)" @click="confirmGenerateAll">生成 ({{ generateAll.items.filter(item => item.checked).length }})</el-button>
      </span>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
const film = useFilmMemory();
import { computed, h, inject, onScopeDispose, reactive, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElAlert, ElButton, ElCard, ElCheckbox, ElDialog, ElDivider, ElDropdown, ElDropdownItem, ElDropdownMenu, ElInput, ElMessage, ElMessageBox, ElOption, ElOptionGroup, ElSelect, ElTag } from "element-plus";
import { IconArrowUp, IconChevronDown, IconDownload, IconFileText, IconLayoutGrid, IconListDetails, IconPencil, IconPlayerPlay, IconPlayerTrackNext, IconRefresh, IconUser, IconX } from "@tabler/icons-vue";
import { nodeSkeleton, nodeTools, useNode, useNodeInputs, z, type NodeHandle } from "@lum/nodes-scaffold/runtime";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import type { NodeAiRequest } from "@lum/nodes-scaffold/nodeAi";
import { useNodeJsonFile } from "@lum/node-shared/useNodeJsonFile";
import { thinkingLevelLabels, useTextModel } from "@lum/node-shared/useTextModel";
import { maxImageReferences, useMediaModels } from "@lum/node-shared/useMediaModels";
import { addGroupedNodes, useNodeCaller } from "@lum/node-shared/canvasBatch";
import { canReadProjectSetup, previewProjectStyle } from "@lum/node-shared/projectSetupBridge";
import { episodeSeconds, normalizeScriptDocument, parseEntities, scriptEntities, type ScriptDocument } from "@lum/node-shared/scriptDocument";
import { batchPrompt, batchRatio, batchSeconds, frameAssets, shotAssets, pictureLimit, type BatchReference } from "./shotBatch";
import shotTable from "./shotTable.vue";
import shotDirector from "./shotDirector.vue";
import { batchShots, batchVersion, type DirectionBatchMode } from "./directionBatch";
import shotReview from "./shotReview.vue";
import { usePrevisLink } from "./previsLink";
import { useSceneLink } from "./sceneLink";
import scenePlanner from "./scenePlanner.vue";
import sceneReview from "./sceneReview.vue";
import { readReview, type SceneReviewRow } from "./sceneReview";
import type { DirectionKey } from "./shotDirection";
import { directionError, directionKeys, directionPrompt, nearbyShots, normalizeDirection, promptSource, shotRatios, shotStamp, startDirection, type ShotDirection } from "./shotDirection";
import { createShot, parseJsonReply, shotCountLimit } from "./shotData";
import analysisProgress from "./analysisProgress.vue";
import { analysisRequest, applyOriginalAnalysis, originalAnalysisSystem, originalClip, technicalColumns } from "./originalAnalysis";
import { importOriginalScript } from "./importOriginalScript";
import { syncWritingScript, type WritingSyncHandler } from "./writingSync";
import { wordScriptText } from "./wordScriptText";
import blockingEditor from "./blockingEditor.vue";
import storyboardGridDialog from "./storyboardGridDialog.vue";
import { gridImageOptions, gridOutputMatches, type GridOutput } from "./gridImageSettings";
import { frameTime, gridBatchLimit, gridFrameBlocking, gridFrames, gridHasContent, gridVideoTimeline, gridViewLabel, normalizeGrid, type GridFrame, type GridInterval, type GridSettings } from "./storyboardGrid";
import { analysisSource, gridSuggestionPrompt, gridSuggestionSystem, parseGridSuggestion } from "./storyboardGridSuggestion";
import { gridAction, gridDirectionPrompt, isFixedCamera } from "./gridDirection";
import { directingConstraint, draftBlocking, normalizeBlocking, shotConstraint } from "./shotBlocking";
import { normalizeDirecting } from "@lum/node-shared/sceneDirector";
import { applyBlockingSuggestion, blockingContext, blockingSystem } from "./blockingSuggestion";
import type { BlockingPlan } from "./blockingTypes";
import assetBoard from "./assetBoard.vue";
import { planAssetFill } from "./assetFill";
import { placeAssetNodes, staticAssetImages } from "./assetNodes";
import { assetStyleText, characterViews, emptyPlateRule } from "@lum/node-shared/artStyle";
import type { AssetPicture, AssetSource, PlaceAssetImages, ReadAssetSources, RegisterAssetHandler, ScriptAssetHandler } from "./assetTransfer";
import promptBoard from "./promptBoard.vue";
import imageSettingsBar from "./imageSettingsBar.vue";
import { createImageSettings, imageNodeSettings, type ImageSettings } from "./imageSettings";
import { assetKindLabels, concatImagePrompt, concatVideoPrompt, createShotDocument, mentionedAssets, normalizeShotDocument, originalShotMaxDuration, shotsMarkdown, totalDuration, type AssetKind, type Shot, type ShotAsset, type ShotDocument } from "./shotData";
import { applyPromptReply, applyShotReply, buildPromptRequest, buildShotPrompt, entityAssets, mergeAssets, manualShots, promptSystemPrompt, shotSystemPrompt } from "./generation";
import type { WritingScriptContext } from "./shotData";

defineOptions({
  inheritAttrs: false,
  icon: IconListDetails,
  handles: [
    { id: "in", type: "target", dataType: "STRING", label: "剧本或文本输入" },
    { id: "text", type: "source", dataType: "STRING", label: "镜头表输出" },
  ] satisfies NodeHandle[],
});

const { id, node, nodeProps, outputs, files, ai, nodeEvent } = useNode({ label: "脚本", outputs: { text: { dataType: "STRING", value: "" } } });
const data = computed(() => node.data as typeof node.data & { model?: string; followDefaultModel?: boolean; thinkingLevel?: string; imageSettings?: ImageSettings; sourceDocument?: { name: string; url: string; mimeType: string } });
data.value.imageSettings ??= createImageSettings();
const imageSettings = computed(() => data.value.imageSettings!);
const file = useNodeJsonFile<ShotDocument>("shots.json", { create: createShotDocument, normalize: normalizeShotDocument });
const shots = computed(() => file.value.value);
const sceneLink = useSceneLink(id, shots, () => file.verifyRevision());
const stageOpen = ref(false), reviewOpen = ref(false), reviewMounted = ref(false);
const sceneReviewPanel = ref<InstanceType<typeof sceneReview>>();
const reviewData = computed(() => node.data as typeof node.data & { sceneReviews?: Record<string, unknown> });
const reviewStore = computed(() => reviewData.value.sceneReviews ?? {});
watch(reviewOpen, open => {
  if (!open) return;
  const store = reviewData.value.sceneReviews;
  if (!store || typeof store !== "object" || Array.isArray(store)) reviewData.value.sceneReviews = {};
  reviewMounted.value = true;
});
nodeEvent.on("copy", () => ({ sceneBindings: undefined, sceneReviews: undefined }));
const projectRatio = computed(() => shots.value.ratio ?? "16:9");
const directorId = ref("");
function shotIsStale(shot: Shot) {
  return !!shot.promptSource && shot.promptSource !== promptSource(shot, shots.value);
}
function confirmPrompt(shot: Shot) {
  if (shot.direction && directionError(shot.direction, shot.duration)) {
    ElMessage.warning("时长已变化，请先在逐镜导演中调整时段并重新采用。");
    return;
  }
  shot.promptSource = promptSource(shot, shots.value);
  changed();
}
function shotBatchStamp(shot: Shot, singleGridFrame = false) {
  const doc = shots.value;
  // 连戏节点另有逐格内容和上游指纹，调整后段时保留前面已确认的画格。
  const grid = singleGridFrame ? undefined : doc.grid?.shots[shot.id];
  const assets = sceneLink.assets(shot, shotAssets(shot, doc.assets, grid ? gridFrames(shot, doc.grid!) : []));
  const version = sceneLink.stamp(shot);
  const layout = !singleGridFrame && doc.blocking?.shots[shot.id]?.directing;
  return shotStamp([promptSource(shot, doc), shot.imagePrompt, shot.videoPrompt, grid ? [doc.grid?.interval, grid] : null,
    assets.map(asset => [asset.id, asset.name, asset.kind, asset.image?.path ?? ""]), ...(version ? [version] : []), ...(layout ? [layout] : [])]);
}
function checkShotBatch(shot: Shot, nodeId: string) {
  const source = flow.findNode(nodeId)?.data;
  return source?.shotSource?.ownerId === id && source.shotSource.shotId === shot.id && !shotIsStale(shot)
    && source.shotBatchStamp === shotBatchStamp(shot, !!source.shotGridSource?.camera);
}
// 已有原稿和旧项目初次载入以当前脚本为基线，后续改稿保留原提示词等待复核。
watch(() => file.ready.value && shots.value.shots.map(shot => shot.id).join("|"), () => {
  if (!file.ready.value) return;
  for (const shot of shots.value.shots) if (!shot.promptSource && (shot.imagePrompt || shot.videoPrompt)) {
    shot.promptSource = promptSource(shot, shots.value);
  }
});
const busy = ref(false);
const textModel = useTextModel(data, busy, "分镜脚本");
const media = useMediaModels();
const flow = useVueFlow();
const batchInputs = computed(() => {
  const result = new Map<string, typeof flow.getEdges.value>();
  for (const edge of flow.getEdges.value) {
    if (edge.targetHandle !== "in") continue;
    const inputs = result.get(edge.target) ?? [];
    inputs.push(edge);
    result.set(edge.target, inputs);
  }
  return result;
});
const inputs = useNodeInputs(flow);
const callNode = useNodeCaller();
const request = ref("");
const episodeIndex = ref(0);
const characters = ref<string[]>([]);
const pendingMode = ref<"script" | "character">("script");
const generating = ref(false);
const progress = ref(0);
const workbench = ref(false);
const tableEditor = ref<InstanceType<typeof shotTable>>();
const gridOpen = ref(false);
const focusShot = ref<string>();
// 启动后以子节点保存的任务为准。失败、取消或移除子节点都应释放对应资产。
const startingAssets = reactive(new Set<string>());
const assetBusy = computed(() => {
  const result = new Set(startingAssets);
  for (const asset of shots.value.assets) {
    const task = asset.nodeId && flow.findNode(asset.nodeId)?.data.mediaTask;
    if (task && !["failed", "cancelled"].includes(task.state) && !(task.state === "succeeded" && task.applied)) result.add(asset.id);
  }
  return result;
});
const promptBusy = reactive(new Set<string>());
const synthesizing = ref(false);
const batching = ref<"" | "image" | "video" | "grid" | "pull" | "place">("");
const assetTransfer = computed(() => batching.value === "pull" || batching.value === "place" ? batching.value : "");
type GridJob = { controller: AbortController; progress: string; camera: GridCamera; interval: GridInterval; counts?: { completed: number; total: number } };
const gridJobs = reactive(new Map<string, GridJob>());
const gridAnalysis = ref<{ running: string[]; drafts: number }>({ running: [], drafts: 0 });
const gridStatus = computed(() => {
  const count = gridJobs.size + gridAnalysis.value.running.length;
  if (!count) return gridAnalysis.value.drafts ? `宫格分镜 · ${gridAnalysis.value.drafts} 镜待保存` : "";
  let completed = 0, total = 0;
  for (const job of gridJobs.values()) {
    if (!job.counts) continue;
    completed += job.counts.completed;
    total += job.counts.total;
  }
  return `宫格分镜 · ${count} 镜处理中` + (total ? ` · 连戏 ${completed}/${total} 格` : "");
});
const singleJobs = reactive(new Map<string, { controller: AbortController; notes: string; draft: ShotDirection; locks: DirectionKey[] }>());
const scriptInUse = computed(() => !!gridStatus.value || !!designProgress.value || !!singleJobs.size || adopting.value || !!assetTransfer.value);
function guardBackgroundWork() {
  if (directorStatus.value || gridJobs.size || gridAnalysis.value.running.length || adopting.value || generating.value || importing.value
    || attaching.value || synthesizing.value || batching.value || startingAssets.size || savingBlocking.value || applyingToBoard.value || sceneLink.busy.value) {
    throw Object.assign(Error("脚本节点仍有任务进行中，请先等待完成或停止对应任务。"), { name: "WorkspaceTaskRunning" });
  }
  if (gridAnalysis.value.drafts) throw Object.assign(Error("宫格分镜有待核对的草稿，请先保存设置或放弃草稿。"), { name: "WorkspaceTaskRunning" });
}
nodeEvent.on("save", reason => { if (reason === "reload" || reason === "leave") guardBackgroundWork(); });
nodeEvent.on("delete", guardBackgroundWork);
let controller: AbortController | undefined;

if (!Object.hasOwn(outputs.value, "toJSON")) Object.defineProperty(outputs.value, "toJSON", { value: () => ({}) });
watch(() => file.ready.value && shots.value.shots.length ? shotsMarkdown(shots.value) : "", value => { outputs.value.text = { dataType: "STRING", value }; }, { immediate: true });

// —— 来源剧本节点 ——
const sourceNodeId = computed(() => inputs.getTargetSources(id, "in").find(item => item.node.type === "remote-scriptNode")?.node.id);
const linkedTexts = computed(() => inputs.getTargetSources(id, "in").filter(item => item.node.type === "remote-textNode").map(({ node: source, handle }) => {
  const output = inputs.getSourceValue(source.id, handle.id);
  return { source: source.id, name: String(source.data?.label || "画布文本"), text: output?.dataType === "STRING" ? output.value : "" };
}));
const writingOpen = ref(false);
const writingContext = computed(() => {
  const context = (node.data as { writingContext?: WritingScriptContext }).writingContext;
  if (!context || !linkedTexts.value.some(text => text.source === context.sourceId)) return;
  if (typeof context.notes !== "string" || typeof context.guidance !== "string" || !Array.isArray(context.assets)
    || context.assets.length > 200 || context.assets.some(asset => !asset || !Object.hasOwn(assetKindLabels, asset.kind)
      || typeof asset.name !== "string" || !asset.name.trim() || asset.name.length > 80
      || typeof asset.description !== "string" || asset.description.length > 2000)) return;
  return context;
});
function formatWritingReference(context?: WritingScriptContext, edited?: ShotDocument) {
  if (!context) return "";
  const known = new Map(edited?.assets.map(asset => [asset.name, asset]));
  return [context.guidance, context.notes, ...context.assets.map(asset => {
    const current = known.get(asset.name);
    return assetKindLabels[current?.kind ?? asset.kind] + "｜@" + asset.name + " " + (current?.description || asset.description);
  })].filter(Boolean).join("\n");
}
const writingReference = computed(() => formatWritingReference(writingContext.value));
function supplementWritingAssets(document: ShotDocument) {
  const names = new Set(document.assets.map(asset => asset.name));
  const missing = writingContext.value?.assets.filter(asset => !names.has(asset.name)) ?? [];
  if (document.assets.length + missing.length > 200) throw Error("合并后资产超过 200 项，请减少写作关联的资产。");
  mergeAssets(document, missing);
  return missing.length;
}
function addWritingAssets() {
  try {
    const count = supplementWritingAssets(shots.value);
    if (count) changed();
    ElMessage.info(count ? `已补充 ${count} 项资产，已有设定保留。` : "同名资产已在脚本中，原设定保留。");
  } catch (error) { reportError(error); }
}
const documentInput = ref<HTMLInputElement>();
const attaching = ref(false);
const importing = ref(false);
const originalOpen = ref(false);
const hasDocuments = computed(() => !!data.value.sourceDocument || linkedTexts.value.length > 0);
const canSubmit = computed(() => file.ready.value && !scriptInUse.value && !generating.value && !attaching.value && !importing.value && linkedTexts.value.every(item => item.text.trim()) && !!(sourceScript.value || hasDocuments.value || request.value.trim()));
async function attachDocument(event: Event) {
  const input = event.target as HTMLInputElement;
  const attachment = input.files?.[0];
  input.value = "";
  if (!attachment || generating.value || attaching.value || importing.value) return;
  attaching.value = true;
  try {
    if (!/\.(txt|md|docx?)$/i.test(attachment.name)) throw Error("请选择 TXT、Markdown 或 Word 文档");
    if (!attachment.size || attachment.size > 100 * 1024 ** 2) throw Error("请选择非空且不超过 100 MB 的文档");
    if (/\.(txt|md)$/i.test(attachment.name) && !(await attachment.text()).trim()) throw Error("文档中没有可用的正文");
    const url = await files.uploadFile(attachment);
    if (flow.findNode(id) !== node) return;
    data.value.sourceDocument = { name: attachment.name, url, mimeType: attachment.type || "application/octet-stream" };
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "文档导入失败"); }
  finally { attaching.value = false; }
}
const sourceScript = ref<ScriptDocument>();
const analysis = reactive({ stage: "", batch: "", total: 0, saved: 0, elapsed: 0, canCancel: false });
let analysisTimer: ReturnType<typeof setInterval> | undefined;
function cancelAnalysis() {
  if (!analysis.canCancel) return;
  analysis.canCancel = false;
  analysis.stage = "正在取消";
  analysisController?.abort();
}
let analysisController: AbortController | undefined;
onScopeDispose(() => { clearInterval(analysisTimer); analysisController?.abort(); });

async function importOriginal(withAnalysis = false, useSaved = false) {
  if (importing.value || attaching.value || generating.value || synthesizing.value || batching.value || scriptInUse.value || !file.ready.value) return;
  const previous = shots.value;
  const revision = JSON.stringify(previous);
  const task = withAnalysis ? new AbortController() : undefined;
  analysisController = task;
  importing.value = true;
  if (task) {
    Object.assign(analysis, { stage: "正在读取原稿", batch: "", total: 0, saved: 0, elapsed: 0, canCancel: true });
    const started = performance.now();
    analysisTimer = setInterval(() => { analysis.elapsed = Math.floor((performance.now() - started) / 1000); }, 1000);
  }
  try {
    const attached = data.value.sourceDocument;
    const texts = linkedTexts.value;
    const writing = writingContext.value;
    const workspace = files.getWorkspaceFiles();
    let source = previous.originalScript;
    if (!useSaved) {
      if (texts.length + Number(!!attached) > 1) throw Error("按原稿导入一次使用一份文稿，请只保留一个附件或一个文本连线。");
      if (attached && /\.docx?$/i.test(attached.name)) {
        if (!workspace.readWordText) throw Error("请更新画布服务后重新打开脚本节点，以读取 Word 正文。");
        source = wordScriptText(await workspace.readWordText(attached.url, task?.signal));
      } else if (attached && /\.(txt|md)$/i.test(attached.name)) source = (await workspace.readTextSnapshot(attached.url)).text;
      else if (attached) throw Error("请选择 TXT、Markdown 或 Word 文档。");
      else source = texts[0]?.text ?? source;
    }
    task?.signal.throwIfAborted();
    if (!source?.trim()) throw Error("请添加有正文的分镜原稿，或连接有正文的文本节点。");
    const defaultDurations: number[] = [];
    const original = importOriginalScript(source, attached?.name ?? texts[0]?.name ?? previous.episodeTitle, {
      onDefaultDuration: shotNumber => defaultDurations.push(shotNumber),
    });
    const clips = original.shots.map((shot, i) => originalClip(shot, original.style, i + 1));
    if (task) analysis.total = clips.length;
    const baseColumns = clips.map(technicalColumns);
    if (useSaved && (previous.shots.length !== clips.length || clips.some((clip, i) => {
      const row = previous.shots[i]!;
      return !row.description.startsWith(clip.header) && !row.videoPrompt.split("\n").includes(clip.header);
    }))) throw Error("镜头表与原稿镜号已不对应。请保留当前节点，在新脚本节点分析原稿。");
    if (!useSaved && previous.shots.length) {
      const accepted = await ElMessageBox.confirm(`将用原稿中的${clips.length}镜替换现有镜头表、提示词及走位。现有资产和画布上的节点会保留。`, "按原稿导入", { type: "warning", confirmButtonText: "替换镜头表", cancelButtonText: "取消" }).then(() => true, () => false);
      if (!accepted) return;
    }
    let unverified = 0;
    if (withAnalysis) {
      analysis.stage = "正在准备文本模型";
      if (!textModel.models.value.length) await textModel.load();
      const model = textModel.selected.value;
      if (!model) throw Error("请先在脚本节点下方选择文本模型，再分析原稿。");
      const signal = task!.signal;
      signal.throwIfAborted();
      const directory = `assets/${id}`;
      const entries = new Set((await workspace.list(directory)).entries.map(entry => entry.name));
      const thinking = textModel.thinkingLevel.value || undefined;
      for (let i = 0; i < clips.length; i += 2) {
        signal.throwIfAborted();
        const batch = clips.slice(i, i + 2);
        analysis.batch = batch.length === 1 ? `第 ${i + 1} 镜` : `第 ${i + 1}–${i + batch.length} 镜`;
        analysis.stage = "正在检查已保存进度";
        const prompt = analysisRequest(batch);
        const name = `originalAnalysis${i + 1}.json`;
        const path = `${directory}/${name}`;
        const identity = JSON.stringify([previous.originalAnalysisRun, model.providerId, model.modelId, thinking, originalAnalysisSystem, prompt]);
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
        const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        const saved = entries.has(name) ? await workspace.readJson<{ key?: string; text?: string } | null>(path) : null;
        if (saved?.key === key && typeof saved.text === "string") {
          analysis.stage = "正在恢复已保存的分析";
          unverified += applyOriginalAnalysis(batch, saved.text);
        } else {
          // 镜内参数是结构化摘录，异常长的响应不应无限占用渲染进程。
          analysis.stage = "正在等待模型回复";
          const reply = await ai.generate({ providerId: model.providerId, modelId: model.modelId, thinkingLevel: thinking,
            onEvent(event) {
              if (signal.aborted) return;
              if (event.type === "reasoning" && event.delta) analysis.stage = "模型正在推理";
              if (event.type === "text" && event.delta) analysis.stage = "正在接收分析结果";
            },
            systemPrompt: originalAnalysisSystem, prompt, signal: AbortSignal.any([signal, AbortSignal.timeout(600000)]),
            requireComplete: true, maxResponseBytes: 2 * 1024 * 1024 });
          signal.throwIfAborted();
          analysis.stage = "正在校验并保存本批结果";
          unverified += applyOriginalAnalysis(batch, reply.text);
          await workspace.writeJson(path, { key, text: reply.text });
        }
        analysis.saved += batch.length;
      }
    }
    task?.signal.throwIfAborted();
    if (task) { analysis.stage = "正在保存镜头表"; analysis.batch = ""; }
    await file.flush();
    task?.signal.throwIfAborted();
    if (flow.findNode(id) !== node || previous !== shots.value || revision !== JSON.stringify(shots.value)) throw Error("分析期间镜头表已变化，请重试。");
    const base = useSaved ? previous : original;
    const next: ShotDocument = { ...base, shots: base.shots.map(row => ({ ...row })), assets: previous.assets.map(asset => ({ ...asset })), batch: { ...base.batch } };
    mergeAssets(next, original.assets);
    if (next.assets.length > 200) throw Error("合并原稿后资产超过 200 个，请分卷导入。");
    if (withAnalysis) next.originalAnalysisRun = crypto.randomUUID();
    if (!useSaved) {
      next.sourceNodeId = texts[0]?.source ?? null;
      next.batch.assetGroupId = previous.batch.assetGroupId;
    }
    for (const [i, clip] of clips.entries()) {
      const row = next.shots[i]!, parsed = original.shots[i]!;
      const columns = technicalColumns(clip);
      for (const key of Object.keys(columns) as (keyof typeof columns)[]) {
        if (!useSaved || !row[key] || row[key] === parsed[key] || row[key] === baseColumns[i]![key]) row[key] = columns[key];
      }
      if (withAnalysis) {
        row.originalAssets = [...new Set([...(row.originalAssets ?? []), ...(parsed.originalAssets ?? clip.assets.map(a => a.name))])];
        if (!parsed.originalAssets) mergeAssets(next, clip.assets);
        if (row.originalAssets.length > 150 || next.assets.length > 200) throw Error("原稿提取的资产超过镜头表容量，请分卷导入。");
      }
    }
    if (writing !== writingContext.value || (writing && texts[0]?.text !== linkedTexts.value[0]?.text)) {
      throw Error("分析期间写作资料已变化，请重新导入。");
    }
    if (!useSaved && writing) {
      const previousNames = new Set(previous.assets.map(asset => asset.name));
      mergeAssets(next, writing.assets.filter(asset => !previousNames.has(asset.name)));
      if (next.assets.length > 200) throw Error("合并后资产超过 200 项，请减少写作关联的资产。");
    }
    if (task) analysis.canCancel = false;
    file.value.value = next;
    try { await file.touch(true); }
    catch (error) { file.value.value = previous; throw error; }
    openWorkbench(1);
    if (unverified) ElMessage.warning(`有 ${unverified} 条 AI 摘录无法在对应原文核实，已略过。`);
    if (!useSaved && defaultDurations.length) {
      const affected = defaultDurations.length <= 8 ? `第 ${defaultDurations.join("、")} 镜` : `${defaultDurations.length} 个镜头`;
      ElMessage.warning(`${affected}缺少时长，已按每镜 5 秒导入，可在镜头表修改。`);
    }
    ElMessage.success(`已${withAnalysis ? "分析" : "导入"} ${clips.length} 镜，共 ${totalDuration(next.shots)} 秒`);
  } catch (error) {
    const reason = (error as { response?: { data?: { message?: string } } })?.response?.data?.message || (error instanceof Error ? error.message : "原稿导入失败");
    const saved = task && analysis.saved ? `已保存 ${analysis.saved} 镜分析进度，使用相同模型和原稿可继续。` : "";
    if (analysisController?.signal.aborted) { if (saved) ElMessage.info(saved); }
    else ElMessage.error([reason, saved].filter(Boolean).join(" "));
  } finally {
    clearInterval(analysisTimer);
    analysis.stage = "";
    importing.value = false;
    analysisController = undefined;
  }
}
let sourceRevision = 0;
let loadedSourceId: string | undefined;
async function loadSource() {
  const revision = ++sourceRevision;
  const sourceId = sourceNodeId.value;
  if (sourceId !== loadedSourceId) {
    loadedSourceId = undefined;
    sourceScript.value = undefined;
    episodeIndex.value = 0;
  }
  if (!sourceId || !file.ready.value) return;
  try {
    const path = (flow.findNode(sourceId)?.data as { filePath?: string } | undefined)?.filePath ?? `assets/${sourceId}/script.json`;
    const script = normalizeScriptDocument(await files.getWorkspaceFiles().readJson(path));
    if (sourceNodeId.value !== sourceId || revision !== sourceRevision) return false;
    // 仅首次载入用脚本中保存的集。刷新时保留用户当前选集，并随上游重排移动。
    const active = loadedSourceId === sourceId
      ? sourceScript.value?.episodes[episodeIndex.value]?.id
      : shots.value.sourceNodeId === sourceId ? shots.value.episodeId : undefined;
    loadedSourceId = sourceId;
    sourceScript.value = script;
    if (active) episodeIndex.value = script.episodes.findIndex(item => item.id === active);
  } catch {
    if (revision === sourceRevision) sourceScript.value = undefined;
    return false;
  }
}
watch([sourceNodeId, () => file.ready.value], () => { void loadSource(); }, { immediate: true });
// 剧本节点的输出变化（Agent 写完新的一集）时重新读取。
watch(() => sourceNodeId.value && inputs.getSourceValue(sourceNodeId.value, "text")?.value, () => { void loadSource(); });
const sourceCharacters = computed(() => sourceScript.value ? parseEntities(sourceScript.value.sections.characters, "character").map(item => item.name) : []);

// —— 状态 ——
const canGenerate = computed(() => file.ready.value);
const step1Done = computed(() => shots.value.shots.length > 0 && shots.value.shots.every(shot => shot.description.trim()));
const step2Done = computed(() => step1Done.value && shots.value.assets.every(asset => !!asset.image));
const step3Done = computed(() => step1Done.value && shots.value.shots.every(shot => shot.imagePrompt.trim() && shot.videoPrompt.trim() && !shotIsStale(shot)));
const stepsDone = computed(() => step1Done.value && step3Done.value);
const doneCount = computed(() => [step1Done.value, step2Done.value, step3Done.value].filter(Boolean).length);
const stepItems = computed(() => [
  { index: 1 as const, label: "确认镜头", done: step1Done.value, detail: `${shots.value.shots.length} 个镜头${step1Done.value ? "已就绪" : ""}` },
  { index: 2 as const, label: "准备资产", done: step2Done.value, detail: !shots.value.assets.length && shots.value.mode === "original" ? "无已提取资产" : `${shots.value.assets.filter(item => item.image).length}/${shots.value.assets.length} 已生成` },
  { index: 3 as const, label: "合成提示词", done: step3Done.value, detail: `${shots.value.shots.filter(shot => shot.imagePrompt && shot.videoPrompt && !shotIsStale(shot)).length}/${shots.value.shots.length} 已合成` },
]);
const hasBatch = computed(() => !!(shots.value.batch.assetGroupId || Object.keys(shots.value.batch.imageNodes).length || Object.keys(shots.value.batch.videoNodes).length));
const downloadUrl = ref("");
watch([() => outputs.value.text?.value ?? "", () => node.selected], ([text, visible], _old, onCleanup) => {
  downloadUrl.value = "";
  if (!visible || !text) return;
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  downloadUrl.value = url;
  onCleanup(() => URL.revokeObjectURL(url));
}, { immediate: true });

function changed() {
  for (const shot of shots.value.shots) if (!shot.promptSource && (shot.imagePrompt || shot.videoPrompt)) shot.promptSource = promptSource(shot,shots.value);
  void file.touch().catch(error => ElMessage.error(error instanceof Error ? error.message : "脚本保存失败")); }
function openWorkbench(step?: 1 | 2 | 3) { if (step) shots.value.step = step; workbench.value = true; }
function setStep(step: 1 | 2 | 3) { shots.value.step = step; if (step === 2) syncAssetsFromShots(); changed(); }
function viewPrompt(shotId: string) { focusShot.value = shotId; setStep(3); }

const withPictures = ref(false);
const directionIndex = computed(() => shots.value.shots.findIndex(shot => shot.id === directorId.value));
const activeDirection = computed(() => shots.value.shots[directionIndex.value]);
const reviewShot = shallowRef<Shot>();
const designProgress = ref("");
const batchShotId = ref("");
const directorStatus = computed(() => designProgress.value || (singleJobs.size ? `逐镜导演 · ${singleJobs.size} 镜分析中` : ""));
function openDirector() {
  const target = shots.value.shots.find(shot => shot.id === batchShotId.value || singleJobs.has(shot.id));
  directorId.value = target?.id ?? shots.value.shots[0]?.id ?? "";
  openWorkbench();
}
const directorRevision = ref(0);
const adopting = ref(false);
const batchStatus = computed(() => {
  if (designProgress.value || adopting.value) {
    return { progress: designProgress.value, adopting: adopting.value, ready: 0, pending: 0, stale: 0, current: false };
  }
  const { ready, pending, stale } = batchShots(shots.value);
  return { progress: designProgress.value, adopting: adopting.value, notes: pending.length ? shots.value.directionBatch?.notes : undefined,
    ready: ready.length, pending: pending.length, stale,
    current: ready.some(shot => shot.id === directorId.value) };
});
const previsBusy = ref(false);
const directorBusy = computed(() => generating.value || importing.value || synthesizing.value || !!batching.value || !!designProgress.value || adopting.value || previsBusy.value);
const previs = usePrevisLink(id, shots, () => file.touch(true), sceneLink.plate);
let designController: AbortController | undefined;
const compileController = new AbortController();
onScopeDispose(() => {
  designController?.abort();
  for (const job of singleJobs.values()) job.controller.abort();
  compileController.abort();
});
watch(workbench, value => { if (!value) directorId.value = ""; });

function directionVersion(shot: Shot) {
  return shotStamp([shot.id, promptSource(shot,shots.value), shot.directionDraft, shot.directionLocks ?? [], nearbyShots(shot,shots.value)]);
}
function storeDesign(shot: Shot, plan: ShotDirection | undefined, locks: DirectionKey[], adopt: boolean) {
  if (plan) {
    const message = directionError(plan,shot.duration);
    if (message) throw Error(message);
  }
  if (adopt) {
    shot.direction = normalizeDirection(plan);
    delete shot.directionDraft;
  } else shot.directionDraft = normalizeDirection(plan);
  shot.directionLocks = [...locks];
}
function updateDirection(doc: ShotDocument, shot: Shot, plan: ShotDirection | undefined, locks: DirectionKey[], adopt: boolean) {
  const entry = doc.directionBatch?.entries.find(item => item.id === shot.id);
  const reviewed = entry?.saved && entry.version === batchVersion(shot, doc);
  storeDesign(shot,plan,locks,adopt);
  if (entry && doc.directionBatch) {
    const entries = reviewed && !adopt
      ? doc.directionBatch.entries.map(item => item === entry ? { ...item, version: batchVersion(shot, doc) } : item)
      : doc.directionBatch.entries.filter(item => item !== entry);
    doc.directionBatch = { ...doc.directionBatch, entries };
  }
}
async function saveDirection(plan: ShotDirection | undefined, locks: DirectionKey[], adopt: boolean) {
  const doc = shots.value, shot = activeDirection.value, verify = gridGuard();
  if (directorBusy.value || !shot || singleJobs.has(shot.id)) return;
  const revision = directionVersion(shot);
  adopting.value = true;
  try {
    await gridWrite(() => {
      verify();
      if (activeDirection.value !== shot || directionVersion(shot) !== revision) throw Error("镜头已变化，请重新确认。");
      return persistDesigns(doc, [shot], () => updateDirection(doc, shot, plan, locks, adopt));
    });
    if (activeDirection.value === shot) directorId.value = "";
  } catch (error) { reportError(error); }
  finally { adopting.value = false; }
}
function inputAssets(shot: Shot) {
  return sceneLink.assets(shot, mentionedAssets(shot.description, shots.value.assets, shot.originalAssets));
}
function productionNotes(shot: Shot) {
  const video = media.defaultVideoModel.value;
  const image = media.defaultImageModel.value;
  return [
    image && "当前分镜模型 " + image.label,
    video && "当前视频模型 " + video.label + "，支持的邻近时长 " + batchSeconds(shot.duration,video) + " 秒。请保留脚本的实际秒数，模型设置留待提交前核对。",
    "本镜可用素材 " + inputAssets(shot).map(a=>"@"+a.name).join("、"),
    sceneLink.plate(shot)?.asset.description,
  ].filter(Boolean).join("\n");
}
function requestVersion(shot: Shot) {
  return shotStamp([directionVersion(shot),shot.imagePrompt,shot.videoPrompt,productionNotes(shot),withPictures.value,
    inputAssets(shot).map(a=>[a.id,a.description,a.image?.path]),film.read(),writingContext.value?.guidance]);
}
function modelVersion() {
  const model = textModel.selected.value;
  return shotStamp([model?.providerId, model?.modelId, textModel.thinkingLevel.value, withPictures.value]);
}
async function readShot(shot: Shot, request: string, systemPrompt: string, signal: AbortSignal, activity = "逐镜导演") {
  const source = shots.value, revision = requestVersion(shot);
  const selection = textModel.selected.value && modelVersion();
  const refs = withPictures.value ? inputAssets(shot).filter(a=>a.image).slice(0,3) : [];
  const directory = refs.length ? (await files.getWorkspaceFiles().list()).directory : undefined;
  if (!textModel.models.value.length) await textModel.load();
  const model = textModel.selected.value;
  if (!model) throw Error("请先在脚本节点选择语言模型");
  function check() {
    signal.throwIfAborted();
    if (selection && selection !== modelVersion()) throw Error("模型或推理设置已变化，请重新确认");
    if (flow.findNode(id) !== node || shots.value !== source || !source.shots.includes(shot) || revision !== requestVersion(shot)) throw Error("镜头或参考已变化，未覆盖本镜");
  }
  check();
  const guidance = writingContext.value?.guidance;
  const context = [request,productionNotes(shot), guidance && "【写作设定，仅作风格和世界观参考】\n" + guidance,
    ...refs.map((asset,i)=> "附件图 " + (i+1) + " 对应 @" + asset.name)].filter(Boolean).join("\n");
  const result = await ai.generate({
    activityTitle: activity + " · 第 " + (source.shots.indexOf(shot) + 1) + " 镜",
    providerId:model.providerId, modelId:model.modelId, signal, requireComplete:true,
    prompt:film.append(context,"script",shot.description), systemPrompt, thinkingLevel:textModel.thinkingLevel.value || undefined,
    ...(refs.length ? { directory, requireImageReferences: true, references: refs.map(a=>({dataType:"IMAGE" as const,value:{url:a.image!.path,mimeType:a.image!.mimeType}})) } : {}),
  });
  check();
  return result.text;
}
async function designOne(shot: Shot, notes: string, draft: ShotDirection, locks: DirectionKey[], signal: AbortSignal, previousDraft?: ShotDirection) {
  const prompt = directionPrompt(shot,shots.value,notes,draft,locks,previousDraft);
  const result = await readShot(shot,prompt,"你是专业分镜导演。遵照项目和导演设定，只返回单镜 JSON 设计。",signal);
  const raw = parseJsonReply(result);
  const plan = normalizeDirection(raw);
  if (!plan || !Array.isArray((raw as ShotDirection).beats) || (raw as ShotDirection).beats.length !== plan.beats.length
    || directionKeys.some(k=> !locks.includes(k) && !plan[k].trim())) throw Error("设计不完整，请重试或手动编辑");
  for (const key of locks) plan[key] = draft[key];
  const error = directionError(plan,shot.duration);
  if (error) throw Error(error);
  return plan;
}
function reportError(error: unknown) { ElMessage.error(error instanceof Error ? error.message : String(error)); }
function studioAction(command: string) {
  if (directorBusy.value || singleJobs.size) return;
  if (command === "previs") return createPrevis();
  if (command === "read") return readPrevis();
  return startDesignBatch(command === "all" ? "all" : "missing", "");
}
function stopDesignBatch() {
  designController?.abort();
}
function documentAvailable(doc: ShotDocument) {
  return !compileController.signal.aborted && file.ready.value &&
    shots.value === doc && flow.findNode(id) === node;
}

async function startSingleDesign(shot: Shot, notes: string, draft: ShotDirection, locks: DirectionKey[]) {
  const doc = shots.value, verify = gridGuard();
  const original = requestVersion(shot), selection = textModel.selected.value && modelVersion();
  const available = () => documentAvailable(doc) && activeDirection.value === shot && workbench.value &&
    !directorBusy.value && !singleJobs.has(shot.id) && requestVersion(shot) === original;
  if (!available()) return;
  if (shot.directionDraft && !await ElMessageBox.confirm("成功后会替换本镜已存草稿，保留锁定项和已采用版本。", "重新设计本镜",
    { confirmButtonText: "开始分析", cancelButtonText: "保留原稿" }).then(() => true, () => false)) return;
  if (!available()) return;
  const controller = new AbortController();
  const job = { controller, notes, draft: normalizeDirection(draft)!, locks: [...locks] };
  singleJobs.set(shot.id, job);
  const label = `第 ${doc.shots.indexOf(shot) + 1} 镜`;
  const check = () => {
    controller.signal.throwIfAborted();
    verify();
    if (selection && selection !== modelVersion()) throw Error("模型或推理设置已变化，请重新确认");
    if (!doc.shots.includes(shot) || requestVersion(shot) !== original) throw Error("镜头或参考已变化，未覆盖原稿。");
  };
  try {
    await gridWrite(() => { check(); return file.verifyRevision(); });
    check();
    const plan = await designOne(shot, notes, job.draft, job.locks, controller.signal);
    await gridWrite(async () => {
      check();
      await persistDesigns(doc, [shot], () => updateDirection(doc, shot, plan, job.locks, false));
    });
    ElMessage.success(label + "导演草稿已保存，请核对后采用。");
  } catch (error) {
    if (controller.signal.aborted) ElMessage.info(label + "分析已停止。");
    else ElMessage.error(label + " " + (error instanceof Error ? error.message : String(error)));
  } finally { singleJobs.delete(shot.id); }
}

// 每镜草稿与批次进度一起保存。采用时整批只写一次，失败则恢复原先的设计。
async function persistDesigns(doc: ShotDocument, targets: Shot[], update: () => void) {
  const batch = doc.directionBatch;
  const before = targets.map(shot => ({shot, plan:shot.direction, draft:shot.directionDraft, locks:shot.directionLocks}));
  try {
    update();
    await file.touch(true);
  } catch (error) {
    doc.directionBatch = batch;
    for (const {shot,plan,draft,locks} of before) {
      shot.direction = plan;
      shot.directionDraft = draft;
      shot.directionLocks = locks;
    }
    throw error;
  }
  if (targets.some(shot => shot === activeDirection.value)) directorRevision.value++;
}
async function startDesignBatch(mode: DirectionBatchMode, notes: string) {
  const doc = shots.value, opened = directorId.value;
  if (directorBusy.value || singleJobs.size || !workbench.value || !documentAvailable(doc)) return;
  const verify = gridGuard();
  if (doc.shots.length > shotCountLimit) return ElMessage.warning(`每个脚本最多保存 ${shotCountLimit} 镜，请先拆分脚本`);
  const described = doc.shots.filter(shot => shot.description.trim());
  const targets = mode === "resume" ? batchShots(doc).pending : mode === "all" ? described :
    described.filter(shot => !shot.direction && !shot.directionDraft);
  if (!targets.length) return ElMessage.info(mode === "missing" ? "没有待设计的镜头，已有草稿或已采用的镜头会跳过。" : "没有可分析的镜头，请先填写画面描述");
  if (new Set(doc.shots.map(shot => shot.id)).size !== doc.shots.length) return ElMessage.warning("镜头编号重复，请检查镜头表");
  const model = textModel.selected.value, selection = modelVersion();
  if (!model) return ElMessage.warning("请先选择语言模型");
  const queue = targets.map(shot => ({ shot, index:doc.shots.indexOf(shot), version:requestVersion(shot) }));
  let entries = mode === "resume" ? doc.directionBatch!.entries : targets.map(shot => ({id:shot.id, version:batchVersion(shot, doc), saved:false}));
  const drafts = targets.filter(shot => shot.directionDraft).length;
  const skipped = mode !== "resume" ? doc.shots.length - described.length : 0;
  const message = [
    `将用 ${model.label} 依次分析 ${targets.length} 镜，逐镜调用并按模型计费。`,
    withPictures.value ? "每镜最多附 3 张已绑定的资产图。" : "仅发送文字。",
    skipped ? `跳过 ${skipped} 个没有画面描述的镜头。` : "",
    notes.trim() ? "输入的要求将应用到本次分析的每一镜。" : "",
    drafts ? `成功后会替换其中 ${drafts} 镜的旧草稿和时间轴。` : "",
    mode !== "resume" && doc.directionBatch?.entries.length ? "新一批开始保存后，「采用本批」只处理新批次。" : "",
    "保留锁定项，已采用版本保持不变。可随时停止，已保存的草稿会保留。",
  ].join("");
  const title = mode === "all" ? "AI 分析全部镜头" : mode === "resume" ? "继续分析未完成镜头" : "AI 设计未编排镜头";
  if (!await ElMessageBox.confirm(message, title, {confirmButtonText:"开始分析",cancelButtonText:"取消"}).then(()=>true,()=>false)) return;
  if (directorBusy.value || singleJobs.size || !workbench.value || !documentAvailable(doc) || directorId.value !== opened) return;
  function unchanged(item: typeof queue[number]) {
    return documentAvailable(doc) && selection === modelVersion() &&
      doc.shots[item.index] === item.shot && requestVersion(item.shot) === item.version;
  }
  if (!queue.every(unchanged)) return ElMessage.warning("镜头或模型已变化，请重新确认分析范围");
  if (!opened) directorId.value = targets[0]!.id;
  designController = new AbortController();
  const signal = designController.signal;
  let done = 0;
  try {
    batchShotId.value = targets[0]!.id;
    designProgress.value = "正在保存当前脚本…";
    await gridWrite(async () => {
      verify();
      await file.touch(true);
      await file.verifyRevision();
    });
    for (const item of queue) {
      signal.throwIfAborted();
      verify();
      if (!unchanged(item)) throw Error("镜头或模型已变化，请重新核对");
      const {shot, index} = item;
      batchShotId.value = shot.id;
      designProgress.value = `正在分析第 ${index+1} 镜 · 已保存 ${done}/${queue.length} 镜`;
      const previous = doc.shots[index-1];
      const prior = previous && entries.find(entry => entry.id === previous.id && entry.saved);
      const previousDraft = previous && prior && prior.version === batchVersion(previous,doc) ? previous.directionDraft : undefined;
      const plan = await designOne(shot, notes, startDirection(shot), shot.directionLocks ?? [], signal, previousDraft);
      await gridWrite(() => {
        signal.throwIfAborted();
        verify();
        if (!unchanged(item)) throw Error("镜头或模型已变化，未覆盖本镜");
        return persistDesigns(doc, [shot], () => {
          storeDesign(shot,plan,shot.directionLocks ?? [],false);
          entries = entries.map(entry => entry.id === shot.id ? {id:shot.id, saved:true, version:batchVersion(shot,doc)} : entry);
          doc.directionBatch = {entries, notes};
        });
      });
      done++;
    }
    ElMessage.success(`已保存 ${done} 镜导演草稿，请核对后采用`);
  } catch (error) {
    if (signal.aborted) ElMessage.info(`已停止，本次保留 ${done} 镜草稿`);
    else ElMessage.error(`第 ${queue[done]!.index+1} 镜未完成，已暂停并保留 ${done} 镜草稿。${error instanceof Error ? error.message : String(error)}`);
  } finally {
    designController = undefined;
    designProgress.value = "";
    batchShotId.value = "";
  }
}
async function adoptDesignBatch() {
  const doc = shots.value, opened = directorId.value;
  if (directorBusy.value || singleJobs.size || !workbench.value || !documentAvailable(doc) || !opened) return;
  const {ready} = batchShots(doc);
  if (!ready.length) return ElMessage.info("没有可采用的本批草稿");
  const versions = ready.map(shot => batchVersion(shot,doc));
  const replacing = ready.filter(shot => shot.direction).length;
  const numbers = ready.map(shot => doc.shots.indexOf(shot)+1);
  const summary = `采用本批 ${ready.length} 镜（镜号 ${numbers.join("、")}），其中 ${replacing} 镜将更新已采用的设计。其余镜头不变。已有提示词会保留，请按需重新合成。`;
  if (!await ElMessageBox.confirm(summary, "采用本批草稿", {confirmButtonText:"确认采用", cancelButtonText:"继续检查"}).then(()=>true,()=>false)) return;
  if (directorBusy.value || singleJobs.size || !workbench.value || !documentAvailable(doc) || opened !== directorId.value) return;
  const current = batchShots(doc).ready;
  if (ready.length !== current.length || ready.some((shot,i) => shot !== current[i] || doc.shots[numbers[i]!-1] !== shot || versions[i] !== batchVersion(shot,doc))) {
    return ElMessage.warning("镜头或草稿已变化，请重新核对");
  }
  adopting.value = true;
  try {
    const adopted = new Set(ready.map(shot => shot.id));
    await persistDesigns(doc, ready, () => {
      for (const shot of ready) storeDesign(shot,shot.directionDraft,shot.directionLocks ?? [],true);
      const batch = doc.directionBatch!;
      const entries = batch.entries.filter(entry => !adopted.has(entry.id));
      doc.directionBatch = entries.length ? { entries, notes: batch.notes } : undefined;
    });
    ElMessage.success(`已采用 ${ready.length} 镜，请重新合成受影响的提示词`);
  } catch (error) { reportError(error); }
  finally { adopting.value = false; }
}
async function createPrevis(ids?: string[]) {
  if (directorBusy.value) return;
  previsBusy.value = true;
  try {
    if (previs.linked.value && !await ElMessageBox.confirm("将关联新预演，已有白模节点仍留在画布。预演只读取已采用的设计。","新建白模预演").then(()=>true,()=>false)) return;
    for (const shot of shots.value.shots) if (!ids || ids.includes(shot.id)) sceneLink.check(shot);
    const result = await previs.create(ids);
    directorId.value="";
    workbench.value=false;
    focusNodes([result.nodeId]);
    ElMessage.success("已创建白模预演，共 "+result.count+" 镜。调整后可在导演工具取回机位与走位。");
  } catch(e) { reportError(e); } finally { previsBusy.value=false; }
}
async function readPrevis() {
  if (directorBusy.value) return;
  previsBusy.value = true;
  try {
    const doc = shots.value, revision = shotStamp([doc.shots,doc.previsNodeId]);
    const rows = await previs.read();
    const summary = rows.map(row=>{
      const i=doc.shots.findIndex(s=>s.id===row.shotId);
      return "第 "+(i+1)+" 镜 · "+[row.shotSize,row.lens,row.camera,row.blocking].filter(Boolean).join(" / ");
    });
    if (!await ElMessageBox.confirm(h("div",{style:"max-height:46vh;overflow:auto;white-space:pre-wrap"},[
      h("b","写入导演草稿的摄影、机位与动作项，保留锁定项，采用后生效。"),
      ...summary.map(text=>h("p",text))]),"核对白模机位与走位",{confirmButtonText:"写入草稿",cancelButtonText:"取消"}).then(()=>true,()=>false)) return;
    const latest = await previs.read();
    if (doc !== shots.value || revision !== shotStamp([doc.shots,doc.previsNodeId]) || shotStamp(rows)!==shotStamp(latest)) throw Error("脚本或预演已变化，请重新核对");
    const updates=rows.map(row=>{
      const shot=doc.shots.find(s=>s.id===row.shotId)!;
      const plan=startDirection(shot), locks=shot.directionLocks ?? [];
      if (!locks.includes("lens")) plan.lens=[row.shotSize,row.lens].filter(Boolean).join(" · ") || plan.lens;
      if (row.camera && !locks.includes("movement")) plan.movement=row.camera;
      if (row.blocking && !locks.includes("action")) {
        const original = plan.action.split("\n").filter(line => !line.startsWith("【白模走位】")).join("\n").trim();
        plan.action = [original,"【白模走位】"+row.blocking].filter(Boolean).join("\n");
      }
      const issue = directionError(plan,shot.duration);
      if (issue) throw Error(issue);
      if (directionKeys.some(k=>plan[k].length>1600)) throw Error("预演信息过长，请分镜取回");
      return {shot,plan,locks};
    });
    for (const item of updates) storeDesign(item.shot,item.plan,item.locks,false);
    await file.touch(true);
    directorId.value=updates[0]?.shot.id ?? "";
  } catch(e) { reportError(e); } finally { previsBusy.value=false; }
}

const blockingDraft = shallowRef<BlockingPlan>();
const savingBlocking = ref(false);
const persistence = useNodePersistence();
const requestBoardImport = inject<((directory: string, canvasPath: string, nodeId: string) => Promise<void>) | undefined>("requestBoardScriptImport", undefined);
const applyingToBoard = ref(false);
const canApplyToBoard = computed(() => file.ready.value && !!shots.value.shots.length && !applyingToBoard.value && !generating.value && !importing.value && !synthesizing.value && !batching.value);
async function applyToBoard() {
  const context = persistence?.();
  if (!requestBoardImport || !canApplyToBoard.value) return;
  const pending = shots.value.shots.find(shot=> (shot.imagePrompt || shot.videoPrompt) && shotIsStale(shot));
  if (pending) {
    openWorkbench(3);
    focusShot.value=pending.id;
    ElMessage.warning("镜头已改稿，请重新合成提示词或核对后沿用，再应用到故事板。");
    return;
  }
  if (!context) { ElMessage.warning("请先打开当前脚本所在的画布。"); return; }
  applyingToBoard.value = true;
  try {
    await file.touch(true);
    await context.save();
    if (flow.findNode(id) !== node) throw new Error("脚本节点已变更，请重新选择。");
    await requestBoardImport(context.directory, context.canvasPath, id);
    workbench.value = false;
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "无法打开故事板。");
  } finally { applyingToBoard.value = false; }
}
let originalBlocking = "";
function blockingRevision() {
  return JSON.stringify([shots.value.episodeId, shots.value.shots.map(({id, description, camera, dialogues, duration, shotSize}) =>
    [id, description, camera, dialogues, duration, shotSize]), shots.value.blocking, shots.value.shots.map(sceneLink.stamp)]);
}
function openBlocking() {
  if (blockingDraft.value || !file.ready.value) return;
  try {
    originalBlocking = blockingRevision();
    blockingDraft.value = draftBlocking(shots.value, shots.value.blocking);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "无法读取镜头走位"); }
}
async function readBlockingFrame(path: string) {
  const content = await files.getWorkspaceFiles().read(path);
  const mime = blockingFrames.value.find(frame => frame.url === path)?.mimeType
    ?? shots.value.assets.find(asset => asset.image?.path === path)?.image?.mimeType;
  return new Blob([content], { type: mime || "application/octet-stream" });
}
async function blockingDirectory() {
  return (await files.getWorkspaceFiles().list()).directory;
}
const blockingFrames = computed(() => {
  if (!blockingDraft.value) return [];
  const seen = new Set<string>();
  return flow.getNodes.value.flatMap(source => {
    const image = nodeImage(source.id);
    if (!image) return [];
    const saved = normalizeDirecting(source.data.sceneDirecting);
    const directing = saved?.image.path === image.path ? saved : undefined;
    if (seen.has(image.path) && !directing) return [];
    seen.add(image.path);
    return [{label: String(source.data.label || "画布图片"), url: image.path, mimeType: image.mimeType, directing}];
  });
});
async function suggestBlocking(plan: BlockingPlan, shotId: string, signal: AbortSignal, useImage = true) {
  if (!textModel.models.value.length) await textModel.load();
  const model = textModel.selected.value;
  if (!model) throw new Error("请先在脚本节点选择文本模型，或直接手动编辑走位");
  const doc = shots.value, stage = plan.shots[shotId];
  const mapped = doc.batch.imageNodes[shotId];
  const source = mapped ? flow.findNode(mapped) : undefined;
  const linked = source?.data.shotSource?.ownerId === id && source.data.shotSource.shotId === shotId ? nodeImage(mapped!) : undefined;
  const frame = useImage ? stage?.startFrame ?? (linked && {url: linked.path, mimeType: linked.mimeType}) : undefined;
  const directory = frame ? (await files.getWorkspaceFiles().list()).directory : undefined;
  signal.throwIfAborted();
  const result = await ai.generate({providerId: model.providerId, modelId: model.modelId, thinkingLevel: textModel.thinkingLevel.value || undefined,
    systemPrompt: blockingSystem, prompt: blockingContext(doc, plan, shotId), signal, requireComplete: true,
    ...(frame ? {directory, references: [{dataType: "IMAGE" as const, value: frame}], requireImageReferences: true} : {}),
  });
  signal.throwIfAborted();
  if (!blockingDraft.value || shots.value !== doc || originalBlocking !== blockingRevision()) throw Error("镜头表已变化，请关闭后重新打开走位编辑器");
  return applyBlockingSuggestion(plan, doc, shotId, result.text);
}
const hasPlateDirection = computed(() => !!sceneLink.count.value && shots.value.shots.some(shot => sceneLink.plate(shot)?.directing));
function layoutFor(shot: Shot) {
  const layout = sceneLink.directing(shot);
  if (layout) return directingConstraint(layout, shot.duration);
  const doc = shots.value;
  return doc.blocking && shotConstraint(doc.blocking, doc.shots, shot.id);
}
function boundBlocking(shotId: string) {
  const plan = shots.value.blocking, stage = plan?.shots[shotId];
  const shot = shots.value.shots.find(item => item.id === shotId);
  const constraint = shot && layoutFor(shot);
  if (!constraint) return;
  const first = shots.value.batch.imageNodes[shotId], last = shots.value.batch.endFrameNodes?.[shotId];
  const validFirst = first && shot && checkShotBatch(shot, first) && bindingMatches(first);
  const lastSource = last ? flow.findNode(last)?.data.shotEndSource : undefined;
  const firstImage = validFirst ? nodeImage(first) : undefined;
  const lastImage = last && shot && lastSource?.ownerId === id && lastSource.shotId === shotId && lastSource.layout === constraint.endImage
    && checkShotBatch(shot, last) && bindingMatches(last) ? nodeImage(last) : undefined;
  const startFrame = stage?.startFrame ?? (firstImage && {url:firstImage.path, mimeType:firstImage.mimeType});
  const endFrame = stage?.endFrame ?? (lastImage && {url:lastImage.path, mimeType:lastImage.mimeType});
  return { image: constraint.image, video: constraint.video,
    ...(validFirst ? {storyboardNodeId:first} : {}),
    ...(startFrame ? {startFrame} : {}), ...(endFrame ? {endFrame} : {}) };
}
function syncBlocking() {
  const doc = shots.value;
  const active = new Set(doc.shots.map(shot => shot.id));
  const cache = new Map<string, ReturnType<typeof boundBlocking>>();
  for (const child of flow.getNodes.value) {
    const source = child.data.shotSource;
    if (source?.ownerId !== id || !active.has(source.shotId) || !["remote-imageGenerationNode", "remote-videoGenerationNode"].includes(child.type ?? "")
      || child.data.shotGridSource || child.data.shotEndSource || child.data.videoRetakeAttempt || child.data.imageRetakeAttempt) continue;
    if (!cache.has(source.shotId)) cache.set(source.shotId, boundBlocking(source.shotId));
    const binding = cache.get(source.shotId);
    if (JSON.stringify(child.data.shotBlocking) !== JSON.stringify(binding)) child.data.shotBlocking = binding;
  }
}
watch([() => file.ready.value, () => flow.getNodes.value.length, () => (shots.value.blocking || hasPlateDirection.value) &&
  JSON.stringify(shots.value.shots.map(shot => boundBlocking(shot.id)))],
([ready]) => { if (ready && !savingBlocking.value) syncBlocking(); }, {flush: "post"});
async function saveBlocking(draft: BlockingPlan) {
  if (savingBlocking.value || !blockingDraft.value) return;
  savingBlocking.value = true;
  const doc = shots.value;
  try {
    const plan = normalizeBlocking(draft);
    if (doc.shots.some(shot => draft.shots[shot.id]?.directing && !plan?.shots[shot.id]?.directing)) throw Error("本镜调度中有无效位置或关键帧，请先核对。");
    if (!plan || doc.shots.some(shot => !plan.shots[shot.id])) throw Error("走位草稿中缺少镜头或场景，请核对后再同步");
    if (originalBlocking !== blockingRevision()) throw Error("镜头表或走位已变化，请关闭后重新打开编辑器");
    const old = doc.blocking;
    doc.blocking = plan;
    try { await file.touch(true); }
    catch (error) { doc.blocking = old; throw error; }
    if (flow.findNode(id) !== node || doc !== shots.value) throw Error("画布已切换，请在原画布查看已保存走位");
    originalBlocking = blockingRevision();
    syncBlocking();
    await persistence?.()?.save();
    blockingDraft.value = undefined;
    ElMessage.success("走位已保存，已关联的分镜图和视频节点会在下次生成时采用");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "走位保存失败"); }
  finally { savingBlocking.value = false; }
}

// —— 生成镜头表 ——
function startMode(mode: "script" | "character" | "manual") {
  if (mode === "manual") {
    if (writingContext.value) {
      try { supplementWritingAssets(shots.value); }
      catch (error) { reportError(error); return; }
    }
    shots.value.mode = "manual";
    delete shots.value.directionBatch;
    shots.value.shots = manualShots();
    if (sourceScript.value) seedAssetsFromScript();
    changed();
    openWorkbench(1);
    return;
  }
  pendingMode.value = mode;
  if (mode === "character" && !characters.value.length) characters.value = sourceCharacters.value.slice(0, 1);
  node.selected = true;
  if (!request.value || (mode === "script" && hasDocuments.value)) void generateShots(mode);
}
function seedAssetsFromScript() {
  if (!sourceScript.value) return;
  const style = sourceScript.value.setup?.style.prompt || sourceScript.value.setup?.style.label || "";
  if (!shots.value.style) shots.value.style = style;
  shots.value.sourceNodeId = sourceNodeId.value ?? null;
}
async function generateShots(mode: "script" | "character", fromAgent = false, requestedEpisode?: number) {
  if (generating.value || attaching.value || importing.value || scriptInUse.value || !file.ready.value) {
    if (fromAgent) throw Error("脚本节点尚未就绪，请稍后再试");
    return;
  }
  if (shots.value.shots.length) {
    const confirmed = await ElMessageBox.confirm("重新生成会替换当前镜头表（资产与已绑定的图片保留）。", "重新生成分镜脚本", { type: "warning", confirmButtonText: "替换", cancelButtonText: "取消" }).then(() => true, () => false);
    if (!confirmed) {
      if (fromAgent) throw Error("用户已取消替换，保留原镜头表");
      return;
    }
  }
  generating.value = true;
  busy.value = true;
  progress.value = 0;
  controller = new AbortController();
  try {
    if (await loadSource() === false) throw Error("上游剧本已变化或无法读取，请核对选集后重试");
    const script = sourceScript.value;
    if (sourceNodeId.value && !script) throw Error("无法读取已连接的剧本，请检查上游节点");
    if (requestedEpisode !== undefined) {
      if (!script?.episodes[requestedEpisode - 1]) throw Error("指定的集数不存在，请核对上游剧本");
      episodeIndex.value = requestedEpisode - 1;
    }
    if (script && episodeIndex.value < 0) throw Error("原选集已不存在，请重新选择一集");
    const texts = linkedTexts.value;
    const writing = writingContext.value;
    const attached = data.value.sourceDocument;
    const empty = texts.find(item => !item.text.trim());
    if (empty) throw Error(`请等待「${empty.name}」加载正文，或为它填写内容`);
    if (!script && !texts.length && !attached && !request.value.trim()) throw Error("请先连接文本、添加文档或填写剧情");
    const references: NonNullable<NodeAiRequest["references"]> = texts.map(item => ({ dataType: "STRING", value: `《${item.name}》\n${item.text}` }));
    if (attached) references.push({ dataType: "FILE", value: { url: attached.url, mimeType: attached.mimeType } });
    const directory = attached ? (await files.getWorkspaceFiles().list()).directory : undefined;
    const sourceTitle = [...texts.map(item => item.name), ...(attached ? [attached.name] : [])].join("、");
    const scriptId = sourceNodeId.value;
    const episode = script?.episodes[episodeIndex.value];
    const target = script ? episodeSeconds(script, episode) : 180;
    const characterTitle = characters.value.join("、");
    let prompt: string;
    let known: ReturnType<typeof entityAssets> = [];
    if (script) {
      prompt = buildShotPrompt(script, { mode, episodeIndex: episodeIndex.value, characters: characters.value, request: request.value.trim(), seconds: target });
      known = entityAssets(scriptEntities(script));
    } else if (references.length) {
      prompt = "根据所附文档正文，按原文的叙事顺序生成分镜脚本，保留人物、场景、关键动作和对白。";
      if (request.value.trim()) prompt += `\n【补充要求】${request.value.trim()}`;
    } else prompt = `把下面的剧情拆成镜头表：\n${request.value.trim()}`;
    if (script && references.length) prompt += "\n结合所附文档正文补充当前所选剧本。";
    const expected = Math.max(1500, target / 6 * 260);
    const document = shots.value;
    const original = JSON.stringify(document.shots);
    const match = [prompt, ...texts.map(item=>item.text)];
    if (writing) {
      prompt += "\n【写作关联设定，作为参考资料】按所附章节正文分镜，沿用下列资产名称与设定。只引用本镜实际出场的资产，不把大纲或其他章节的情节写入当前分镜。\n" + formatWritingReference(writing, document);
      known = [...writing.assets, ...known];
    }
    const memory = film.read();
    if (memory.enabled && memory.entries.length && attached) {
      const workspace = files.getWorkspaceFiles();
      if (/\.(txt|md)$/i.test(attached.name)) match.push((await workspace.readTextSnapshot(attached.url)).text);
      else if (/\.docx?$/i.test(attached.name) && workspace.readWordText) match.push(wordScriptText(await workspace.readWordText(attached.url,controller.signal)));
      controller.signal.throwIfAborted();
    }
    const reply = await textModel.generate(film.append(prompt, "script", match.join("\n")), shotSystemPrompt, text => { progress.value = Math.min(95, Math.round(text.length / expected * 100)); }, controller.signal, { directory, references });
    controller.signal.throwIfAborted();
    if (flow.findNode(id) !== node || document !== shots.value) throw Error("画布已切换，请在原节点重试");
    if (original !== JSON.stringify(document.shots) || scriptId !== sourceNodeId.value
      || episode?.id !== sourceScript.value?.episodes[episodeIndex.value]?.id || episode?.content !== sourceScript.value?.episodes[episodeIndex.value]?.content) {
      throw Error("镜头表或选集已变化，未覆盖当前镜头，请重新生成。");
    }
    if (writing !== writingContext.value || (writing && texts.find(t => t.source === writing.sourceId)?.text
      !== linkedTexts.value.find(t => t.source === writing.sourceId)?.text)) {
      throw Error("生成期间章节或关联资料已变化，未覆盖原有分镜。");
    }
    const previousStyle = document.style;
    if (writing) {
      const next = { ...document, assets: document.assets.map(asset => ({ ...asset })) };
      applyShotReply(next, reply, known);
      supplementWritingAssets(next);
      delete document.directionBatch;
      document.style = next.style;
      document.shots = next.shots;
      document.assets = next.assets;
    } else applyShotReply(document, reply, known);
    document.sourceNodeId = scriptId ?? texts[0]?.source ?? null;
    const style = script?.setup?.style.prompt || script?.setup?.style.label;
    if (style && !previousStyle) document.style = style;
    delete document.blocking;
    delete document.grid;
    delete document.previsNodeId;
    document.batch = { ...createShotDocument().batch, assetGroupId: document.batch.assetGroupId };
    document.mode = mode;
    delete document.originalScript;
    delete document.writingSync;
    delete document.originalAnalysisRun;
    document.step = 1;
    document.episodeId = mode === "script" ? episode?.id ?? null : null;
    document.episodeTitle = mode === "script" ? episode?.title ?? sourceTitle : `角色展示 · ${characterTitle}`;
    if (episode && mode === "script") node.data.label = `脚本 · ${episode.title.split(/[：:]/)[0]}`;
    progress.value = 100;
    await file.touch(true);
    request.value = "";
    ElMessage.success(`已生成 ${document.shots.length} 个镜头`);
  } catch (error) {
    if (fromAgent) throw error;
    if (!(error instanceof Error && error.name === "AbortError")) ElMessage.error(error instanceof Error ? error.message : "分镜脚本生成失败");
  } finally {
    generating.value = false;
    busy.value = false;
    controller = undefined;
  }
}
function cancelGeneration() { controller?.abort(); }
async function resetToChoose() {
  if (!shots.value.shots.length) return;
  if (shots.value.mode === "original") { await importOriginal(); return; }
  pendingMode.value = shots.value.mode === "character" ? "character" : "script";
  node.selected = true;
  await generateShots(pendingMode.value);
}

// —— 资产 ——
function syncAssetsFromShots() {
  const script = sourceScript.value;
  if (!script) return;
  const known = entityAssets(scriptEntities(script));
  for (const shot of shots.value.shots) for (const item of known) {
    if (shot.description.includes(`@${item.name}`) && !shots.value.assets.some(asset => asset.name === item.name)) {
      shots.value.assets.push({ id: crypto.randomUUID(), ...item, image: null, nodeId: null });
    }
  }
  if (!sourceNodeId.value || shots.value.sourceNodeId !== sourceNodeId.value) return;
  for (const asset of shots.value.assets) {
    if (asset.nodeId || asset.image) continue;
    const matches = flow.getNodes.value.filter(n => {
      const origin = n.data.scriptSource;
      return n.type === "remote-imageGenerationNode" && origin?.nodeId === sourceNodeId.value
        && origin.kind === asset.kind && origin.name === asset.name && !!nodeImage(n.id);
    });
    if (matches.length !== 1) continue;
    asset.nodeId = matches[0]!.id;
    asset.image = nodeImage(asset.nodeId)!;
  }
}
type ImageValue = { path: string; mimeType: string };
function nodeImage(nodeId: string): ImageValue | undefined {
  const output = (flow.findNode(nodeId)?.data as { outputs?: Record<string, { dataType?: string; value?: { url?: string; mimeType?: string } }> } | undefined)?.outputs;
  const image = output && Object.values(output).find(item => item?.dataType === "IMAGE" && item.value?.url);
  return image?.value?.url ? { path: image.value.url, mimeType: image.value.mimeType || "image/png" } : undefined;
}
// 画布节点出图或换图后，同步到资产槽（双向同步的另一半：在这里换图会改 nodeId 指向）。
watch(() => shots.value.assets.map(asset => asset.nodeId && [asset.id, asset.nodeId, nodeImage(asset.nodeId)]), () => {
  let dirty = false;
  for (const asset of shots.value.assets) {
    if (!asset.nodeId) continue;
    const image = nodeImage(asset.nodeId);
    if (image && (image.path !== asset.image?.path || image.mimeType !== asset.image?.mimeType)) { asset.image = image; dirty = true; }
  }
  if (dirty && file.ready.value) changed();
});
const canvasImages = computed(() => flow.getNodes.value.flatMap(item => {
  if (item.id === id) return [];
  const image = nodeImage(item.id);
  const origin = item.data?.shotAsset;
  return image ? [{ nodeId: item.id, label: String(item.data?.label ?? "图片"), image,
    assetId: origin?.ownerId === id ? origin.assetId : undefined }] : [];
}));

const readBoardAssetSources = inject<ReadAssetSources | undefined>("readBoardAssetSources", undefined);
const placeScriptAssetImages = inject<PlaceAssetImages | undefined>("placeScriptAssetImages", undefined);
const registerScriptAssetHandler = inject<RegisterAssetHandler | undefined>("registerScriptAssetHandler", undefined);
const canvasActive = inject("nodeCanvasActive", () => true);
const sourceChoices = shallowRef<AssetSource[]>([]);
watch([workbench, () => shots.value.step, canvasActive], () => { sourceChoices.value = []; });

// 仅复用带明确来源且没有上游输入的静态图片。
const boardImages = computed(() => staticAssetImages(flow, id));
function boardImageNode(image: ImageValue) {
  const loaded = boardImages.value.get(image.path);
  return loaded?.mimeType === image.mimeType ? loaded.nodeId : null;
}

async function transferAssets(mode: "pull" | "place", signal: AbortSignal, action: (check: () => void) => Promise<string>) {
  guardBackgroundWork();
  if (!persistence?.() || !file.ready.value) throw Error(file.state.error || "请先打开脚本所在的画布并等待加载完成。");
  if (previsBusy.value || gridOpen.value || blockingDraft.value || stageOpen.value || directorId.value || tableEditor.value?.editing) {
    throw Error("请先完成脚本中正在进行的编辑。");
  }
  const verify = gridGuard();
  const check = () => { signal.throwIfAborted(); verify(); };
  batching.value = mode;
  try {
    return await gridWrite(async () => {
      check();
      await file.verifyRevision();
      check();
      return action(check);
    });
  } finally { batching.value = ""; }
}

type AssetBinding = { asset: ShotAsset; image: ImageValue; nodeId: string | null };
async function saveAssetBindings(bindings: AssetBinding[], check: () => void) {
  check();
  if (!bindings.length) return;
  const previous = bindings.map(({ asset }) => ({ image: asset.image, nodeId: asset.nodeId }));
  for (const { asset, image, nodeId } of bindings) {
    asset.image = image;
    asset.nodeId = nodeId;
  }
  try { await file.touch(true); }
  catch (error) {
    bindings.forEach(({ asset, image, nodeId }, index) => {
      if (asset.nodeId === nodeId && asset.image?.path === image.path) Object.assign(asset, previous[index]);
    });
    throw error;
  }
  check();
}

async function fillBoardImages(images: AssetPicture[], check: () => void) {
  const assets = shots.value.assets;
  if (!assets.length) throw Error("脚本还没有资产，请先在「准备资产」中新增或提取角色、场景、道具。");
  const plan = planAssetFill(assets, images, assetBusy.value);
  const bindings = plan.matches.map(({ asset, image: { path, mimeType } }) => {
    const image = { path, mimeType };
    return { asset, image, nodeId: boardImageNode(image) };
  });
  await saveAssetBindings(bindings, check);
  return [`脚本已补图 ${bindings.length} 项`, plan.existing && `保留已有图 ${plan.existing} 项`, plan.processing && `处理中 ${plan.processing} 项`,
    plan.conflicts && `同名冲突 ${plan.conflicts} 项`, plan.invalid && `图片失效 ${plan.invalid} 项`, plan.missing && `未匹配 ${plan.missing} 项`].filter(Boolean).join("，");
}
const receiveBoardImages: ScriptAssetHandler = (images, signal) => transferAssets("pull", signal, check => fillBoardImages(images, check));
if (registerScriptAssetHandler) onScopeDispose(registerScriptAssetHandler(id, receiveBoardImages));

async function pullBoardImages(sourceId?: string) {
  const read = readBoardAssetSources, context = persistence?.();
  if (!read || batching.value) return;
  if (!context) return ElMessage.warning("请先打开脚本所在的画布。");
  sourceChoices.value = [];
  const signal = compileController.signal;
  try {
    const summary = await transferAssets("pull", signal, async check => {
      const sources = await read(context.directory, signal, sourceId);
      check();
      if (!canvasActive() || !workbench.value || shots.value.step !== 2) return "";
      if (!sources.length) throw Error("当前项目还没有可用的故事板作品。");
      if (sourceId === undefined && sources.length > 1) {
        sourceChoices.value = sources;
        return "";
      }
      const source = sourceId === undefined ? sources[0] : sources.find(item => item.id === sourceId);
      if (!source) throw Error("故事板作品已变化，请重新选择。");
      if (!source.images.length) throw Error("该作品暂无可用的已采用图片。");
      return fillBoardImages(source.images, check);
    });
    if (summary) ElMessage.info(summary);
  } catch (error) { if (!signal.aborted) reportError(error); }
}

async function placeAssetImages() {
  const place = placeScriptAssetImages, signal = compileController.signal;
  if (!place || batching.value) return;
  let focus: string[] = [];
  try {
    const summary = await transferAssets("place", signal, async check => {
      const doc = shots.value;
      if (!canvasActive() || !workbench.value || doc.step !== 2) return "";
      const existing: string[] = [];
      const targets = doc.assets.flatMap(asset => {
        if (!asset.image || assetBusy.value.has(asset.id)) return [];
        if (asset.nodeId && nodeImage(asset.nodeId)) { existing.push(asset.nodeId); return []; }
        const image = { ...asset.image, name: asset.name, kind: asset.kind, assetId: asset.id };
        return [{ asset, image, nodeId: asset.nodeId }];
      });
      if (!targets.length) {
        focus = [...new Set(existing)];
        return existing.length ? `${existing.length} 项资产图已在画布中，无需重复放入。` : "当前没有可放入画布的资产图。";
      }
      const result = await place(targets.map(item => item.image), id, doc.episodeTitle || nodeProps.value.label || "脚本");
      check();
      const bindings: AssetBinding[] = [];
      for (const { asset, image, nodeId: previousId } of targets) {
        const nodeId = result.nodes.get(image.path);
        if (!nodeId) continue;
        const output = nodeImage(nodeId);
        if (!doc.assets.includes(asset) || assetBusy.value.has(asset.id) || asset.nodeId !== previousId || asset.name !== image.name || asset.kind !== image.kind ||
          asset.image?.path !== image.path || asset.image.mimeType !== image.mimeType || output?.path !== image.path || output.mimeType !== image.mimeType) {
          throw Error("资产图或节点已变化，图片节点已保留在画布中，请核对后重试。");
        }
        bindings.push({ asset, image: asset.image, nodeId });
      }
      await saveAssetBindings(bindings, check);
      focus = [...result.nodes.values()];
      return [`画布新增 ${result.added} 个图片节点`, `复用 ${result.nodes.size - result.added} 个`, existing.length && `保留原绑定 ${existing.length} 项`,
        result.skipped && `跳过无效或丢失的图片 ${result.skipped} 张`].filter(Boolean).join("，");
    });
    if (focus.length && canvasActive() && workbench.value && shots.value.step === 2) focusNodes(focus);
    if (summary) ElMessage.info(summary);
  } catch (error) { if (!signal.aborted) reportError(error); }
}

function assetPrompt(asset: ShotAsset) {
  if (asset.customImagePrompt?.trim()) return asset.customImagePrompt;
  const art = asset.kind === "scene" || (asset.kind === "character" && asset.characterForm !== "human")
    ? assetStyleText(shots.value.style || "") : shots.value.style;
  const style = art ? `${art}。` : "";
  if (asset.kind === "character") return `${style}角色设定图：${asset.name}。${asset.description}。${characterViews(asset.characterForm)}`;
  if (asset.kind === "scene") return `${style}场景概念图：${asset.name}。${asset.description}。广角全景，交代空间结构与光线。${emptyPlateRule}`;
  return `${style}道具设定图：${asset.name}。${asset.description}。单个道具多角度展示，纯白背景，材质细节清晰，无文字。`;
}
function imageNodeData(prompt: string, ratio: string, extra: Record<string, unknown> = {}) {
  return { prompt, promptModel: prompt.split("\n").map(text => [{ type: "Write", text }]), ratio, ...extra };
}
// 资产图按「准备资产」里选的生图模型、比例和分辨率建节点；比例选自动时道具 1:1，其余 16:9。
function assetNodeData(asset: ShotAsset, prompt: string) {
  return imageNodeData(prompt, "", { ...imageNodeSettings(imageSettings.value, media.imageModels.value, media.defaultImageModel.value, asset.kind === "prop" ? "1:1" : "16:9"), shotAsset: { ownerId: id, assetId: asset.id, kind: asset.kind, characterForm: asset.characterForm } });
}
async function generateAsset(asset: ShotAsset, prompt: string) {
  if (assetBusy.value.has(asset.id) || !shots.value.assets.includes(asset)) return;
  startingAssets.add(asset.id);
  try {
    const self = flow.findNode(id);
    if (!self) throw new Error("脚本节点已不在画布上");
    const { ids } = addGroupedNodes(flow, self, `资产 · ${asset.name}`, [{ type: "remote-imageGenerationNode", label: `${assetKindLabels[asset.kind]} · ${asset.name}`, width: 360, height: 300, data: assetNodeData(asset, prompt) }], { columns: 1 });
    asset.nodeId = ids[0]!;
    changed();
    await callNode(ids[0]!, "node:generateImage");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "资产生成失败");
  } finally { startingAssets.delete(asset.id); }
}
async function uploadAsset(asset: ShotAsset, upload: File) {
  if (assetBusy.value.has(asset.id) || !shots.value.assets.includes(asset)) return;
  startingAssets.add(asset.id);
  try {
    const path = await files.uploadFile(upload);
    if (flow.findNode(id) !== node || !shots.value.assets.includes(asset)) return;
    asset.image = { path, mimeType: upload.type || "image/png" };
    asset.nodeId = null;
    changed();
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "上传失败"); }
  finally { startingAssets.delete(asset.id); }
}
function focusNodes(nodeIds: string[]) {
  const targets = nodeIds.flatMap(nodeId => flow.findNode(nodeId) ? [nodeId] : []);
  if (!targets.length) { ElMessage.warning("对应节点已不在画布上"); return; }
  workbench.value = false;
  flow.removeSelectedNodes(flow.getSelectedNodes.value);
  flow.addSelectedNodes(targets.map(nodeId => flow.findNode(nodeId)!));
  void flow.fitView({ nodes: targets, duration: 300, maxZoom: 1 });
}
function jumpToAsset(asset: ShotAsset) { if (asset.nodeId) focusNodes([asset.nodeId]); }
function locateSceneNode(target: string) {
  if (!flow.findNode(target)) return ElMessage.warning("节点已不在当前画布。");
  stageOpen.value = reviewOpen.value = false;
  focusNodes([target]);
}
async function persistReview() {
  const context = persistence?.();
  if (!context || flow.findNode(id) !== node || !file.ready.value) throw Error("请返回原脚本画布保存检查结果。");
  await context.save();
}
function assetToLibrary(asset: ShotAsset) {
  if (asset.nodeId && flow.findNode(asset.nodeId)) { jumpToAsset(asset); ElMessage.info("已跳到对应图片节点，在节点上方工具条点「添加到素材库」即可保存到共用资产库"); return; }
  if (placeScriptAssetImages) { ElMessage.info("请先点「一键放入画布」，再从图片节点添加到共用资产库。"); return; }
  ElMessage.info("请先用「批量生成分镜」或「AI 生成」把这张图放到画布上，再从图片节点保存到共用资产库");
}
function removeAsset(asset: ShotAsset, stripMentions: boolean) {
  shots.value.assets = shots.value.assets.filter(item => item.id !== asset.id);
  if (stripMentions) for (const shot of shots.value.shots) shot.description = shot.description.split(`@${asset.name}`).join(asset.name);
  changed();
}
const generateAll = reactive({ visible: false, busy: false, items: [] as { asset: ShotAsset; prompt: string; checked: boolean }[] });
function openGenerateAll() {
  if (generateAll.busy) return;
  generateAll.items = shots.value.assets.filter(asset => !asset.image && !assetBusy.value.has(asset.id)).map(asset => ({ asset, prompt: assetPrompt(asset), checked: true }));
  if (!generateAll.items.length) return;
  generateAll.visible = true;
}
async function confirmGenerateAll() {
  if (generateAll.busy) return;
  const items = generateAll.items.filter(item => item.checked && !item.asset.image && !assetBusy.value.has(item.asset.id) && shots.value.assets.includes(item.asset));
  if (!items.length) {
    generateAll.visible = false;
    return ElMessage.info("所选资产已有图片、任务或已移除，未重复提交。");
  }
  const blank = items.find(item => !item.prompt.trim());
  if (blank) return ElMessage.warning(`请填写「${blank.asset.name}」的生图提示词`);
  generateAll.busy = true;
  items.forEach(item => startingAssets.add(item.asset.id));
  try {
    const self = flow.findNode(id);
    if (!self) throw new Error("脚本节点已不在画布上");
    const { groupId, ids } = addGroupedNodes(flow, self, `资产组 · ${shots.value.episodeTitle || nodeProps.value.label}`, items.map(item => ({
      type: "remote-imageGenerationNode", label: `${assetKindLabels[item.asset.kind]} · ${item.asset.name}`, width: 360, height: 300,
      data: assetNodeData(item.asset, item.prompt),
    })), { columns: 5 });
    items.forEach(({asset, prompt}, index) => {
      asset.nodeId = ids[index]!;
      asset.customImagePrompt = prompt === assetPrompt({...asset, customImagePrompt: undefined}) ? undefined : prompt;
    });
    shots.value.batch.assetGroupId = groupId;
    changed();
    generateAll.visible = false;
    const failed = await startVerified(ids, "assets");
    if (failed) ElMessage.warning(`${failed} 个资产未能开始生成，请检查图片模型设置后在节点上重试`);
    else ElMessage.success(`已开始生成 ${ids.length} 个资产`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "批量生成失败"); }
  finally {
    items.forEach(item => startingAssets.delete(item.asset.id));
    generateAll.busy = false;
  }
}

nodeTools.register({
  name: "validateBatchSource",
  description: "只读检查分镜或视频的源镜头、素材和提示词版本，不执行生成",
  parameters: z.strictObject({ nodeId: z.string().min(1) }),
  async execute({ nodeId }) {
    const child = flow.findNode(nodeId);
    const shot = shots.value.shots.find(item => item.id === child?.data.shotSource?.shotId);
    if (!file.ready.value || !shot || !checkShotBatch(shot, nodeId)) throw Error("脚本或出场资产已变更，请核对提示词后从脚本重新创建本镜。");
    if (!bindingMatches(nodeId)) throw Error("本镜参考素材已替换、缺失或连接有变化，请核对原始连线。");
    if (child?.data.shotGridSource?.camera && !gridSequence(shot).some(entry => entry.nodeId === nodeId && entry.linked)) {
      throw Error("本格的首格或上一格已变化，请从宫格分镜重新核对。");
    }
    return { valid: true };
  },
});
// —— 合成提示词 ——
async function synthesize(shotIds: string[], mode: "smart" | "concat") {
  const targets = shots.value.shots.filter(shot => shotIds.includes(shot.id));
  if (!targets.length || directorBusy.value) return;
  const invalid = targets.find(shot=>shot.direction && directionError(shot.direction,shot.duration));
  if (invalid) return ElMessage.warning("第 "+(shots.value.shots.indexOf(invalid)+1)+" 镜时长已变，请调整导演时间轴并重新采用。");
  const source = shots.value, versions = targets.map(shot=>requestVersion(shot));
  if (targets.some(shot=>shot.imagePrompt.trim() || shot.videoPrompt.trim()) && !await ElMessageBox.confirm(shots.value.mode === "original" ? "重新合成将替换所选镜头的提示词，可在对照原稿中查看初稿。" : "重新合成将替换所选镜头的现有提示词，包含手动修改的内容。", "重新合成提示词", { confirmButtonText: "重新合成", cancelButtonText: "保留原稿" }).then(() => true, () => false)) return;
  if (source !== shots.value || directorBusy.value || targets.some((shot,i)=>!source.shots.includes(shot) || versions[i]!==requestVersion(shot))) return ElMessage.warning("镜头或参考已变化，请重新选择。");
  if (mode === "concat") {
    for (const shot of targets) { shot.imagePrompt = concatImagePrompt(shot, shots.value); shot.videoPrompt = concatVideoPrompt(shot, shots.value); shot.promptMode = "concat"; shot.promptSource = promptSource(shot,shots.value); }
    changed();
    ElMessage.success(`已拼接 ${targets.length} 镜提示词`);
    return;
  }
  synthesizing.value = true;
  busy.value = true;
  let failed = 0;
  try {
    let message = "";
    const queue = [...targets];
    const selection = textModel.selected.value;
    // 同时最多两镜，避免一次打满模型并发。
    await Promise.all([0, 1].map(async () => {
      for (let shot = queue.shift(); shot; shot = queue.shift()) {
        promptBusy.add(shot.id);
        try {
          if (selection !== textModel.selected.value || requestVersion(shot)!==versions[targets.indexOf(shot)]) throw Error("待处理的镜头或模型已变更，请重新核对");
          const request = buildPromptRequest(shot, shots.value, shots.value.shots.indexOf(shot));
          const reply = await readShot(shot,request,promptSystemPrompt,compileController.signal,"合成提示词");
          applyPromptReply(shot, reply);
          shot.promptMode = "smart";
          shot.promptSource = promptSource(shot,shots.value);
          changed();
        } catch (error) { failed++; if (error instanceof Error) message ||= error.message; }
        finally { promptBusy.delete(shot.id); }
      }
    }));
    if (failed) ElMessage.warning(`${failed} 镜合成失败，${message || "可重试或改用自动拼接"}`);
    else ElMessage.success(`已合成 ${targets.length} 镜提示词`);
  } finally { synthesizing.value = false; busy.value = false; }
}

// —— 批量生成分镜 / 视频 ——
function needsAssetNode(asset: ShotAsset) {
  // 撤销资产组后原图仍在脚本里，失效的节点可补建；定版机位不能自动换源。
  return !asset.nodeId || (!asset.scenePlate && !flow.findNode(asset.nodeId));
}
function assetUnavailable(asset: ShotAsset) {
  return !asset.image?.path || !needsAssetNode(asset) && nodeImage(asset.nodeId!)?.path !== asset.image.path;
}
async function ensureAssetNodes(assets: ShotAsset[]) {
  const loose = [...new Set(assets)].filter(asset => asset.image && needsAssetNode(asset));
  if (!loose.length) return;
  const self = flow.findNode(id);
  if (!self) throw Error("脚本节点已不在画布上");
  const images = loose.map(asset => ({ ...asset.image!, assetId: asset.id, kind: asset.kind, name: asset.name }));
  const { nodes, groupId } = placeAssetNodes(flow, images, shots.value.episodeTitle || nodeProps.value.label || "脚本", self);
  for (const asset of loose) asset.nodeId = nodes.get(asset.image!.path)!;
  if (groupId) shots.value.batch.assetGroupId ??= groupId;
}
function sourceHandle(nodeId: string) {
  const handles = (flow.findNode(nodeId)?.data as { handles?: { id: string; type: string; dataType: unknown }[] } | undefined)?.handles;
  return handles?.find(item => item.type === "source" && (item.dataType === "IMAGE" || (Array.isArray(item.dataType) && item.dataType.includes("IMAGE"))))?.id ?? "image";
}

function availableAssets(list: ShotAsset[], limit: number, label: string, notes: string[], shot: Shot, frames: GridFrame[] = [], singleFrame = false, video = false) {
  if (limit < 1 && list.some(asset => asset.scenePlate) && !video) {
    throw Error(label + " 已应用机位或调度底图，请切换到支持参考图的图片模型，或解除该引用。");
  }
  const includeShot = !singleFrame || !frames[0]?.action.trim();
  const known = [...shots.value.assets, ...list].map(asset => asset.name);
  const missingNames = new Set((includeShot ? shot.originalAssets ?? [] : []).filter(name => !known.includes(name)));
  const text = [...(includeShot ? [shot.description, shot.imagePrompt, shot.videoPrompt] : []), ...frames.map(frame => frame.action)].join("\n");
  for (const match of text.matchAll(/@([^\s@，。！？、；：,.!?;:（）()「」\[\]]{1,80})/g)) {
    // 资产名本身可含空格、顿号。先在原文匹配全名，只有未知引用才取短片段提示。
    if (!known.some(name => text.startsWith(name, match.index + 1))) missingNames.add(match[1]);
  }
  if (missingNames.size) notes.push(`${label}未找到对应资产：${[...missingNames].join("、")}`);
  const paths = new Map<string, ShotAsset>();
  const missing: string[] = [], excess: string[] = [];
  for (const asset of list) {
    const path = asset.image?.path;
    if (!path || assetUnavailable(asset)) {
      missing.push(asset.name);
      continue;
    }
    const prior = paths.get(path);
    if (prior) {
      // 两个资产绑到同一节点时，优先用该节点原属的资产名，避免角色被错标。
      const origin = asset.nodeId ? flow.findNode(asset.nodeId)?.data.shotAsset : undefined;
      if (!prior.scenePlate && prior.nodeId === asset.nodeId && origin?.ownerId === id && origin.assetId === asset.id) paths.set(path, asset);
    } else if (paths.size >= limit) excess.push(asset.name);
    else paths.set(path, asset);
  }
  if (missing.length) notes.push(`${label}缺图或未就绪：${missing.join("、")}`);
  for (const [path, asset] of paths) {
    const same = list.filter(item => item.id !== asset.id && item.image?.path === path);
    if (same.length) {
      const names = [asset, ...same].map(item => item.name).join("」和「");
      notes.push(`${label}「${names}」共用图片，仅按「${asset.name}」引用。可在「准备资产」中调整。`);
    } else if (asset.nodeId && !asset.scenePlate) {
      // 即使原主没有出场，也要提醒正在把原主图片用作另一角色。
      const origin = flow.findNode(asset.nodeId)?.data.shotAsset;
      if (origin?.ownerId !== id || origin.assetId === asset.id) continue;
      const owner = shots.value.assets.find(item => item.id === origin.assetId && item.image?.path === path);
      if (owner) notes.push(`${label}「${asset.name}」正在使用「${owner.name}」的图片，请在「准备资产」中核对。`);
    }
  }
  if (excess.length) notes.push(`${label}本次可带入 ${limit} 张资产图，已选 ${paths.size} 张，未带入：${excess.join("、")}`);
  return [...paths.values()];
}

function sourceReference(source: string, label: string, text: string): BatchReference {
  return { source, handle: sourceHandle(source), path: nodeImage(source)?.path, label, text };
}

function assetReference(asset: ShotAsset): BatchReference {
  const role = { character: "只参考形象", scene: "只参考空间结构与光线", prop: "只参考外形与材质" };
  const ref = sourceReference(asset.nodeId!, asset.name, `${assetKindLabels[asset.kind]}「${asset.name}」，${role[asset.kind]}`);
  if (!ref.path || ref.path !== asset.image?.path) throw Error(`「${asset.name}」的图片已变化，请重新核对。`);
  if (asset.scenePlate) ref.text = "场景「" + asset.name + "」" + asset.description;
  return { ...ref, asset: true };
}

function plannedRatio(kind: "video" | "image", notes: string[]) {
  const model = kind === "video" ? media.defaultVideoModel.value : media.defaultImageModel.value;
  const ratio = batchRatio(projectRatio.value, model);
  if (ratio !== projectRatio.value) notes.push(`「${model?.label}」不支持 ${projectRatio.value}，将使用${ratio || "模型默认画幅"}。`);
  return ratio;
}

function batchRevision() {
  return JSON.stringify([projectRatio.value, shots.value, shots.value.shots.map(sceneLink.stamp), media.defaultImageModel.value, media.defaultVideoModel.value]);
}

function imageBatchRevision() {
  const doc = shots.value;
  return JSON.stringify([projectRatio.value, doc.shots, doc.assets, doc.blocking, doc.style, doc.batch.imageNodes, doc.shots.map(sceneLink.stamp), media.defaultImageModel.value]);
}

async function approveBatch(title: string, notes: string[], readRevision = batchRevision) {
  if (!notes.length) return true;
  const revision = readRevision();
  const proceed = await ElMessageBox.confirm(h("div", [
    h("p", "请核对下列差异。继续后将按列出的素材和参数创建节点。"),
    h("div", { style: { maxHeight: "42vh", overflow: "auto", overflowWrap: "anywhere" } }, notes.map(note => h("p", note))),
  ]), title, { type: "warning", confirmButtonText: "按以上方案继续", cancelButtonText: "返回调整" }).then(() => true, () => false);
  if (proceed && revision !== readRevision()) throw Error("脚本、资产或模型已变化，请重新核对。");
  return proceed;
}

function validateShot(shot: Shot) {
  sceneLink.check(shot);
  if (shotIsStale(shot)) throw Error(`第 ${shots.value.shots.indexOf(shot) + 1} 镜资料已变更，请先核对提示词。`);
}

const gridSettings = computed(() => normalizeGrid(shots.value.grid, shots.value.shots));

function gridOptions(grid: GridSettings) {
  return gridImageOptions(grid, media.imageModels.value, media.defaultImageModel.value, projectRatio.value);
}

async function suggestGrid(shotId: string, interval: GridInterval | "ai", signal: AbortSignal) {
  const doc = shots.value, verify = gridGuard();
  const shot = doc.shots.find(item => item.id === shotId);
  if (!shot) throw new Error("当前镜头已不存在，请重新选择");
  if (!shot.videoPrompt.trim() && (interval !== "ai" || !shot.description.trim())) {
    throw new Error(interval === "ai" ? "请先填写本镜的画面描述或视频运动提示词" : "请先填写本镜的视频运动提示词");
  }
  const prompt = gridSuggestionPrompt(shot, interval);
  const check = () => {
    signal.throwIfAborted();
    verify();
    if (gridJobs.has(shotId) || !doc.shots.includes(shot) || gridSuggestionPrompt(shot, interval) !== prompt) {
      throw new Error("当前镜头或视频运动提示词已修改，请重新分析");
    }
  };
  if (!textModel.models.value.length) await textModel.load();
  const model = textModel.selected.value;
  if (!model) throw new Error("请先在脚本节点选择文本模型");
  check();
  const result = await ai.generate({ providerId: model.providerId, modelId: model.modelId,
    activityTitle: "宫格分镜", thinkingLevel: textModel.thinkingLevel.value || undefined, systemPrompt: gridSuggestionSystem(interval), prompt: film.append(prompt, "script"), signal, requireComplete: true,
  });
  check();
  return parseGridSuggestion(result.text, shot);
}

type GridCamera = "auto" | "locked" | "moving";
type GridRequest = { grid: GridSettings; keys: string[]; run: boolean; replace?: boolean; camera?: GridCamera; standalone?: boolean; correction?: string };

function gridAssets(shot: Shot, frame: GridFrame, camera?: GridCamera) {
  return sceneLink.assets(shot, frameAssets(shot, shots.value.assets, camera ? { ...frame, action: gridAction(shot, frame) } : frame), frame.from);
}

function gridImageInput(shot: Shot, assets: ShotAsset[], mode: GridCamera | number) {
  return JSON.stringify([shotBatchStamp(shot, typeof mode === "string"), mode, assets.map(asset => [asset.id, asset.nodeId, asset.nodeId ? nodeImage(asset.nodeId)?.path : asset.image?.path])]);
}

function gridNode(shot: Shot, frame: GridFrame) {
  const doc = shots.value;
  const mapped = doc.batch.gridImageNodes?.[frame.key];
  const source = mapped ? flow.findNode(mapped) : undefined;
  const marker = source?.data.shotGridSource;
  if (source?.type !== "remote-imageGenerationNode" || marker?.ownerId !== id || marker.shotId !== shot.id || marker.frame !== JSON.stringify(frame)) return;
  let mode = marker.camera ?? marker.referenceLimit;
  if (mode === undefined) {
    // 旧独立画格仅在输入快照中记录了当时的上限，切换默认模型后仍按原值核对。
    try { mode = JSON.parse(marker.input)?.[1]; } catch { return; }
    if (!Number.isInteger(mode) || mode < 0 || mode > 10) return;
  }
  if (marker.input === gridImageInput(shot, gridAssets(shot, frame, marker.camera), mode)
    && marker.layout === gridFrameBlocking(doc.blocking, doc.shots, shot, frame, sceneLink.directing(shot))) return source;
}

function gridTaskPending(nodeId?: string) {
  const task = nodeId && flow.findNode(nodeId)?.data.mediaTask;
  return !!task && !["failed", "cancelled"].includes(task.state) && !(task.state === "succeeded" && task.applied && nodeImage(nodeId!));
}

function gridSequence(shot: Shot, settings = gridSettings.value) {
  let anchor = "", previous = "";
  const saved = gridSettings.value;
  const changed = settings !== saved && (JSON.stringify(saved.shots[shot.id]) !== JSON.stringify(settings.shots[shot.id])
    || !!saved.shots[shot.id] && saved.interval !== settings.interval);
  return gridFrames(shot, settings).map((frame, index) => {
    const candidate = gridNode(shot, frame);
    const source = changed && !candidate?.data.shotGridSource.camera ? undefined : candidate;
    const nodeId = source?.id;
    const image = nodeId ? nodeImage(nodeId) : undefined;
    const marker = source?.data.shotGridSource;
    const pending = gridTaskPending(shots.value.batch.gridImageNodes?.[frame.key]);
    const state = source?.data.mediaTask?.state;
    const issue = state === "failed" ? "生成失败" : state === "cancelled" ? "已取消" : state === "interrupted" ? "任务待核对" : undefined;
    const stamp = nodeId && image ? shotStamp([nodeId, image.path]) : "";
    const parents = index ? shotStamp([anchor, previous]) : "";
    const linked = !!nodeId && !!marker?.camera && marker.parents === parents && (!index || !!previous) && bindingMatches(nodeId);
    const confirmed = !index && !!stamp && !pending && stamp === shots.value.batch.gridAnchors?.[shot.id] && bindingMatches(nodeId!);
    if (confirmed) anchor = stamp;
    previous = (confirmed || index && linked) && !pending ? stamp : "";
    const output = source && !image ? {
      model: source.data.model, followDefaultModel: source.data.followDefaultModel, size: source.data.size,
      ratio: source.data.ratio, imageCount: source.data.imageCount,
    } : undefined;
    return { frame, nodeId, image, imagePath: image?.path, stamp, parents, confirmed, linked, pending, issue, output, camera: marker?.camera as GridCamera | undefined };
  });
}

const gridChain = computed(() => Object.fromEntries((gridOpen.value && shots.value.grid ? shots.value.shots : []).flatMap(shot =>
  gridSequence(shot).map(entry => [entry.frame.key, entry] as const))));
const gridAvailable = computed(() => Object.fromEntries(Object.entries(gridChain.value).flatMap(([key, entry]) =>
  entry.nodeId ? [[key, entry.image ? "ready" : "created"] as const] : [])));

// 只检查真正接入本镜定版图的成图。原图、旧版机位与同场其他机位不自动送审。
const reviewRows = computed<SceneReviewRow[]>(() => {
  if (!reviewMounted.value || !file.ready.value || !sceneLink.count.value) return [];
  const doc = shots.value, rows: SceneReviewRow[] = [];
  for (const [index, shot] of doc.shots.entries()) {
    const plate = sceneLink.plate(shot);
    if (!plate) continue;
    const { view, asset, overview } = plate;
    const add = (nodeId: string | undefined, name: string, frame?: GridFrame) => {
      if (!nodeId || gridTaskPending(nodeId)) return;
      const image = nodeImage(nodeId);
      if (!image || !checkShotBatch(shot, nodeId) || !bindingMatches(nodeId)) return;
      const child = flow.findNode(nodeId)?.data;
      if (!child?.shotBatchReferences?.some((ref: BatchReference) => ref.source === asset.nodeId && ref.path === view.image.path)) return;
      const description = [frame?.action, frame?.movement, frame?.camera, child.shotBlocking?.image, shot.shotSize,
        shot.camera, shot.lighting, shot.description].filter(Boolean).join("\n");
      const key = shotStamp([nodeId, sceneLink.stamp(shot), image.path, description, asset.description]);
      rows.push({ nodeId, shotId: shot.id, key, label: "第 " + (index + 1) + " 镜 · " + name,
        reference: view.image, instruction: asset.description, overview, image, description });
    };
    add(doc.batch.imageNodes[shot.id], "分镜图");
    add(doc.batch.endFrameNodes?.[shot.id], "尾帧");
    if (doc.grid && doc.batch.gridImageNodes) {
      for (const frame of gridFrames(shot, gridSettings.value)) {
        if (doc.batch.gridImageNodes[frame.key]) add(gridNode(shot, frame)?.id, frameTime(frame.from, frame.to), frame);
      }
    }
  }
  return rows;
});

async function redoSceneImage(row: SceneReviewRow) {
  const doc = shots.value, verify = gridGuard();
  const shot = doc.shots.find(item => item.id === row.shotId);
  const source = flow.findNode(row.nodeId);
  if (!shot || !source || batching.value || gridJobs.has(row.shotId)) return ElMessage.warning("请等本镜当前操作结束后重试。");
  try {
    const saved = readReview(reviewStore.value?.["node:" + row.nodeId], row.key);
    const suggestion = saved?.report.correction?.replace(/\{\{\s*ref\s+\d+\s*\}\}/gi, "参考图").replaceAll("@", "");
    const correction = suggestion ? "\n场景修正要求：" + suggestion : "";
    const grid = source.data.shotGridSource;
    const gridImage = grid && gridOptions(gridSettings.value);
    const note = grid ? `使用宫格设置「${gridImage.label}」。连戏画格重做后，需重新核对后续画格。` : "沿用原节点的模型设置。";
    const ok = await ElMessageBox.confirm(row.label + " 将创建新节点并生成 1 张，可能产生费用。旧图留在画布上。" + note + correction,
      "重做本张", { confirmButtonText: "创建并生成", cancelButtonText: "取消" }).then(() => true, () => false);
    if (!ok) return;
    verify();
    if (batching.value || gridJobs.has(shot.id) || !reviewRows.value.some(item => item.key === row.key) || flow.findNode(row.nodeId) !== source)
      throw Error("分镜、引用或任务状态已变化，请重新核对。");
    if (grid) {
      if (JSON.stringify(gridImage.output) !== JSON.stringify(gridOptions(gridSettings.value).output)) throw Error("宫格生图设置已变化，请重新核对。");
      const sequence = gridSequence(shot), pos = sequence.findIndex(item => item.nodeId === row.nodeId);
      const entry = sequence[pos], prior = sequence[pos - 1];
      if (!entry) throw Error("本格已变化，请重新核对。");
      const standalone = pos > 0 && !(sequence[0]?.confirmed && prior?.image && (pos === 1 || prior.linked));
      await batchGridImages({ grid: gridSettings.value, keys: [entry.frame.key], run: true, replace: true, camera: entry.camera, standalone, correction });
      return;
    }
    // 仅复制已核对的入参，不复制原任务、出图和供应商任务标识。
    const fields = ["model", "followDefaultModel", "size", "ratio", "other", "prompt", "promptModel", "writingProduction",
      "promptReferenceSelection", "identityReferences", "referenceOrder", "shotBatchReferences", "shotSource", "shotBatchStamp",
      "shotBlocking", "shotEndSource", "castStages", "castPictures"];
    const config = JSON.parse(JSON.stringify(Object.fromEntries(fields.map(field => [field, source.data[field]]))));
    if (correction) {
      config.prompt += correction;
      config.promptModel.push([{ type: "Write", text: correction.trim() }]);
    }
    const label = row.label + " · 重做";
    const { ids } = addGroupedNodes(flow, node, label, [{ type: "remote-imageGenerationNode", label, data: { ...config, imageCount: 1 } }]);
    const target = ids[0]!;
    flow.addEdges(config.shotBatchReferences.map((ref: BatchReference) => ({
      id: crypto.randomUUID(), source: ref.source, sourceHandle: ref.handle, target, targetHandle: "in",
    })));
    const map = config.shotEndSource ? doc.batch.endFrameNodes! : doc.batch.imageNodes;
    map[shot.id] = target;
    await gridWrite(() => file.touch(true));
    verify();
    await persistReview();
    verify();
    if (map[shot.id] !== target || !checkShotBatch(shot, target) || !bindingMatches(target)) throw Error("分镜已变化，未提交重做。");
    await callNode(target, "node:generateImage");
    ElMessage.success("已提交单张重做，原图仍在画布。");
  } catch (error) { reportError(error); }
}

async function confirmGridFirst(key: string, imagePath: string) {
  if (batching.value || !file.ready.value || !gridOpen.value) return;
  const doc = shots.value, verify = gridGuard();
  batching.value = "grid";
  try {
    await gridWrite(async () => {
      verify();
      const first = gridChain.value[key];
      const shot = doc.shots.find(item => gridFrames(item, gridSettings.value)[0]?.key === key);
      if (!shot || gridJobs.has(shot.id) || gridAnalysis.value.running.includes(shot.id) || !first?.nodeId || first.pending || !imagePath || first.imagePath !== imagePath || !bindingMatches(first.nodeId)) {
        throw Error("首格图片或引用已变化，请重新查看后确认。");
      }
      validateShot(shot);
      const previous = doc.batch.gridAnchors;
      doc.batch.gridAnchors = { ...previous, [shot.id]: first.stamp };
      try { await file.touch(true); }
      catch (error) { doc.batch.gridAnchors = previous; throw error; }
    });
    if (gridChain.value[key]?.confirmed) ElMessage.success("首格已确认，可依次生成后续画格。");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "首格确认保存失败");
  } finally { batching.value = ""; }
}

async function readGridImage(key: string) {
  const image = gridChain.value[key]?.image;
  if (!image) return;
  const content = await files.getWorkspaceFiles().read(image.path);
  return new Blob([content], { type: image.mimeType });
}

async function saveGrid(grid: GridSettings) {
  if (batching.value || !file.ready.value) return;
  const doc = shots.value, base = gridSettings.value, verify = gridGuard();
  batching.value = "grid";
  try {
    await gridWrite(async () => {
      verify();
      const previous = doc.grid;
      doc.grid = mergeGridSettings(base, grid);
      try { await file.touch(true); }
      catch (error) { doc.grid = previous; throw error; }
    });
    ElMessage.success("已保存宫格分镜设置");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "宫格分镜设置保存失败"); }
  finally { batching.value = ""; }
}

// 切换显示面板时原画布仍然挂载。任务只跟随发起它的画布实例和脚本。
function gridGuard() {
  const doc = shots.value, context = persistence?.();
  return () => {
    const current = persistence?.();
    if (!documentAvailable(doc) ||
      current?.directory !== context?.directory || current?.canvasPath !== context?.canvasPath) {
      throw Error("脚本或画布已切换，请返回原画布查看。");
    }
  };
}

// 仅串行写入导演草稿、分镜设置与节点映射，等待模型返回时不占用其他镜头的写入机会。
let gridWrites = Promise.resolve();
function gridWrite<T>(write: () => Promise<T>) {
  const result = gridWrites.then(write);
  gridWrites = result.then(() => {}, () => {});
  return result;
}

// 写作仅通过当前画布注册的回调交接，不注册为可由模型调用的节点工具。
const registerWritingSync = inject<((nodeId: string, sync: WritingSyncHandler) => () => void) | undefined>("registerWritingSync", undefined);
if (registerWritingSync) onScopeDispose(registerWritingSync(id, (input, signal) => gridWrite(async () => {
  const verify = gridGuard();
  const check = () => {
    signal?.throwIfAborted();
    if (!file.ready.value) throw Error(file.state.error || "脚本节点尚未加载，请稍后重新送入");
    verify();
    guardBackgroundWork();
    if (directorBusy.value || assetBusy.value.size) {
      throw Error("脚本节点仍有任务进行中，请等待完成后再同步拍摄剧本");
    }
    if (gridOpen.value || blockingDraft.value || stageOpen.value || workbench.value && (directorId.value || tableEditor.value?.editing)) {
      throw Error("请先保存并关闭镜头表、逐镜导演、宫格或走位中的编辑，再同步拍摄剧本");
    }
    // 宿主与文本节点均已分离文件签名，正文里的空格、换行和 U+FEFF 须逐字保留。
    if (input.textNodeId && !linkedTexts.value.some(item => item.source === input.textNodeId && item.text === input.text)) {
      throw Error("写作来源文本或连线已变化，未覆盖脚本，请核对后重新送入");
    }
  };
  check();
  await file.verifyRevision();
  check();
  const previous = shots.value;
  const result = syncWritingScript(previous, input);
  if (!result.summary.changed) return result;
  importing.value = true;
  file.value.value = result.document;
  const current = shots.value;
  try {
    await file.touch(true);
  } catch (error) {
    if (shots.value === current) file.value.value = previous;
    throw error;
  } finally { importing.value = false; }
  if (!documentAvailable(current)) throw Error("保存时脚本节点已切换，请回到原画布核对同步结果");
  return result;
})));

function mergeGridSettings(base: GridSettings, draft: GridSettings, owner?: string) {
  const current = normalizeGrid(shots.value.grid, shots.value.shots);
  const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
  if (draft.imageModel !== base.imageModel || draft.imageSize !== base.imageSize) {
    if ((current.imageModel !== base.imageModel || current.imageSize !== base.imageSize) &&
      (current.imageModel !== draft.imageModel || current.imageSize !== draft.imageSize)) throw Error("宫格生图设置已变化，请重新核对。");
    current.imageModel = draft.imageModel;
    current.imageSize = draft.imageSize;
  }
  if (draft.adaptive !== current.adaptive) {
    if (base.adaptive !== current.adaptive) throw Error("取帧方式已变化，请重新核对。");
    if (draft.adaptive) current.adaptive = true;
    else delete current.adaptive;
  }
  if (draft.interval !== current.interval) {
    if (base.interval !== current.interval || [...gridJobs.values()].some(job => job.interval !== draft.interval)) {
      throw Error("统一取帧间隔已变化，请重新核对。");
    }
    current.interval = draft.interval;
  }
  for (const shot of shots.value.shots) {
    const { id } = shot;
    if (owner && id !== owner) continue;
    const next = draft.shots[id];
    if (same(current.shots[id], next) || id !== owner && same(base.shots[id], next)) continue;
    if ((id !== owner && gridJobs.has(id)) || !same(base.shots[id], current.shots[id])) {
      throw Error("镜头设置已变化，请重新核对。");
    }
    if (next?.analysisSource && next.analysisSource !== analysisSource(shot)) {
      throw Error("原稿已变更，请先在宫格分镜中核对标记的镜头。");
    }
    if (next) current.shots[id] = next;
    else delete current.shots[id];
  }
  return current;
}

function stopGrid(shotId: string) { gridJobs.get(shotId)?.controller.abort(); }
onScopeDispose(() => { for (const job of gridJobs.values()) job.controller.abort(); });

type GridTarget = { shot: Shot; index: number; frame: GridFrame };
type GridPlan = GridTarget & { references: BatchReference[]; prompt: string; camera?: GridCamera; parents?: string; appearance?: Record<string, unknown> };

function gridAppearance(nodeId?: string) {
  const saved = nodeId ? flow.findNode(nodeId)?.data.writingProduction : undefined;
  if (saved && Object.hasOwn(saved, "projectStyle")) {
    return { projectStyle: saved.projectStyle, projectStyleImage: saved.projectStyleImage };
  }
}

function gridReferences(assets: ShotAsset[], anchor?: string, previous?: string) {
  const refs = assets.map(asset => {
    const ref = assetReference(asset);
    if (asset.kind === "scene" && !asset.scenePlate) ref.text = `原始场景「${asset.name}」，锁定建筑布局、门窗、灯具与固定陈设的空间关系、材质和光源，按本格要求取景`;
    return ref;
  });
  function append(source: string, label: string, text: string) {
    const ref = sourceReference(source, label, text);
    if (!ref.path) throw Error(`${label}图片已失效，请重新查看。`);
    const same = refs.find(item => item.path === ref.path);
    if (same) same.text += "，同时作为" + text;
    else refs.push(ref);
  }
  if (anchor) append(anchor, "定场首格", "已确认的定场首格，同一场景的构图和光色基准，转场后仅参考共同角色与风格");
  if (previous) append(previous, "上一格", "上一格，承接动作、朝向和物体位置，不重复已经完成的动作");
  return refs;
}

async function saveGridPlans(settings: GridSettings | undefined, image: ReturnType<typeof gridOptions>, plans: GridPlan[]) {
  const doc = shots.value, previous = doc.grid, previousNodes = doc.batch.gridImageNodes;
  const self = flow.findNode(id);
  if (!self || self !== node) throw Error("已离开当前画布。");
  let created: string[] = [];
  try {
    if (settings) doc.grid = settings;
    const targets: string[] = [];
    if (plans.length) {
      const referenceLimit = pictureLimit(image.selected);
      const items = plans.map(({ frame, shot, index, prompt, references, camera, parents, appearance }) => {
        const layout = gridFrameBlocking(doc.blocking, doc.shots, shot, frame, sceneLink.directing(shot));
        return {
          type: "remote-imageGenerationNode", label: `分镜 ${String(index + 1).padStart(2, "0")} · ${frameTime(frame.from, frame.to)}`, width: 360, height: 300,
          data: {
            ...batchPrompt(prompt, references, doc.assets), ...image.output, imageCount: 1,
            shotSource: { ownerId: id, shotId: shot.id, number: index + 1 }, shotBatchStamp: shotBatchStamp(shot, !!camera),
            shotGridSource: { ownerId: id, shotId: shot.id, frame: JSON.stringify(frame), layout,
              input: gridImageInput(shot, gridAssets(shot, frame, camera), camera ?? referenceLimit),
              ...(camera ? { camera, parents } : { referenceLimit }) },
            ...(appearance && { writingProduction: appearance }),
            ...(layout ? { shotBlocking: { image: layout, video: "" } } : {}),
          },
        };
      });
      const { groupId, ids } = addGroupedNodes(flow, self, `宫格分镜 · ${doc.episodeTitle || nodeProps.value.label} · ${items.length} 张`, items, { columns: 6, offsetY: 420 });
      created = [...ids, groupId];
      const mapped = { ...previousNodes };
      const edges = plans.flatMap(({ frame, references }, index) => {
        const target = ids[index]!;
        mapped[frame.key] = target;
        targets.push(target);
        return references.map(ref => ({ id: crypto.randomUUID(), source: ref.source, sourceHandle: ref.handle, target, targetHandle: "in" }));
      });
      if (edges.length) flow.addEdges(edges);
      doc.batch.gridImageNodes = mapped;
    }
    await file.touch(true);
    return targets;
  } catch (error) {
    doc.grid = previous;
    doc.batch.gridImageNodes = previousNodes;
    if (created.length && flow.findNode(id) === self) flow.removeNodes(created, true, false);
    throw error;
  }
}

function canReuseGrid(nodeId: string, output: GridOutput, references: BatchReference[]) {
  const data = flow.findNode(nodeId)?.data;
  const previous = data?.shotBatchReferences as BatchReference[] | undefined;
  return !!data && canStart(nodeId) && gridOutputMatches(output, data) && previous?.length === references.length &&
    references.every(({ source, handle, path }, index) => {
      const saved = previous[index];
      return saved?.source === source && saved.handle === handle && saved.path === path;
    });
}

async function verifyGridFrame(nodeId: string, image: ReturnType<typeof gridOptions>) {
  const child = flow.findNode(nodeId);
  if (!child) throw Error("画格节点已移除。");
  const { config } = await callNode(nodeId, "node:getConfig") as { config: { count: number; modelId: string; providerId: string; size: string; ratio: string } };
  const model = image.selected;
  if (!model || config.count !== 1 || config.modelId !== model.modelId || config.providerId !== model.providerId ||
    config.size !== image.output.size || config.ratio !== image.output.ratio) {
    throw Error("画格节点的模型、分辨率、比例或张数已变化，请核对宫格生图设置。");
  }
  const preview = await callNode(nodeId, "node:getGenerationPreview", { quote: false }) as { available: boolean; references?: string[] };
  const expected = child.data.shotBatchReferences as BatchReference[];
  if (!preview.available || !preview.references || expected.some((ref, index) => !ref.path || preview.references?.[index] !== ref.path)) {
    throw Error("画格的实际参考图或顺序已变化，请核对图片节点。");
  }
  if (preview.references.length > pictureLimit(model)) throw Error("含项目画风和定妆图的参考总数超过上限，请调整素材或模型。");
  return child;
}

async function runGridFrame(nodeId: string, image: ReturnType<typeof gridOptions>, verify: () => void, checkInputs: () => void) {
  const child = await verifyGridFrame(nodeId, image);
  await gridWrite(() => file.verifyRevision());
  verify();
  checkInputs();
  if (!eligible(nodeId, "images") || !gridOutputMatches(image.output, child.data)) throw Error("画格已出图、任务待确认或配置已变化，请核对后继续。");
  const before = child.data.mediaTask?.taskId;
  await callNode(nodeId, "node:generateImage");
  // 图片工具仅返回启动状态，须等节点保存画布成功后再将图片交给下格。
  const deadline = Date.now() + 30 * 60 * 1000;
  let taskId: string | undefined;
  while (Date.now() < deadline) {
    verify();
    if (flow.findNode(nodeId) !== child) throw Error("画格节点已更换。");
    const result = await callNode(nodeId, "node:getGenerationStatus", {}, 2000) as { status: string; error?: string; task?: { taskId: string } };
    if (result.status === "failed") throw Error(result.error || "本格生成失败。");
    if (result.task?.taskId !== before) taskId ??= result.task?.taskId;
    if (taskId && taskId !== result.task?.taskId) throw Error("画格任务已更换，请复查当前节点。");
    if (result.status === "succeeded") {
      if (!taskId || !child.data.mediaTask?.applied || child.data.mediaTask.taskId !== taskId || !nodeImage(nodeId)) throw Error("未找到本次任务已保存的图片。");
      return;
    }
    if (result.status !== "running") throw Error("生成状态已变化，请复查当前节点。");
    await new Promise(resolve => setTimeout(resolve, 700));
  }
  throw Error("等待本格超过 30 分钟，请在图片节点复查原任务。");
}

async function sequenceGridImages(targets: GridTarget[], base: GridSettings, settings: GridSettings, image: ReturnType<typeof gridOptions>, request: GridRequest, job: GridJob, readInputs: () => string, verifyCanvas: () => void) {
  const signal = job.controller.signal;
  const { camera, replace, run, standalone = false } = request;
  const shot = targets[0]!.shot, doc = shots.value;
  if (!camera || targets.some(item => item.shot !== shot)) throw Error("请按镜头依次生成。");
  const sequence = gridSequence(shot, settings);
  const start = sequence.findIndex(entry => entry.frame.key === targets[0]!.frame.key);
  const first = sequence[0]!;
  if (sequence.some(item => item.pending)) throw Error("本镜有未结束的任务，请先核对原任务。");
  const prior = sequence[start - 1];
  const canFollow = first.confirmed && !!prior?.image && (start === 1 || prior.linked);
  if (replace) {
    // 连戏模式的重做按钮每次只允许一张，核对用户确认时的引用方式，不能静默切换。
    if (!run || targets.length !== 1 || !sequence[start]?.image || standalone !== (start > 0 && !canFollow)) {
      throw Error("画格或连戏状态已变化，请重新核对要生成的画格。");
    }
  } else if (standalone) throw Error("独立重做仅适用于已有图片的单个画格。");
  else if (start === 0) {
    if (targets.length !== 1 || first.image) throw Error("请单独生成或确认首格。");
  } else if (!first.confirmed || start !== sequence.findIndex((entry, index) => index > 0 && (!entry.linked || !entry.image))
    || targets.some(({ frame }, index) => sequence[start + index]?.frame.key !== frame.key)) {
    throw Error("请先核对首格和前面的画格，再按顺序继续。");
  }
  const verify = () => {
    signal.throwIfAborted();
    verifyCanvas();
    if (gridJobs.get(shot.id) !== job || !doc.shots.includes(shot)) throw Error("镜头已移除。");
  };
  verify();
  const notes: string[] = [];
  const limit = pictureLimit(image.selected);
  const chosen = targets.map(({ frame }) => {
    const assets = gridAssets(shot, frame, camera);
    const label = frameTime(frame.from, frame.to);
    const missing = assets.filter(assetUnavailable);
    if (missing.length) throw Error(`${label} 缺少参考图「${missing.map(asset => asset.name).join("、")}」，请先补图或切到独立生成。`);
    return availableAssets(assets, Infinity, label, notes, shot, [{ ...frame, action: gridAction(shot, frame) }], true);
  });
  const original = readInputs();
  if (!await approveBatch("连戏素材核对", notes, readInputs)) return;
  const styleSource = standalone ? sequence[start]!.nodeId : start ? first.nodeId : !replace && first.linked && first.camera === camera ? first.nodeId : undefined;
  const appearance = gridAppearance(styleSource) ?? (start ? { projectStyle: null } : run && canReadProjectSetup() ? await previewProjectStyle() : undefined);
  verify();
  if (readInputs() !== original) throw Error("本镜脚本、资产或模型已变化，请重新核对。");
  await ensureAssetNodes(chosen.flat());
  const revision = readInputs();
  const checkInputs = () => {
    if (revision !== readInputs()) throw Error("本镜脚本、素材或图片模型已变更，请重新核对。");
  };
  const styleCount = Number(!!appearance?.projectStyleImage);
  const anchor = start && !standalone ? first.nodeId : undefined;
  let previous = anchor ? prior!.nodeId : undefined;
  // 在首笔提交之前核对整批额度。未来的上一格按独立新图预留一个位置。
  for (const [index, assets] of chosen.entries()) {
    const count = gridReferences(assets, anchor, index ? undefined : previous).length + styleCount + Number(index > 0);
    if (count > limit) throw Error(`第 ${start + index + 1} 格连戏需要 ${count} 张参考图，当前上限 ${limit} 张。请更换模型或减少本格引用。`);
  }
  // 只计算重做位置之前已核对的连戏帧，后续旧图即使仍可预览也不计入本轮。
  if (run && !standalone) {
    const completed = sequence.slice(0, start).filter(entry => entry.image && !entry.issue && (entry.confirmed || entry.linked)).length;
    job.counts = { completed, total: sequence.length };
  }
  for (const [index, target] of targets.entries()) {
    verify();
    const { frame } = target;
    const position = start + index;
    job.progress = `第 ${position + 1}/${sequence.length} 格 · ${run ? "等待出图" : "正在创建节点"}`;
    const current = gridSequence(shot, settings);
    const entry = current[position]!;
    if (replace && entry.stamp !== sequence[position]!.stamp) throw Error("本格图片已变化，请重新核对。");
    if (entry.pending || anchor && (!current[0]!.confirmed || current[0]!.stamp !== first.stamp || current[position - 1]!.nodeId !== previous
      || !current[position - 1]!.image || current[position - 1]!.pending || position > 1 && !current[position - 1]!.linked)) {
      throw Error("首格或上一格已变化，请核对后继续。");
    }
    const references = gridReferences(chosen[index]!, anchor, previous);
    if (references.length + styleCount > limit) throw Error("参考图数量已超过模型上限。");
    const fixed = camera === "locked" || camera === "auto" && isFixedCamera(shot, frame);
    const prompt = gridDirectionPrompt(shot, frame, doc.style, fixed, !!anchor) + (request.correction || "");
    const reuse = !replace && entry.linked && entry.camera === camera && entry.nodeId && canReuseGrid(entry.nodeId, image.output, references);
    // 前序未就绪时保留逐格提示和本格资产，按独立图片保存，不计入连戏进度。
    const plan = { ...target, prompt, references, camera: standalone ? undefined : camera, parents: entry.parents, appearance };
    const [created] = await gridWrite(() => {
      verify();
      checkInputs();
      // 只有首次提交才保存本次设置，后面每格都保留其他镜头最新的编辑。
      return saveGridPlans(index ? undefined : mergeGridSettings(base, settings, shot.id), image, reuse ? [] : [plan]);
    });
    const childId = created ?? entry.nodeId!;
    verify();
    if (!run) { ElMessage.success("已创建画格节点，未提交生成。"); return; }
    const child = flow.findNode(childId);
    if (!child) throw Error("画格节点已移除。");
    if (reuse && appearance) child.data.writingProduction = appearance;
    await runGridFrame(childId, image, verify, checkInputs);
    verify();
    checkInputs();
    const completed = gridSequence(shot)[position];
    if (!completed || (!standalone && !completed.linked) || completed.nodeId !== childId || !completed.image || completed.pending) {
      throw Error("脚本、素材或本格结果已变化，请核对后继续。");
    }
    if (job.counts) job.counts.completed++;
    previous = childId;
  }
  const label = `第 ${doc.shots.indexOf(shot) + 1} 镜 · `;
  if (!start) ElMessage.success(label + "首格已生成，请预览并确认定场。");
  else if (replace) ElMessage.success(label + `第 ${start + 1} 格已重新生成。${standalone ? '本格仍待连戏。' : ''}`);
  else ElMessage.success(label + `本批已完成 ${targets.length} 格连戏。`);
}

async function batchGridImages(request: GridRequest) {
  if (!file.ready.value || batching.value || savingBlocking.value || generating.value || importing.value) return;
  const { grid, keys, run, replace, camera } = request;
  const doc = shots.value, base = gridSettings.value, verifyCanvas = gridGuard();
  const settings = normalizeGrid(grid, doc.shots), selected = new Set(keys);
  const targets = doc.shots.flatMap((shot, index) => gridHasContent(shot, settings) ? gridFrames(shot, settings)
    .filter(frame => selected.has(frame.key)).map(frame => ({ shot, index, frame })) : []);
  if (!targets.length || targets.length !== keys.length || targets.length > gridBatchLimit) {
    ElMessage.warning(`请核对镜头和视频运动提示词，单次最多处理 ${gridBatchLimit} 张分镜。`);
    return;
  }
  for (const shot of new Set(targets.map(target => target.shot))) {
    const source = settings.shots[shot.id]?.analysisSource;
    if (source && source !== analysisSource(shot)) {
      ElMessage.warning(`第 ${doc.shots.indexOf(shot) + 1} 镜原稿已变更，请核对分镜或重新分析。`);
      return;
    }
  }
  const shotId = targets[0]!.shot.id;
  if (targets.some(({ shot }) => gridAnalysis.value.running.includes(shot.id))) return ElMessage.warning("所选镜头正在分析分镜，请等待分析完成。");
  if (targets.some(({ shot }) => gridJobs.has(shot.id))) return ElMessage.warning("所选镜头正在连戏，请勿重复提交。");
  const job = camera ? reactive({ controller: new AbortController(), progress: "正在核对连戏素材…", camera, interval: settings.interval }) : undefined;
  if (job) gridJobs.set(shotId, job);
  else batching.value = "grid";
  // 其他镜头的出图、草稿和页面切换不会改变本次提交的内容。
  const readInputs = () => JSON.stringify([
    projectRatio.value, gridOptions(settings).selected,
    [...new Set(targets.map(item => item.shot))].map(shot => [
      shot.id, doc.shots.indexOf(shot), shotBatchStamp(shot, true), shot.promptSource, doc.batch.gridAnchors?.[shot.id],
    ]),
    targets.map(({ shot, frame }) => [
      gridFrameBlocking(doc.blocking, doc.shots, shot, frame, sceneLink.directing(shot)),
      gridAssets(shot, frame, camera).map(asset => [asset.id, asset.name, asset.kind, asset.image?.path, asset.nodeId, asset.nodeId && nodeImage(asset.nodeId)?.path]),
    ]),
  ]);
  try {
    if (!media.models.value.length) await media.load();
    verifyCanvas();
    const image = gridOptions(settings);
    if (!image.selected && (run || settings.imageModel !== "auto")) throw Error("请先选择可用的宫格生图模型。");
    if (image.invalidSize) throw Error("当前模型不支持已选分辨率，请在宫格分镜中重新选择。");
    const notes: string[] = [], limit = pictureLimit(image.selected);
    if (image.output.ratio !== projectRatio.value) notes.push(`「${image.selected?.label}」不支持 ${projectRatio.value}，将使用${image.output.ratio || "模型默认画幅"}。`);
    if (image.sizeRatioMismatch) notes.push(`固定分辨率 ${image.output.size} 与画幅 ${image.output.ratio || projectRatio.value} 不一致，实际出图可能以像素尺寸为准。`);
    for (const { shot } of targets) validateShot(shot);
    if (job) {
      if (await approveBatch("宫格分镜画幅核对", notes, readInputs)) {
        verifyCanvas();
        await sequenceGridImages(targets, base, settings, image, request, job, readInputs, verifyCanvas);
      }
      return;
    }
    // 独立出图也要在核对引用之前确认画风，避免图片节点在核对后再追加一张画风图。
    const appearances = targets.map(({ shot, frame }) => {
      const source = !replace && gridNode(shot, frame);
      if (source && !source.data.shotGridSource.camera && canStart(source.id) && bindingMatches(source.id)
        && gridOutputMatches(image.output, source.data)) return gridAppearance(source.id);
    });
    const original = readInputs();
    const projectStyle = run && appearances.some(style => !style) && canReadProjectSetup() ? await previewProjectStyle() : undefined;
    verifyCanvas();
    if (readInputs() !== original) throw Error("脚本、素材或图片模型已变更，请重新核对。");
    const chosen = targets.map(({ shot, index, frame }, position) => {
      const appearance = appearances[position] ?? projectStyle;
      const slots = limit - Number(!!appearance?.projectStyleImage);
      if (slots < 0) throw Error("当前模型不支持项目画风参考图，请调整画风或更换模型。");
      const assets = availableAssets(gridAssets(shot, frame), slots, `第 ${index + 1} 镜 ${frameTime(frame.from, frame.to)}`, notes, shot, [frame], true);
      return { assets, appearance };
    });
    if (!await approveBatch("宫格分镜引用核对", notes, readInputs)) return;
    verifyCanvas();
    await ensureAssetNodes(chosen.flatMap(item => item.assets));
    verifyCanvas();
    const startIds: string[] = [];
    const plans: GridPlan[] = [];
    for (const [index, target] of targets.entries()) {
      const { shot, frame } = target;
      if (gridTaskPending(doc.batch.gridImageNodes?.[frame.key])) continue;
      const existing = replace ? undefined : gridNode(shot, frame);
      const { assets, appearance } = chosen[index]!;
      const references = assets.map(assetReference);
      if (existing && !existing.data.shotGridSource.camera && bindingMatches(existing.id)) {
        if (!canStart(existing.id)) continue;
        if (canReuseGrid(existing.id, image.output, references)) {
          startIds.push(existing.id);
          continue;
        }
      }
      const lens = [frame.shotSize, frame.camera && `机位 ${frame.camera}`, frame.focalLength && `焦距 ${frame.focalLength}`, frame.aperture && `光圈 ${frame.aperture}`].filter(Boolean).join("，");
      const prompt = [
        `根据视频运动提示词绘制本镜 ${frameTime(frame.from, frame.to)} 的分镜图。取第 ${frame.from} 秒的瞬间，只生成一张无边框、无文字、无字幕的静帧。`,
        frame.action ? `本格画面：${frame.action}。按这里指定的主体、站位和动作绘制。` : "",
        frame.action ? "沿用已有的人物外观、空间、画风和光线。" : `视频运动提示词（限本格所在时段）：\n${shot.videoPrompt}`,
        !frame.action && shot.description ? `角色和场景辅助设定：${shot.description}` : "",
        doc.style && `统一画风：${doc.style}`,
        `本格镜头为${gridViewLabel(frame.view)}${lens ? `，${lens}` : ""}。${frame.movement ? `构图取自运镜「${frame.movement}」的当前时刻。` : ""}`,
      ].filter(Boolean).join("\n\n");
      plans.push({ ...target, prompt: prompt + (request.correction || ""), references, appearance });
    }
    startIds.push(...await gridWrite(() => {
      verifyCanvas();
      // 独立生图只提交所选镜头，其余镜头保持基线，避免顺带保存未核对的 AI 草稿。
      const selected = new Set(targets.map(({ shot }) => shot.id));
      const draft: GridSettings = { ...settings, shots: Object.assign(Object.create(null), base.shots) };
      for (const shotId of selected) {
        const entry = settings.shots[shotId];
        if (entry) draft.shots[shotId] = entry;
        else delete draft.shots[shotId];
      }
      return saveGridPlans(mergeGridSettings(base, draft), image, plans);
    }));
    verifyCanvas();
    if (run && startIds.length) {
      if (projectStyle) for (const nodeId of startIds) {
        const child = flow.findNode(nodeId);
        if (child && !gridAppearance(nodeId)) child.data.writingProduction = { ...child.data.writingProduction, ...projectStyle };
      }
      const failed = await startVerified(startIds, "images", image);
      if (failed) ElMessage.warning(`${failed} 张宫格分镜启动失败，可在画布上检查并重试`);
      else ElMessage.success(`已开始生成 ${startIds.length} 张宫格分镜`);
    } else if (plans.length) ElMessage.success(`已创建 ${plans.length} 个宫格分镜图节点`);
    else ElMessage.info("所选画格已有图片节点");
  } catch (error) {
    const label = job ? `第 ${targets[0]!.index + 1} 镜 · ` : "";
    if (job?.controller.signal.aborted) ElMessage.info(label + "已停止后续生成，已提交的任务仍在图片节点处理。");
    else ElMessage.error(label + (job?.progress.startsWith("第 ") ? job.progress.split(" · ")[0] + " 已暂停。" : "") + (error instanceof Error ? error.message : "宫格分镜创建失败"));
  } finally {
    if (job) gridJobs.delete(shotId);
    else batching.value = "";
  }
}

async function confirmImageBatch() {
  const existing = Object.values(shots.value.batch.imageNodes).filter(nodeId => flow.findNode(nodeId));
  if (existing.length) {
    const confirmed = await ElMessageBox.confirm(`已经有 ${existing.length} 个分镜图节点。再次批量会新建一组，旧节点保留。`, "批量生成分镜", { confirmButtonText: "新建一组", cancelButtonText: "取消" }).then(() => true, () => false);
    if (!confirmed) return;
  }
  return ElMessageBox.confirm(`将为 ${shots.value.shots.length} 个镜头各建一个图片生成节点，自动引用资产图。现在就开始生成吗？（会调用图片模型 ${shots.value.shots.length} 次）`, "批量生成分镜", {
    distinguishCancelAndClose: true, confirmButtonText: "创建并生成", cancelButtonText: "只创建节点",
  }).then(() => true, action => action === "cancel" ? false : undefined);
}
async function batchImages() {
  if (!stepsDone.value || batching.value) return;
  batching.value = "image";
  const doc = shots.value;
  try {
    if (!media.models.value.length) await media.load();
    const revision = imageBatchRevision();
    const generate = await confirmImageBatch();
    if (generate === undefined) return;
    if (doc !== shots.value || revision !== imageBatchRevision()) throw Error("镜头或资产已变化，请重新创建。");
    const notes: string[] = [], ratio = plannedRatio("image", notes);
    const chosen = doc.shots.map((shot, index) => {
      validateShot(shot);
      return availableAssets(sceneLink.assets(shot, shotAssets(shot, doc.assets), 0), pictureLimit(media.defaultImageModel.value), `第 ${index + 1} 镜`, notes, shot);
    });
    if (!await approveBatch("分镜图引用核对", notes, imageBatchRevision)) return;
    await ensureAssetNodes(chosen.flat());
    const self = flow.findNode(id)!;
    const { groupId, ids } = addGroupedNodes(flow, self, `分镜图组 · ${shots.value.episodeTitle || nodeProps.value.label} · ${shots.value.shots.length} 张`, shots.value.shots.map((shot, index) => {
      return { type: "remote-imageGenerationNode", label: `分镜 ${String(index + 1).padStart(2, "0")}`, width: 360, height: 300, data: {
        ...batchPrompt(shot.imagePrompt, chosen[index]!.map(assetReference), doc.assets), ratio, shotBatchStamp: shotBatchStamp(shot),
        shotSource: { ownerId: id, shotId: shot.id, number:index+1 }, shotBlocking: boundBlocking(shot.id),
      } };
    }), { columns: 6, offsetY: 420 });
    const edges = chosen.flatMap((assets, index) => assets.flatMap(asset => asset.nodeId && flow.findNode(asset.nodeId)
      ? [{ id: crypto.randomUUID(), source: asset.nodeId, sourceHandle: sourceHandle(asset.nodeId), target: ids[index]!, targetHandle: "in" }] : []));
    if (edges.length) flow.addEdges(edges);
    shots.value.batch.imageGroupId = groupId;
    shots.value.batch.imageNodes = Object.fromEntries(shots.value.shots.map((shot, index) => [shot.id, ids[index]!]));
    await file.touch(true);
    if (generate) {
      const failed = await startVerified(ids, "images");
      if (failed) ElMessage.warning(`${failed} 张分镜未能开始生成，请检查图片模型设置后在节点上重试`);
      else ElMessage.success(`已开始生成 ${ids.length} 张分镜`);
    } else ElMessage.success(`已创建 ${ids.length} 个分镜图节点，可用「整组执行」统一生成`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "批量生成分镜失败"); }
  finally { batching.value = ""; }
}
async function createEndBoards() {
  const doc = shots.value, plan = doc.blocking, self = flow.findNode(id);
  if ((!plan && !hasPlateDirection.value) || !self || batching.value) return;
  const plans = doc.shots.flatMap((shot, index) => {
    const stage = plan?.shots[shot.id], layout = layoutFor(shot)?.endImage;
    if (!layout || stage?.endFrame) return [];
    const existingId = doc.batch.endFrameNodes?.[shot.id], existing = existingId ? flow.findNode(existingId) : undefined;
    if (existing?.data.shotEndSource?.ownerId === id && existing.data.shotEndSource.shotId === shot.id && existing.data.shotEndSource.layout === layout
      && checkShotBatch(shot, existing.id) && bindingMatches(existing.id)) return [];
    return [{shot, index, layout}];
  });
  if (!plans.length) { ElMessage.info("当前各镜已有对应的尾帧分镜，或已指定尾帧图片"); return; }
  batching.value = "image";
  try {
    const ok = await ElMessageBox.confirm(`将创建 ${plans.length} 个尾帧分镜图节点。可在画布逐张生成，出图后自动提供给对应视频节点。`, "创建尾帧分镜",
      {confirmButtonText:"创建节点", cancelButtonText:"取消"}).then(() => true, () => false);
    if (!ok || shots.value !== doc || doc.blocking !== plan || flow.findNode(id) !== self) return;
    if (!media.models.value.length) await media.load();
    const notes: string[] = [], ratio = plannedRatio("image", notes);
    const limit = pictureLimit(media.defaultImageModel.value);
    const choices = plans.map(({shot,index,layout}) => {
      validateShot(shot);
      const firstId = doc.batch.imageNodes[shot.id], first = firstId && flow.findNode(firstId);
      const start = limit > Number(!!sceneLink.plate(shot) || !!sceneLink.directing(shot)) && first && checkShotBatch(shot, first.id) && bindingMatches(first.id) && nodeImage(first.id) ? first.id : undefined;
      const used = availableAssets(sceneLink.assets(shot, shotAssets(shot, doc.assets), shot.duration), limit - Number(!!start), `第 ${index + 1} 镜尾帧`, notes, shot);
      return { shot, index, layout, used, start };
    });
    if (!await approveBatch("尾帧分镜引用核对", notes, imageBatchRevision)) return;
    await ensureAssetNodes(choices.flatMap(item => item.used));
    const items = choices.map(({shot,index,layout,used,start}) => {
      const references = used.map(assetReference);
      if (start) references.unshift(sourceReference(start, "本镜起幅", "沿用本镜起幅的构图和空间关系"));
      const prompt = [shot.imagePrompt || concatImagePrompt(shot, doc), "只画这一镜动作结束时的一幅分镜。沿用参考素材的角色身份、服装、环境和光线。"].join("\n\n");
      const data = {
        ...batchPrompt(prompt, references, doc.assets), ratio, shotBatchStamp: shotBatchStamp(shot), shotSource: { ownerId: id, shotId: shot.id, number:index+1 },
        shotBlocking: {image:layout, video:""}, shotEndSource: {ownerId:id, shotId:shot.id, layout},
      };
      return {spec:{type:"remote-imageGenerationNode", label:`尾帧分镜 ${String(index + 1).padStart(2, "0")}`, width:360, height:300, data}, references};
    });
    const {ids} = addGroupedNodes(flow, self, `尾帧分镜 · ${doc.episodeTitle || nodeProps.value.label}`, items.map(item => item.spec), {columns:6, offsetY:1260});
    const edges = items.flatMap(({references}, index) => references.map(({ source, handle }) => ({id:crypto.randomUUID(), source, sourceHandle: handle, target:ids[index]!, targetHandle:"in"})));
    if (edges.length) flow.addEdges(edges);
    doc.batch.endFrameNodes = {...doc.batch.endFrameNodes, ...Object.fromEntries(plans.map(({shot}, i) => [shot.id, ids[i]!]))};
    await file.touch(true);
    await persistence?.()?.save();
    ElMessage.success(`已创建 ${ids.length} 个尾帧分镜节点，可回画布生成`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "尾帧分镜创建失败"); }
  finally { batching.value = ""; }
}
async function batchVideos() {
  if (!stepsDone.value || batching.value) return;
  batching.value = "video";
  const doc = shots.value;
  try {
    if (!media.models.value.length) await media.load();
    const videoModel = media.defaultVideoModel.value;
    const limit = videoModel ? maxImageReferences(videoModel) : Infinity;
    const notes: string[] = [], ratio = plannedRatio("video", notes);
    if (!videoModel) notes.push("未读取到默认视频模型，保留全部参考。请在节点内选择模型后核对。");
    const supportsFrame = !videoModel || limit > 0 || videoModel.mode?.some(mode =>
      mode === "singleImage" || mode === "endFrameOptional" || mode === "startFrameOptional" || mode === "startEndRequired");
    const choices = doc.shots.map((shot, index) => {
      validateShot(shot);
      const label = `第 ${index + 1} 镜`;
      const duration = batchSeconds(shot.duration, videoModel);
      if (duration !== shot.duration) notes.push(`${label}时长 ${shot.duration} 秒 → ${duration} 秒，原提示词中的时间点保留。`);
      const sequence = doc.grid ? gridSequence(shot) : [];
      const frames = sequence.map(entry => entry.frame);
      const byFrame = new Map(sequence.map(entry => [entry.frame.key, entry]));
      const first = sequence[0];
      const continuous = !!first?.camera || first?.confirmed;
      const binding = boundBlocking(shot.id);
      const gridStart = first?.image && !first.pending && !binding?.startFrame && !binding?.endFrame && (!continuous || first.confirmed) ? first.nodeId : undefined;
      if (continuous && !first?.confirmed) notes.push(`${label}连戏首格尚未确认，本次不引用本镜宫格图。`);
      const imageNode = doc.batch.imageNodes[shot.id];
      const references: BatchReference[] = [];
      const start = gridStart ?? imageNode;
      if (start && supportsFrame && (gridStart || checkShotBatch(shot, start)) && bindingMatches(start)) {
        references.push(sourceReference(start, "本镜分镜图", "参考本镜构图与起始画面"));
        if (!nodeImage(start)) notes.push(`${label}分镜图尚未出图，已预留连线，需出图后才能生成。`);
      } else if (start) notes.push(`${label}分镜图${supportsFrame ? "已变化或已失效" : "不受模型支持"}，未带入。`);
      else if (!binding?.startFrame) notes.push(`${label}无起幅分镜图。`);
      const used = availableAssets(sceneLink.assets(shot, shotAssets(shot, doc.assets, frames)), Math.max(0, limit - references.length), label, notes, shot, frames, false, true);
      if (sceneLink.plate(shot) && !used.some(asset => asset.scenePlate)) notes.push(label + " 的机位图未带入，仅保留文字约束。");
      if (used.length && binding?.endFrame) notes.push(`${label}使用资产参考模式，走位尾帧将仅使用文字约束。`);
      const additional: BatchReference[] = [];
      const omitted: string[] = [];
      // 在角色、场景和道具之后分配余量，转场画格优先。
      const order = frames.slice(1).sort((a, b) => Number(a.transition === "continue") - Number(b.transition === "continue"));
      for (const frame of order) {
        if (!doc.batch.gridImageNodes?.[frame.key]) continue;
        const still = byFrame.get(frame.key);
        if (!still?.nodeId || !still.image || still.pending || ((continuous || still.camera) && !still.linked)
          || !bindingMatches(still.nodeId) || binding?.endFrame || references.length + used.length + additional.length >= limit) {
          omitted.push(`${frame.from} 秒`);
          continue;
        }
        additional.push(sourceReference(still.nodeId, `${frame.from} 秒分镜`, `参考本镜第 ${frame.from} 秒的${gridViewLabel(frame.view)}构图与动作`));
      }
      if (omitted.length) notes.push(`${label}未带入的宫格图（连戏未确认、上限、尾帧或图片状态）：${omitted.join("、")}`);
      return { id: crypto.randomUUID(), shot, duration, references, used, additional, frames, gridStart };
    });
    const revision = batchRevision();
    if (!await approveBatch("视频引用与模型核对", notes)) return;
    const generate = await ElMessageBox.confirm(`将为 ${doc.shots.length} 个镜头创建视频节点，画幅 ${ratio}。现在生成将调用视频模型 ${doc.shots.length} 次，可能产生费用。`, "批量生成视频", {
      distinguishCancelAndClose: true, confirmButtonText: "创建并生成", cancelButtonText: "只创建节点",
    }).then(() => true, action => action === "cancel" ? false : undefined);
    if (generate === undefined) return;
    const self = flow.findNode(id);
    if (!self || doc !== shots.value || revision !== batchRevision()) throw Error("脚本、资产或模型已变化，请重新创建。");
    if (generate && !videoModel) throw Error("未读取到视频模型，请选择只创建节点，或先配置默认视频模型。");
    await ensureAssetNodes(choices.flatMap(item => item.used));
    const plans = choices.map(({ shot, frames, references, used, additional, ...choice }) => {
      const plate = sceneLink.plate(shot);
      const prompt = [shot.videoPrompt, gridVideoTimeline(frames), plate && !used.some(asset => asset.scenePlate) && plate.asset.description].filter(Boolean).join("\n\n");
      return { ...choice, shot, prompt, references: [...references, ...used.map(assetReference), ...additional] };
    });
    const { groupId, ids } = addGroupedNodes(flow, self, `视频组 · ${doc.episodeTitle || nodeProps.value.label} · ${plans.length} 段`, plans.map(({ shot, references, prompt, duration }, index) => ({
      id: plans[index]!.id, type: "remote-videoGenerationNode", label: `镜头 ${String(index + 1).padStart(2, "0")} · ${duration}s`, width: 360, height: 300,
      data: {
        ...batchPrompt(prompt, references, doc.assets), duration, ratio, shotBatchStamp: shotBatchStamp(shot),
        shotSource: { ownerId: id, nodeId: plans[index]!.id, shotId: shot.id, number:index+1, previousShotId: plans[index - 1]?.shot.id, previousNodeId: plans[index - 1]?.id },
        shotBlocking: boundBlocking(shot.id),
      },
    })), { columns: 6, offsetY: 840 });
    const edges = plans.flatMap(({ references }, index) => references.map(item => ({ id: crypto.randomUUID(), source: item.source, sourceHandle: item.handle, target: ids[index]!, targetHandle: "in" })));
    if (edges.length) flow.addEdges(edges);
    shots.value.batch.videoGroupId = groupId;
    shots.value.batch.videoNodes = Object.fromEntries(shots.value.shots.map((shot, index) => [shot.id, ids[index]!]));
    await file.touch(true);
    const assetCount = choices.reduce((sum, item) => sum + item.used.length, 0);
    const gridCount = choices.reduce((sum, item) => sum + item.additional.length + Number(!!item.gridStart && !!item.references.length), 0);
    const summary = `，共引用 ${assetCount} 张资产图${gridCount ? `和 ${gridCount} 张宫格分镜图` : ""}`;
    if (generate) {
      const failed = await startVerified(ids, "videos");
      if (failed) ElMessage.warning(`${failed} 段视频未能开始生成（分镜图或资产图未完成，或视频模型不支持图片参考），可稍后用「整组执行」重试`);
      else ElMessage.success(`已开始生成 ${ids.length} 段视频${summary}`);
    } else ElMessage.success(`已创建 ${ids.length} 个视频节点${summary}，可用「整组执行」统一生成`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "批量生成视频失败"); }
  finally { batching.value = ""; }
}
type BatchKind = "assets" | "images" | "videos";
function canStart(nodeId: string) {
  const child = flow.findNode(nodeId);
  if (!child || child.data.videoRetakeAttempt || child.data.imageRetakeAttempt || child.data.imageWorkbenchAttempt) return false;
  const task = child.data.mediaTask;
  if (task && task.state !== "failed" && task.state !== "cancelled") return false;
  return !nodeImage(nodeId) && !child.data.outputs?.video?.value?.url;
}

function bindingMatches(nodeId: string) {
  const child = flow.findNode(nodeId);
  const expected = child?.data.shotBatchReferences as BatchReference[] | undefined;
  if (!child || !Array.isArray(expected)) return false;
  const incoming = batchInputs.value.get(nodeId) ?? [];
  return incoming.length === expected.length && expected.every(({ source, handle, path }) => {
    const output = flow.findNode(source)?.data.outputs?.[handle];
    const edges = incoming.filter(edge => edge.source === source && edge.sourceHandle === handle);
    return edges.length === 1 && output?.dataType === "IMAGE" && !!output.value?.url && (!path || path === output.value.url);
  });
}

function eligible(nodeId: string, kind: BatchKind) {
  const child = flow.findNode(nodeId), doc = shots.value;
  if (!child || child.type !== (kind === "videos" ? "remote-videoGenerationNode" : "remote-imageGenerationNode") || !canStart(nodeId)) return false;
  if (kind === "assets") {
    const asset = doc.assets.find(item => item.nodeId === nodeId);
    return !!asset && !asset.image && child.data.shotAsset?.ownerId === id && child.data.shotAsset.assetId === asset.id;
  }
  const owner = child.data.shotSource;
  const shot = doc.shots.find(item => item.id === owner?.shotId);
  if (!shot || owner?.ownerId !== id || shotIsStale(shot) || !bindingMatches(nodeId)) return false;
  if (child.data.shotGridSource) {
    return kind === "images" && gridFrames(shot, gridSettings.value).some(frame =>
      doc.batch.gridImageNodes?.[frame.key] === nodeId && gridNode(shot, frame)?.id === nodeId);
  }
  const mapped = kind === "videos" ? doc.batch.videoNodes : doc.batch.imageNodes;
  return mapped[shot.id] === nodeId && checkShotBatch(shot, nodeId);
}

async function startVerified(nodeIds: string[], kind: BatchKind, gridImage?: ReturnType<typeof gridOptions>) {
  const doc = shots.value;
  let skipped = 0;
  for (const nodeId of new Set(nodeIds)) {
    if (flow.findNode(id) !== node || shots.value !== doc) throw Error("脚本或画布已切换，已停止启动剩余节点。");
    if (!eligible(nodeId, kind)) { skipped++; continue; }
    if (gridImage) {
      const child = await verifyGridFrame(nodeId, gridImage);
      if (shots.value !== doc || !eligible(nodeId, "images") || !gridOutputMatches(gridImage.output, child.data)) {
        throw Error("画格或生成参数已变化，已停止提交剩余画格。");
      }
    }
    try { await callNode(nodeId, kind === "videos" ? "node:generateVideo" : "node:generateImage"); }
    catch { skipped++; }
  }
  return skipped;
}

async function runGroup(kind: BatchKind) {
  if (kind === "assets" && startingAssets.size) return ElMessage.info("正在启动资产任务，请稍后再执行整组。");
  if (batching.value || generating.value || importing.value || synthesizing.value || !file.ready.value) return;
  const doc = shots.value;
  const ids = kind === "assets" ? doc.assets.map(asset => asset.nodeId)
    : doc.shots.map(shot => (kind === "images" ? doc.batch.imageNodes : doc.batch.videoNodes)[shot.id]);
  const candidates = [...new Set(ids.filter((key): key is string => !!key))];
  const nodeIds = candidates.filter(key => eligible(key, kind));
  const skipped = candidates.length - nodeIds.length;
  if (!nodeIds.length) {
    ElMessage.info("没有可执行的节点。已完成、任务待确认或资料与连线已变化的节点不会重复启动。");
    return;
  }
  batching.value = kind === "videos" ? "video" : "image";
  try {
    const confirmed = await ElMessageBox.confirm(`将依次启动 ${nodeIds.length} 个未完成节点，可能产生费用。${skipped ? `已跳过 ${skipped} 个已完成、任务待确认或绑定已变化的节点。` : ""}`, "整组执行",
      { confirmButtonText: "开始", cancelButtonText: "取消" }).then(() => true, () => false);
    if (!confirmed || shots.value !== doc) return;
    const failed = await startVerified(nodeIds, kind);
    if (failed) ElMessage.warning(`${failed} 个节点状态已变化或未能启动，请检查引用和模型设置。`);
    else ElMessage.success(`已启动 ${nodeIds.length} 个节点`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "整组执行失败"); }
  finally { batching.value = ""; }
}

// —— 给 Agent 的节点函数 ——
nodeTools.register({
  name: "getShots",
  description: "读取此脚本节点的镜头表、资产与提示词状态",
  parameters: z.strictObject({}),
  execute() {
    if (!file.ready.value) throw new Error("脚本尚未加载");
    return { episodeTitle: shots.value.episodeTitle, style: shots.value.style, steps: stepItems.value.map(({ label, done, detail }) => ({ label, done, detail })), shots: shots.value.shots.map((shot, index) => ({ index: index + 1, ...shot })), assets: shots.value.assets.map(({ kind, name, description, image }) => ({ kind, name, description, hasImage: !!image })) };
  },
});
nodeTools.register({
  name: "updateShot",
  description: "修改某一镜（index 从 1 开始）的字段；description 中用 @资产名 引用角色、场景、道具",
  parameters: z.strictObject({
    index: z.number().int().positive(),
    expectedShotId: z.string().min(1).optional(),
    expectedFields: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    dialogues: z.array(z.strictObject({ kind:z.enum(["line","narration"]), speaker:z.string().max(200).optional(), text:z.string().min(1).max(2000) })).max(100).optional(),
    duration: z.number().positive().max(originalShotMaxDuration).optional(), description: z.string().optional(), shotSize: z.string().optional(), lighting: z.string().optional(),
    sound: z.string().optional(), camera: z.string().optional(), lens: z.string().optional(), imagePrompt: z.string().optional(), videoPrompt: z.string().optional(),
  }),
  async execute({ index, expectedShotId, expectedFields, ...fields }) {
    const shot = shots.value.shots[index - 1];
    if (!shot) throw new Error(`第 ${index} 镜不存在`);
    if (fields.duration !== undefined && shots.value.mode !== "original" && fields.duration > 60) throw new Error("每镜时长最多 60 秒");
    if (expectedShotId && shot.id !== expectedShotId) throw new Error("镜头顺序已变化，请重新预览");
    if (expectedFields && Object.entries(expectedFields).some(([key, value]) => !Object.hasOwn(fields, key) || Reflect.get(shot, key) !== value)) throw new Error("镜头字段已变化，请重新预览");
    if (fields.duration && shots.value.mode !== "original" && fields.duration > 60) throw Error("普通分镜最长 60 秒，请先拆分镜头");
    Object.assign(shot, Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)));
    if (!shot.promptSource && (shot.imagePrompt || shot.videoPrompt)) shot.promptSource=promptSource(shot,shots.value);
    await file.touch(true);
    return { index, updated: Object.keys(fields), stale:shotIsStale(shot) };
  },
});
nodeTools.register({
  name: "generateShots",
  description: "按已连接的剧本、文本节点或已添加文档生成镜头表（成功后替换现有镜头）。episodeIndex 从 1 开始，request 为补充要求",
  parameters: z.strictObject({ episodeIndex: z.number().int().positive().optional(), request: z.string().optional() }),
  async execute({ episodeIndex: index, request: extra }) {
    if (extra) request.value = extra;
    await generateShots("script", true, index);
    return { shots: shots.value.shots.length, episodeTitle: shots.value.episodeTitle };
  },
});

nodeTools.register({
  name:"importFrameShots",
  description:"将逐帧拉片的镜头表写入该拉片节点新建的空脚本。保留源时间码，不调用生成模型。",
  parameters:z.strictObject({
    ownerId:z.string().min(1), manifest:z.string().min(1),
    shots:z.array(z.strictObject({
      index:z.number().int().nonnegative(), from:z.number().nonnegative(), to:z.number().positive(),
      description:z.string().max(3900), shotSize:z.string().max(500), cameraAngle:z.string().max(1000), movement:z.string().max(2000),
    })).min(1).max(300),
  }),
  async execute({ownerId,manifest,shots:rows}) {
    const until = Date.now() + 5000;
    while (file.loading.value && Date.now() < until && flow.findNode(id) === node) {
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    if (!file.ready.value || flow.findNode(id) !== node) throw Error(file.state.error || "脚本尚未就绪，请稍后重试");
    const link = (node.data as {frameAnalysisSource?:{ownerId:string;manifest:string}}).frameAnalysisSource;
    if (importing.value || generating.value || shots.value.shots.length || link?.ownerId!==ownerId || link.manifest!==manifest ||
      flow.findNode(ownerId)?.type!=="remote-frameAnalysisNode") throw Error("拉片来源已变化或脚本已有镜头，请新建脚本后重试");
    const doc = shots.value;
    const list = rows.map((row,index)=>{
      if (row.to<=row.from || row.to-row.from>originalShotMaxDuration || (index>0 && row.from<rows[index-1]!.from)) throw Error("第 "+(index+1)+" 镜时间范围不正确");
      return createShot({
        description:"["+row.from+"–"+row.to+" 秒] "+row.description,
        duration: Math.max(0.1,Math.round((row.to-row.from)*10)/10),
        shotSize:row.shotSize || "中景",camera:[row.cameraAngle,row.movement].filter(Boolean).join(" · "),
      });
    });
    doc.mode=list.some(shot=>shot.duration>60) ? "original" : "manual";
    doc.sourceNodeId=ownerId;
    doc.episodeTitle="逐帧拉片 · "+list.length+" 镜";
    doc.shots=list;
    doc.step=1;
    await file.touch(true);
    return {count:list.length};
  },
});

function agentShot(shotId: string, revision?: string) {
  if (!file.ready.value) throw Error("脚本尚未加载");
  const shot=shots.value.shots.find(item=>item.id===shotId);
  if (!shot) throw Error("未找到本镜，请先读取镜头表");
  if (revision && (directorBusy.value || singleJobs.has(shotId) || directorId.value === shotId || directionVersion(shot)!==revision)) throw Error("本镜正编辑或已变化，请重新读取后再写入");
  return shot;
}
nodeTools.register({
  name:"getShotStudio", description:"按镜头 ID 读取导演设计、草稿、锁定项、前后镜与修订号。先用 getShots 获取 ID。",
  parameters:z.strictObject({shotId:z.string().min(1)}),
  execute({shotId}) {
    const shot=agentShot(shotId);
    return { shotId, revision:directionVersion(shot), draft:startDirection(shot), adopted:shot.direction, locks:shot.directionLocks ?? [],
      duration:shot.duration, neighbors:nearbyShots(shot,shots.value), stale:shotIsStale(shot), ratio:projectRatio.value,
      assets:inputAssets(shot).map(a=>({name:a.name, kind:a.kind, hasImage:!!a.image})) };
  },
});
const designField=z.string().max(1600);
nodeTools.register({
  name:"saveShotDirection", description:"保存单镜导演草稿，保留锁定字段。时间轴从 0 连续覆盖全镜。不会采用或生成媒体。",
  parameters:z.strictObject({shotId:z.string().min(1), revision:z.string().min(1),
    draft:z.strictObject({purpose:designField,performance:designField,action:designField,lens:designField,movement:designField,environment:designField,sound:designField,continuity:designField,
      beats:z.array(z.strictObject({from:z.number().nonnegative(),to:z.number().positive(),acting:designField,camera:designField,sound:designField})).min(1).max(120)})}),
  async execute({shotId,revision,draft}) {
    const shot=agentShot(shotId,revision);
    const prior=startDirection(shot),locks=shot.directionLocks ?? [];
    for (const key of locks) draft[key]=prior[key];
    storeDesign(shot,draft,locks,false);
    await file.touch(true);
    return {shotId,revision:directionVersion(shot),saved:true};
  },
});
nodeTools.register({
  name:"adoptShotDirection",description:"经用户确认采用本镜已存的导演草稿，保留原台词与提示词，不触发生成。",
  parameters:z.strictObject({shotId:z.string().min(1), revision:z.string().min(1)}),
  async execute({shotId,revision}) {
    const shot=agentShot(shotId,revision);
    if (!shot.directionDraft) throw Error("当前镜头没有导演草稿");
    if (!await ElMessageBox.confirm("将采用第 "+(shots.value.shots.indexOf(shot)+1)+" 镜的导演设计。原提示词保留，后续请核对。","采用逐镜设计").then(()=>true,()=>false)) throw Error("已取消采用");
    agentShot(shotId,revision);
    storeDesign(shot,shot.directionDraft,shot.directionLocks ?? [],true);
    await file.touch(true);
    return {shotId, adopted:true, stale:shotIsStale(shot)};
  },
});
</script>

<style lang="scss" scoped>
.originalScriptText { max-height: 65vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; line-height: 1.6; }
.shotCard {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  min-height: 220px;

  .cardIcon { display: grid; place-items: center; margin: 12px 0 4px; color: var(--el-text-color-secondary); }
  .tryLabel { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; }

  .modeOption {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 4px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--el-text-color-primary);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;

    &:hover:not(:disabled) { background: var(--el-fill-color-light); }
    &:disabled { color: var(--el-text-color-placeholder); cursor: not-allowed; }
  }

  .hint { margin: 4px 0 0; color: var(--el-text-color-placeholder); font-size: 11px; }

  .skeletonRows { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; s { height: 12px; border-radius: 3px; background: var(--el-fill-color); } }
  .progress { align-self: center; padding: 2px 10px; border: 1px solid var(--el-border-color); border-radius: 6px; font-size: 12px; }

  .steps {
    display: flex;
    justify-content: space-between;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      display: flex;
      flex: 1;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      color: var(--el-text-color-secondary);
      font-size: 11px;

      span { display: grid; place-items: center; width: 20px; height: 20px; border: 1px solid var(--el-border-color); border-radius: 50%; font-size: 11px; }
      &.done { color: var(--el-text-color-primary); span { border-color: var(--el-color-primary); background: var(--el-color-primary); color: var(--el-color-white); } }
    }
  }

  .cardMeta { margin: 0; color: var(--el-text-color-secondary); font-size: 11px; text-align: center; }
  .openButton { width: 100%; margin: 0; font-weight: 600; }
}

.shotToolbar :deep(.el-card__body) { display: flex; align-items: center; gap: 2px; }
.shotToolbar .el-button { margin: 0; }

.promptCard {
  .documentRow { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; }
  .documentName { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  .promptFooter {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;

    .modelSelect { width: 170px; }
    .thinkingSelect { width: 104px; }
    .episodeSelect { width: 130px; }
    .spacer { flex: 1; }
    .sendButton { width: 32px; height: 32px; margin: 0; padding: 0; --el-button-bg-color: var(--el-text-color-primary); --el-button-border-color: transparent; --el-button-text-color: var(--el-bg-color); }
  }
}

.workbenchHeader {
  display: flex;
  align-items: center;
  gap: 16px;

  .title { min-width: 120px; }

  .stepTabs {
    display: flex;
    flex: 1;
    justify-content: center;
    gap: 32px;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 12px;
      border-radius: 8px;
      cursor: pointer;

      .dot { display: grid; place-items: center; width: 24px; height: 24px; border: 1px solid var(--el-border-color); border-radius: 50%; font-size: 12px; }
      b { display: block; font-size: 13px; }
      small { color: var(--el-text-color-secondary); font-size: 11px; }
      &.done .dot { border-color: var(--el-color-primary); color: var(--el-color-primary); }
      &.active { background: var(--el-fill-color-light); .dot { background: var(--el-color-primary); border-color: var(--el-color-primary); color: var(--el-color-white); } }
    }
  }

  .batchHint { color: var(--el-text-color-secondary); font-size: 12px; }
}

.sourceChoices {
  display: grid;
  gap: 8px;
  max-height: 56vh;
  overflow: auto;
  .el-button { height: auto; min-height: 34px; margin: 0; white-space: normal; overflow-wrap: anywhere; }
}
.generateList {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 60vh;
  overflow: auto;

  .generateItem { display: flex; align-items: flex-start; gap: 10px; > div { flex: 1; display: flex; flex-direction: column; gap: 4px; } }
}
.generateFooter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; .spacer { flex: 1; } }
</style>

<style lang="scss">
.shotWorkbench {
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color) !important;
  backdrop-filter: none !important;

  .el-dialog__body { display: flex; flex: 1; flex-direction: column; min-height: 0; padding-top: 0; }
  .workbenchBody { flex: 1; min-height: 0; overflow: auto; }
  .workbenchFooter { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 12px; border-top: 1px solid var(--el-border-color-lighter); .spacer { flex: 1; } .el-button { margin-left:0; } }
}
</style>
