<script setup>
import SkeletonList from '../components/common/SkeletonList.vue'
import { computed, ref, watch } from 'vue'
import AppIcon from '../components/common/AppIcon.vue'
import PageHead from '../components/layout/PageHead.vue'
import TaskList from '../components/tasks/TaskList.vue'
import TaskWizard from '../components/tasks/TaskWizard.vue'
import { sameId } from '../services/mappers'

const props = defineProps({
  state: {
    type: Object,
    required: true
  },
  workspaceLaunch: {
    type: Object,
    default: null
  },
  groupLabel: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['navigate', 'backToGroup', 'backToSource', 'openTask'])

const workspaceOpen = ref(false)
const workspaceLoading = ref(false)
const workspaceSource = computed(() => props.workspaceLaunch?.source || 'today')
const todayTasks = computed(() => {
  const matched = props.state.visibleTasks.filter((task) => task.dateValue === props.state.latestLessonDate)
  return matched.length ? matched : props.state.visibleTasks
})
const unfinishedTasks = computed(() => todayTasks.value.filter((task) => !['已完成', '无人到课'].includes(task.status)))
const completedTasks = computed(() => todayTasks.value.filter((task) => task.status === '已完成'))
const noAttendanceTasks = computed(() => todayTasks.value.filter((task) => task.status === '无人到课'))
const nextTask = computed(() => unfinishedTasks.value[0] || todayTasks.value[0])

const openTask = (task) => {
  emit('openTask', task)
}

watch(() => props.workspaceLaunch, (launch) => {
  workspaceOpen.value = Boolean(launch?.ready)
  workspaceLoading.value = Boolean(launch && !launch.ready)
}, { immediate: true })

const backFromWorkspace = () => {
  emit('backToSource', workspaceSource.value)
}

// 加载新建临时课弹窗所需的基础数据与关联课程列表（避免在模板中直接引用全局 Promise）。
const loadTaskReferences = () => Promise.all([
  props.state.ensurePageData?.('tasks'),
  props.state.loadMasterData?.('courseCategories', { archiveState: 'ACTIVE', force: false })
])
</script>

<template>
  <template v-if="!workspaceOpen">
    <button v-if="groupLabel" class="module-back-link" type="button" @click="$emit('backToGroup')"><AppIcon name="back" :size="16" />返回{{ groupLabel }}</button>
    <PageHead :title="`${state.currentUser?.name || '老师'}，今天辛苦了`" />
    <SkeletonList v-if="workspaceLoading" :rows="2" />
    <section v-if="!state.isAdmin && !state.currentUser?.teacherLinked" class="notice-box" role="alert">
      <strong>账号未关联老师档案，请联系管理员</strong>
    </section>
    <section class="today-hero">
      <div>
        <span>今日课后</span>
        <h2 v-if="unfinishedTasks.length">还有 {{ unfinishedTasks.length }} 节课没做完</h2>
        <h2 v-else>今天的课后工作都完成了</h2>
      </div>
      <button v-if="nextTask" class="primary hero-action" @click="openTask(nextTask)">
        <AppIcon name="play" :size="16" />
        {{ state.progressForTask(nextTask) ? '继续处理' : '开始处理' }}
        <small>{{ nextTask.time }} · {{ nextTask.className || state.classes.find((item) => sameId(item.id, nextTask.classId))?.name }}</small>
      </button>
    </section>
    <div class="today-summary">
      <article><strong>{{ todayTasks.length }}</strong><span>今日课次</span></article>
      <article><strong>{{ completedTasks.length }}</strong><span>已完成</span></article>
      <article v-if="noAttendanceTasks.length"><strong>{{ noAttendanceTasks.length }}</strong><span>无人到课</span></article>
    </div>
    <TaskList
      class="today-task-list"
      :tasks="todayTasks"
      :active-task-id="state.activeTaskId"
      :classes="state.classes"
      :course-categories="state.courseCategories"
      :courses="state.courses"
      :teachers="state.teachers"
      :students="state.students"
      :load-references="loadTaskReferences"
      :progress-for-task="state.progressForTask"
      @select-task="openTask"
      @add-lesson="state.addLesson"
    />
  </template>

  <template v-else>
    <div class="focus-breadcrumb">
      <button class="back-link" @click="backFromWorkspace"><AppIcon name="back" :size="16" />返回{{ workspaceSource === 'schedule' ? '课表' : '今日课后' }}</button>
    </div>
    <div class="focus-layout">
      <TaskWizard :state="state" @back="backFromWorkspace" @navigate="emit('navigate', $event)" />
    </div>
  </template>
</template>
