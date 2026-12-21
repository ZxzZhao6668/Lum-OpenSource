<template>
  <section v-show="active" ref="panel" class="writingPanel" aria-label="写作工作区" @keydown.ctrl.s.prevent.stop="save" @keydown.meta.s.prevent.stop="save">
    <div v-if="choosing" class="bookPicker">
      <div :aria-busy="loading">
        <h2><icon-books :size="25" aria-hidden="true" />{{ choices.length || problem || loading ? "选择项目稿件" : "新建写作项目" }}</h2>
        <p>改动会自动保存到项目原稿，送入脚本时才会更新工作流。</p>
        <div v-if="problem" role="alert">{{ problem }}<button type="button" @click="choose()">刷新列表</button></div>
        <nav v-if="choices.length" aria-label="项目稿件">
          <button v-for="item of choices" :key="item.id" type="button" :disabled="loading" :title="item.name"
            :aria-current="item.id === bookId ? 'true' : undefined" @click="choose({ projectId: item.id })">
            <icon-notebook :size="18" aria-hidden="true" /><strong>{{ item.name }}</strong>
            <small>{{ bookStatus(item.id) || (item.id === bookId ? "当前项目" : item.kind === "novel" ? "小说" : "剧本") }}</small><icon-chevron-right :size="16" aria-hidden="true" />
          </button>
        </nav>
        <form @submit.prevent="newBook">
          <input v-model="projectName" placeholder="输入新项目名称" aria-label="新项目名称" maxlength="120" :disabled="loading" />
          <select v-model="kind" aria-label="项目类型" :disabled="loading"><option value="script">剧本</option><option value="novel">小说</option></select>
          <button type="submit" :disabled="loading || !projectName.trim()">新建项目</button>
        </form>
        <button v-if="bookId" type="button" :disabled="loading" @click="choosing = false; problem = ''">返回当前稿件</button>
        <p v-if="loading" role="status">正在打开…</p>
      </div>
    </div>
    <div v-else-if="!current || !ready" class="opening" role="status">
      {{ problem || issue || "正在打开文稿…" }}
      <el-button v-if="issue" @click="reloadStudio">重新读取设定</el-button>
      <el-button v-if="issue && store.dirty.value" @click="downloadStudio">备份编剧资料</el-button>
      <el-button v-if="issue && current" @click="downloadDraft('原稿备份',chapters.map(chapterText).join('\n\n'))">下载原稿</el-button>
      <el-button v-if="issue && writingHost && !store.dirty.value" @click="choose()">切换写作项目</el-button>
      <el-button v-if="problem" @click="load">重新读取</el-button>
    </div>
    <div v-else class="writingDesk" :class="{ focused, haveIndex: showIndex && !focused, haveChat: showChat && !focused && target }"
      :style="{ '--indexSize': leftWidth + 'px', '--chatSize': rightWidth + 'px', '--font': fontSize + 'px', '--headerSize': headerSize + 'px' }">
      <aside v-show="showIndex && !focused" class="directory" aria-label="创作目录">
        <button class="bookSwitch" :disabled="locked || !writingHost" :title="bookName || '当前工作区'" @click="switchBook">
          <icon-books :size="19" /><strong>{{ bookName || '本地稿件' }}</strong><icon-chevron-down v-if="writingHost" :size="16" />
        </button>
        <div class="stats">{{ chapters.length }} 集　·　{{ words }} 字　·　{{ activeNotes.length }} 项设定</div>
        <section class="railNav">
          <button v-for="item of stages" :key="item.key" :aria-pressed="stage === item.key && view !== 'graph'" @click="switchStage(item.key)">
            <icon-notebook v-if="item.key === 'outline'" :size="17" /><icon-books v-else-if="item.key === 'setting'" :size="17" />
            <icon-movie v-else-if="item.key === 'shooting'" :size="17" /><icon-script v-else :size="17" />
            {{ item.title }}
            <small v-if="item.key === 'outline'">{{ status('outline') || (outlineApproved ? '已确认' : studio.outline.trim() ? '待确认' : '') }}</small>
            <small v-else-if="item.key === 'setting' && settings.length">{{ settingsApproved ? '已确认' : '待确认' }}</small>
          </button>
          <button :aria-pressed="view === 'graph'" @click="view = view === 'graph' ? 'edit' : 'graph'; hideDrawer()"><icon-timeline :size="17" />故事图谱</button>
        </section>
        <header>{{ stage === 'setting' ? '设定库' : showBin ? '分集回收站' : '分集目录' }}
          <button v-if="showBin" class="splitButton" @click="toggleBin">返回目录</button>
          <button v-else-if="stage !== 'setting'" class="splitButton" :disabled="locked || !current.text.trim()"
            :title="current.text.trim() ? '拆分正文 · ' + current.title : '请先选择有正文的章节'" @click="openSplit">
            <icon-scissors :size="15" />自动拆分
          </button>
          <button v-if="stage !== 'setting' && !showBin" title="新建章节" aria-label="新建章节" :disabled="locked" @click="create"><icon-plus :size="17" /></button>
          <button v-if="stage === 'setting'" title="新增设定" :disabled="locked" @click="addNote(filter || 'character')"><icon-plus :size="17" /></button>
        </header>
        <label class="search"><icon-search :size="16" /><input v-model="keyWord" :placeholder="stage === 'setting' ? '搜索设定' : showBin ? '搜索已移入的集名' : '搜索集名、正文'" />
          <button v-if="keyWord" aria-label="清空搜索" @click="keyWord = ''"><icon-x :size="14" /></button>
        </label>
        <select v-if="stage === 'setting'" v-model="filter" aria-label="筛选设定分类">
          <option value="">全部分类</option><option v-for="(title, id) in noteLabels" :key="id" :value="id">{{ title }}</option>
        </select>
        <nav ref="catalog" aria-label="稿件列表">
          <template v-if="stage === 'setting'">
            <button v-for="item in notes" :key="item.id" :aria-current="item.id === noteId ? 'page' : undefined" @click="noteId = item.id; view = 'edit'; hideDrawer()">
              <small>{{ noteLabels[item.kind] }}</small><strong>{{ item.title || '未命名' }}</strong><small>{{ status('note/' + item.id) }}</small>
            </button>
            <p v-if="!notes.length">{{ activeNotes.length ? '没有匹配的设定' : '添加人物、场景或剧情设定' }}</p>
          </template>
          <template v-else-if="showBin">
            <p>恢复后可继续编辑原稿和拍摄剧本。</p>
            <div v-for="row of binRows" :key="row.id" class="episodeEntry">
              <div class="removedTitle"><strong :title="row.title">{{ row.title || '未命名' }}</strong>
                <small v-if="row.at">{{ new Date(row.at).toLocaleString() }}</small>
              </div>
              <button class="restoreEntry" :disabled="locked" :aria-label="'恢复 ' + row.title" @click="changeDirectory('restore', row)">恢复</button>
            </div>
            <p v-if="!binRows.length">{{ archived.length ? '没有匹配的分集' : '回收站为空' }}</p>
          </template>
          <template v-else>
            <div v-for="row of episodes" :key="row.id" class="episodeEntry">
            <button class="chooseEpisode" :aria-current="(stage === 'script' || shooting) && row.id === current.id ? 'page' : undefined"
              :disabled="locked" :title="row.title" @click="select(row.id)">
              <small>{{ String(chapters.indexOf(row)+1).padStart(2,'0') }}</small>
              <strong>{{ row.title || '未命名' }}</strong>
              <small v-if="shooting">{{ status('shooting/' + row.id) || (studio.shootingScripts?.[row.id]?.text.trim() ? '已有拍摄稿' : row.text.trim() ? '待转换' : '缺正文') }}</small>
              <small v-else>{{ status('text/' + row.id) || status('outline/' + row.id) || countText(row.text) + ' 字' }}</small>
            </button>
            <button class="archiveEntry" type="button" :title="chapters.length < 2 ? '请至少保留一集' : '移入回收站'"
              :aria-label="'将 ' + row.title + ' 移入回收站'" :disabled="locked || chapters.length < 2" @click="changeDirectory('archive', row)">
              <icon-trash :size="15" />
            </button>
            </div>
            <p v-if="!episodes.length">没有匹配的分集</p>
          </template>
        </nav>
        <button v-if="stage !== 'setting' && !showBin" class="openBin" :disabled="locked" @click="toggleBin">
          <icon-trash :size="14" />分集回收站 <small v-if="archived.length">{{ archived.length }}</small>
        </button>
        <footer>
          <button :disabled="locked" @click="localFile?.click()"><icon-upload :size="16" />导入原稿</button>
          <button @click="downloadAll"><icon-download :size="16" />导出全部</button>
        </footer>
      </aside>
      <div v-show="showIndex && !focused" class="grip" @pointerdown="resize($event,true)" />
      <article class="manuscript">
        <header ref="deskBar" class="deskBar">
          <div class="deskStatus">
            <button v-if="!focused" title="目录" aria-label="目录" :aria-pressed="showIndex" @click="showIndex = !showIndex; if (compactChat) showChat = false"><icon-layout-sidebar :size="18" /></button>
            <small role="status"><icon-check v-if="saveState === '已保存'" :size="15" />{{ saveState }}</small>
          </div>
          <nav v-if="!focused" aria-label="创作步骤">
            <button v-for="(item,i) in stages" :key="item.key" :aria-pressed="stage === item.key" @click="switchStage(item.key)">
              <icon-check v-if="item.key === 'outline' && outlineApproved || item.key === 'setting' && settingsApproved" :size="14" />
              <span v-else>0{{ i + 1 }}</span>{{ item.title }}
            </button>
          </nav>
          <div class="deskActions">
            <button v-if="target" title="版本记录" aria-label="版本记录" :disabled="locked" @click="dialog = 'versions'"><icon-history :size="18" /></button>
            <button v-if="target" title="下载当前稿件" aria-label="下载当前稿件" @click="downloadDraft(target.title, target.text)"><icon-download :size="17" /></button>
            <button :title="focused ? '退出专注' : '专注写作'" :aria-pressed="focused" @click="focused = !focused"><icon-focus2 :size="18" /><span v-if="focused">退出专注</span></button>
            <button v-if="!focused && target" title="AI 编剧" :aria-pressed="showChat" @click="showChat = !showChat; hideDrawer()"><icon-messages :size="17" /><span>AI 编剧</span></button>
            <button v-if="!focused" title="送入脚本、手册或资产中心" class="primary" :disabled="locked" @click="sendMessage = '';dialog = 'production'">
              <icon-movie :size="17" /><span>送入制作</span>
            </button>
          </div>
        </header>
        <div v-if="problem || issue" class="saveAlert" role="alert">
          <span>{{ problem || issue }}</span><button @click="downloadAll">下载稿件</button>
          <button v-if="issue" @click="downloadStudio">备份编剧资料</button>
          <button v-if="!conflict" @click="save">重试保存</button><button @click="reload">重新载入</button>
        </div>
        <div v-if="stage === 'script' || view === 'graph'" class="subTools">
          <button :aria-pressed="view === 'edit' && part === 'text'" @click="view = 'edit';part = 'text'">{{ stage === 'script' ? '正文' : '返回编辑' }}</button>
          <template v-if="stage === 'script'">
            <button :aria-pressed="view === 'edit' && part === 'outline'" @click="view = 'edit';part = 'outline'">分集大纲</button>
            <button :aria-pressed="view === 'scenes'" @click="part = 'text';view = 'scenes'">场次卡片</button>
            <button :aria-pressed="view === 'preview'" @click="part = 'text';view = 'preview'">排版预览</button>
            <button :aria-pressed="view === 'graph'" @click="view = 'graph'">故事图谱</button>
            <button :disabled="locked || !current.text.trim()" @click="part = 'text';view = 'edit';dialog = 'review'"><icon-wand :size="16" />剧本诊断</button>
          </template>
        </div>
        <storyMap v-if="view !== 'edit'" :key="view + current.id" :view="view" :studio="visibleStudio" :chapter="current" :chapters="chapters"
          :locked="locked" @open="openNote" @create="addNote" @reorder="write($event, '调整场次前')" />
        <section v-else class="sheet" :class="{ wide }">
          <div class="page">
            <div v-if="stage === 'outline'" class="pageTitle"><h2>剧本大纲</h2><small>{{ outlineApproved ? '全剧 · 已确认' : '全剧' }}</small></div>
            <div v-if="misplaced || stage === 'outline' && !studio.outline.trim() && outlineInScript" class="stepNotice">
              <span>「{{ current.title }}」的正文看起来是全剧大纲。{{ current.text === studio.outline ? '已保留原稿。' : '可复制到大纲后继续修改。' }}</span>
              <button v-if="current.text !== studio.outline" :disabled="locked || !!session?.task" @click="copyOutline">复制到剧本大纲</button>
              <button v-else @click="switchStage('outline')">查看剧本大纲</button>
            </div>
            <div v-else-if="needApproval" class="stepNotice">
              <span>{{ needApproval === 'outline' ? '先确认全剧大纲，再据此完善设定。' : '请确认剧本设定，再开始打磨正文。' }}AI 改稿将先预览。</span>
              <button @click="switchStage(needApproval)">{{ needApproval === 'outline' ? '核对大纲' : '核对设定' }}</button>
            </div>
            <template v-if="stage === 'outline' && !text.trim()">
              <p class="lead">从一个想法开始。先和 AI 编剧聊聊，也可以直接写下故事。</p>
              <div class="starter">
                <button v-for="item in starter" :key="item.label" :disabled="locked || !!session?.task || session?.preview != null" @click="prompt(item.hint)">
                  <component :is="item.icon" :size="16" />{{ item.label }}
                </button>
                <button :disabled="locked" @click="localFile?.click()"><icon-upload :size="16" />导入原稿</button>
              </div>
            </template>
            <template v-if="stage === 'setting'">
              <div class="pageTitle">
                <h2>剧本设定</h2>
                <button :disabled="locked || !outlineApproved" title="确认大纲后，按全剧大纲拆解，逐条核对后加入" @click="dialog = 'outline'">
                  <icon-sparkles :size="16" />AI 拆解设定
                </button>
              </div>
              <p v-if="!note" class="lead">从大纲提取人物、场景和剧情，或选择一类手动填写。</p>
              <details class="newNote" :key="note?.id" :open="!note">
                <summary>新增设定</summary>
                <div class="starter">
                  <button v-for="(title, id) in noteLabels" :key="id" :disabled="locked" @click="addNote(id)"><icon-plus :size="13" />{{ title }}</button>
                </div>
              </details>
              <template v-if="note">
                <div class="noteBar">
                  <select v-model="note.kind" aria-label="设定类别" :disabled="locked">
                    <option v-for="(title,id) in noteLabels" :key="id" :value="id">{{ title }}</option>
                  </select>
                  <input ref="heading" v-model="note.title" placeholder="设定名称" aria-label="设定名称" :disabled="locked" maxlength="120" />
                  <select v-model="note.chapterId" :disabled="locked" aria-label="关联分集">
                    <option :value="undefined">全剧通用</option>
                    <option v-for="row in chapters" :key="row.id" :value="row.id">{{ row.title }}</option>
                  </select>
                </div>
                <div v-if="note.kind === 'relation'" class="relation">
                  <input v-model="note.from" :disabled="locked" placeholder="人物姓名" list="characters" /><icon-arrow-right :size="15" />
                  <input v-model="note.to" :disabled="locked" placeholder="关联人物" list="characters" />
                  <datalist id="characters"><option v-for="c in activeNotes.filter(n=>n.kind==='character')" :key="c.id" :value="c.title" /></datalist>
                </div>
              </template>
            </template>
            <div v-if="stage === 'script'" class="pageTitle">
              <input ref="heading" v-model="current.title" aria-label="本集标题" :disabled="locked" placeholder="本集标题" maxlength="120" />
              <button :disabled="locked || !current.text.trim()" @click="dialog='memory'"><icon-sparkles :size="16" />提取本集记忆</button>
            </div>
            <template v-if="shooting">
              <div class="pageTitle"><h2>{{ current.title || '未命名' }} · 拍摄剧本</h2>
                <button @click="switchStage('script')">查看正文</button>
              </div>
              <div v-if="scriptChanged" class="stepNotice">
                <span>{{ shootingDraft?.source ? '正文已修改，原拍摄稿已保留。' : '恢复的拍摄稿需要核对正文。' }}可直接修改对应镜头，核对后点「已核对」。</span>
                <button :disabled="locked || !sourceReady || !!session?.task" @click="confirmSource">已核对</button>
              </div>
              <p v-else-if="!sourceReady" class="lead">{{ outlineInScript ? '这集正文像全剧大纲，请先选择已写好正文的分集。' : '请先写好本集正文，再生成拍摄剧本。' }}</p>
              <p v-else-if="!text.trim()" class="lead">将本集 {{ countText(current.text) }} 字正文转成分镜拍摄稿，先预览再采用，保留原正文。</p>
            </template>
            <template v-if="target">
              <div class="formatBar">
                <div v-if="stage === 'script' && part === 'text'" class="formats">
                  <button :disabled="locked" @click="insert('内景 · 地点 · 日\n')">场景</button>
                  <button :disabled="locked" @click="insert('△ ')">动作</button>
                  <button :disabled="locked" @click="insert('人物（语气）　')">对白</button>
                </div>
                <button v-if="target.text.trim() || session?.preview != null" class="localEdit" :disabled="locked || !!session?.task || composing"
                  title="选中文字只改选段，也可直接描述要改的位置" @click="openLocalEdit">
                  <icon-pencil :size="14" />{{ session?.preview != null ? '查看改稿' : selection.end > selection.start ? 'AI 只改选段' : 'AI 局部修改' }}
                </button>
                <small v-if="streaming">正在写入预览…</small>
                <small v-else>{{ countText(text) }} 字</small>
                <label title="正文字号"><icon-typography :size="15" /><select v-model="fontSize" aria-label="正文字号">
                  <option v-for="size in [14,15,16,17,18,20,22,24]" :key="size" :value="size">{{ size }}</option>
                </select></label>
                <button :aria-pressed="wide" @click="wide = !wide">{{ wide ? '标准宽度' : '宽版' }}</button>
              </div>
              <textarea ref="editor" :key="targetKey" v-model="editableText" class="draft" :readonly="locked"
                :style="{ fontSize: 'var(--font)' }" :aria-label="target.title" spellcheck="false"
                :placeholder="shooting ? '在 AI 编剧中生成拍摄剧本，或在这里逐镜写下时间码、画面、运镜和声音…' : stage === 'outline' ? '故事发生在哪里？主角最想得到什么，又会为此失去什么？' : stage === 'setting' ? note ? '写下这项设定，或让 AI 根据大纲起草…' : '直接写下剧情设定，或和 AI 一起构思…' : part === 'text' ? '从第一场戏开始，或让 AI 根据大纲和设定写下本集…' : '本集的开场、转折和结尾…'"
                @compositionstart="composing = true" @compositionend="composing = false" @select="capture" @click="capture" @keyup="capture" @input="capture" />
            </template>
          </div>
        </section>
        <footer v-if="!focused" class="stepFooter">
          <small>{{ stepHint }}</small>
          <button v-if="stage === 'outline' || stage === 'setting'" :disabled="!canApprove" @click="approveStage">
            {{ stage === 'outline' ? '确认大纲，进入设定' : '确认设定，开始正文' }}<icon-arrow-right :size="16" />
          </button>
          <template v-else-if="stage === 'script'">
            <button :disabled="locked" @click="create"><icon-plus :size="16" />新建下一集</button>
            <button :disabled="locked || !sourceReady" @click="switchStage('shooting')">转为拍摄剧本<icon-arrow-right :size="16" /></button>
          </template>
          <button v-else-if="!showChat" @click="showChat = true; hideDrawer()"><icon-sparkles :size="16" />打开 AI 编剧</button>
          <button v-else :disabled="locked || !shootingDraft?.text.trim()" @click="sendMessage = '';dialog = 'production'">送入制作<icon-arrow-right :size="16" /></button>
        </footer>
      </article>
      <template v-if="showChat && !focused && session && target">
        <div class="grip" @pointerdown="resize($event,false)" />
        <aside ref="chatPane" class="chatPane">
          <writingAssistant :key="session.key" :session="session" :target="target.title" :stage="stage" :directory="directory" :locked="locked" :stale="stale"
            :sourceScript="shooting && sourceReady ? current.text : undefined"
            :context="context" :request="ai.generate" :onDraft="onDraft" :onChat="onChat" :onRecovery="onRecovery" :autoWrite="canAutoWrite"
            v-model:withContext="withContext" @close="showChat = false" @apply="applySuggestion" @locate="locate" @clearRange="clearRange" />
          <div v-if="localChat(session)" class="autoWrite"><icon-check :size="15" />局部改稿 <small>核对后写入，保留其他内容</small></div>
          <div v-else-if="previewOnly" class="autoWrite"><icon-check :size="15" />先预览，再采用 <small>{{ shooting ? '只写入拍摄剧本' : '正文不会自动修改' }}</small></div>
          <label v-else class="autoWrite"><input v-model="autoWrite" type="checkbox" :disabled="!!session.task" />对话自动写入 <small>{{ autoWrite ? '讨论不改稿，改稿可恢复' : '先预览，再采用' }}</small></label>
        </aside>
      </template>
      <settingExtractor v-if="dialog === 'outline' || dialog === 'memory'" :mode="dialog" :studio="visibleStudio" :chapter="current" :directory="directory"
        :context="context" :config="config" @close="dialog = ''" @apply="addSettings" />
      <writingReview v-if="dialog === 'review'" :studio="studio" :chapter="current" :directory="directory" :context="context" :config="config"
        @close="dialog = ''" @locate="locate" @apply="revise($event, '剧本诊断前')" />
      <writingImportDialog v-if="dialog === 'import' && pendingImport" v-bind="pendingImport" :stage="stage" :part="part" :current="current"
        :studio="studio" :busy="locked" @close="dialog = ''" @accept="acceptImport" />
      <chapterSplitDialog v-if="dialog === 'split'" :chapter="current" :first="chapters.indexOf(current) + 1"
        :otherTitles="[...chapters, ...archived].filter(row => row.id !== current.id).map(row => row.title)"
        :directory="directory" :config="config" :apply="applySplit" @close="dialog = ''" />
      <productionDialog v-if="dialog === 'production' && productionChapter" :chapter="productionChapter" :studio="studio" :shooting="shooting"
        :readBoard="readBoard" :pendingDraft="!!session?.task || session?.preview != null"
        :sendByDefault="shooting || (stage === 'script' && part === 'text' && !outlineInScript)"
        :changed="shooting && scriptChanged" :busy="sending" :message="sendMessage" @send="send" @close="dialog = ''" />
      <versionHistory v-if="dialog === 'versions' && target" :key="targetKey" :versions="versions" :currentText="target.text" :title="target.title"
        @restore="restore" @snapshot="snapshot" @close="dialog = ''" />
    </div>
    <input ref="localFile" type="file" hidden accept=".txt,.md" @change="readFile" />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, reactive, ref, watch, watchEffect } from "vue";
