<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMobileMedia } from '../composables/useMobileMedia'
import { navigateUp } from '../services/backLayers'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/common/AppIcon.vue'
import BusyOverlay from '../components/layout/BusyOverlay.vue'
import SidebarNav from '../components/layout/SidebarNav.vue'
import TodoCenterDrawer from '../components/layout/TodoCenterDrawer.vue'
import UserMenu from '../components/layout/UserMenu.vue'
import { navGroups } from '../data/navigation'
import ArchiveQueryView from './ArchiveQueryView.vue'
import AccountManagementView from './AccountManagementView.vue'
import CampusManagementView from './CampusManagementView.vue'
import CoursewareLibraryView from './CoursewareLibraryView.vue'
import ImportCenterView from './ImportCenterView.vue'
import ExtraTasksView from './ExtraTasksView.vue'
import MasterDataView from './MasterDataView.vue'
import ModuleHubView from './ModuleHubView.vue'
import PermissionResourcesView from './PermissionResourcesView.vue'
import ProductionCenterView from './ProductionCenterView.vue'
import RoleManagementView from './RoleManagementView.vue'
import ScheduleView from './ScheduleView.vue'
import SupervisionBoardView from './SupervisionBoardView.vue'
import SystemSettingsView from './SystemSettingsView.vue'
import TasksView from './TasksView.vue'
import TemplatesView from './TemplatesView.vue'
import {
  HOME_ROUTE_PATH,
  NAV_ROUTE_PATHS,
  groupPathFor,
  navPathFor,
  taskRouteLocation
} from '../routerPaths.js'

const props = defineProps({
  state: {
    type: Object,
    required: true
  }
})

const route = useRoute()
const router = useRouter()
const state = props.state
const showTodoCenter = ref(false)
const productionHandoff = ref(null)
const isMobileApp = ref(false)
const routeTaskKey = ref('')
const workspaceReadyTaskKey = ref('')
let workspaceRequestSequence = 0
const themeOptions = [
  { id: 'studio', label: '深海奶白', colorScheme: 'light' },
  { id: 'day', label: '清爽日间', colorScheme: 'light' },
  { id: 'night', label: '翡翠夜间', colorScheme: 'dark' },
  { id: 'rose', label: '甜酷玫粉', colorScheme: 'dark' },
  { id: 'gold', label: '午夜鎏金', colorScheme: 'dark' }
]
const themeFor = (value) => themeOptions.find((theme) => theme.id === String(value || ''))
const themeIdFor = (value) => themeFor(value)?.id || ''
const savedTheme = typeof window !== 'undefined' ? window.localStorage.getItem('children-art-theme') : ''
const activeTheme = ref(themeIdFor(state.uiTheme) || themeIdFor(savedTheme) || 'studio')

const routeMode = computed(() => String(route.meta.viewMode || 'home'))
const activeNav = computed(() => String(route.meta.navId || ''))
const activeGroupId = computed(() => String(route.meta.groupId || 'afterClass'))
const activeImportType = computed(() => String(route.query.type || '综合课表'))
const workspaceLaunch = computed(() => {
  if (route.name !== 'workspace-task') return null
  const lessonId = String(route.params.lessonId || '')
  if (!lessonId) return null
  const ready = workspaceReadyTaskKey.value === lessonId
  return {
    source: route.query.source === 'schedule' ? 'schedule' : 'today',
    lessonId,
    ready,
    token: `route:${lessonId}:${ready ? 'ready' : 'loading'}`
  }
})

const filteredNavGroups = computed(() =>
  navGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !(state.visibleNavItems || []).includes(item.id))
    }))
    .filter((group) => group.items.length)
)
const visibleNavIds = computed(() => filteredNavGroups.value.flatMap((group) => group.items.map((item) => item.id)))
const activeGroup = computed(() =>
  filteredNavGroups.value.find((group) => group.id === activeGroupId.value) || filteredNavGroups.value[0]
)
// 各业务子页面自身已在工具栏顶部渲染“返回所属分组”按钮，这里仅对未内置返回按钮的页面由外壳兜底展示。
const navIdsWithLocalBack = new Set(['schedule', 'tasks', 'supervision', 'production', 'archives', 'teachers', 'students', 'classes', 'courseCategories', 'courses', 'courseware', 'externalLinks', 'extraTasks', 'campuses', 'templates', 'accountManagement', 'roleManagement', 'permissionResources', 'settings'])
const showActivePage = computed(() => Boolean(activeNav.value && (!isMobileApp.value || routeMode.value === 'page')))
const showModuleBack = computed(() => Boolean(showActivePage.value && !navIdsWithLocalBack.has(activeNav.value)))
const shellError = computed(() => state.pageErrors?.shell || '')
const activePageError = computed(() => state.pageErrors?.[activeNav.value] || '')
const mobileGroupEntries = computed(() =>
  filteredNavGroups.value.map((group) => ({
    id: group.id,
    label: group.label,
    description: group.description,
    mark: group.mark || group.label.slice(0, 1),
    icon: group.icon
  }))
)

