<template>
  <section ref="timelineRoot" class="boardTimeline" aria-label="镜头脚本与时间轴">
    <div class="previewZone">
      <div class="previewHeading">
        <div class="directorHeading">
          <h3>分镜预览</h3>
          <button type="button" class="designButton" :disabled="!!busy && !jobs.active.has('director')" @click="stop(); directorOpen = true"><icon-sparkles :size="14" /> {{ jobs.active.has('director') ? jobs.director.progress.value : 'AI 导演设计' }}</button>
          <button v-if="shot.previousTimeline?.segments.length" type="button" :disabled="!!busy || hasTasks" @click="restoreTimeline">恢复上次分段</button>
          <span v-if="directedCount">已采用 {{ directedCount }} / {{ shot.segments.length }} 格</span>
          <span v-if="draftCount">{{ draftCount }} 格导演草稿待核对</span>
        </div>
        <span v-if="active">{{ shot.segments.length }} 格 · {{ endTime }} 秒</span>
      </div>
      <boardDirectingPanel v-if="directorOpen" :shot="shot" :directory="directory" :initialFrame="active?.id" :art="art" :ratio="ratio"
        :dramaticContext="dramaticContext" :byFrame="videoReferences.byFrame" :persist="persist" :textModel="textModel"
        :jobs="jobs" v-model:codexLevel="textConfig.codexLevel"
        @close="directorOpen=false" @select="selectFrame" @split="directorOpen=false; plan(false)" />
      <div v-if="active" ref="strip" class="filmstrip" aria-label="分镜时间段">
        <button v-for="(row, index) in shot.segments" :key="row.id" type="button" :aria-label="'放大分镜卡 '+boardCardNumber(index)" :aria-pressed="active.id === row.id" @click="openFrame(row.id)">
          <boardFrameCard :frame="row" :index="index" :directory="directory" :ratio="ratio" compact />
        </button>
      </div>
      <div v-else class="emptyStrip"><icon-movie :size="34" stroke-width="1.2" /><strong>还没有分镜预览</strong><span>填写分镜提示词，再点击「拆分时间段」查看每一格。</span></div>
      <div v-if="busy==='batch'" class="batchProgress" role="status">
        <span>正在生成分镜预览 · 已配图 {{ shot.segments.length-missingImages.length }} / {{ shot.segments.length }}</span>
        <progress :max="shot.segments.length" :value="shot.segments.length-missingImages.length" aria-label="分镜预览完成格数"></progress>
      </div>
      <div v-if="active" class="transport">
        <button type="button" :disabled="!matchesDuration" @click="togglePlayback">{{ playing ? '暂停' : '播放预览' }}</button>
        <slot name="animatic" :stop="stop" />
        <input aria-label="预览时间" type="range" :value="time" min="0" :max="endTime" step="0.01" @input="seek(Number(($event.target as HTMLInputElement).value))" />
        <output>{{ time.toFixed(1) }} / {{ endTime }} s</output>
        <button type="button" @click="openFrame(active.id, true)">编辑本格</button>
        <button type="button" :disabled="rewriteBusy" @click="openRewrite()">AI 局部改稿</button>
      </div>
      <details v-if="active && activeReferences" class="frameReferences">
        <summary>{{ boardCardNumber(activeIndex) }} 生图参考 · {{ activeReferences.references.length }} / {{ activeReferences.limit }} 张</summary>
        <div>{{ activeReferences.references.map(asset => asset.name).join('、') || (active.direction?.guide && canAttach ? '' : imageModel && supportsImageInputs(imageModel, 0) ? '本格以文字描述生成' : '当前模型需要至少一张参考图') }}</div>
        <div v-if="active.direction?.guide && canAttach">另附起幅构图参考图。</div>
        <div v-if="activeReferences.omitted">已按上限略去 {{ activeReferences.omitted }} 张。</div>
        <small>在“编辑本格”的镜头描述中用 @ 点选，可指定本格使用的图片。</small>
      </details>
      <p v-if="shot.segments.length && !matchesDuration" role="status">镜头时长已变化，请重新拆分时间段。</p>
      <div v-for="frame in runningFrames" :key="frame.id" class="transport" role="status">
        <button type="button" @click="openFrame(frame.id, true)">{{ boardCardNumber(shot.segments.indexOf(frame)) }} · {{ frame.imageResult?.stylization ? '风格化中' : '出图处理中' }}</button>
        <button type="button" title="只停止本地等待，已提交的任务仍可能计费" @click="jobs.active.get(frameKey(frame))?.abort()">停止等待</button>
      </div>
      <div v-if="writing || candidates || promptDraft || assetDraft || proposal" class="transport" role="status">
        <template v-if="writing">
          <span>{{ writingLabel[writing] }}，可切换镜头</span>
          <button type="button" @click="stopWriting">停止分析</button>
        </template>
        <button v-if="candidates" type="button" @click="candidateOpen=true">核对分段 · {{ candidates.rows.length }} 格</button>
        <button v-if="promptDraft || assetDraft" type="button" @click="assistantOpen=true">查看分镜工具建议</button>
        <button v-if="proposal" type="button" :disabled="!!writing" @click="openRewrite(proposal)">查看改稿建议</button>
      </div>
      <p v-if="jobs.errors.get('writing')" class="errorMessage" role="alert">{{ jobs.errors.get('writing') }}</p>
      <p v-if="jobs.errors.get('batch')" class="errorMessage" role="alert">{{ jobs.errors.get('batch') }}</p>
      <p v-if="batchStatus" class="batchStatus" role="status">{{ batchStatus }}</p>
    </div>
    <div class="editGrid">
      <div class="promptBox">
        <div class="promptHeading">
          <h3>{{ videoPromptLabel }}</h3>
          <div class="promptActions">
            <button v-if="motionPrompt.trim()" type="button" @click="togglePromptView">{{ showPromptReader ? '编辑提示词' : '阅读排版' }}</button>
            <button type="button" @click="assistantOpen=true">分镜工具</button>
            <button type="button" @click="directShot()">视觉导演 · {{ art.name }}</button>
            <button type="button" @click="openScopedAgent"><icon-sparkles :size="14" /> AI 编剧</button>
          </div>
        </div>
        <div v-if="showPromptReader" class="promptReader" role="region" :aria-label="videoPromptLabel + '阅读内容'" tabindex="0">
          <div v-for="(section, index) in promptSections" :key="index" class="promptSection">
            <h4 v-if="section.heading">{{ section.heading }}</h4>
            <p v-for="(line, lineIndex) in section.lines" :key="lineIndex" class="promptLine">
              <strong v-if="line.label">{{ line.label }}</strong>
              <template v-for="(part, partIndex) in line.parts" :key="partIndex">
                <mark v-if="part.kind" class="promptReference" :data-kind="part.kind">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
          </div>
        </div>
        <div v-else ref="promptEditor" class="promptEditor" @scroll.capture="syncPromptScroll" @compositionstart="composingPrompt=true" @compositionend="composingPrompt=false">
          <div v-if="hasPromptHighlights && !composingPrompt" class="promptHighlightLayer" :style="promptHighlightStyle" aria-hidden="true">
            <div :style="{ transform: promptHighlightOffset }">
              <template v-for="(part, index) in promptParts" :key="index">
                <mark v-if="part.kind" class="promptReference" :data-kind="part.kind">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </div>
          </div>
          <el-mention id="boardShotPrompt" v-model="motionPrompt" type="textarea" :aria-label="videoPromptLabel" placeholder="描述画面、人物动作和运镜，输入 @ 引用项目素材"
            :autosize="{ minRows: 6, maxRows: 11 }" :options="mentions" @focus="promptView = 'edit'" @select="selectMention" @blur="saveMentions(motionPrompt)" />
        </div>
        <details v-if="shot.imagePrompt !== undefined" class="imagePromptDetails">
          <summary>分镜图提示词</summary>
          <el-mention v-model="framePrompt" type="textarea" aria-label="分镜图提示词"
            :autosize="{ minRows: 3, maxRows: 8 }" :options="mentions" @select="selectMention" @blur="saveMentions(framePrompt)" />
        </details>
        <p v-if="shot.scriptAssets?.length" class="scriptAssets">原稿出场资产 · {{ shot.scriptAssets.join('、') }}</p>
        <div class="referenceActions"><slot name="references" /></div>
        <div class="timelineTools">
          <label>分格间隔 <select v-model="pace" aria-label="分镜间隔" :disabled="!!busy || !!writing">
            <option value="ai">AI 自动分析</option><option v-for="step in intervals" :key="step" :value="step">{{ step }} 秒</option>
          </select></label>
          <button type="button" :disabled="!!busy || !!writing || hasTasks || (pace==='ai' && !planningPrompt)" @click="plan(false)">{{ writing==='plan' ? '分析中…' : '拆分时间段' }}</button>
          <button v-if="pace !== 'ai'" type="button" :disabled="!!busy || !!writing || hasTasks || !planningPrompt" @click="plan(true)">AI 按间隔填格</button>
        </div>
        <div class="imageSettings">
          <label class="imageSelect">分镜图片模型 <select v-model="imageKey" aria-label="分镜图片模型" :disabled="!!busy">
            <option v-if="!imageModels.length" value="">请先配置图片模型</option>
            <option v-for="model in imageModels" :key="modelKey(model)" :value="modelKey(model)">{{ model.providerLabel }} · {{ model.label }}</option>
          </select></label>
          <boardImageResolution v-model="imageSize" class="imageSelect" label="分镜图分辨率" :options="imageSizes" :disabled="!!busy" />
          <label class="imageSelect">分镜图风格 <select v-model="previewImageStyle" :disabled="!!busy">
            <option v-for="(style, value) in previewImageStyles" :key="value" :value="value">{{ style.label }}</option>
          </select></label>
        </div>
        <div class="previewActions">
          <button v-if="busy !== 'batch'" class="previewAction" :disabled="!!busy || (!!writing && (!active || !matchesDuration)) || (!!runningFrames.length && !!missingImages.length) || (!active && !planningPrompt)" @click="previewSequence">
            <icon-photo :size="15" />分镜预览</button>
          <button v-else :disabled="stopBatch" @click="stopBatch = true">{{ stopBatch ? '本格完成后停止' : '停止后续出图' }}</button>
          <button v-if="shot.segments.some(item=>item.imagePath)" :disabled="!!busy || hasTasks" @click="clearPreviewOpen=true">清除预览</button>
        </div>
      </div>
      <div class="settingsBox"><slot name="settings" /></div>
    </div>
    <p v-if="errorMessage" class="errorMessage" role="alert">{{ errorMessage }}</p>
    <el-dialog v-model="candidateOpen" title="核对分镜时间段" width="min(620px, 94vw)" appendToBody>
      <div v-if="candidates" class="candidateList">
        <strong>{{ candidates.rows.length }} 格 · 共 {{ candidates.duration }} 秒</strong>
        <p v-for="(row,i) in candidates.rows" :key="row.id"><b>{{ boardCardNumber(i) }} · {{ row.from }}–{{ row.to }} 秒</b>{{ row.scene || '待填写镜头描述' }}</p>
        <p v-if="shot.segments.length">同时间段保留图片和生成记录。改稿的导演设计退回草稿。<span v-if="replacesDirection">变更时间段的原格可通过「恢复上次分段」找回。</span></p>
        <p v-if="shot.previousTimeline && changesTimeline" class="errorMessage">只保留最近一次分段备份，采用后会替换上次备份。</p>
        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
      </div>
      <template #footer><el-button @click="candidateOpen=false; candidates=undefined">放弃分段</el-button><el-button @click="candidateOpen=false">稍后核对</el-button><el-button type="primary" :disabled="!!writing || hasTasks" @click="adoptPlan">采用分段</el-button></template>
    </el-dialog>
    <el-dialog v-model="frameOpen" class="boardCardDialog" :title="editingFrame ? '编辑分镜卡' : '分镜图预览'" width="min(860px, 94vw)" appendToBody destroyOnClose>
      <div v-if="active" class="frameDetail" @keydown.left.self.prevent="stepFrame(-1)" @keydown.right.self.prevent="stepFrame(1)" tabindex="0">
        <div class="frameToolbar">
          <el-button :disabled="activeIndex<=0" @click="stepFrame(-1)">上一格</el-button>
          <span>{{ boardCardNumber(activeIndex) }} / {{ shot.segments.length }}</span>
          <el-button :disabled="activeIndex>=shot.segments.length-1" @click="stepFrame(1)">下一格</el-button>
          <el-button @click="stylingFrame=false; editingFrame=!editingFrame">{{ editingFrame ? '查看整卡' : '编辑本格' }}</el-button>
          <el-button v-if="active.imagePath" :aria-pressed="stylingFrame" @click="toggleStylization">{{ stylingFrame ? '返回整卡' : '风格化' }}</el-button>
          <el-button v-if="active.imagePath" :disabled="!!busy" @click="downloadCard(active,activeIndex)">下载整卡 PNG</el-button>
          <boardConsistency v-if="active.imagePath" :key="active.id" :frame="active" :directory="directory" :assets="assets" :relevant="activeReferences?.references ?? videoReferences.byFrame.get(active.id) ?? []" />
        </div>
        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
        <p v-if="frameError" role="alert">{{ frameError }}</p>
        <section v-if="stylingFrame && active.imagePath" class="stylePanel" aria-label="本格风格化">
          <div class="stylePictures">
            <figure><figcaption>参考原图</figcaption>
              <mentionThumbnail :directory="directory" :thumbnail="frameThumbnail(active.imagePath)" zoomLabel="放大查看参考原图" />
            </figure>
            <figure v-if="stylePreview?.path"><figcaption>风格化结果</figcaption>
              <mentionThumbnail :directory="directory" :thumbnail="frameThumbnail(stylePreview.path)" zoomLabel="放大查看风格化结果" />
            </figure>
          </div>
          <label>图片模型<select v-model="styleModelKey" aria-label="风格化图片模型" :disabled="styleBlocked || !!active.imageTaskId">
            <option v-if="!styleModels.length" value="">没有支持本格画幅和参考图的模型</option>
            <option v-for="model in styleModels" :key="modelKey(model)" :value="modelKey(model)">{{ model.providerLabel }} · {{ model.label }}</option>
          </select></label>
          <boardImageResolution v-model="styleSize" label="风格化分辨率" :options="styleSizes" :disabled="styleBlocked || !!active.imageTaskId" />
          <div class="styleActions">
            <el-button :disabled="styleBlocked" @click="directShot()">视觉导演</el-button>
            <el-button v-if="savedStyle" :disabled="styleBlocked || !!active.imageTaskId || styleDirection.includes(savedStyle)" @click="styleDirection = [styleDirection.trim(), savedStyle].filter(Boolean).join('\n')">填入视觉设定</el-button>
          </div>
          <label>目标风格<textarea v-model="styleDirection" rows="2" :disabled="styleBlocked || !!active.imageTaskId"
            :placeholder="art.follow ? '留空跟随「' + art.name + '」，也可单独填写本格的风格' : '例如：水墨山水，保留原图的机位、构图和人物站位'" /></label>
          <p v-if="!frameError && styleTask?.message" role="alert">{{ styleTask.message }}</p>
          <div class="styleActions">
            <span v-if="frameRunning" role="status">本格正在处理，可继续处理其他画面。</span>
            <span v-else-if="interruptedImage" role="status">原任务仍可在本格出图记录中取回。</span>
            <span v-else-if="active.imageTaskId && active.imageTaskId !== styleTask?.id" role="status">请先取回本格分镜图，再进行风格化。</span>
            <el-button v-if="active.imageTaskId && !frameRunning" :disabled="styleBlocked || !!busy" @click="makeImage(active)">{{ active.imageTaskId === styleTask?.id ? '取回风格化结果' : '取回本格结果' }}</el-button>
            <el-button v-else-if="!active.imageTaskId && !frameRunning" :disabled="styleBlocked || !styleModel || !redrawStyle" @click="stylize(active)">生成风格化图</el-button>
            <el-button v-if="interruptedImage" :disabled="!!busy || frameRunning" @click="useCurrentFrameImage">使用当前原图</el-button>
            <el-button v-if="stylePreview?.path" type="primary" :disabled="!!busy || frameRunning || !!active.imageTaskId" @click="adoptStylization">采用到本格
            </el-button>
          </div>
        </section>
        <div v-else-if="editingFrame">
      <fieldset class="frameEditor" :disabled="playing || frameRunning || busy === 'batch'">
        <legend>第 {{ activeIndex + 1 }} 格 · {{ active.from }}–{{ active.to }} 秒</legend>
        <small v-if="active.directing" class="wideField">修改本格脚本后，已采用的导演设计会退回草稿。</small>
        <small v-else-if="active.directingDrafts" class="wideField">本格使用原稿。请在「AI 导演设计」中核对草稿后重新采用。</small>
        <label class="wideField">镜头描述
          <el-mention :modelValue="active.scene" @update:modelValue="editField('scene', $event)" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" :options="mentions" @select="selectMention" @blur="saveMentions(active.scene)" />
        </label>
        <label>景别<input :value="active.shotSize" @input="editField('shotSize', ($event.target as HTMLInputElement).value)" placeholder="如：中近景" @change="save" /></label>
        <label>运镜<input :value="active.camera" @input="editField('camera', ($event.target as HTMLInputElement).value)" placeholder="如：跟拍、缓推" @change="save" /></label>
        <label>切换<input :value="active.cut" @input="editField('cut', ($event.target as HTMLInputElement).value)" placeholder="延续、硬切或叠化" @change="save" /></label>
        <label class="wideField">台词<textarea :value="active.dialogue" @input="editField('dialogue', ($event.target as HTMLInputElement).value)" rows="3" @change="save" /></label>
        <label class="wideField">备注<textarea :value="active.note" @input="editField('note', ($event.target as HTMLInputElement).value)" rows="2" @change="save" /></label>
      </fieldset>
      <boardCameraDirectionEditor :key="'direction'+active.id" v-model="active.direction" :size="active.shotSize" :ratio="ratio"
        :canAttach="canAttach" :disabled="!!busy || frameRunning || playing" />
      <small v-if="active.direction?.guide && !canAttach" role="status">当前模型或图片数量不支持增加构图参考图。通过文字提交画面要求。</small>
      <referenceUseEditor v-if="activeReferences" :key="active.id" v-model="active.referenceUses"
        :sources="frameSources(activeReferences.references)" :disabled="!!busy || frameRunning || playing" @direct="directShot($event.image)" />
      <boardImagePrompt v-if="!active.imageTaskId" :prepare="()=>prepareFrameImage(active!, previewImageStyle)" />
      <div class="imageTools">
        <span v-if="activeReferences" class="frameReferenceNames">本格生图参考（{{ activeReferences.references.length }}/{{ activeReferences.limit }}） · {{ activeReferences.references.map(asset => asset.name).join('、') || '无' }}<span v-if="activeReferences.omitted"> · 已略去 {{ activeReferences.omitted }} 张</span></span>
        <boardImageResolution v-model="imageSize" label="本格分镜图分辨率" :options="imageSizes" :disabled="!!busy || playing || !!active.imageTaskId" />
        <label>本镜分镜图风格 <select v-model="previewImageStyle" :disabled="!!busy || playing">
          <option v-for="(style, value) in previewImageStyles" :key="value" :value="value">{{ style.label }}</option>
        </select></label>
        <label v-if="activeRecords.length">本格出图记录
          <select v-model="imageRecordId" aria-label="本格出图记录"><option value="">选择任务记录</option>
            <option v-for="record in activeRecords" :key="record.id" :value="record.id">{{ record.at ? new Date(record.at).toLocaleString() : '原任务' }} · {{ record.stylization ? '风格化 · ' : '' }}{{ imageStatus[visibleMediaState(record.state, jobs.tracking.has(record.id))] }}</option>
          </select>
        </label>
        <template v-if="focusedRecord"><small>{{ focusedRecord.id }} {{ focusedRecord.message }}</small>
          <button v-if="focusedRecord.state==='interrupted' && active.imageHistory?.some(item => item.id===focusedRecord?.id) && focusedRecord.id!==active.imageTaskId" :disabled="!!busy || frameRunning" @click="recoverHistoryImage(active, focusedRecord.id)">取回到历史记录</button>
          <button v-if="focusedRecord.path" :disabled="!!busy || frameRunning || !!active.imageTaskId || active.imagePath===focusedRecord.path" @click="restoreImage">{{ active.imagePath===focusedRecord.path ? "当前画面" : "采用这张历史图" }}</button>
        </template>
        <button :disabled="!!busy || frameRunning || playing || (!active.imageTaskId && !imageModel)" @click="makeImage(active)">
          {{ frameRunning ? '本格处理中…' : active.imageTaskId ? '取回本格结果' : active.imagePath ? '重新生成本格图' : '生成本格图' }}
        </button>
        <label v-if="projectImages.length">本格用图
          <select :value="active.imagePath ?? ''" :disabled="!!busy || playing || !!active.imageTaskId" aria-label="从项目图片选择本格预览" @change="useProjectImage(active, ($event.target as HTMLSelectElement).value)">
            <option disabled :value="active.imagePath && !projectImages.some(item => item.path === active?.imagePath) ? active.imagePath : ''">{{ active.imagePath ? '当前预览图' : '选择项目图片' }}</option>
            <option v-for="asset in projectImages" :key="asset.id" :value="asset.path">{{ asset.name }}</option>
          </select>
        </label>
      </div>

        </div>
        <boardFrameCard v-else :frame="active" :index="activeIndex" :directory="directory" :ratio="ratio" />
      </div>
    </el-dialog>
    <el-dialog v-model="clearPreviewOpen" title="清除本镜预览" width="min(400px, 92vw)" appendToBody>
      <p>移除本镜各格的预览图片及对应的视频参考卡选择。时间段、说明和工作区图片文件会保留。</p>
      <template #footer><el-button @click="clearPreviewOpen=false">取消</el-button><el-button type="primary" @click="clearPreview">清除预览</el-button></template>
    </el-dialog>
    <el-dialog v-model="batchConfirm" title="生成整条预览" width="min(440px, 94vw)" appendToBody>
      <p>本镜共 {{ shot.segments.length }} 格，已配图 {{ shot.segments.length - missingImages.length }} 格。将取回 {{ missingImages.length - newImageCount }} 个已有任务，并向{{ imageModel?.label || '图片模型' }}新提交 {{ newImageCount }} 次出图请求。</p>
      <boardImageResolution v-if="newImageCount" v-model="imageSize" label="批量分镜图分辨率" :options="imageSizes" :disabled="!!busy" />
      <p v-if="newImageCount">新生成的分镜图风格为「{{ previewImageStyles[previewImageStyle].label }}」。</p>
      <template #footer>
        <el-button @click="batchConfirm = false">取消</el-button>
        <el-button type="primary" :disabled="!!busy || !!runningFrames.length || !matchesDuration || !missingImages.length || (!!newImageCount && !imageModel)" @click="makeBatch">确认生成</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="assistantOpen" title="分镜工具" width="min(540px, 94vw)" appendToBody>
      <section class="writerPanel">
        <strong>{{ shot.name }} · {{ shot.duration }} 秒</strong>
    <label class="textModel">文本模型
      <select :disabled="!!writing || jobs.active.has('director')" :value="textConfig.model" @change="textModel.choose(($event.target as HTMLSelectElement).value)">
        <option v-if="!textModel.selected.value" value="">{{ textModel.models.value.length ? "请选择文本模型" : "请先配置文本模型" }}</option>
        <option v-for="model in textModel.models.value" :key="modelKey(model)" :value="modelKey(model)">{{ model.providerLabel }} · {{ model.label }}</option>
      </select>
      <codexThinking v-model="textConfig.codexLevel" :model="textModel.selected.value" :disabled="!!writing || jobs.active.has('director')" />
    </label>

        <div class="writerActions">
          <el-button :disabled="!!writing || !scriptForAssets.trim()" @click="extractAssets">{{ writing === 'assets' ? '提取中…' : '提取资产' }}</el-button>
          <el-button :disabled="!!writing || !scriptForAssets.trim()" @click="writePrompt">{{ writing === 'prompt' ? '撰写中…' : '写视频提示词' }}</el-button>
          <el-button :disabled="rewriteBusy || !active" @click="openRewrite()">改一个时间段</el-button>
        </div>
        <div v-if="writing" role="status">{{ writingLabel[writing] }} · 关闭面板后继续
          <button type="button" @click="stopWriting">停止分析</button>
        </div>
        <p v-if="jobs.errors.get('writing')" role="alert">{{ jobs.errors.get('writing') }}</p>
        <label v-if="active">当前时间段 <select :value="active.id" @change="selectFrame(($event.target as HTMLSelectElement).value)"><option v-for="(frame,index) in shot.segments" :key="frame.id" :value="frame.id">{{ boardCardNumber(index) }} · {{ frame.from }}–{{ frame.to }} 秒</option></select></label>
        <template v-if="promptDraft"><label>视频提示词建议<textarea v-model="promptDraft.text" rows="6" :disabled="writing === 'prompt'" /></label><el-button :disabled="!!writing || !promptDraft.text.trim()" @click="applyPrompt">应用到分镜提示词</el-button><el-button @click="promptDraft=undefined">放弃建议</el-button></template>
      <div v-if="assetDraft" class="assetMatches">
        <strong>已匹配项目资产</strong>
        <label v-for="asset in matchedAssets" :key="asset.id">
          <input v-model="assetDraft.selected" type="checkbox" :value="asset.id" :disabled="shot.refs.includes(asset.id)" />
          {{ asset.name }}{{ shot.refs.includes(asset.id) ? ' · 已引用' : '' }}
        </label>
        <span v-if="!matchedAssets.length">当前脚本未匹配到已有资产。</span>
        <button v-if="matchedAssets.length" :disabled="!!writing || !assetDraft.selected.some(id => !shot.refs.includes(id))" @click="adoptAssets">引用勾选资产</button>
        <button type="button" @click="assetDraft=undefined">清除匹配结果</button>
        <strong v-if="assetDraft.missing.length">待创建资产</strong>
        <span v-for="name in assetDraft.missing" :key="name">{{ name }}</span>
      </div>

        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
      </section>
    </el-dialog>
    <el-drawer v-model="rewriteOpen" title="AI 局部改稿" appendToBody size="min(480px, 94vw)">
      <section v-if="active && active.id === rewriteInput.id" class="rewriteDrawer">
        <strong>第 {{ activeIndex + 1 }} 格 · {{ active.from }}–{{ active.to }} 秒</strong>
        <label>修改范围
          <select v-model="rewriteInput.field" :disabled="rewriteBusy">
            <option value="all">本格全部文字</option>
            <option v-for="key in frameFields" :key="key" :value="key">只改{{ fieldLabels[key] }}</option>
          </select>
        </label>
        <h4>当前版本</h4>
        <dl>
          <template v-for="key in rewriteFields" :key="key">
            <dt>{{ fieldLabels[key] }}</dt><dd>{{ active[key] || '—' }}</dd>
          </template>
        </dl>
        <label>修改要求<textarea v-model="rewriteInput.instruction" :disabled="rewriteBusy" rows="3" placeholder="说明希望怎样修改所选内容" /></label>
        <el-button :disabled="rewriteBusy || !rewriteInput.instruction.trim()" @click="rewrite">{{ writing === 'rewrite' ? '改稿中…' : '生成改稿' }}</el-button>
        <el-button v-if="writing === 'rewrite'" @click="stopWriting">停止分析</el-button>
        <p v-if="jobs.errors.get('writing')" role="alert">{{ jobs.errors.get('writing') }}</p>
        <div v-if="currentProposal && !writing" class="proposal">
          <h4>{{ jobs.errors.get('writing') ? '上次改稿建议' : '改稿建议' }}</h4>
          <dl>
            <template v-for="key in rewriteFields" :key="key">
              <dt>{{ fieldLabels[key] }}</dt><dd>{{ currentProposal.fields[key] || '（空）' }}</dd>
            </template>
          </dl>
          <p v-if="rewriteStale" role="alert">原稿已变化，请重新生成建议。</p>
          <small v-else-if="active.directing">修改本格脚本后，已采用的导演设计会退回草稿。</small>
          <div class="writerActions">
            <el-button type="primary" :disabled="rewriteBusy || rewriteStale" @click="adoptRewrite">{{ currentProposal.field === 'all' ? '采用到本格' : '只采用' + fieldLabels[currentProposal.field] }}</el-button>
            <el-button @click="proposal = undefined">放弃</el-button>
          </div>
        </div>
        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
      </section>
    </el-drawer>

  </section>