import { IconBooks, IconCheck, IconChevronRight, IconChevronDown, IconDownload, IconLayoutSidebar, IconNotebook, IconPlus, IconScript, IconScissors, IconSparkles, IconUpload, IconTrash,
  IconHistory, IconFocus2, IconArrowRight, IconWand, IconSearch, IconTimeline, IconPencil, IconX, IconTypography, IconMessages, IconBulb, IconMovie, IconArrowBackUp } from "@tabler/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import writingAssistant, { type WritingSession, type WritingStage } from "./writingAssistant.vue";
import { conversionMode, localChat, manuscriptOffset, type WritingRecovery } from "./writingAi";
import { useWritingProject, type Chapter, type Draft } from "./useWritingProject";
import { downloadDraft, readLocalDraft, writingHost, looksLikeOutline, type ImportDestination } from "./writingImport";
import writingImportDialog from "./writingImportDialog.vue";
import chapterSplitDialog from "./chapterSplitDialog.vue";
import type { SplitDraft } from "./writingSplit";
import { useWritingStudio, writingContext, noteLabels, textStamp, type StudioNote, type NoteKind } from "./writingStudio";
import type { WritingBoardOptions, WritingProduction } from "./writingProduction";
import writingReview from "./writingReview.vue";
import productionDialog from "./productionDialog.vue";
import settingExtractor from "./settingExtractor.vue";
import storyMap from "./storyMap.vue";
import versionHistory from "./versionHistory.vue";