const listValue = (value) => Array.isArray(value) ? value : Array.isArray(value?.value) ? value.value : []
const inboxLessons = computed(() => listValue(state.visibleInboxLessons))
const pendingCount = computed(() => inboxLessons.value.filter((task) => !['已完成', '无人到课'].includes(task.status)).length)
const wecomPendingCount = computed(() => listValue(state.wecomSendTasks).filter((task) => ['待绑定家长群', '待老师确认发送', '发送失败'].includes(task.status)).length)
const cloudIssueCount = computed(() => listValue(state.cloudArchiveTodos).filter((job) => job.statusCode === 'FAILED' || job.status === '同步失败').length)
const reviewPendingCount = computed(() => state.canQualityReview
  ? listValue(state.pendingReviewQueue).filter((review) => ['待评分', '已退回'].includes(review.status)).length
  : 0)
const todoCount = computed(() => pendingCount.value + wecomPendingCount.value + cloudIssueCount.value + reviewPendingCount.value)

const openGroup = (groupId) => {
  productionHandoff.value = null
  showTodoCenter.value = false
  void router.push(groupPathFor(groupId))
}

const openNav = (target, { query = {}, preserveHandoff = false } = {}) => {
  if (!preserveHandoff) productionHandoff.value = null
  showTodoCenter.value = false
  void router.push({ path: navPathFor(target), query })
}

const retryActivePage = async () => {
  if (!activeNav.value) return
  try {
    await state.ensurePageData?.(activeNav.value, { force: true })
  } catch { /* 页面错误区域负责展示失败状态。 */ }
}

const retryShell = async () => {
  try {
    await state.loadShellData?.({ force: true })
  } catch { /* 页面错误区域负责展示失败状态。 */ }
}

const returnToGroup = () => {
  productionHandoff.value = null
  void navigateUp(router, groupPathFor(activeGroup.value?.id || activeGroupId.value))
}

const returnToMobileGroups = () => {
  productionHandoff.value = null
  void navigateUp(router, HOME_ROUTE_PATH)
}

const openImportCenter = (type = '综合课表') => {
  productionHandoff.value = null
  showTodoCenter.value = false
  void router.push({ path: NAV_ROUTE_PATHS.imports, query: { type } })
}

const handleNavigate = (target) => {
  openNav(target)
}

const openProductionCenter = (payload) => {
  productionHandoff.value = payload
  openNav('production', { preserveHandoff: true })
}

const launchTaskWorkspace = (task, source = 'today') => {
  if (!task?.id) return
  void router.push(taskRouteLocation(task.id, source))
}

const selectTodoTask = (task) => launchTaskWorkspace(task, 'today')
const openScheduleTask = (task) => launchTaskWorkspace(task, 'schedule')
const switchCampus = async (campusId) => {
  const switched = await state.switchCampus?.(campusId)
  if (!switched) return
  if (route.name === 'workspace-task') {
    await router.replace(NAV_ROUTE_PATHS.tasks)
  }
  if (activeNav.value) {
    try {
      await state.ensurePageData?.(activeNav.value, { force: true })
      if (activeNav.value === 'accountManagement') {
        await state.loadIdentityUsers?.({ page: 1 })
      }
    } catch { /* 页面错误区域负责展示失败状态。 */ }
  }
}
const exitTaskWorkspace = (source) => {
  void navigateUp(router, source === 'schedule' ? NAV_ROUTE_PATHS.schedule : NAV_ROUTE_PATHS.tasks)
}