</template>
<script setup lang="ts">
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import referenceUseEditor from "@lum/node-shared/referenceUseEditor";
import { referenceUsePrompt, type ReferenceSource } from "@lum/node-shared/referenceUse";
const film = useFilmMemory();
import { computed, nextTick, onScopeDispose, ref, watch, type CSSProperties } from "vue";
import { ElButton, ElDialog, ElDrawer, ElMention, ElMessageBox, type MentionOption } from "element-plus";
import type { NodeImageRequest, NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import boardImageResolution from "./boardImageResolution.vue";
import { visibleMediaState, type BoardShotJobs, type WritingAction } from "./boardFrameJobs";
import { fitsBoardImageRatio, prepareDirectedImage, supportsCameraGuide, supportsImageInputs } from "./boardAssetRequest";
import boardImagePrompt from "./boardImagePrompt.vue";
import { attachCameraGuide } from "./boardAssetImages";
import boardCameraDirectionEditor from "./boardCameraDirectionEditor.vue";
import { cameraDirectionText } from "./boardCameraDirection";
import { modelKey, useMediaModels } from "@lum/node-shared/useMediaModels";
import { defaultTextModel } from "@lum/node-shared/groupNodeModels";
import { codexThinkingLevel, useTextModel } from "@lum/node-shared/useTextModel";
import codexThinking from "@lum/node-shared/codexThinking";
import { IconMovie, IconPhoto, IconSparkles } from "@tabler/icons-vue";
import saveFile from "@/lib/saveFile";
import boardFrameCard from "./boardFrameCard.vue";
import boardDirectingPanel from "./boardDirectingPanel.vue";
import boardConsistency from "./boardConsistency.vue";
import { useBoardTimelineDraft, type RewriteInput } from "./boardTimelineDraft";
import { useBoardAgent } from "./boardAgentContext";
import { boardCardNumber, createBoardCardPng } from "./boardCard";
import { boardArt, isBoardAssetPath, snapshotTimeline, type BoardArt, type BoardAsset, type BoardPreviewImageStyle, type BoardShot } from "./boardProject";
import { availableAssets, directedScenes, shotAssetOptions, type AssetEntry } from "./boardAssetCatalog";
import { formatFrameImagePrompt, frameImageReferenceLimit, prepareFrameReferences, type prepareShotVideoReferences } from "./boardFrameReferences";
import { mentionedBoardAssetIds } from "./boardScriptSources";
import { readBoardPrompt } from "./boardPromptLayout";
import { boardImageRecords, directedFrameText, fixedBoardSegments, frameFields, hasFrameDirection, hasFrameTask, refillFrame, updateFrameScript, suspendDirecting, parseBoardReply, readBoardSegments, readFrameFields, setFrameImage, type BoardFrame, type BoardPace, type FrameStylization } from "./boardTimelineModel";

const props = defineProps<{ dramaticContext: string; frameJobs: BoardShotJobs; shot: BoardShot; videoReferences: ReturnType<typeof prepareShotVideoReferences>; directory: string; ratio: string; art: BoardArt; assets: BoardAsset[]; assetCatalog?: AssetEntry[]; mentionAssets: BoardAsset[]; bindAssets:(ids:string[])=>void; persist: () => Promise<void> }>();
const directorOpen = ref(false);
const directedCount = computed(() => props.shot.segments.filter(row => row.directing).length);
const draftCount = computed(() => props.shot.segments.filter(row => !row.directing && (row.directingDrafts?.locked || row.directingDrafts?.creative)).length);
function setShotPrompt(key: "prompt" | "imagePrompt", value: string) {
  if (value === (props.shot[key] ?? "")) return;
  props.shot[key] = value;
  props.shot.segments.forEach(suspendDirecting);
}
const motionPrompt = computed({ get: () => props.videoReferences.prompt, set: (text: string) => setShotPrompt("prompt", text) });
const framePrompt = computed({ get: () => props.videoReferences.imagePrompt ?? "", set: (text: string) => setShotPrompt("imagePrompt", text) });
const timelineRoot = ref<HTMLElement>();
function visibleTimeline() {
  return !!timelineRoot.value?.getClientRects().length && !document.body.classList.contains("el-popup-parent--hidden");
}
const strip = ref<HTMLElement>();
const promptView = ref<"read" | "edit">();
const promptEditor = ref<HTMLElement>();
const composingPrompt = ref(false);
const promptHighlightStyle = ref<CSSProperties>();
const promptHighlightOffset = ref("");
type PromptPart = { text: string; kind?: NonNullable<BoardAsset["kind"]> };

const promptAssetNames = computed(() => {
  const boundIds = new Set(props.videoReferences.refs);
  const names = new Map<string, BoardAsset[]>();
  for (const asset of props.assets) {
    if (!asset.name || asset.name.includes("@")) continue;
    const bound = names.get(asset.name) ?? [];
    if (boundIds.has(asset.id)) bound.push(asset);
    names.set(asset.name, bound);
  }
  return [...names].sort(([first], [second]) => second.length - first.length);
});
function markedPrompt(text: string): PromptPart[] {
  const parts: PromptPart[] = [];
  let start = 0;
  for (let at = text.indexOf("@"); at >= 0; at = text.indexOf("@", at + 1)) {
    const match = promptAssetNames.value.find(([name]) => text.startsWith(name, at + 1));
    if (!match || match[1].length !== 1) continue;
    const end = at + 1 + match[0].length;
    if (at > start) parts.push({ text: text.slice(start, at) });
    parts.push({ text: text.slice(at, end), kind: match[1][0]!.kind ?? "reference" });
    start = end;
  }
  if (start < text.length) parts.push({ text: text.slice(start) });
  return parts;
}
const promptParts = computed(() => markedPrompt(motionPrompt.value));
const hasPromptHighlights = computed(() => promptParts.value.some(part => part.kind !== undefined));
const promptSections = computed(() => readBoardPrompt(motionPrompt.value).map(section => ({
  ...section, lines: section.lines.map(line => ({ ...line, parts: markedPrompt(line.text) })),
})));
const showPromptReader = computed(() => {
  const text = motionPrompt.value.trim();
  return !!text && (promptView.value === "read" ||
    (promptView.value === undefined && (text.length >= 180 || promptSections.value.some(section => section.heading))));
});

function syncPromptScroll(event: Event) {
  const input = event.target;
  if (input instanceof HTMLTextAreaElement) {
    promptHighlightOffset.value = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
  }
}
watch(promptEditor, (editor, _, onCleanup) => {
  composingPrompt.value = false;
  const input = editor?.querySelector("textarea");
  if (!input) return;
  const measure = () => {
    const style = getComputedStyle(input);
    promptHighlightStyle.value = {
      insetInlineStart: `${input.clientLeft}px`, insetBlockStart: `${input.clientTop}px`,
      width: `${input.clientWidth}px`, height: `${input.clientHeight}px`, padding: style.padding,
      fontFamily: style.fontFamily, fontSize: style.fontSize, fontStyle: style.fontStyle, fontWeight: style.fontWeight,
      letterSpacing: style.letterSpacing, lineHeight: style.lineHeight, textAlign: style.textAlign as CSSProperties["textAlign"], textIndent: style.textIndent,
      direction: style.direction as CSSProperties["direction"], tabSize: style.tabSize,
    };
    promptHighlightOffset.value = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(input);
  onCleanup(() => observer.disconnect());
}, { flush: "post" });

async function editPrompt() {
  promptView.value = "edit";
  await nextTick();
  document.getElementById("boardShotPrompt")?.focus();
}
function togglePromptView() {
  if (showPromptReader.value) void editPrompt();
  else promptView.value = "read";
}
const frameOpen = ref(false), editingFrame = ref(false), assistantOpen = ref(false), clearPreviewOpen = ref(false);
const { promptDraft,assetDraft,candidates,proposal,rewriteInput } = useBoardTimelineDraft(props.shot);
const candidateOpen = ref(false);
const changesTimeline = computed(() => !!candidates.value && JSON.stringify(props.shot.segments) !== JSON.stringify(candidates.value.rows));
const replacesDirection = computed(() => props.shot.segments.some(frame => (hasFrameDirection(frame) || frame.imagePath || frame.imageResult || frame.imageHistory?.length) &&
  !candidates.value?.rows.some(row => row.from === frame.from && row.to === frame.to)));
const intervals = [1, 1.5, 2, 3] as const;
const pace = ref<BoardPace>(props.shot.pace ?? "ai");
const jobs = props.frameJobs;
const localBusy = ref("");
const batchRunning = computed(() => jobs.active.has("batch"));
const busy = computed(() => batchRunning.value ? "batch" : localBusy.value);
const { writing, textConfig, imageKey, imageSize, stopBatch, batchStatus } = jobs;
const writingLabel = { plan: "正在拆分时间段", prompt: "正在撰写视频提示词", assets: "正在提取资产", rewrite: "正在生成局部改稿" };
const textModel = useTextModel(textConfig, computed(() => !!writing.value || jobs.active.has("director")));
async function generateText(prompt: string, systemPrompt: string, signal: AbortSignal, memory = true) {
  const selected = textModel.selected.value;
  const config = { ...textConfig.value };
  const models = selected ? [selected] : await jobs.ai.getModels(signal);
  signal.throwIfAborted();
  jobs.verify();
  const model = selected ?? models.find(item => modelKey(item) === config.model)
    ?? (config.followDefaultModel === false ? undefined : defaultTextModel(models));
  if (!model) throw new Error("请在分镜工具中选择文本模型。");
  const result = await jobs.ai.generate({
    activityTitle: writing.value ? writingLabel[writing.value] : "故事板分镜",
    providerId: model.providerId, modelId: model.modelId, systemPrompt, signal,
    thinkingLevel: selected ? textModel.thinkingLevel.value || undefined : codexThinkingLevel(model, config.codexLevel),
    prompt: memory ? film.append(prompt, "script", undefined, undefined, "shot:" + props.shot.id) : prompt,
  });
  signal.throwIfAborted();
  jobs.verify();
  return result.text;
}
const { imageModels, defaultImageModel } = useMediaModels();
const previewImageStyles = {
  follow: {
    label: "跟随美术风格",
    instruction: "绘制一张与最终成片画风一致的镜头画面。按美术设定统一造型比例、线条、色板、光影与材质，保留分镜的剧情、机位、动作和空间关系。原稿或参考图的表现技法与美术设定冲突时，以美术设定为准。",
  },
  sketch: {
    label: "素描线稿",
    instruction: "绘制一张电影制作使用的黑白石墨铅笔分镜稿。使用细线排线与自然明暗、可信的人物比例和清楚的空间构图，保留纸面质感。画面只用黑白灰表现。",
  },
  realistic: {
    label: "彩色写实质感",
    instruction: "生成一张彩色写实的电影分镜预览，以真实摄影质感呈现。保持清楚的空间构图和可信的人物比例，表现真实光照、色彩、景深、皮肤纹理、服装与环境材质。使用剧本和作品风格提供的合理色调，避免黑白、素描、线稿和手绘效果。",
  },
} satisfies Record<BoardPreviewImageStyle, { label: string; instruction: string }>;
const previewImageStyle = computed<BoardPreviewImageStyle>({
  get: () => props.shot.previewImageStyle ?? (props.art.follow ? "follow" : "sketch"),
  set: style => {
    props.shot.previewImageStyle = style;
    void save();
  },
});
const imageModel = computed(() => imageModels.value.find(model => modelKey(model) === imageKey.value));
watch(imageModels, () => {
  if (imageModels.value.length && !batchRunning.value && !imageModel.value) imageKey.value = defaultImageModel.value ? modelKey(defaultImageModel.value) : "";
}, { immediate: true });
function availableSizes(model: NodeMediaModel | undefined) {
  return [...new Set(model?.imageSizes)].filter(size => size && size !== "默认" && fitsBoardImageRatio(size, props.ratio));
}
const styleSize = ref("");
const imageSizes = computed(() => availableSizes(imageModel.value));
watch(imageSizes, sizes => { if (imageModel.value && !batchRunning.value && !sizes.includes(imageSize.value)) imageSize.value = ""; }, { flush: "sync" });
const stylingFrame = ref(false), styleDirection = ref(""), styleModelKey = ref("");
const styleModels = computed(() => imageModels.value.filter(model => model.mode?.length && supportsImageInputs(model, 1) &&
  (!model.imageRatios?.length || model.imageRatios.includes(props.ratio))));
const styleModel = computed(() => styleModels.value.find(model => modelKey(model) === styleModelKey.value));
const styleSizes = computed(() => availableSizes(styleModel.value));
watch(styleSizes, sizes => { if (!sizes.includes(styleSize.value)) styleSize.value = ""; }, { flush: "sync" });
function selectStyleModel(preferred: string) {
  const models = styleModels.value;
  const selected = models.find(model => modelKey(model) === preferred) ??
    models.find(model => modelKey(model) === imageKey.value) ?? models[0];
  styleModelKey.value = selected ? modelKey(selected) : "";
}
watch(styleModels, () => selectStyleModel(styleModelKey.value));
const rewriteOpen = ref(false);
const videoPromptLabel = computed(() => props.shot.imagePrompt === undefined ? "分镜提示词" : "视频运动提示词");
const planningPrompt = computed(() => motionPrompt.value.trim() || framePrompt.value.trim());
const scriptForAssets = computed(() => [motionPrompt.value, framePrompt.value, ...props.shot.segments.flatMap(row => [row.scene, row.dialogue])].filter(Boolean).join("\n"));
const matchedAssets = computed(() => props.mentionAssets.filter(asset => assetDraft.value?.ids.includes(asset.id)));
const errorMessage = ref("");
const time = ref(0);
const playing = ref(false);
const endTime = computed(() => props.shot.segments.at(-1)?.to ?? 0);
const matchesDuration = computed(() => endTime.value === props.shot.duration);
const activeIndex = computed(() => {
  const index = props.shot.segments.findIndex(frame => frame.to > time.value);
  return index < 0 ? props.shot.segments.length - 1 : index;
});
const active = computed(() => props.shot.segments[activeIndex.value]);
const activeReferences = computed(() => active.value && imageModel.value
  ? prepareFrameReferences(props.shot, active.value, props.assets, props.assetCatalog ?? [], imageModel.value) : undefined);
const canAttach = computed(() => supportsCameraGuide(imageModel.value, activeReferences.value?.references.length ?? 0));
const interruptedImage = computed(() => {
  const frame = active.value;
  const record = frame?.imageResult;
  if (!isBoardAssetPath(frame?.imagePath) || !record || record.id !== frame?.imageTaskId) return;
  return visibleMediaState(record.state, jobs.tracking.has(record.id)) === "interrupted" ? record : undefined;
});
const styleTask = computed(() => active.value?.imageResult?.stylization ? active.value.imageResult : undefined);
const stylePreview = computed(() => {
  const record = styleTask.value;
  return record?.state === "ready" && record.path &&
    record.stylization?.source === active.value?.imagePath && record.path !== active.value?.imagePath ? record : undefined;
});
function frameThumbnail(path: string) {
  return { url: path, mimeType: getMediaMimeType({ name: path, type: "" }) || "image/png" };
}
function frameSources(assets: BoardAsset[]): ReferenceSource[] {
  return assets.map(({ id, name, path, mimeType }) => ({ id, label: name, image: { path, mimeType } }));
}
function directShot(image?: ReferenceSource["image"]) {
  const path = active.value?.imagePath;
  film.direct("shot:" + props.shot.id, "当前分镜", image ?? (path ? { path, mimeType: frameThumbnail(path).mimeType } : undefined));
}
function frameKey(frame: BoardFrame) {
  return `frame:${frame.id}` as const;
}
const frameRunning = computed(() => !!active.value && jobs.active.has(frameKey(active.value)));
const rewriteBusy = computed(() => !!writing.value || !!busy.value || frameRunning.value || jobs.active.has("director"));
const fieldLabels = { scene: "镜头描述", shotSize: "景别", camera: "运镜", dialogue: "台词", cut: "切换", note: "备注" };
const rewriteFields = computed(() => rewriteInput.value.field === "all" ? frameFields : [rewriteInput.value.field]);
const currentProposal = computed(() => {
  const draft = proposal.value, input = rewriteInput.value;
  if (draft && draft.id === active.value?.id && draft.id === input.id && draft.field === input.field &&
    draft.instruction === input.instruction.trim()) return draft;
});
const rewriteStale = computed(() => !active.value || currentProposal.value?.baseline !== rewriteBaseline(active.value));
const frameError = computed(() => active.value && jobs.errors.get(frameKey(active.value)));
const styleBlocked = computed(() => frameRunning.value || (!!busy.value && busy.value !== "batch"));
const savedStyle = computed(() => [props.art.prompt, film.visual?.("shot:" + props.shot.id)].filter(Boolean).join("\n"));
const redrawStyle = computed(() => styleDirection.value.trim() || (props.art.follow ? savedStyle.value : ""));
function loadStyleSettings() {
  const previous = styleTask.value?.stylization;
  selectStyleModel(previous?.modelKey ?? styleModelKey.value);
  if (previous) {
    styleDirection.value = previous.direction;
    styleSize.value = styleSizes.value.includes(previous.size ?? "") ? previous.size! : "";
  }
}
function toggleStylization() {
  stylingFrame.value = !stylingFrame.value;
  editingFrame.value = false;
  if (!stylingFrame.value) return;
  stop();
  loadStyleSettings();
}
watch(() => active.value?.id, id => {
  if (id !== rewriteInput.value.id) rewriteOpen.value = false;
  if (stylingFrame.value && active.value?.imagePath) loadStyleSettings();
  else stylingFrame.value = false;
});
watch(frameOpen, open => { if (!open) stylingFrame.value = false; });
const boardAgent = useBoardAgent();
function openScopedAgent() {
  boardAgent.open({kind:"shot",id:props.shot.id,label:"故事板 / "+props.shot.name,frameId:active.value?.id});
}
const imageRecordId=ref("");
const imageStatus={pending:"进行中",ready:"已完成",interrupted:"待复查",failed:"失败"};
const activeRecords=computed(()=>active.value ? boardImageRecords(active.value) : []);
const focusedRecord=computed(()=>activeRecords.value.find(record=>record.id===imageRecordId.value));
async function useCurrentFrameImage() {
  await run("useCurrentImage", async () => {
    const frame = active.value, record = interruptedImage.value;
    if (!frame || !record) return;
    const history = frame.imageHistory;
    // 主动保留原图时，历史任务仍可取回，不再阻塞本镜分段。
    frame.imageHistory = [{ ...record, state: "interrupted" }, ...(history ?? []).filter(item => item.id !== record.id)];
    delete frame.imageTaskId;
    delete frame.imageResult;
    try { await props.persist(); }
    catch (error) {
      if (!frame.imageTaskId && !frame.imageResult) {
        frame.imageHistory = history;
        frame.imageTaskId = record.id;
        frame.imageResult = record;
      }
      throw error;
    }
  });
}
async function recoverHistoryImage(frame: BoardFrame, id: string) {
  if (busy.value) return;
  await jobs.run(frameKey(frame), async signal => {
    const { shot, directory, persist } = props;
    const findRecord = () => shot.segments.find(row => row.id === frame.id)?.imageHistory?.find(item => item.id === id && item.state === "interrupted");
    if (frame.imageTaskId === id || !findRecord()) return;
    const result = await jobs.trackMedia(id, () => jobs.ai.resumeMedia(directory, id, signal));
    jobs.verify();
    signal.throwIfAborted();
    const image = result.find(file => file.mediaType === "image" && isBoardAssetPath(file.path));
    if (!image) throw new Error("模型没有返回工作区图片");
    const record = findRecord();
    if (!record) return;
    const previous = { ...record };
    record.state = "ready";
    record.path = image.path;
    delete record.message;
    try { await persist(); }
    catch (error) { delete record.path; Object.assign(record, previous); throw error; }
  });
}
async function restoreImage() {
  const frame=active.value, path=focusedRecord.value?.path;
  if (!frame || !isBoardAssetPath(path) || frame.imageTaskId || busy.value) return;
  setFrameImage(frame, path, focusedRecord.value?.referenceIds);
  jobs.errors.delete(frameKey(frame));
  jobs.errors.delete("batch");
  await save();
}
const runningFrames = computed(() => props.shot.segments.filter(row => jobs.active.has(frameKey(row))));
const hasTasks = computed(() => writing.value === "plan" || batchRunning.value || jobs.active.has("director") || runningFrames.value.length > 0 || props.shot.segments.some(hasFrameTask));
function editField(field: typeof frameFields[number], value: string) {
  if (active.value) updateFrameScript(active.value, { [field]: value });
}
const projectImages = computed(() => props.assets.filter(asset => asset.mimeType.startsWith("image/") && isBoardAssetPath(asset.path)));
const missingImages = computed(() => props.shot.segments.filter(frame => !frame.imagePath));
const newImageCount = computed(() => missingImages.value.filter(frame => !frame.imageTaskId).length);
const batchConfirm = ref(false);
const mentions = computed(() => props.mentionAssets.map(asset => ({
  id: asset.id, value: asset.name,
})));
function selectMention(option: MentionOption) {
  const id = option.id;
  if (id !== props.shot.frames.first && id !== props.shot.frames.last && props.assets.some(asset => asset.id === id) && !props.shot.refs.includes(id)) {
    try {props.bindAssets([id]);}catch(cause){errorMessage.value=String(cause);return;}
    void save();
  }
}
async function saveMentions(text: string) {
  const shot = props.shot;
  const choices = new Map(props.mentionAssets.map(asset => [asset.id, asset]));
  for (const asset of props.assets) if (shot.refs.includes(asset.id)) choices.set(asset.id, asset);
  const mentioned = mentionedBoardAssetIds(text, [...choices.values()]).filter(id => id !== shot.frames.first && id !== shot.frames.last);
  // 保持既有版本绑定，用户明确选取新版时才替换同一视角的旧版。
  const additions=mentioned.filter(id=>{
    const asset=props.mentionAssets.find(a=>a.id===id);
    return asset && !props.assets.some(a=>shot.refs.includes(a.id) && a.name===asset.name);
  });
  try{if(additions.length)props.bindAssets(additions);}catch(cause){errorMessage.value=String(cause);}
  await save();
}

let lifetime = new AbortController();
let animation = 0;
function stop() {
  cancelAnimationFrame(animation);
  playing.value = false;
}
function seek(value: number) {
  stop();
  time.value = value;
}
function selectFrame(id:string) {
  const frame=props.shot.segments.find(row=>row.id===id);
  if (frame) seek(frame.from);
}
function openFrame(id:string, edit=false, recordId="") {
  selectFrame(id);
  imageRecordId.value=recordId;
  editingFrame.value=edit;
  frameOpen.value=true;
}
function stepFrame(delta:number) {
  const next=props.shot.segments[activeIndex.value+delta];
  if(next) seek(next.from);
}
function previewSequence() {
  if (!active.value || !matchesDuration.value) {
    if (hasTasks.value) { errorMessage.value="请先取回进行中的分镜图任务，再调整时间轴。";return; }
    void plan(false,true);
  }
  else if (missingImages.value.length) {
    if (newImageCount.value && !imageModel.value) errorMessage.value="请先选择分镜图片模型，或在「编辑本格」里选用已有图片。";
    else batchConfirm.value=true;
  } else openFrame(active.value.id);
}
async function clearPreview() {
  if (busy.value || hasTasks.value) return;
  stop();
  for (const row of props.shot.segments) setFrameImage(row);
  if (props.shot.video?.cardRefs) props.shot.video.cardRefs = [];
  clearPreviewOpen.value=false;
  batchStatus.value="";
  await save();
}
const referenceLimit = computed(() => frameImageReferenceLimit(imageModel.value));
defineExpose({openFrame, referenceLimit});
watch(activeIndex,async()=>{
  await nextTick();
  const track=strip.value, element=track?.children[activeIndex.value];
  if (!track || !element) return;
  const item=element.getBoundingClientRect(), rail=track.getBoundingClientRect();
  if (item.left<rail.left || item.right>rail.right) track.scrollLeft+=item.left-rail.left;
});
function togglePlayback() {
  if (playing.value) return stop();
  const start = performance.now() - (time.value >= endTime.value ? 0 : time.value * 1000);
  playing.value = true;
  function advance(now: number) {
    time.value = Math.min((now - start) / 1000, endTime.value);
    if (time.value >= endTime.value) stop();
    else animation = requestAnimationFrame(advance);
  }
  animation = requestAnimationFrame(advance);
}
function reset() {
  lifetime.abort();
  directorOpen.value = false;
  lifetime = new AbortController();
  seek(0);
  proposal.value = undefined;
  candidates.value = undefined;
  rewriteInput.value = { id: "", field: "all", instruction: "" };
  rewriteOpen.value = false;
  assetDraft.value = undefined;
  batchConfirm.value = false;
  localBusy.value = "";
  errorMessage.value = "";
  pace.value = props.shot.pace ?? "ai";
  promptView.value = undefined;
}
watch([() => props.directory, () => props.shot], reset, { flush: "sync" });
watch(() => props.shot.duration, () => seek(0));
onScopeDispose(() => { lifetime.abort(); stop(); });
function stopWriting() {
  jobs.active.get("writing")?.abort();
}
function openRewrite(draft?: RewriteInput) {
  if (writing.value) return;
  const id = draft?.id ?? active.value?.id;
  if (!id || !props.shot.segments.some(frame => frame.id === id)) {
    errorMessage.value = "原时间段已移除，请重新选择时间段。";
    proposal.value = undefined;
    return;
  }
  stop();
  if (draft) {
    selectFrame(id);
    rewriteInput.value = { id, field: draft.field, instruction: draft.instruction };
  } else if (rewriteInput.value.id !== id) {
    rewriteInput.value = { id, field: "all", instruction: "" };
  }
  errorMessage.value = "";
  rewriteOpen.value = true;
}
async function runWriting(action: WritingAction, work: (signal: AbortSignal) => Promise<void>) {
  if (writing.value) return;
  stop();
  errorMessage.value = "";
  await jobs.run("writing", async signal => {
    writing.value = action;
    try { await work(signal); }
    finally { writing.value = undefined; }
  });
}
async function run(action: string, work: (signal: AbortSignal) => Promise<void>) {
  if (busy.value) return;
  const signal = lifetime.signal;
  stop();
  localBusy.value = action;
  errorMessage.value = "";
  try { await work(signal); }
  catch (error) { if (!signal.aborted) errorMessage.value = error instanceof Error ? error.message : String(error); }
  finally { if (!signal.aborted) localBusy.value = ""; }
}
async function save() {
  const signal = lifetime.signal;
  try { await props.persist(); }
  catch (error) { if (!signal.aborted) errorMessage.value = error instanceof Error ? error.message : String(error); }
}
function planBaseline() {
  return JSON.stringify([props.shot.duration, props.shot.prompt, props.shot.imagePrompt, props.shot.segments]);
}
const fieldsInstruction = "每段写 scene（镜头描述，包含人物站位、动作和关键物件）、shotSize（景别）、camera（运镜）、dialogue（按人物逐行写台词）、cut（起始、延续或切换方式）、note（声音、光线或连续性备注）。无台词时留空，保留原有 @素材名。";
async function plan(fillFixed: boolean, fromPreview = false) {
  if (hasTasks.value) return;
  await runWriting("plan", async signal => {
    const shot = props.shot;
    const duration = shot.duration;
    const selectedPace = pace.value;
    const baseline = planBaseline();
    let rows: BoardFrame[];
    if (selectedPace === "ai" || fillFixed) {
      if (!planningPrompt.value) throw new Error("请先填写镜头脚本，再按 AI 节奏拆分");
      const fixed = selectedPace === "ai" ? undefined : fixedBoardSegments(duration, selectedPace, shot.segments);
      const timing = fixed ? "严格使用给定 boundaries 逐格填写，每格保留原始起止秒数。"
        : "先沿用剧本中明确的起止秒数，再按动作转折、运镜和对白安排其余时间段，可以非等长。";
      const reply = await generateText(JSON.stringify({ script: planningPrompt.value, duration, style: props.art.prompt,
        boundaries: fixed?.map(({ from, to }) => ({ from, to })) }),
        timing + '每段的 from、to 为镜内秒数，覆盖从 0 到 duration 的连续时间，不重叠。' + fieldsInstruction + '只返回 {"segments":[...]} 的 JSON。', signal);
      signal.throwIfAborted();
      rows = readBoardSegments(reply, duration);
      if (fixed && (rows.length !== fixed.length || rows.some((row, index) => row.from !== fixed[index]?.from || row.to !== fixed[index]?.to))) {
        throw new Error("模型修改了固定时间边界，请重试");
      }
      rows = rows.map(row => {
        const prior = shot.segments.find(frame => frame.from === row.from && frame.to === row.to);
        return prior ? refillFrame(prior, row) : row;
      });
    } else {
      rows = fixedBoardSegments(duration, selectedPace, shot.segments);
    }
    if (baseline !== planBaseline()) throw new Error("镜头已变化，请重新拆分");
    candidates.value = { rows, pace: selectedPace, baseline, duration, fromPreview };
    if (visibleTimeline()) candidateOpen.value = true;
  });
}
async function restoreTimeline() {
  const shot = props.shot, prior = shot.previousTimeline;
  const duration = prior?.segments.at(-1)?.to;
  if (!prior || !duration || busy.value || hasTasks.value) return;
  const needsReview = prior.prompt !== shot.prompt || (prior.imagePrompt ?? "") !== (shot.imagePrompt ?? "");
  const baseline = planBaseline();
  try {
    await ElMessageBox.confirm(
      "将恢复 " + prior.segments.length + " 格（" + duration + " 秒）的脚本、导演稿、图片记录和分镜卡引用。保留当前整镜提示词，当前分段可切回。" +
        (needsReview ? "整镜提示词与备份不一致或无法核对，恢复的导演设计将转为草稿，请核对后重新采用。" : ""),
      "恢复上次分段", { confirmButtonText: "恢复分段", cancelButtonText: "取消" });
  } catch { return; }
  if (lifetime.signal.aborted || shot !== props.shot || prior !== shot.previousTimeline || hasTasks.value || busy.value || planBaseline() !== baseline) {
    errorMessage.value = "分镜已变化，请重新核对后恢复。";
    return;
  }
  shot.previousTimeline = snapshotTimeline(shot);
  shot.segments = prior.segments;
  if (needsReview) shot.segments.forEach(suspendDirecting);
  shot.duration = duration;
  shot.pace = prior.pace;
  pace.value = prior.pace ?? "ai";
  if (shot.video) shot.video.cardRefs = prior.cardRefs;
  candidates.value = undefined;
  proposal.value = undefined;
  errorMessage.value = "";
  seek(0);
  await save();
}
async function adoptPlan() {
  const draft = candidates.value;
  if (!draft || writing.value) return;
  if (hasTasks.value || planBaseline() !== draft.baseline) {
    errorMessage.value = "镜头已变化，请重新拆分";
    return;
  }
  if (changesTimeline.value && props.shot.segments.length) props.shot.previousTimeline = snapshotTimeline(props.shot);
  const video = props.shot.video;
  if (video?.cardRefs) {
    const retained = new Set(draft.rows.filter(row => isBoardAssetPath(row.imagePath)).map(row => row.id));
    video.cardRefs = video.cardRefs.filter(id => retained.has(id));
  }
  props.shot.segments = draft.rows;
  props.shot.pace = draft.pace;
  pace.value = draft.pace;
  candidateOpen.value = false;
  candidates.value = undefined;
  proposal.value = undefined;
  seek(0);
  await save();
  if (draft.fromPreview && timelineRoot.value?.getClientRects().length) previewSequence();
}
function writingBaseline() {
  return JSON.stringify([planBaseline(),props.ratio,savedStyle.value,props.shot.refs,matchedNames()]);
}
function matchedNames() {
  return props.assets.filter(item=>props.videoReferences.refs.includes(item.id)).map(item=>item.name);
}
async function writePrompt() {
  await runWriting("prompt",async signal=>{
    const baseline=writingBaseline();
    const text=await generateText(JSON.stringify({
      script:planningPrompt.value, duration:props.shot.duration,ratio:props.ratio,style:props.art.prompt,
      segments:props.shot.segments.map(({from,to,scene,shotSize,camera,dialogue,cut,note})=>({from,to,scene,shotSize,camera,dialogue,cut,note})),
      references:matchedNames(),
    }),"将剧本整理为可直接使用的中文视频运动提示词。按时间顺序写起止秒数、景别、人物动作、运镜与切换，保留原有时间边界、台词和 @素材名。连续覆盖总时长，仅输出提示词。",signal);
    signal.throwIfAborted();
    if (baseline!==writingBaseline()) throw new Error("分镜已修改，请重新生成提示词。");
    if (!text.trim()) throw new Error("文本模型没有返回提示词。");
    promptDraft.value={baseline,text:text.trim()};
  });
}
async function applyPrompt() {
  const draft=promptDraft.value;
  if (!draft) return;
  if (draft.baseline!==writingBaseline()) { errorMessage.value="分镜已修改，请重新生成提示词。";return; }
  setShotPrompt("prompt", draft.text.trim());
  promptDraft.value=undefined;
  await saveMentions(props.shot.prompt);
  assistantOpen.value=false;
}
function rewriteBaseline(frame: BoardFrame) {
  return JSON.stringify([frame, props.shot.duration, planningPrompt.value, props.art.prompt]);
}
function readRewriteFields(reply: string, field: RewriteInput["field"]) {
  const raw = parseBoardReply(reply);
  if (field === "all") return readFrameFields(raw);
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[field] : undefined;
  if (typeof value !== "string" || (field === "scene" && !value.trim())) {
    throw new Error("模型没有返回有效的" + fieldLabels[field] + "，请重新生成建议。");
  }
  // 单项改稿只保留指定字段，即使模型还返回了本格其他内容。
  return { [field]: value.trim() };
}
async function rewrite() {
  const frame = active.value;
  const { id, field } = rewriteInput.value;
  const instruction = rewriteInput.value.instruction.trim();
  if (rewriteBusy.value || !instruction || !frame || frame.id !== id) return;
  await runWriting("rewrite", async signal => {
    const baseline = rewriteBaseline(frame);
    const { from, to, scene, shotSize, camera, dialogue, cut, note } = frame;
    const format = field === "all"
      ? fieldsInstruction + "只返回包含上述字段的单个 JSON 对象。"
      : "只修改 frame 的" + fieldLabels[field] + "，其他内容仅供参考。保留原有 @素材名。只返回一个 JSON 对象 " +
        JSON.stringify({ [field]: "修改后的" + fieldLabels[field] }) + "，不要返回其他字段。";
    const reply = await generateText(JSON.stringify({
      script: planningPrompt.value, style: props.art.prompt, frame: { from, to, scene, shotSize, camera, dialogue, cut, note }, instruction,
    }), "仅修改输入 frame 的内容，保持该段时间和其他分镜不变。" + format, signal);
    signal.throwIfAborted();
    if (!props.shot.segments.includes(frame) || rewriteBaseline(frame) !== baseline) throw new Error("原稿已变化，请重新生成建议。");
    proposal.value = { id, field, instruction, fields: readRewriteFields(reply, field), baseline };
  });
}
async function adoptRewrite() {
  const frame = active.value;
  const draft = currentProposal.value;
  if (!frame || !draft || rewriteBusy.value || rewriteStale.value) return;
  updateFrameScript(frame, draft.fields);
  proposal.value = undefined;
  rewriteOpen.value = false;
  rewriteInput.value.instruction = "";
  await save();
}
function assetsBaseline() {
  return JSON.stringify([scriptForAssets.value, shotAssetOptions(jobs.work).map(asset => [asset.id, asset.name, asset.kind])]);
}
async function extractAssets() {
  await runWriting("assets", async signal => {
    const baseline = assetsBaseline();
    const catalog = props.mentionAssets.map(({ id, name, kind }) => ({ id, name, kind }));
    const reply = await generateText(JSON.stringify({ script: scriptForAssets.value, catalog }),
      '从脚本中找出实际出场的角色、场景、道具。匹配已有资产时只返回 catalog 中的 id，未匹配的只列待创建名称，不扩写剧情。只输出 {"matched":["资产id"],"missing":["资产名称"]}，没有时返回空数组。', signal, false);
    signal.throwIfAborted();
    const raw = parseBoardReply(reply);
    if (!raw || typeof raw !== "object" || !("matched" in raw) || !Array.isArray(raw.matched)
      || !raw.matched.every(id => catalog.some(asset => asset.id === id))
      || !("missing" in raw) || !Array.isArray(raw.missing)
      || !raw.missing.every(name => typeof name === "string" && name.trim().length > 0)) {
      throw new Error("模型返回了无效的资产名称或 ID，请重新提取");
    }
    if (baseline !== assetsBaseline()) throw new Error("脚本或项目资产已变化，请重新提取");
    const ids = [...new Set<string>(raw.matched)];
    assetDraft.value = { ids, selected: [...ids], missing: [...new Set<string>(raw.missing.map(name => name.trim()))], baseline };
  });
}
async function adoptAssets() {
  const draft = assetDraft.value;
  if (!draft) return;
  if (draft.baseline !== assetsBaseline()) {
    errorMessage.value = "脚本或项目资产已变化，请重新提取";
    return;
  }
  const ids=draft.selected.filter(id=>id!==props.shot.frames.first && id!==props.shot.frames.last);
  try{props.bindAssets(ids);}catch(cause){errorMessage.value=String(cause);return;}
  await save();
}
async function downloadCard(frame: BoardFrame, index: number) {
  await run("export", async signal => {
    const directory = props.directory;
    const snapshot = { ...frame };
    await saveFile(() => createBoardCardPng(directory, snapshot, index, signal), boardCardNumber(index) + "-分镜卡.png");
  });
}
async function makeImage(frame: BoardFrame) {
  if (busy.value || playing.value) return;
  stop();
  await jobs.run(frameKey(frame), signal => generateFrameImage(frame, previewImageStyle.value, signal));
}
async function stylize(frame: BoardFrame) {
  if (styleBlocked.value) return;
  stop();
  await jobs.run(frameKey(frame), async signal => {
    if (frame.imageTaskId) return;
    const source = frame.imagePath, model = styleModel.value, direction = redrawStyle.value;
    if (!isBoardAssetPath(source) || !model || !direction) throw new Error("请选择参考原图、图片模型并填写目标风格");
    const mimeType = frameThumbnail(source).mimeType;
    if (!mimeType.startsWith("image/")) throw new Error("当前分镜文件无法作为参考图");
    const request: NodeImageRequest = {
      directory: props.directory, outputDirectory: "assets/storyboard", providerId: model.providerId, modelId: model.modelId,
      images: [{ path: source, mimeType }], ratio: props.ratio, ...(styleSize.value && { size: styleSize.value }),
      prompt: ["将参考图中的同一镜头按以下风格重绘。保留主体身份、人物站位、机位、构图与画幅，仅改变视觉风格。输出单幅画面，勿添加分镜卡标题、字幕或边框。",
        "目标风格：" + direction].join("\n"),
    };
    await generateFrameImage(frame, previewImageStyle.value, signal, { request, info: { source, direction, modelKey: modelKey(model), size: request.size } });
  });
}
async function adoptStylization() {
  await run("adoptStyle", async () => {
    const frame = active.value, candidate = stylePreview.value;
    if (!frame || !candidate?.path || !candidate.stylization || frame.imageTaskId || frame.imagePath !== candidate.stylization.source) return;
    const original = frame.imagePath, ids = frame.imageReferenceIds;
    setFrameImage(frame, candidate.path, candidate.referenceIds);
    try { await props.persist(); }
    catch (error) { if (frame.imagePath === candidate.path) setFrameImage(frame, original, ids); throw error; }
    jobs.errors.delete(frameKey(frame));
    if (active.value?.id === frame.id) stylingFrame.value = false;
  });
}
async function useProjectImage(frame: BoardFrame, path: string) {
  if (busy.value || jobs.active.has(frameKey(frame)) || frame.imageTaskId || !projectImages.value.some(asset => asset.path === path)) return;
  jobs.errors.delete(frameKey(frame));
  setFrameImage(frame, path, boardImageRecords(frame).find(record => record.path === path)?.referenceIds);
  batchStatus.value = "";
  await save();
}
async function makeBatch() {
  batchConfirm.value = false;
  if (busy.value || runningFrames.value.length || !matchesDuration.value) return;
  stop();
  batchStatus.value = "";
  await jobs.run("batch", async signal => {
    const rows = [...missingImages.value];
    const model = imageKey.value, size = imageSize.value, duration = props.shot.duration, style = previewImageStyle.value;
    const visual = savedStyle.value;
    const source = (frame: BoardFrame) => frame.imageTaskId ?? JSON.stringify(prepareFrameImage(frame, style));
    const snapshots = new Map(rows.map(frame => [frame, source(frame)]));
    stopBatch.value = false;
    let completed = 0;
    for (const frame of rows) {
      signal.throwIfAborted();
      jobs.verify();
      if (stopBatch.value) break;
      if (props.shot.duration !== duration || imageKey.value !== model || imageSize.value !== size || previewImageStyle.value !== style || savedStyle.value !== visual || !props.shot.segments.includes(frame)) {
        batchStatus.value = "镜头、模型、分辨率或出图风格已变化，已停止后续出图";
        return;
      }
      if (frame.imagePath) continue;
      if (snapshots.get(frame) !== source(frame)) {
        batchStatus.value = "分格或参考素材已变化，已停止后续出图";
        return;
      }
      const index = props.shot.segments.indexOf(frame) + 1;
      batchStatus.value = `正在${frame.imageTaskId ? '取回' : '生成'}第 ${index} 格 · 本次完成 ${completed}/${rows.length}`;
      try { await generateFrameImage(frame, style, signal); }
      catch (cause) {
        signal.throwIfAborted();
        batchStatus.value = `第 ${index} 格未完成，已停止后续出图。本次完成 ${completed}/${rows.length} 格。`;
        throw cause;
      }
      completed++;
    }
    signal.throwIfAborted();
    if (missingImages.value.length) {
      batchStatus.value = `已停止后续出图 · 本次完成 ${completed} 格，剩余 ${missingImages.value.length} 格待配图`;
    } else {
      batchStatus.value = `整条预览已就绪 · 共 ${props.shot.segments.length} 格`;
      if (!lifetime.signal.aborted && strip.value?.getClientRects().length && matchesDuration.value) { seek(0); togglePlayback(); }
    }
  });
}
function prepareFrameImage(frame: BoardFrame, style: BoardPreviewImageStyle) {
  const { directory, shot } = props;
  const assets = availableAssets(jobs.work, shot);
  const art = boardArt(jobs.work, film.art("shot:" + shot.id));
  const model = imageModel.value;
  if (!model) throw new Error("请先选择图片模型");
  const { references, context, directingOverflow } = prepareFrameReferences(shot, frame, assets, jobs.work.assetCatalog ?? [], model);
  if (directingOverflow) throw new Error("场景调度所需的原图和角色图超过模型上限，请切换模型或在素材引用栏关闭本镜调度。");
  if (!frame.directing && !frame.scene.trim() && !context) throw new Error("请填写本格镜头描述，或先使用 AI 按间隔填格");
  if (!supportsImageInputs(model, references.length) && !(frame.direction?.guide && supportsCameraGuide(model, references.length))) {
    throw new Error("当前模型需要参考图，请在本格镜头描述中用 @ 选择图片，或更换图片模型");
  }
  const ratio = jobs.work.ratio;
  if (model.imageRatios?.length && !model.imageRatios.includes(ratio)) throw new Error("图片模型不支持当前画幅，请调整画幅或模型");
  const prompt = [
    previewImageStyles[style].instruction,
    "本次选定的分镜图风格决定成图的表现形式。剧本、全片风格和参考素材用于确定情节、站位、镜头、场景和造型，采用与所选风格兼容的细节。",
    "仅生成一张占满画幅的镜头画面，卡片标题、说明、台词和边框由 Lum 排版。画面内不要加字幕、说明文字、构图辅助线或水印。",
    style === "follow" && art.prompt && `作品美术设定：${art.prompt}`,
    style !== "follow" && !art.follow && art.prompt && `全片的场景与造型参考：${art.prompt}`,
    ...(frame.directing ? [directedFrameText(frame, frame.directing, "image")] : [
      context && `本格创作要求：${context}`,
      frame.scene && `只表现本格 ${frame.from}–${frame.to} 秒的画面：${frame.scene}`,
      !frame.direction && frame.shotSize,
      !frame.direction?.path.length && !frame.direction?.motion.trim() && frame.camera, frame.note,
      cameraDirectionText(frame.direction),
    ]),
    ...references.map((asset, index) => `参考图 ${index + 1}：${asset.name}`),
    referenceUsePrompt(frameSources(references), frame.referenceUses),
  ].filter(Boolean).join("\n");
  const request: NodeImageRequest = {
    directory, providerId: model.providerId, modelId: model.modelId,
    prompt: formatFrameImagePrompt(prompt, assets, references), ratio, ...(imageSize.value && { size: imageSize.value }),
    outputDirectory: "assets/storyboard", images: references.map(({ path, mimeType }) => ({ path, mimeType })),
  };
  const match = [frame.directing?.image, frame.scene, frame.camera, frame.note, ...references.map(item => item.name)].join("\n");
  return { ...prepareDirectedImage(request, model, frame.direction, film.append, match, "shot:" + shot.id, style !== "follow"),
    referenceIds: references.map(asset => asset.id) };
}
async function generateFrameImage(frame: BoardFrame, style: BoardPreviewImageStyle, signal: AbortSignal,
  restyle?: { request: NodeImageRequest; info: FrameStylization }) {
  signal.throwIfAborted();
  jobs.verify();
  const { directory, persist, shot } = props;
  const resumeId = frame.imageTaskId;
  const taskId = resumeId ?? crypto.randomUUID();
  const prior = resumeId && frame.imageResult?.id === resumeId ? frame.imageResult : undefined;
  const info = restyle?.info ?? prior?.stylization;
  const metadata = { stylization: info, referenceIds: prior?.referenceIds };
  function material(row: BoardFrame) {
    const assets = availableAssets(jobs.work, shot).filter(asset => metadata.referenceIds?.includes(asset.id));
    return JSON.stringify([shot.prompt, shot.imagePrompt, shot.refs, jobs.work.ratio, row.from, row.to, row.scene,
      row.shotSize, row.camera, row.note, row.direction, row.referenceUses, row.directing, row.imagePath,
      assets.map(asset => [asset.id, asset.name, asset.path]),
      shot.directedAsset && directedScenes(shot, jobs.work.assetCatalog ?? []).find(item => item.id === shot.directedAsset)]);
  }
  let baseline = resumeId ? material(frame) : "";
  // Agent 编辑分镜时会保留任务 ID，但可能替换时间段对象。
  const pendingFrame = () => shot.segments.find(row => row.id === frame.id && row.imageTaskId === taskId);
  let terminal = false;
  const frameIndex = shot.segments.findIndex(item => item.id === frame.id);
  const activityTitle = (info ? "分镜风格化" : "分镜生图") + (frameIndex < 0 ? "" : " · " + boardCardNumber(frameIndex));
  const options = { taskId, activityTitle, onStatus: (status: { state?: string; resumable?: boolean; result?: {code: number} }) => {
    terminal = !!status.result && !(status.state === "interrupted" && status.resumable);
  } };
  try {
    const result = await jobs.trackMedia(taskId, () => resumeId
      ? jobs.ai.resumeMedia(directory, resumeId, signal, options)
      : submit());
    jobs.verify();
    signal.throwIfAborted();
    const image = result.find(file => file.mediaType === "image" && isBoardAssetPath(file.path));
    if (!image) throw new Error("模型没有返回工作区图片");
    const live = pendingFrame();
    if (!live) return;
    live.imageResult={id:taskId,at:new Date().toISOString(),state:"ready",path:image.path,...metadata};
    const changed = !info && baseline !== material(live);
    const changedMessage = "生成时本格内容或素材已变化，结果已保留在出图记录，可手动采用。";
    if (changed) live.imageResult.message = changedMessage;
    else if (!info) setFrameImage(live, image.path, metadata.referenceIds);
    delete live.imageTaskId;
    await persist();
    if (changed) throw new Error(changedMessage);
  } catch (error) {
    const live = pendingFrame();
    if (!signal.aborted && live) {
      jobs.verify();
      const failed=terminal || !!(error as {mediaTaskRejected?: boolean})?.mediaTaskRejected;
      live.imageResult={id:taskId,at:new Date().toISOString(),state:failed ? "failed" : "interrupted",...metadata,message:error instanceof Error ? error.message : String(error)};
      if (failed) delete live.imageTaskId;
      await persist();
    }
    throw error;
  }
  async function submit() {
    const { request, guide, referenceIds } = restyle
      ? { request: restyle.request, guide: undefined, referenceIds: frame.imageReferenceIds }
      : prepareFrameImage(frame, style);
    metadata.referenceIds = referenceIds?.slice();
    baseline = material(frame);
    if (guide) {
      await attachCameraGuide(request, guide);
      signal.throwIfAborted();
      if (shot !== props.shot || !shot.segments.includes(frame) || frame.direction !== guide) throw new Error("分镜已变化，请重新确认画面");
    }
    jobs.verify();
    if (!shot.segments.includes(frame) || frame.imageTaskId) throw new Error("本格已变化，请重新确认");
    const previousResult=frame.imageResult;
    const previousHistory=frame.imageHistory;
    const history = boardImageRecords(frame);
    if (frame.imagePath && (info || frame.imageReferenceIds) && !history.some(record => record.path === frame.imagePath)) {
      history.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), state: "ready", path: frame.imagePath,
        referenceIds: frame.imageReferenceIds?.slice(), message: info ? "风格化参考原图" : "原分镜图" });
    }
    frame.imageHistory = history;
    frame.imageTaskId = taskId;
    frame.imageResult={id:taskId,at:new Date().toISOString(),state:"pending",...metadata};
    try {
      await persist();
      signal.throwIfAborted();
      jobs.verify();
      const live = pendingFrame();
      if (!live || material(live) !== baseline) throw new Error("本格已变化，未提交出图");
    } catch (error) {
      const live = pendingFrame();
      if (live) {
        delete live.imageTaskId;
        live.imageResult=previousResult;
        live.imageHistory=previousHistory;
        // 此时还未发出生图请求，撤回已经保存的待恢复记录。
        if (signal.aborted || material(live) !== baseline) await persist();
      }
      throw error;
    }
    return jobs.ai.generateImage(request, signal, options);
  }
}
</script>