const props = defineProps<{
  active: boolean; directory: string;
  sendChapter: (directory: string, chapter: Chapter, production?: WritingProduction) => Promise<void>;
  syncProduction: (directory: string, production: WritingProduction) => Promise<string>;
  readWritingBoard: (directory: string, sourceId: string) => Promise<WritingBoardOptions>;
}>();
const { chapters, archived, moveChapter, current, currentId, choices, choosing, choose, bookName, bookId, loading, dirty, saving, problem, conflict, append, splitChapter, flushSave, verifyChapter, load, ensureChapter } = useWritingProject(props.directory);
const store = useWritingStudio(props.directory, bookId);
const { studio, ready, issue } = store;
watch(store.dirty, value => { if (value) ensureChapter(); }, { flush: "sync" });
const switching = ref(false), withContext = ref(true);
const showIndex = ref(true), showChat = ref(true), focused = ref(false), autoWrite = ref(true);
const panel = ref<HTMLElement>(), compactIndex = ref(false), compactChat = ref(false);
const deskBar = ref<HTMLElement>(), headerSize = ref(102);
watch(deskBar, (element, _, cleanup) => {
  if (!element) return;
  const measure = new ResizeObserver(() => {
    if (element.offsetHeight) headerSize.value = element.offsetHeight + 6;
  });
  measure.observe(element);
  cleanup(() => measure.disconnect());
}, { flush: "post" });
const observer = new ResizeObserver(([entry]) => {
  const width = entry?.contentRect.width;
  if (!width) return;
  if (compactIndex.value !== (width <= 1130)) showIndex.value = width > 1130;
  if (compactChat.value !== (width <= 795)) showChat.value = width > 795;
  compactIndex.value = width <= 1130;
  compactChat.value = width <= 795;
});
onMounted(() => { if (panel.value) observer.observe(panel.value); });
onScopeDispose(() => observer.disconnect());
function hideDrawer() { if (compactIndex.value) showIndex.value = false; }
const sending = ref(false), importing = ref(false), sendMessage = ref("");
const catalog = ref<HTMLElement>(), editor = ref<HTMLTextAreaElement>(), heading = ref<HTMLInputElement>(), localFile = ref<HTMLInputElement>(), chatPane = ref<HTMLElement>();
const leftWidth = ref(262), rightWidth = ref(410), fontSize = ref(17), wide = ref(false);
const stages = [{ key: "outline", title: "剧本大纲" }, { key: "setting", title: "剧本设定" },
  { key: "script", title: "正文剧本" }, { key: "shooting", title: "拍摄剧本" }] as const;