const flushTaskDraftsBeforeNavigation = async (lessonId) => {
  if (!lessonId) return true
  if (state.hasActiveFileUploads) {
    state.notify?.('文件仍在上传，请等待完成后再离开课次')
    return false
  }
  let saved = true
  if (typeof state.flushShareDraft === 'function') {
    try {
      saved = await state.flushShareDraft(lessonId, {
        reason: '离开课次工作台前自动保存课后任务',
        notifyOnError: false
      })
    } catch {
      saved = false
    }
  }
  if (typeof state.flushTotalFeedback === 'function') {
    try {
      const totalFeedbackSaved = await state.flushTotalFeedback()
      if (!totalFeedbackSaved) {
        saved = false
      }
    } catch {
      saved = false
    }
  }
  if (typeof state.flushAttendance === 'function') {
    try {
      const attendanceSaved = await state.flushAttendance(lessonId, { notifyOnError: false })
      if (!attendanceSaved) {
        saved = false
      }
    } catch {
      saved = false
    }
  }
  if (state.hasActiveFileUploads) {
    state.notify?.('文件仍在上传，请等待完成后再离开课次')
    return false
  }
  return saved
}

const blockWorkspaceNavigationDuringUpload = () => {
  if (!state.hasActiveFileUploads) return false
  state.notify?.('文件仍在上传，请等待完成后再离开课次')
  return true
}

const applyTheme = (theme) => {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = themeFor(theme)?.colorScheme || 'light'
}

const ensureTaskFromRoute = async () => {
  const requestSequence = ++workspaceRequestSequence
  if (route.name !== 'workspace-task' || !state.isLoggedIn) {
    routeTaskKey.value = ''
    workspaceReadyTaskKey.value = ''
    return
  }
  const lessonId = String(route.params.lessonId || '')
  if (!lessonId) {
    routeTaskKey.value = ''
    workspaceReadyTaskKey.value = ''
    return
  }
  if (routeTaskKey.value === lessonId && workspaceReadyTaskKey.value === lessonId) return
  routeTaskKey.value = lessonId
  workspaceReadyTaskKey.value = ''
  try {
    const selected = await state.selectTaskById?.(lessonId)
    if (requestSequence !== workspaceRequestSequence
      || route.name !== 'workspace-task'
      || String(route.params.lessonId || '') !== lessonId) return
    if (!selected) {
      workspaceReadyTaskKey.value = ''
      await router.replace(NAV_ROUTE_PATHS.tasks)
      return
    }
    workspaceReadyTaskKey.value = lessonId
  } catch (error) {
    if (requestSequence !== workspaceRequestSequence
      || route.name !== 'workspace-task'
      || String(route.params.lessonId || '') !== lessonId) return
    state.notify?.(error?.message || '课次加载失败，请稍后重试')
    workspaceReadyTaskKey.value = ''
    await router.replace(NAV_ROUTE_PATHS.tasks)
  }
}

// 写入、上传、归档由当前页面驱动，中途离开会丢失结果，关闭标签页前让浏览器二次确认。
// AI 生成任务由后端 Worker 执行，离开页面不会中断，只需要提示老师可以稍后回来查看。
const ACTIVE_JOB_STATUSES = new Set(['QUEUED', 'RUNNING', 'PROCESSING'])
const activeJobCount = computed(() => Object.values(state.jobProgress || {})
  .filter((job) => ACTIVE_JOB_STATUSES.has(String(job?.status || '').toUpperCase())).length)
const hasUnfinishedWork = computed(() => Boolean(
  state.isProcessing
  || state.archiveRunState?.phase === 'running'
))
const confirmBeforeUnload = (event) => {
  if (!hasUnfinishedWork.value) return
  event.preventDefault()
  event.returnValue = ''
}

onMounted(() => {
  applyTheme(activeTheme.value)
  window.addEventListener('beforeunload', confirmBeforeUnload)
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', confirmBeforeUnload)
})

useMobileMedia(isMobileApp, (matches) => {
  if (matches) showTodoCenter.value = false
})

watch(activeTheme, (theme, previousTheme) => {
  applyTheme(theme)
  if (typeof window !== 'undefined') window.localStorage.setItem('children-art-theme', theme)
  // 初始主题和远端主题同步只更新界面；只有用户主动切换主题时才写入偏好。
  if (previousTheme !== undefined && state.isLoggedIn && state.remoteReady && state.uiTheme !== theme) {
    void state.savePreferences?.(theme)
  }
}, { immediate: true, flush: 'post' })

