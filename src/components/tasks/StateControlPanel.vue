<script setup>
import { ref, watch } from 'vue'
import AppIcon from '../common/AppIcon.vue'

const props = defineProps({
  state: { type: Object, required: true }
})

const lessonReason = ref('')
const exceptionType = ref('数据异常')
const shareReason = ref('调整展示内容')
const exceptionTypeOptions = ['数据异常', '素材缺失', '权限异常', '外部服务异常']

watch(() => props.state.activeTask.id, () => {
  lessonReason.value = ''
  exceptionType.value = '数据异常'
  shareReason.value = '调整展示内容'
})

const changeLesson = (action) => {
  if (props.state.transitionLesson(action, lessonReason.value, exceptionType.value)) lessonReason.value = ''
}
</script>

<template>
  <section class="state-control">
    <article class="state-card">
      <div class="mini-head">
        <span>课次状态机</span>
        <strong>{{ state.activeTask.status }}</strong>
      </div>
      <div class="lesson-source-meta">
        <span>数据来源</span>
        <strong>{{ state.activeTask.importedFrom }}</strong>
      </div>
      <label v-if="['待处理', '处理中'].includes(state.activeTask.status)">
        异常类型
        <AdaptiveSelect v-model="exceptionType" :options="exceptionTypeOptions" />
      </label>
      <label>
        变更原因
        <input v-model="lessonReason" placeholder="异常、恢复或重开原因（必填）" />
      </label>
      <div class="button-pair">
        <button v-if="state.activeTask.status === '待处理'" class="primary" @click="changeLesson('start')"><AppIcon name="play" :size="15" />开始处理</button>
        <button v-if="['待处理', '处理中'].includes(state.activeTask.status)" class="ghost" @click="changeLesson('exception')"><AppIcon name="warning" :size="15" />标记异常</button>
        <button v-if="state.activeTask.status === '异常'" class="primary" @click="changeLesson('recover')"><AppIcon name="retry" :size="15" />恢复处理</button>
        <button v-if="['已完成', '无人到课'].includes(state.activeTask.status) && state.isAdmin" class="secondary" @click="changeLesson('reopen')"><AppIcon name="retry" :size="15" />管理员重开</button>
      </div>
      <small v-if="state.activeTask.exceptionReason">最近异常：{{ state.activeTask.exceptionType }} · {{ state.activeTask.exceptionReason }}</small>
    </article>

    <article class="state-card">
      <div class="mini-head">
        <span>家长展示页</span>
        <strong>{{ state.sharePage.status }} · V{{ state.sharePage.status === '草稿' ? state.sharePage.draftVersion : state.sharePage.publishedVersion }}</strong>
      </div>
      <span>已发布版本：{{ state.sharePage.publishedVersion || '无' }}</span>
      <label>
        状态变更说明
        <input v-model="shareReason" placeholder="新草稿或撤销原因" />
      </label>
      <div class="button-pair">
        <button v-if="state.sharePage.status === '已发布'" class="secondary" @click="state.saveShareDraft(shareReason)"><AppIcon name="save" :size="15" />保存新草稿</button>
        <button v-if="state.sharePage.status !== '已失效'" class="primary" :disabled="state.isProcessing" @click="state.generateSharePages"><AppIcon name="send" :size="15" />{{ state.sharePage.publishedVersion ? '发布新版本' : '首次发布' }}</button>
        <button v-if="state.isAdmin && state.sharePage.publishedSnapshot && state.sharePage.status !== '已失效'" class="ghost" @click="state.revokeSharePage(shareReason)"><AppIcon name="close" :size="15" />撤销链接</button>
      </div>
      <small v-if="state.sharePage.revokedReason">撤销原因：{{ state.sharePage.revokedReason }}</small>
    </article>

    <article class="state-card audit-card">
      <div class="mini-head">
        <span>状态变更审计</span>
        <strong>{{ state.lessonStatusLogs.length }} 条</strong>
      </div>
      <div v-if="!state.lessonStatusLogs.length" class="audit-empty">尚无状态变更记录</div>
      <div v-for="log in state.lessonStatusLogs.slice(0, 6)" :key="log.id" class="audit-row">
        <strong>{{ log.objectType }}：{{ log.before }} → {{ log.after }}</strong>
        <span>{{ log.operator }} · {{ log.time }} · {{ log.source }}</span>
        <small>{{ log.reason }}</small>
      </div>
    </article>
  </section>
</template>