const stage = ref<WritingStage>("outline");
const view = ref<"edit" | "graph" | "scenes" | "preview">("edit");
const dialog = ref<"outline" | "memory" | "versions" | "review" | "production" | "import" | "split" | "">("");
const splitting = ref(false);
const pendingImport = ref<{ draft: Draft; correction: boolean }>();
const part = ref<"text" | "outline">("text");
const keyWord = ref(""), noteId = ref(""), filter = ref<NoteKind | "">("");
const showBin = ref(false), changingDirectory = ref(false);
const binRows = computed(() => archived.value.filter(row => row.title.includes(keyWord.value.trim())).sort((a,b) => b.at - a.at));
watch(bookId, () => { showBin.value = false; keyWord.value = ""; });
const activeNotes = computed(() => {
  const removed = new Set(archived.value.map(row => row.id));
  return studio.value.notes.filter(n => !n.chapterId || !removed.has(n.chapterId));
});
const visibleStudio = computed(() => ({ ...studio.value, notes: activeNotes.value }));
const note = computed(() => activeNotes.value.find(n => n.id === noteId.value));
const notes = computed(() => activeNotes.value.filter(n => (!filter.value || n.kind === filter.value) && (n.title + n.body).includes(keyWord.value.trim())));
const shooting = computed(() => stage.value === "shooting");
const shootingDraft = computed(() => studio.value.shootingScripts?.[currentId.value]);
const originStamp = computed(() => textStamp(current.value?.text ?? ""));
const scriptChanged = computed(() => !!shootingDraft.value?.text.trim() && shootingDraft.value.source !== originStamp.value);
const outlineInScript = computed(() => !!current.value?.text.trim() && looksLikeOutline(current.value.text, current.value.title));
const outlineStamp = computed(() => textStamp(studio.value.outline));
const outlineApproved = computed(() => !!studio.value.outline.trim() && studio.value.outlineApproval === outlineStamp.value);
const settings = computed(() => activeNotes.value.filter(n => n.kind !== "memory" && n.body.trim()));
const settingsStamp = computed(() => textStamp(JSON.stringify([outlineStamp.value, settings.value])));
const settingsApproved = computed(() => outlineApproved.value && !!settings.value.length && studio.value.settingsApproval === settingsStamp.value);
const episodes = computed(() => chapters.value.filter(c => (c.title + c.text + c.outline
  + (shooting.value ? studio.value.shootingScripts?.[c.id]?.text ?? "" : "")).includes(keyWord.value.trim())));