<style scoped lang="scss">
.boardTimeline {
  display:grid;grid-template-columns:minmax(0,1fr);min-width:0;color:var(--studio-ink);font-size:13px;
  h3,p { margin:0; } h3 {font-size:14px;font-weight:650;}
  button,select {color:inherit;background:var(--studio-soft);font:inherit;font-size:12px;border:1px solid var(--studio-line);border-radius:8px;padding:6px 9px;cursor:pointer;}
  button:disabled {cursor:default;opacity:.5;} :is(button,select,input,summary):focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
  button:hover:enabled {border-color:var(--studio-accent);background:var(--studio-hover);}
  select {background:var(--studio-paper);}
  option {color:var(--studio-ink);background:var(--studio-solid);}
  .directorHeading {
    display:flex; align-items:center; gap:10px; flex-wrap:wrap;
    .designButton { display:inline-flex; align-items:center; gap:5px; color:var(--studio-accent); background:var(--studio-tint); font-weight:600; }
  }
  .previewZone {position:relative;padding:14px 16px 12px;min-width:0;}
  .frameReferences {margin-top:6px;color:var(--studio-muted);font-size:12px;overflow-wrap:anywhere;}
  .frameReferences summary {cursor:pointer;width:fit-content;}
  .frameReferences div {margin-top:4px;color:var(--studio-ink);}
  .batchProgress {display:grid;gap:5px;padding:7px 10px;background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:6px;}
  .batchProgress progress {width:100%;height:5px;accent-color:var(--board-mark);}
  .previewHeading,.promptHeading,.transport,.timelineTools,.previewActions,.referenceActions {display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
  .previewHeading,.promptHeading {justify-content:space-between;margin-bottom:12px;} .previewHeading span,.transport output,.batchStatus {color:var(--studio-muted);font-size:12px;font-variant-numeric:tabular-nums;}
  .filmstrip {display:flex;gap:12px;align-items:stretch;min-width:0;overflow-x:auto;padding:2px 2px 8px;scrollbar-width:thin;scrollbar-color:var(--studio-line) transparent;overscroll-behavior-inline:contain;}
  .filmstrip button {display:flex;flex:0 0 min(100%,clamp(265px,46%,460px));min-width:0;padding:0;background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:11px;text-align:left;overflow:hidden;}
  .filmstrip button[aria-pressed=true] {border-color:var(--studio-accent);box-shadow:0 0 0 1px var(--studio-accent);}
  .filmstrip button:focus-visible {outline-offset:-3px;}
  .emptyStrip strong {font-size:15px;font-weight:600;color:var(--studio-ink);}
  .emptyStrip {
    box-sizing:border-box;display:grid;align-content:center;justify-items:center;gap:8px;
    min-height:clamp(156px,21vh,240px);padding:16px;text-align:center;line-height:1.6;color:var(--studio-muted);
    background:var(--studio-soft);border:1px dashed color-mix(in srgb,var(--studio-muted) 42%,transparent);border-radius:12px;
    svg {color:var(--studio-accent);}
  }
  .transport {padding-top:6px;} .transport input {flex:1;min-width:45px;accent-color:var(--studio-accent);} .batchStatus {margin:6px 0 0;}
  .editGrid {display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);border-top:1px solid var(--studio-line);align-items:start;}
  .promptBox,.settingsBox {display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:12px;padding:16px;}
  select {min-width:0;max-width:100%;text-overflow:ellipsis;}
  .settingsBox {border-left:1px solid var(--studio-line);align-self:stretch;align-content:start;background:var(--studio-soft);}
  .promptHeading {margin:0;} .promptHeading button,.previewAction {display:inline-flex;align-items:center;gap:3px;}
  .promptActions {display:flex;gap:6px;flex-wrap:wrap;min-width:0;}
  .promptActions button,.scriptAssets,.referenceActions {max-width:100%;overflow-wrap:anywhere;}
  .imagePromptDetails {
    min-width:0;padding:10px 12px;background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:9px;
    summary {cursor:pointer;font-size:13px;font-weight:650;}
    &[open] summary {margin-bottom:8px;}
    :deep(.el-mention) {width:100%;}
  }
  .promptReader {
    display:grid;align-content:start;gap:10px;max-height:clamp(175px,42vh,410px);overflow:auto;scrollbar-width:thin;
    padding:12px 14px;background:var(--studio-paper);border:1px solid var(--studio-line);border-radius:10px;font-size:14px;
    &:focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
    .promptSection {min-width:0;}
    .promptSection + .promptSection {padding-top:8px;border-top:1px solid var(--studio-line);}
    h4 {margin:0 0 5px;font-size:13px;color:var(--studio-accent);font-variant-numeric:tabular-nums;}
    .promptLine {white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75;}
    .promptLine + .promptLine {margin-top:4px;}
    strong {margin-inline-end:4px;font-weight:650;}
  }
  .promptBox :deep(.el-textarea__inner) {
    background:var(--studio-paper);color:var(--studio-ink);padding:11px 13px;font-size:14px;line-height:1.7;
    caret-color:var(--studio-accent);border-radius:10px;box-shadow:0 0 0 1px var(--studio-line) inset;
    &::placeholder {color:var(--studio-muted);opacity:1;}
    &:focus {box-shadow:0 0 0 1px var(--studio-accent) inset;}
  }
  .promptEditor {
    position:relative;isolation:isolate;min-width:0;border-radius:10px;
    background:var(--studio-paper);
    :deep(.el-mention) {position:relative;width:100%;}
    :deep(.el-textarea__inner) {background:transparent;white-space:pre-wrap;overflow-wrap:break-word;}
    .promptHighlightLayer {
      position:absolute;inset:0;box-sizing:border-box;overflow:hidden;pointer-events:none;user-select:none;
      color:transparent;white-space:pre-wrap;overflow-wrap:break-word;
      .promptReference {color:transparent;}
    }
  }
  .promptReference {
    --referenceAccent:var(--studio-muted);
    &[data-kind="character"] {--referenceAccent:#20b56e;}
    &[data-kind="scene"] {--referenceAccent:#3b9ff1;}
    &[data-kind="prop"] {--referenceAccent:#e5b638;}
    color:var(--studio-ink);background:color-mix(in srgb,var(--referenceAccent) 25%,transparent);
    box-shadow:inset 0 -1px var(--referenceAccent);border-radius:3px;
    -webkit-box-decoration-break:clone;box-decoration-break:clone;
  }
  @media (forced-colors:active) {
    .promptEditor .promptHighlightLayer {display:none;}
    .promptReader .promptReference {text-decoration:underline;}
  }
  .referenceActions {font-size:12px;color:var(--studio-muted);} .referenceActions :deep(button) {font:inherit;color:var(--studio-ink);background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:7px;padding:5px 8px;cursor:pointer;}
  .timelineTools,.imageSelect {font-size:12px;color:var(--studio-muted);}
  .imageSettings {display:flex;align-items:end;flex-wrap:wrap;gap:7px;}
  .imageSelect {display:grid;gap:3px;min-width:0;}
  .imageSelect:first-child {flex:2 1 180px;}
  .imageSelect:last-child {flex:1 1 105px;}
  .imageSelect select {width:100%;max-width:100%;}
  .previewAction {background:var(--studio-tint);color:var(--studio-accent);font-weight:650;}
  .errorMessage {padding:5px 14px 12px;color:var(--el-color-danger);}
  @container storyWork (max-width:1080px) { .editGrid {grid-template-columns:minmax(0,1fr);} .settingsBox {border-left:0;border-top:1px solid var(--studio-line);} .previewZone,.promptBox,.settingsBox{padding:12px;} }
}
:global(html[data-lum-theme] .el-dialog.boardCardDialog) {
  background:var(--studio-paper);color:var(--studio-ink);backdrop-filter:var(--studio-blur);
  box-shadow:var(--studio-shadow);border:1px solid var(--studio-edge);border-radius:16px;
}
.candidateList,.writerPanel,.frameDetail,.rewriteDrawer {display:grid;grid-template-columns:minmax(0,1fr);gap:10px;color:var(--studio-ink);min-width:0;overflow-wrap:anywhere;}
.rewriteDrawer {
  h4,p,dl,dd {margin:0;}
  label {grid-template-columns:minmax(0,1fr);}
  select,textarea {width:100%;}
  dl {display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 12px;padding:10px;background:var(--studio-soft);border-radius:8px;line-height:1.6;}
  dt,small {color:var(--studio-muted);}
  dd {white-space:pre-wrap;}
  .proposal {display:grid;grid-template-columns:minmax(0,1fr);gap:10px;}
  .proposal dl {background:var(--studio-tint);}
  p[role="alert"] {color:var(--el-color-danger);}
  .el-button {margin:0;}
}
.candidateList {max-height:58vh;overflow:auto;} .candidateList p {display:grid;gap:4px;margin:0;padding:7px;border-bottom:1px solid var(--studio-line);}
.frameDetail {max-height:72vh;overflow:auto;overscroll-behavior:contain;} .frameToolbar {display:flex;align-items:center;gap:6px;flex-wrap:wrap;position:sticky;top:0;z-index:1;background:var(--studio-solid);padding:8px;border-bottom:1px solid var(--studio-line);}
.frameToolbar .el-button,.writerActions .el-button {margin:0;} .writerActions,.imageTools,.writerPanel .assetMatches {display:flex;align-items:center;gap:7px;flex-wrap:wrap;}
.writerPanel label,.frameEditor label,.rewriteDrawer label {display:grid;gap:5px;}
.frameEditor {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;padding:12px;margin:0 0 8px;border:1px solid var(--studio-line);border-radius:8px;}
.frameEditor .wideField {grid-column:1/-1;} .frameEditor label,.writerPanel .assetMatches {font-size:12px;}
 .frameReferenceNames {flex-basis:100%;overflow-wrap:anywhere;color:var(--studio-muted);font-size:12px;}
.frameEditor input,.frameEditor textarea,.writerPanel textarea,.rewriteDrawer textarea,.rewriteDrawer select,.writerPanel select,.imageTools select,.imageTools button {box-sizing:border-box;min-width:0;max-width:100%;color:var(--studio-ink);background:var(--studio-paper);font:inherit;border:1px solid var(--studio-line);border-radius:6px;padding:5px 9px;}
.stylePanel {display:grid;grid-template-columns:minmax(0,1fr);gap:10px;}
.stylePanel label {display:grid;grid-template-columns:minmax(0,1fr);gap:4px;}
.imageTools label,.stylePanel select,.stylePanel textarea {min-width:0;max-width:100%;}
@media(max-width:520px) { .frameEditor {grid-template-columns:minmax(0,1fr);} }
.stylePanel select,.stylePanel textarea {box-sizing:border-box;width:100%;padding:6px 9px;font:inherit;color:var(--studio-ink);background:var(--studio-paper);border:1px solid var(--studio-line);border-radius:6px;}
.stylePictures {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px;}
.stylePictures figure {min-width:0;margin:0;}
.stylePictures figcaption {margin-bottom:4px;color:var(--studio-muted);}
.stylePictures .mentionThumbnail {width:100%;height:clamp(130px,27vh,290px);background:var(--studio-soft);}
.stylePictures :deep(img) {object-fit:contain;}
.styleActions {display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;align-items:center;}
.styleActions .el-button {margin:0;}
.frameDetail p[role="alert"],.writerPanel p[role="alert"] {color:var(--el-color-danger);}
</style>