watch(() => state.uiTheme, (theme) => {
  const nextTheme = themeIdFor(theme)
  if (nextTheme && activeTheme.value !== nextTheme) activeTheme.value = nextTheme
}, { immediate: true })

watch(visibleNavIds, (ids) => {
  if (!ids.length) return
  if (activeNav.value && !ids.includes(activeNav.value)) {
    void router.replace(groupPathFor(activeGroupId.value))
    return
  }
  if (!filteredNavGroups.value.some((group) => group.id === activeGroupId.value)) {
    void router.replace(groupPathFor(filteredNavGroups.value[0].id))
  }
}, { immediate: true })

watch([activeNav, () => state.isLoggedIn], ([nav, loggedIn]) => {
  if (!loggedIn || !nav) return
  // 今日课次页只依赖 shell 中的今日课次。班级/学生/课程等主数据在真正打开课次时再取。
  if (nav === 'tasks') return
  void Promise.resolve(state.ensurePageData?.(nav)).catch(() => {})
}, { immediate: true })

watch([() => route.name, () => route.params.lessonId, () => state.isLoggedIn], () => {
  if (route.name === 'workspace-task') void ensureTaskFromRoute()
  else {
    workspaceRequestSequence += 1
    routeTaskKey.value = ''
    workspaceReadyTaskKey.value = ''
  }
}, { immediate: true })

onBeforeRouteLeave(async (_to, from) => {
  if (from.name === 'workspace-task') {
    if (blockWorkspaceNavigationDuringUpload()) return false
    await flushTaskDraftsBeforeNavigation(from.params.lessonId)
    if (blockWorkspaceNavigationDuringUpload()) return false
  }
  // 保存失败仍允许离开，错误会保留在课次工作区并向老师提示。
  return true
})

onBeforeRouteUpdate(async (to, from) => {
  const leavingTaskWorkspace = from.name === 'workspace-task'
    && (to.name !== 'workspace-task'
      || String(from.params.lessonId || '') !== String(to.params.lessonId || ''))
  if (leavingTaskWorkspace) {
    if (blockWorkspaceNavigationDuringUpload()) return false
    await flushTaskDraftsBeforeNavigation(from.params.lessonId)
    if (blockWorkspaceNavigationDuringUpload()) return false
  }
  // 同一课次的 query 变化或保存失败均不阻止导航。
  return true
})
</script>