const productionChapter = computed(() => {
  const row = current.value;
  if (!row || !shooting.value) return row;
  return { ...row, title: (row.title || "未命名") + " · 拍摄剧本", text: shootingDraft.value?.text ?? "" };
});
const countText = (text: string) => text.replace(/\s/g, "").length.toLocaleString();
const words = computed(() => countText(chapters.value.map(c => c.text).join("")));
const locked = computed(() => !ready.value || studio.value.bookId !== bookId.value || switching.value || importing.value || splitting.value || changingDirectory.value || loading.value || sending.value);
const ai = useNodeAi("写作");
const config = reactive<WritingSession["config"]>({});
const sessions = reactive(new Map<string, WritingSession>());
const projectName = ref(""), kind = ref<"script" | "novel">("script");
const saveState = computed(() => problem.value || issue.value ? "待处理" : saving.value || store.saving.value ? "保存中" : dirty.value || store.dirty.value ? "待保存" : "已保存");
let disposed = false;
const target = computed(() => {
  const row = current.value;
  if (!row || !ready.value) return;
  if (stage.value === "outline") return { id: "outline", title: "剧本大纲", text: studio.value.outline, outline: "" };
  if (stage.value === "setting") {
    const n = note.value;
    if (n) return { id: "note/" + n.id, title: noteLabels[n.kind] + "设定 · " + (n.title || "未命名"), text: n.body, outline: "" };
    return { id: "note/plotOverview", title: "剧情设定 · 故事主线", text: "", outline: "" };
  }
  if (shooting.value) return { id: "shooting/" + row.id, title: (row.title || "未命名") + " · 拍摄剧本",
    text: shootingDraft.value?.text ?? "", outline: row.outline, originStamp: originStamp.value };
  return { id: part.value + "/" + row.id, title: (row.title || "未命名") + (part.value === "text" ? " · 正文" : " · 分集大纲"),
    text: row[part.value], outline: part.value === "text" ? row.outline : "" };
});
const targetKey = computed(() => target.value ? JSON.stringify([bookId.value, target.value.id]) : "");
const session = computed(() => sessions.get(targetKey.value));
const context = computed(() => writingContext(studio.value, chapters.value, currentId.value, stage.value === "outline" ? "outline" : stage.value === "setting" ? noteId.value : ""));
const versions = computed(() => studio.value.versions.filter(v => v.key === targetKey.value));
const stale = computed(() => {
  const s = session.value, t = target.value;
  return !s || !t || s.text !== t.text || s.title !== t.title || s.outline !== t.outline || s.originStamp !== t.originStamp;
});
const needApproval = computed(() => {
  if (stage.value === "setting" && !outlineApproved.value) return "outline";
  if (stage.value === "script" && !settingsApproved.value) return outlineApproved.value ? "setting" : "outline";
  return "";
});
const misplaced = computed(() => stage.value === "script" && part.value === "text" && outlineInScript.value);
const previewOnly = computed(() => !!needApproval.value || misplaced.value || shooting.value);
const canAutoWrite = computed(() => autoWrite.value && !previewOnly.value);
const sourceReady = computed(() => !!current.value?.text.trim() && !outlineInScript.value);
const canApprove = computed(() => !locked.value && !composing.value && !session.value?.task && session.value?.preview == null &&
  (stage.value === "outline" ? !!studio.value.outline.trim() : outlineApproved.value && !!settings.value.length
    && !studio.value.notes.some(n => status("note/" + n.id) === "生成中")));
const stepHint = computed(() => {
  if (session.value?.task) return "AI 正在生成，完整回复后再确认。";
  if (session.value?.preview != null) return "请先核对当前 AI 结果。";
  if (shooting.value) return "选中一句或一镜即可局部修改，正文保持不变。";
  if (stage.value === "script") return "可直接改字或选中一段让 AI 修改，已有拍摄稿会保留。";
  if (stage.value === "outline") return studio.value.outlineApproval && !outlineApproved.value
    ? "大纲有改动，请重新确认。已有设定、正文和拍摄稿会保留。" : "确认故事走向后，拆解人物、剧情和场景。";
  return !settings.value.length ? "先完善至少一项设定。" : "共 " + settings.value.length + " 项设定，确认后仍可修改。";
});
const stream = ref<{ key: string; text: string }>();
const streaming = computed(() => canAutoWrite.value && !stale.value && !composing.value && stream.value?.key === targetKey.value);
const text = computed(() => streaming.value ? stream.value!.text : target.value?.text || "");
const selection = ref({ start: 0, end: 0 });
const starter = [
  { label: "一句灵感", icon: IconBulb, hint: "我有一个想法，请先问我三个关键问题，我们一起打磨故事。我的想法是" },
  { label: "原创剧本", icon: IconSparkles, hint: "请写一份原创剧本大纲，包含主线、人物动机、关键转折、结局和分集节奏。题材和篇幅为" },
  { label: "小说改编", icon: IconBooks, hint: "请将以下小说改编为可拍摄的剧本大纲，保留核心人物关系与叙事逻辑。原文如下\n" },
  { label: "接续剧情", icon: IconArrowBackUp, hint: "请从现有剧情的结尾继续设计后续大纲，延续人物动机和未回收的伏笔。已有剧情如下\n" },
];
watch([ready, current, bookId], () => {
  if (!ready.value || !current.value || initialized === bookId.value) return;
  initialized = bookId.value;
  const hasManuscript = chapters.value.some(c => c.text.trim() || c.outline.trim());
  stage.value = outlineApproved.value ? settingsApproved.value ? "script" : "setting"
    : studio.value.outline.trim() || outlineInScript.value || !hasManuscript ? "outline" : "script";
  noteId.value = activeNotes.value[0]?.id ?? "";
  view.value = "edit";
  part.value = current.value.text || !current.value.outline ? "text" : "outline";
  keyWord.value = filter.value = "";
});
let initialized: string | undefined;
function savedRecovery(key: string) {
  const entry = studio.value.recoveries?.find(item => item.target === key);
  return entry ? { ...entry.data } : undefined;
}
watch(store.recoveryWarning, warning => { if (warning) ElMessage.warning(warning); });
watch(ready, loaded => {
  if (!loaded) return;
  for (const s of sessions.values()) {
    if (s.bookId === studio.value.bookId && !s.task && s.preview === null) s.recovery = savedRecovery(s.key);
  }
});
watch(targetKey, () => {
  selection.value = { start: 0, end: 0 };
  stream.value = undefined;
  if (!target.value || !targetKey.value) return;
  const key = targetKey.value;
  const history = studio.value.chats.filter(c => c.target === key).slice(-30).map(({ question, answer }) => ({ question, answer }));
  const cached = sessions.get(key);
  if (cached) {
    if (!cached.task) cached.history = history;
    return;
  }
  sessions.set(key, { ...target.value, key, history, recovery: savedRecovery(key), bookId: bookId.value, start: 0, end: 0, mode: "对话",
    config, instruction: "", message: "", preview: null, received: 0 });
});
watchEffect(() => {
  const s = session.value;
  if (s && !s.task && s.preview === null && target.value) Object.assign(s, target.value, selection.value);
});
function capture() {
  const field = editor.value;
  const original = target.value?.text;
  if (!field || original === undefined || streaming.value || composing.value) return;
  selection.value = {
    start: manuscriptOffset(original, field.selectionStart),
    end: manuscriptOffset(original, field.selectionEnd),
  };
  const s = session.value;
  if (field.selectionEnd > field.selectionStart && s && !s.task && s.preview === null) s.wholeDraft = false;
}
function clearRange() {
  const field = editor.value;
  field?.setSelectionRange(field.selectionEnd, field.selectionEnd);
  selection.value = { start: selection.value.end, end: selection.value.end };
  const s = session.value;
  if (s && !s.task && s.preview === null) s.wholeDraft = false;
}
function write(value: string, snapshot = "") {
  if (locked.value || !target.value || value === target.value.text) return;
  if (snapshot || streaming.value) store.preserve(targetKey.value, target.value.text, snapshot || "手动接管前");
  if (stage.value === "outline") studio.value.outline = value;
  else if (stage.value === "setting") {
    if (note.value) note.value.body = value;
    else {
      studio.value.notes.push({ id: "plotOverview", kind: "plot", title: "故事主线", body: value });
      noteId.value = "plotOverview";
    }
  }
  else if (shooting.value && current.value) {
    const scripts = studio.value.shootingScripts ??= {};
    const previous = shootingDraft.value;
    const source = previous?.text.trim() ? previous.source : originStamp.value;
    scripts[current.value.id] = { text: value, source };
  }
  else if (stage.value === "script" && current.value) current.value[part.value] = value;
}
const editableText = computed({ get: () => text.value, set: (value: string) => write(value) });
type Change = { start: number; end: number; text: string };
function locate(change: Omit<Change,"text">) {
  dialog.value = "";
  view.value = "edit";
  const original = target.value;
  void nextTick(() => {
    const field = editor.value;
    if (!original || !field || target.value?.id !== original.id || target.value.text !== original.text) return;
    const offset = (index: number) => original.text.slice(0, index).replace(/\r\n/g, "\n").length;
    field.focus();
    field.setSelectionRange(offset(change.start), offset(change.end));
    capture();
  });
}
function revise(change: Change, reason: string) {
  const original = target.value?.text;
  if (original === undefined || locked.value || change.start < 0 || change.end > original.length || change.start > change.end) return false;
  const revised = original.slice(0, change.start) + change.text + original.slice(change.end);
  write(revised, reason);
  if (target.value?.text !== revised) return false;
  const full = change.start === 0 && change.end === original.length;
  locate({ start: change.start, end: full ? 0 : change.start + change.text.length });
  return true;
}
function applySuggestion(change: Change) {
  const s = session.value;
  if (locked.value || !s || stale.value || composing.value || s.task || s.preview === null) return;
  const selected = s.mode !== conversionMode && s.end > s.start;
  const validRange = selected ? change.end === s.end && (change.start === s.start || change.start === s.end) : !localChat(s);
  if (!validRange || !revise(change, "采用" + s.mode + "前")) {
    s.message = "修改范围已变化，未写入。请重新选择要改的文字。";
    return;
  }
  if (shooting.value && shootingDraft.value && s.mode === conversionMode) shootingDraft.value.source = originStamp.value;
  s.preview = null;
  s.wholeDraft = false;
  s.message = selected ? "仅更新了选段，可从版本记录恢复。" : "已写入，可从版本记录恢复。";
}
function onChat(turn: {key:string; question:string; answer:string}) {
  if (!disposed && sessions.get(turn.key)?.bookId === bookId.value) store.addTurn(turn.key, turn.question, turn.answer);
}
function onRecovery(key: string, id: string, data?: WritingRecovery) {
  // 切换分集后后台请求仍属于原目标，不回写当前编辑器或会话。
  if (disposed || !ready.value || sessions.get(key)?.bookId !== bookId.value || studio.value.bookId !== bookId.value) return;
  store.saveRecovery(key, id, data);
}
function onDraft(change: Change & {key:string; done:boolean; autoWrite:boolean}) {
  if (disposed) return;
  if (change.done && stream.value?.key === change.key) stream.value = undefined;
  if (!change.autoWrite || !canAutoWrite.value || !change.text || change.key !== targetKey.value || stale.value || locked.value || composing.value || dialog.value) return;
  const s = session.value!;
  const value = s.text.slice(0,change.start) + change.text + s.text.slice(change.end);
  if (stage.value === "script" && part.value === "text" && looksLikeOutline(value)) {
    stream.value = undefined;
    if (change.done) s.message = "这份内容像全剧大纲，已保留为预览，正文未修改。";
    return;
  }
  if (!change.done) {
    stream.value = { key: change.key, text: value };
    return;
  }
  write(value, "对话改稿前");
  s.preview = null;
  s.wholeDraft = false;
  s.message = "已写入稿件，可在版本中查看原稿。";
  selection.value = { start: 0, end: 0 };
}
const composing = ref(false);
function insert(value: string) {
  const first = selection.value.start;
  const before = text.value.slice(0,first);
  const content = (before && !before.endsWith("\n") ? "\n" : "") + value;
  revise({ start: first, end: first, text: content }, "插入格式前");
}
function snapshot() {
  if (target.value?.text.trim()) store.preserve(targetKey.value, target.value.text, "手动存档");
}
function restore(value: string) {
  if (locked.value) return;
  write(value, "恢复版本前");
  selection.value = { start: 0, end: 0 };
  if (session.value && !session.value.task && session.value.preview === null) session.value.wholeDraft = false;
  if (shooting.value && shootingDraft.value) shootingDraft.value.source = "";
  dialog.value = "";
}
function prompt(hint: string) {
  const s = session.value;
  if (!s || s.task || s.preview !== null) return;
  hideDrawer();
  showChat.value = true;
  focused.value = false;
  s.mode = "对话";
  s.wholeDraft = false;
  s.instruction = [s.instruction, hint].filter(Boolean).join("\n");
  void nextTick(() => chatPane.value?.querySelector("textarea")?.focus());
}
function openLocalEdit() {
  if (session.value?.preview != null) {
    hideDrawer();
    showChat.value = true;
    focused.value = false;
    return;
  }
  prompt("");
}
function bookStatus(id: string) {
  const entries = [...sessions.values()].filter(session => session.bookId === id);
  return entries.some(session => session.task) ? "AI 写作中" : entries.some(session => session.preview !== null) ? "有预览"
    : entries.some(session => session.recovery) || (id === studio.value.bookId && studio.value.recoveries?.length) ? "待继续" : "";
}
function status(id: string) {
  const key = JSON.stringify([bookId.value, id]);
  const s = sessions.get(key);
  return s?.task ? "生成中" : s?.preview != null ? "待核对" : s?.recovery || studio.value.recoveries?.some(item => item.target === key) ? "待继续" : "";
}