<template>
  <main class="app-shell" :class="{ 'app-shell-mobile': isMobileApp }">
    <SidebarNav
      v-if="!isMobileApp"
      :active-group-id="activeGroupId"
      :nav-groups="filteredNavGroups"
      :pending-count="pendingCount"
      :todo-count="todoCount"
      :school="state.school"
      :available-campuses="state.availableCampuses"
      :active-campus-id="state.activeCampusId"
      :campus-switching="state.campusSwitching"
      @select-group="openGroup"
      @open-todo-center="showTodoCenter = true"
      @switch-campus="switchCampus"
    />

    <TodoCenterDrawer
      :state="state"
      :open="showTodoCenter"
      @close="showTodoCenter = false"
      @select-task="selectTodoTask"
      @open-supervision="openNav('supervision')"
    />

    <BusyOverlay
      :active="Boolean(state.isProcessing || state.uploadProgress?.active)"
      :label="state.processingAction"
      :progress="state.uploadProgress"
    />
    <div v-if="activeJobCount && !state.isProcessing" class="job-chip" role="status" aria-live="polite">
      <span class="btn-spinner" aria-hidden="true"></span>
      <span>{{ activeJobCount }} 个 AI 任务后台处理中，可以先去做别的，完成后回来查看</span>
    </div>

    <section class="content" :class="{ 'mobile-app-content': isMobileApp }">
      <div v-if="shellError" class="notice-box error-box workspace-page-error" role="alert">
        <small>{{ shellError }}</small>
        <button class="ghost" type="button" @click="retryShell"><AppIcon name="retry" :size="15" />重试</button>
      </div>
      <div v-else-if="activePageError" class="notice-box error-box workspace-page-error" role="alert">
        <small>{{ activePageError }}</small>
        <button class="ghost" type="button" @click="retryActivePage"><AppIcon name="retry" :size="15" />重试</button>
      </div>

      <UserMenu
        :current-user="state.currentUser"
        :permission-summary="state.permissionSummary"
        :theme-options="themeOptions"
        :active-theme="activeTheme"
        :available-campuses="state.availableCampuses"
        :active-campus-id="state.activeCampusId"
        :campus-switching="state.campusSwitching"
        @update-theme="activeTheme = $event"
        @logout="state.logout"
        @switch-campus="switchCampus"
      />

      <ModuleHubView
        v-if="isMobileApp && routeMode === 'home'"
        title="课后交付系统"
        :items="mobileGroupEntries"
        @open="openGroup"
      />

      <template v-else-if="isMobileApp && routeMode === 'group'">
        <button class="module-back-link" type="button" @click="returnToMobileGroups"><AppIcon name="back" :size="16" />返回上一级</button>
        <ModuleHubView v-if="activeGroup" :group="activeGroup" @open="openNav" />
      </template>

      <ModuleHubView
        v-else-if="!isMobileApp && (routeMode === 'home' || routeMode === 'group') && activeGroup"
        :group="activeGroup"
        @open="openNav"
      />

      <button v-if="showModuleBack" class="module-back-link" type="button" @click="returnToGroup"><AppIcon name="back" :size="16" />返回{{ activeGroup?.label || '上一级' }}</button>

      <TasksView v-if="showActivePage && activeNav === 'tasks'" :state="state" :workspace-launch="workspaceLaunch" :group-label="activeGroup?.label" @back-to-group="returnToGroup" @back-to-source="exitTaskWorkspace" @open-task="launchTaskWorkspace" @navigate="handleNavigate" />

      <ScheduleView v-if="showActivePage && activeNav === 'schedule'" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" @open-task="openScheduleTask" />

      <SupervisionBoardView v-if="showActivePage && activeNav === 'supervision' && state.canQualityRead" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <ProductionCenterView
        v-if="showActivePage && activeNav === 'production'"
        :state="state"
        :group-label="activeGroup?.label"
        :handoff="productionHandoff"
        @back-to-group="returnToGroup"
        @handoff-consumed="productionHandoff = null"
      />

      <MasterDataView v-if="showActivePage && activeNav === 'students'" :state="state" entity="students" :group-label="activeGroup?.label" @back-to-group="returnToGroup" @open-import="openImportCenter('学生名单')" />

      <MasterDataView v-if="showActivePage && activeNav === 'teachers'" :state="state" entity="teachers" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <MasterDataView v-if="showActivePage && activeNav === 'classes'" :state="state" entity="classes" :group-label="activeGroup?.label" @back-to-group="returnToGroup" @open-import="openImportCenter('综合课表')" />

      <MasterDataView v-if="showActivePage && activeNav === 'courseCategories'" :state="state" entity="courseCategories" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <MasterDataView v-if="showActivePage && activeNav === 'courses'" :state="state" entity="courses" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <CoursewareLibraryView v-if="showActivePage && activeNav === 'courseware'" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <ImportCenterView v-if="showActivePage && activeNav === 'imports'" :state="state" :initial-type="activeImportType" @open-schedule="openNav('schedule')" @open-classes="openNav('classes')" />

      <CampusManagementView v-if="showActivePage && activeNav === 'campuses'" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <MasterDataView v-if="showActivePage && activeNav === 'externalLinks'" :state="state" entity="externalLinks" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <TemplatesView v-if="showActivePage && activeNav === 'templates'" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <AccountManagementView v-if="showActivePage && activeNav === 'accountManagement' && state.canManageIdentityUsers" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <RoleManagementView v-if="showActivePage && activeNav === 'roleManagement' && state.canManageIdentityRoles" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <PermissionResourcesView v-if="showActivePage && activeNav === 'permissionResources' && state.canManageIdentityRoles" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <ArchiveQueryView v-if="showActivePage && activeNav === 'archives'" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" @create-portfolio="openProductionCenter" />

      <ExtraTasksView v-if="showActivePage && activeNav === 'extraTasks'" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />

      <SystemSettingsView v-if="showActivePage && activeNav === 'settings' && state.isAdmin" :state="state" :group-label="activeGroup?.label" @back-to-group="returnToGroup" />
    </section>
  </main>
</template>