function confirmSource() {
  if (shootingDraft.value && sourceReady.value && !locked.value) shootingDraft.value.source = originStamp.value;
}
function approveStage() {
  if (!canApprove.value) return;
  if (stage.value === "outline") {
    studio.value.outlineApproval = outlineStamp.value;
    switchStage("setting");
  } else if (stage.value === "setting") {
    studio.value.settingsApproval = settingsStamp.value;
    // 旧版误放在正文里的总纲保留原样，优先从空白集起稿。
    if (outlineInScript.value) {
      const blank = chapters.value.find(row => !row.text.trim());
      if (blank) currentId.value = blank.id;
    }
    switchStage("script");
  }
  save();
}
function switchStage(next: WritingStage) {
  if (locked.value) return;
  showBin.value = false;
  hideDrawer();
  if (compactChat.value) showChat.value = false;
  stage.value = next;
  view.value = "edit";
  keyWord.value = "";
  filter.value = "";
  if (next === "setting" && !note.value) noteId.value = activeNotes.value[0]?.id ?? "";
  if (next === "script") part.value = "text";
  if (next === "shooting" && !compactChat.value) showChat.value = true;
  revealCurrent();
}
function select(id: string) {
  if (locked.value) return;
  currentId.value = id;
  if (shooting.value) return switchStage("shooting");
  switchStage("script");
  if (!current.value?.text && current.value?.outline) part.value = "outline";
}
function openNote(id: string) {
  if (locked.value) return;
  noteId.value = id;
  switchStage("setting");
}
function addNote(type: NoteKind) {
  if (locked.value) return;
  const newNote: StudioNote = { id: crypto.randomUUID(), kind: type, title: "新" + noteLabels[type], body: "" };
  if (type === "memory" || type === "clue" || type === "event") newNote.chapterId = currentId.value;
  studio.value.notes.push(newNote);
  openNote(newNote.id);
  void nextTick(() => heading.value?.select());
}
function addSettings(changes: StudioNote[]) {
  if (locked.value) return;
  for (const change of changes) {
    const existing = studio.value.notes.findIndex(n => n.id === change.id);
    if (existing === -1) studio.value.notes.push(change);
    else {
      store.preserve(JSON.stringify([bookId.value, "note/" + change.id]), studio.value.notes[existing].body, "更新设定前");
      studio.value.notes[existing] = change;
    }
  }
  dialog.value = "";
  if (changes.length) openNote(changes[0].id);
}
function resize(event: PointerEvent, left: boolean) {
  if (event.button !== 0) return;
  const grip = event.currentTarget as HTMLElement;
  grip.setPointerCapture(event.pointerId);
  const x = event.clientX, original = left ? leftWidth.value : rightWidth.value;
  grip.onpointermove = e => {
    const dx = e.clientX - x;
    if (left) leftWidth.value = Math.max(205, Math.min(440, original + dx));
    else rightWidth.value = Math.max(320, Math.min(670, original - dx));
  };
  grip.onlostpointercapture = () => { grip.onpointermove = null; grip.onlostpointercapture = null; };
}
const chapterText = (row: Chapter) => {
  const shootingText = studio.value.shootingScripts?.[row.id]?.text;
  return [row.title, row.outline && "分集大纲\n" + row.outline, row.text,
    shootingText && "拍摄剧本\n" + shootingText].filter(Boolean).join("\n\n");
};
function downloadStudio() {
  const link = document.createElement("a");
  link.download = "writingStudio.json";
  link.href = URL.createObjectURL(new Blob([JSON.stringify(studio.value)], { type: "application/json" }));
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function downloadAll() {
  const active = new Set(chapters.value.map(row => row.id));
  downloadDraft(bookName.value || "编剧资料", [studio.value.outline, ...studio.value.notes.filter(n => !n.chapterId || active.has(n.chapterId)).map(n =>
    [noteLabels[n.kind] + " · " + n.title, n.from, n.to, n.body].filter(Boolean).join("\n")), ...chapters.value.map(chapterText)].filter(Boolean).join("\n\n"));
}
async function switchBook() {
  if (locked.value) return;
  switching.value = true;
  try {
    await saveWriting("leave");
    if (store.dirty.value || dirty.value) throw Error("稿件仍在保存，请稍后重试。");
    if (props.active && !disposed) await choose();
  } catch (error) { report(error); }
  finally { switching.value = false; }
}
async function newBook() {
  if (!projectName.value.trim() || loading.value) return;
  await choose({ name: projectName.value.trim(), kind: kind.value });
  if (!choosing.value) projectName.value = "";
}
function revealCurrent() {
  void nextTick(() => catalog.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }));
}
function splitProblem(row: Chapter) {
  if (conflict.value || issue.value) return issue.value || problem.value || "请先重新载入稿件。";
  if (outlineInScript.value) return "这份正文像全剧大纲，请先核对导入位置。自动拆分仅处理分集正文。";
  for (const prefix of ["text/", "outline/", "shooting/"]) {
    const session = sessions.get(JSON.stringify([bookId.value, prefix + row.id]));
    if (session?.task || session?.preview != null) return "本集还有 AI 任务或待核对的改稿，请处理后再拆分。";
  }
  return "";
}
function openSplit() {
  if (locked.value || !current.value?.text.trim()) return;
  const reason = splitProblem(current.value);
  if (reason) return ElMessage.warning(reason);
  dialog.value = "split";
}
async function applySplit(original: Chapter, parts: SplitDraft[]) {
  const row = current.value;
  if (!row || locked.value) throw Error("正在切换或保存稿件，请稍后再试。");
  const verifySource = () => {
    if (disposed || !props.active || dialog.value !== "split" || row !== current.value || row.id !== original.id
      || row.title !== original.title || row.text !== original.text || row.outline !== original.outline) throw Error("正文已变化，请重新核对。");
    const reason = splitProblem(row);
    if (reason) throw Error(reason);
  };
  verifySource();
  splitting.value = true;
  try {
    await saveWriting();
    await verifyChapter(row);
    verifySource();
    store.preserve(JSON.stringify([bookId.value, "text/" + row.id]), row.text, "拆分前 · " + row.title);
    await store.flush();
    verifySource();
    await splitChapter(row, parts);
  } finally { splitting.value = false; }
  if (disposed) return;
  dialog.value = "";
  selection.value = { start: 0, end: 0 };
  switchStage("script");
  ElMessage.success("已拆分为 " + parts.length + " 篇，原稿可在第一篇的版本记录中查看。");
}
function toggleBin() {
  if (locked.value) return;
  showBin.value = !showBin.value;
  keyWord.value = "";
  if (!showBin.value) revealCurrent();
}
async function changeDirectory(action: "archive" | "restore", row: { id: string; title: string }) {
  if (locked.value || composing.value || dialog.value) return;
  if (conflict.value || issue.value) return ElMessage.warning(problem.value || issue.value || "请先重新载入稿件。");
  const removing = action === "archive";
  const book = bookId.value;
  const label = row.title || "未命名";
  if (removing && chapters.value.length < 2) return ElMessage.warning("请至少保留一集。");
  const pendingEdit = () => ["text/", "outline/", "shooting/"].some(prefix => {
    const s = sessions.get(JSON.stringify([book, prefix + row.id]));
    return s?.task || s?.preview != null;
  });
  if (pendingEdit()) return ElMessage.warning("请先结束本集的 AI 任务并核对待处理的改稿。");
  changingDirectory.value = true;
  try {
    if (removing) {
      const confirmed = await ElMessageBox.confirm(
        "将「" + label + "」移入分集回收站？正文、分集大纲和拍摄稿都可以恢复。已送入画布或故事板的内容会保留。",
        "移入回收站", { confirmButtonText: "移入回收站", cancelButtonText: "取消", type: "warning" },
      ).then(() => true, () => false);
      if (!confirmed) return;
    }
    await saveWriting();
    if (disposed || !props.active || book !== bookId.value) return;
    if (pendingEdit() || !(removing ? chapters.value : archived.value).some(item => item === row)) {
      throw Error("目录已变化，请核对后重试。");
    }
    await moveChapter(action, row.id);
  } catch (error) { if (!disposed) report(error); return; }
  finally { changingDirectory.value = false; }
  showBin.value = false;
  keyWord.value = "";
  selection.value = { start: 0, end: 0 };
  if (!removing) select(row.id);
  else revealCurrent();
  ElMessage.success(removing ? "已移入分集回收站，可在目录下方恢复" : "已恢复「" + label + "」");
}
function create() {
  try {
    const occupied = new Set([...chapters.value, ...archived.value].map(row => row.title.match(/^\s*第\s*(\d+)\s*集/)?.[1]).map(Number));
    let number = chapters.value.length + 1;
    while (occupied.has(number)) number++;
    append([{ title: "第 " + number + " 集", outline: "", text: "" }]);
    switchStage("script");
    void nextTick(() => heading.value?.select());
  } catch (error) { report(error); }
}
function report(error: unknown) { ElMessage.error(error instanceof Error ? error.message : "写作操作失败"); }
function save() { void saveWriting().catch(report); }
async function reloadStudio() {
  if (store.dirty.value && !await ElMessageBox.confirm("重新读取成功后会放弃编剧资料中尚未保存的修改，请先备份编剧资料。", "重新读取设定", {
    confirmButtonText: "放弃更改并载入", cancelButtonText: "取消", type: "warning",
  }).then(() => true, () => false)) return;
  await store.reload();
}
async function reload() {
  if (writingBusy() || locked.value) return ElMessage.warning("请等待当前任务结束，或先停止生成。");
  if ((dirty.value || store.dirty.value) && !await ElMessageBox.confirm("重新载入会放弃当前未保存的更改。请先下载全部文稿备份。", "重新载入文稿", {
    confirmButtonText: "放弃更改并载入", cancelButtonText: "取消", type: "warning",
  }).then(() => true, () => false)) return;
  switching.value = true;
  try {
    if (issue.value) {
      await store.reload();
      if (issue.value || !ready.value) return;
    }
    await load();
  } finally { switching.value = false; }
}
async function readFile() {
  const file = localFile.value?.files?.[0];
  if (localFile.value) localFile.value.value = "";
  if (!file || locked.value || !props.active) return;
  importing.value = true;
  try {
    const draft = await readLocalDraft(file);
    if (disposed || !props.active) return;
    pendingImport.value = { draft, correction: false };
    dialog.value = "import";
  } catch (error) { if (!disposed) report(error); }
  finally { importing.value = false; }
}
function copyOutline() {
  if (!current.value || locked.value) return;
  pendingImport.value = { draft: { ...current.value }, correction: true };
  dialog.value = "import";
}
watch(dialog, value => { if (value !== "import") pendingImport.value = undefined; });
async function acceptImport(destination: ImportDestination, merge: boolean, previewSplit: boolean) {
  const pending = pendingImport.value;
  if (!pending || locked.value || !current.value || !props.active) return;
  const { draft } = pending;
  const title = draft.title.slice(0, 120) || "未命名";
  try {
    if (destination === "script") {
      append([{ ...draft, title }], !writingBusy() && !current.value.text && !current.value.outline && !studio.value.notes.length);
      switchStage("script");
    } else if (destination === "setting") {
      const id = crypto.randomUUID();
      studio.value.notes.push({ id, title, kind: "plot", body: draft.text });
      openNote(id);
    } else {
      const id = destination === "outline" ? "outline" : "outline/" + current.value.id;
      const targetSession = sessions.get(JSON.stringify([bookId.value, id]));
      if (targetSession?.task || targetSession?.preview != null) {
        ElMessage.warning("大纲仍在生成或有待核对的预览，请先处理后再导入。");
        return;
      }
      switchStage(destination === "outline" ? "outline" : "script");
      if (destination === "episodeOutline") part.value = "outline";
      const before = target.value!.text;
      write(merge ? before.trimEnd() + "\n\n" + draft.text : draft.text, "导入大纲前");
      selection.value = { start: 0, end: 0 };
    }
    dialog.value = "";
    importing.value = true;
    await saveWriting();
    if (destination === "script" && previewSplit && !disposed && props.active && current.value?.text === draft.text) {
      importing.value = false;
      openSplit();
    }
    if (!disposed) ElMessage.success(pending.correction ? "已复制到剧本大纲，原正文保留。" : "已导入" + target.value?.title);
  } catch (error) { if (!disposed) report(error); }
  finally { importing.value = false; }
}

// 不同项目的第一集通常都叫 ep_001，关联节点时把项目也纳入标识。
async function chapterKey(project: string, episode: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([project, episode]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
}

async function readBoard() {
  const sourceId = "shooting-" + await chapterKey(bookId.value, currentId.value);
  if (disposed || !props.active || !shooting.value) throw Error("写作稿已切换。");
  return props.readWritingBoard(props.directory, sourceId);
}
async function send(production: WritingProduction, script: boolean) {
  const row = current.value;
  const output = productionChapter.value;
  const fromShooting = shooting.value;
  if (locked.value || !row || !output || (script && !output.text.trim())) return;
  sending.value = true;
  sendMessage.value = "";
  const results: string[] = [];
  try {
    await saveWriting();
    if (script || writingHost) await verifyChapter(row);
    if (script && fromShooting || production.notes.length || production.outline.trim()) await store.verifyStudio();
    if (script && fromShooting) {
      if (scriptChanged.value || shootingDraft.value?.text !== output.text) throw Error("请核对本集最新的拍摄剧本后再送入。");
    }
    if (disposed || !props.active || current.value?.id !== row.id) return;
    if (production.assets || production.handbook) {
      try { results.push(await props.syncProduction(props.directory, production)); }
      catch (error) { results.push(error instanceof Error ? error.message : "同步失败"); }
    }
    if (script && !disposed && props.active) {
      const key = bookId.value || fromShooting ? await chapterKey(bookId.value, row.id) : row.id;
      const id = fromShooting ? "shooting-" + key : key;
      await props.sendChapter(props.directory, { ...output, id, title: output.title.trim() || "未命名" }, production);
      dialog.value = "";
      if (results.length) ElMessage.info(results.join(" · "));
    }
  } catch (error) {
    results.push(error instanceof Error ? error.message : "交接失败");
    if (dialog.value !== "production" || !props.active) ElMessage.error(results.join(" · "));
  }
  finally { sending.value = false; sendMessage.value = results.join(" · "); }
}
watch(() => props.active, active => {
  if (!active) dialog.value = "";
  if (active && !writingBusy() && !locked.value && !dirty.value && !choosing.value) void load();
});
function refreshBook() {
  if (!document.hidden && !dialog.value && !writingBusy() && writingHost && props.active && !locked.value && !dirty.value && !choosing.value && bookId.value) void load();
}
function bookChanged(event: MessageEvent) {
  if (!writingHost || event.origin !== writingHost || event.source !== window.parent) return;
  if (event.data?.type !== "lum:writingBookChanged" || event.data.projectId !== bookId.value) return;
  // 输入法组词期间 v-model 还未标脏，不能用其他窗口的稿件替换输入框。
  if (document.hasFocus() && (document.activeElement === editor.value || document.activeElement === heading.value)) return;
  refreshBook();
}
function writingBusy() {
  return [...sessions.values()].some(session => !!session.task);
}
async function saveWriting(reason?: "leave") {
  if (reason === "leave" && changingDirectory.value) throw Object.assign(Error("正在处理分集回收站，请稍候。"), { name: "WorkspaceTaskRunning" });
  if (reason === "leave" && splitting.value) throw Object.assign(Error("正在保存拆分结果，请稍候。"), { name: "WorkspaceTaskRunning" });
  if (reason === "leave" && writingBusy()) throw Object.assign(Error("请在当前稿件等待 AI 完成或停止生成。"), { name: "WorkspaceTaskRunning" });
  await Promise.all([flushSave(), store.flush()]);
  if (reason === "leave" && writingBusy()) throw Object.assign(Error("AI 写作仍在生成，请先等待完成或在对应章节停止。"), { name: "WorkspaceTaskRunning" });
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (!writingBusy() && !splitting.value && !changingDirectory.value && !store.dirty.value) return;
  event.preventDefault();
  event.returnValue = true;
}
window.addEventListener("beforeunload", beforeUnload);
window.addEventListener("message", bookChanged);
document.addEventListener("visibilitychange", refreshBook);
onScopeDispose(() => {
  disposed = true;
  for (const s of sessions.values()) s.task?.abort();
  window.removeEventListener("beforeunload", beforeUnload);
  window.removeEventListener("message", bookChanged);
  document.removeEventListener("visibilitychange", refreshBook);
});
defineExpose({ flushSave: saveWriting });

</script>

<style scoped lang="scss" src="./writingPanel.scss"></style>
