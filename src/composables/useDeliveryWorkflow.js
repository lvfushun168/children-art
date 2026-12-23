import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { usePortfolioStudio } from './usePortfolioStudio'
import { api } from '../services/api'
import { presentApiError, toastTypeForError } from '../services/errorPresentation'
import {
  ApiError,
  clearSession,
  createIdempotencyKey,
  getAccessToken,
  getSession,
  onSessionChanged,
  recordApiCacheHit,
  subscribeSse,
  setSession,
  updateStoredMe
} from '../services/apiClient'
import {
  displayDate,
  displayDateTime,
  displayTime,
  fromApiId,
  fromApiIds,
  identityRoleNames,
  mapCampus,
  mapArchiveRecord,
  mapArchiveVersion,
  mapAsset,
  mapAttendance,
  mapArtwork,
  mapClass,
  mapCloudArchiveJob,
  mapCloudArchiveBatch,
  mapCampusMembership,
  mapCoursewareFolder,
  mapCoursewareItem,
  mapCoursewarePreview,
  mapCourse,
  mapCourseCategory,
  mapExternalLink,
  mapExtraArtwork,
  mapExtraTask,
  mapFeedback,
  mapTotalFeedback,
  mapJob,
  mapFile,
  mapIdentityPermission,
  mapIdentityRole,
  mapIdentityUser,
  isStudentRecordAssetType,
  mapLesson,
  mapPage,
  mapPreparationMemory,
  mapProfileAudit,
  mapProfileField,
  mapProfileValue,
  mapQualityReview,
  mapSupervisionLesson,
  mapStudent,
  mapTeacher,
  mapTeacherArchive,
  mapTerm,
  mapTodo,
  mapHomework,
  mapSharePage,
  mapTouchTask,
  mapWheat,
  sameId,
  toApiAssetType,
  toApiAttendanceStatus,
  toApiLessonStatus,
  toApiLessonType,
} from '../services/mappers'
import {
  buildLessonWarningItems,
  isAllStudentsAbsent,
  isLessonArchiveComplete,
  isLessonClosed,
  lessonArchiveGuard,
  mergeAttendanceWithClassRoster,
  parentTouchHistoryFor,
  resolveTeacherEffectDefaultTitle,
  studentDeliveryReadiness
} from '../services/lessonWorkflow.js'
import {
  feedbackConfirmationPayloadFor,
  feedbackContentFor,
  feedbackIsConfirmed,
  saveAndConfirmFeedback
} from '../services/feedbackWorkflow.js'
import {
  sha256ForFile,
  uploadCoursewareFile as uploadCoursewareFileRequest,
  uploadFile as uploadFileRequest
} from '../services/fileService'
import { filesFromInput } from '../services/fileDropPaste.js'
import { confirmAction } from '../services/confirmDialog'
import { clearProtectedMediaCache } from '../services/protectedMediaCache'
import { markdownToPlainText } from '../services/markdown.js'
import { copyTextToClipboard } from '../services/clipboard'
import { buildCurrentParentBlocks, copyParentRichContent, hasCurrentParentArtwork } from '../services/richClipboard.js'
import { mergeJobStream } from '../services/jobStream.js'
import { loadAllPageItems } from '../utils/pagination'
import { addDaysValue, rangeDayCount } from '../utils/scheduleCalendar'
import {
  DEFAULT_BAIDU_BACKEND_BASE_URL,
  DEFAULT_BAIDU_FRONTEND_BASE_URL,
  DEFAULT_BAIDU_FRONTEND_RETURN_PATH,
  normalizeBaiduBaseUrl,
  normalizeBaiduReturnPath
} from '../services/baiduConfig'
import {
  buildClientImageTemplateConfig,
  imageTemplateSummary,
  isClientCanvasTemplate,
  normalizeImageTemplate,
  renderArtworkFile
} from '../services/imageTemplateRenderer'
import {
  feedbackTemplateBodyFor,
  feedbackTemplateUpdateBodyFor,
  mapFeedbackTemplate,
  textField
} from '../services/templateMappers'
import {
  MATERIAL_CATEGORIES,
  apiAssetTypeForUpload,
  defaultMaterialVisible,
  isReferenceMaterialType,
  materialCategoryForType,
  studentRecordAssetTypeFor,
  uiMaterialTypeForUpload
} from '../services/materialTypes'

const clone = (value) => JSON.parse(JSON.stringify(value))
const DEFAULT_ARCHIVE_RULE = '/{campus}/教学资料归档/课程归总/{year}/{term}+{classType}归总'
const templateIsEnabled = (value) => String(value?.status || 'ENABLED').toUpperCase() !== 'DISABLED'
const homeworkPlainText = (value) => markdownToPlainText(value?.content || '')
const homeworkIsAssigned = (value) => value?.taskMode
  ? value.taskMode === 'ASSIGNED'
  : Boolean(homeworkPlainText(value))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const createShareDraftState = () => ({
  status: 'SAVED',
  error: '',
  revision: 0,
  savedRevision: 0,
  savedSignature: ''
})
const createAttendanceDraftState = () => ({
  status: 'SAVED',
  error: '',
  changes: {},
  baselines: {}
})
const createParentSendDraftState = () => ({
  status: 'SAVED',
  error: '',
  changes: {},
  baselines: {}
})
const shareDraftSignatureForWorkspace = (workspace) => JSON.stringify({
  taskMode: homeworkIsAssigned(workspace?.homework) ? 'ASSIGNED' : 'NONE',
  content: String(workspace?.homework?.content || ''),
  requirement: String(workspace?.homework?.requirement || ''),
  dueDate: String(workspace?.homework?.dueDate || ''),
  externalLinkIds: (Array.isArray(workspace?.homework?.externalLinkIds) ? workspace.homework.externalLinkIds : []).map(String),
  showHomework: homeworkIsAssigned(workspace?.homework) && workspace?.displayConfig?.showHomework !== false
})
const shareDraftHasUnsavedChanges = (state) => Boolean(state) && (
  Number(state.revision || 0) !== Number(state.savedRevision || 0)
  || String(state.status || '').toUpperCase() === 'ERROR'
)
const totalFeedbackDraftHasUnsavedChanges = (state) => Boolean(state) && (
  Number(state.draftRevision || 0) !== Number(state.savedRevision || 0)
  || ['DIRTY', 'SAVING', 'ERROR'].includes(String(state.draftStatus || '').toUpperCase())
)
const attendanceDraftHasUnsavedChanges = (state) => Boolean(state) && Object.keys(state.changes || {}).length > 0
const parentSendDraftHasUnsavedChanges = (state) => Boolean(state) && Object.keys(state.changes || {}).length > 0
const PREPARATION_MATERIAL_LABELS = new Set(['范画', '步骤图', '课堂参考图'])
const displayDateFromValue = (value) => {
  if (!value) return ''
  const [, month, day] = value.split('-').map(Number)
  return `${month}月${day}日`
}
const isWithinDateRange = (value, start, end) => {
  if (!value) return !start && !end
  return (!start || value >= start) && (!end || value <= end)
}
const localTodayValue = () => {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const profileKeyAliases = {
  residential_community: 'residentialCommunity',
  school_name: 'schoolName',
  training_brand_interest: 'trainingBrandInterest',
  primary_caregiver: 'primaryCaregiver',
  purchase_decision_power: 'purchaseDecisionPower',
  decision_interview_time: 'decisionInterviewTime'
}
const profileUiKey = (fieldKey) => profileKeyAliases[fieldKey] || String(fieldKey || '').replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())
const profileApiKey = (fieldKey) => Object.entries(profileKeyAliases).find(([, value]) => value === fieldKey)?.[0] || fieldKey

export function useDeliveryWorkflow() {
  const storedMe = ref(getSession())
  const school = reactive({ name: '课后交付系统', campus: '', address: '', aiProvider: '', objectStorage: '', watermark: '' })
  const campuses = reactive([])
  const teachers = reactive([])
  const students = reactive([])
  const classes = reactive([])
  const courseCategories = reactive([])
  const courses = reactive([])
  const scheduleLessons = reactive([])
  const templates = reactive({ image: [], comment: [] })
  const classTypes = reactive([])
  const tasks = reactive([])
  // The shell's inbox is deliberately separate from the Today page collection.
  // Today is a navigation view; the inbox must also surface older lessons that
  // are still open or were reopened for remediation.
  const inboxLessons = reactive([])
  const archives = reactive([])
  const archiveRecords = reactive([])
  const archiveCollections = reactive([])
  const communicationRecords = reactive([])
  const studentProfileFields = reactive([])
  const studentProfiles = reactive({})
  const studentProfileAudits = reactive({})
  const aiCallLogStore = reactive([])
  const extraTaskArchives = reactive([])
  const extraTaskWorks = reactive([])
  const externalLinks = reactive([])
  const wheatTraces = reactive([])
  const todos = reactive([])
  const cloudArchiveTodos = reactive([])
  const pendingReviewQueue = reactive([])
  const importBatches = reactive([])
  const importPreviewRows = reactive([])
  const settings = reactive([])
  const providerGroups = reactive([])
  const wecomConfiguration = reactive({
    id: null,
    name: '企业微信客户群',
    corpId: '',
    corpSecret: '',
    apiBaseUrl: 'https://qyapi.weixin.qq.com/cgi-bin',
    status: 'DISABLED',
    lastTestSuccess: null,
    lastTestCode: '',
    lastTestMessage: '',
    lastTestedAt: null,
    version: 0
  })
  const wecomConfigurationLoaded = ref(false)
  const wecomConfigurationLoading = ref(false)
  const wecomConfigurationLoadError = ref('')
  let wecomConfigurationLoadPromise = null
  const wecomGroups = reactive([])
  const cloudProviderPicker = reactive({
    open: false,
    lessonId: null,
    providers: [],
    selectedProviderId: null
  })
  let cloudProviderPickerResolver = null
  let cloudProviderPickerPromise = null
  let cloudProviderSelectionPromise = null
  let cloudProviderCatalogPromise = null
  const cloudArchiveRule = reactive({
    id: null,
    pathTemplate: DEFAULT_ARCHIVE_RULE,
    filenameTemplate: '',
    required: false,
    duplicateStrategy: 'SUFFIX',
    configured: false
  })
  const qualityReviews = reactive([])
  const terms = reactive([])
  const supervisionDashboard = reactive([])
  const supervisionLessonDetails = reactive([])
  const supervisionLoading = ref(false)
  const supervisionLoadedRange = reactive({ dateFrom: '', dateTo: '' })
  let supervisionLoadPromise = null
  let supervisionLoadKey = ''
  const teacherArchives = reactive([])
  const providerCatalog = reactive({ cloud: [], wecom: [], ai: [], dingtalk: [] })
  const permissionCatalog = reactive([])
  const identityUsers = reactive([])
  const identityRoles = reactive([])
  const identityPermissions = reactive([])
  const currentTeacherProfile = ref(null)
  const masterArchiveState = reactive({
    teachers: 'ACTIVE',
    students: 'ACTIVE',
    classes: 'ACTIVE',
    courseCategories: 'ACTIVE',
    courses: 'ACTIVE'
  })
  const teacherSourceMappings = reactive([])
  const identityUserPage = reactive({ page: 1, pageSize: 20, total: 0 })
  const identityUserQuery = ref('')
  const identityUserStatus = ref('')
  const identityLoading = reactive({ users: false, roles: false, permissions: false, memberships: false })
  const identityLoaded = reactive({ users: false, roles: false, permissions: false })
  const identityErrors = reactive({ users: '', roles: '', permissions: '', memberships: '' })
  const campusLoading = ref(false)
  const campusLoaded = ref(false)
  const campusError = ref('')
  let campusLoadPromise = null
  let campusRequestGeneration = 0
  let campusScopeGeneration = 0
  const statusChangeLogs = reactive([])
  const archiveEditLogs = reactive([])
  const wecomSendTasks = reactive([])

  // The drawer is a personal action inbox. Keep this scope explicit so a
  // shared class or an administrator permission cannot widen it accidentally.
  const currentTodoScope = () => {
    const teacherId = currentTeacherProfile.value?.id
    return teacherId ? { teacherId: String(teacherId), dateTo: localTodayValue() } : null
  }

  const activeTaskId = ref(null)
  // Keeps a historical schedule lesson visible while the daily task list and
  // the aggregated lesson workspace are loading.
  const selectedTaskSnapshot = ref(null)
  const copied = ref(false)
  const copiedStudentId = ref(null)
  const parentSendChecklist = ref({ lessonId: null, students: [] })
  const isLoggedIn = ref(Boolean(getAccessToken() && storedMe.value))
  const currentUserId = ref(null)
  const loginForm = reactive({ phone: '', password: '' })
  const pendingCampusSelection = ref(false)
  const campusSwitching = ref(false)
  const remoteLoading = ref(false)
  const remoteReady = ref(false)
  const pageLoading = reactive({})
  const pageLoaded = reactive({})
  const pageErrors = reactive({})
  const coursewareFolders = reactive([])
  const coursewareFolderChildren = reactive({})
  const coursewareItems = reactive([])
  const coursewareCurrentFolderId = ref(null)
  const coursewareLoading = reactive({ folders: false, items: false, mutation: false })
  const coursewareError = ref('')
  const coursewarePreview = ref(null)
  let coursewarePreviewRequestId = 0
  const shellSummary = reactive({ pendingLessons: 0, openTodos: 0, importIssues: 0, cloudArchiveFailures: 0, pendingQualityReviews: 0, pendingParentTouches: 0 })
  const shellPages = reactive({
    lessons: { page: 1, pageSize: 20, total: 0 },
    todos: { page: 1, pageSize: 20, total: 0 }
  })
  // Every server-backed list keeps its own page contract even when the first
  // screen only renders page one. This prevents components from having to
  // infer totals from the currently loaded array.
  const pageMeta = reactive({})
  const scheduleMeta = reactive({ page: 1, pageSize: 200, total: 0, filters: {}, allPages: false })
  const scheduleLoading = ref(false)
  const scheduleError = ref('')
  // Directory pages are intentionally separate from the reference collections
  // used by the lesson workspace. A paginated directory request must never
  // replace the teacher/student/class/course options used by the mobile flow.
  const directoryPages = reactive({
    teachers: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    students: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    classes: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    courseCategories: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    courses: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    externalLinks: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    extraTasks: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    archiveRecords: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    classroomArchives: { items: [], page: 1, pageSize: 20, total: 0, filters: {} },
    teacherArchives: { items: [], page: 1, pageSize: 20, total: 0, filters: {} }
  })
  const directoryLoading = reactive({})
  const directoryErrors = reactive({})
  const directoryPromises = new Map()
  const schedulePromises = new Map()
  const processingAction = ref('')
  // 多个操作并发时用栈记录，先结束的操作不会提前清掉后者的提示。
  const processingStack = []
  let processingSeq = 0
  const beginProcessing = (label) => {
    const token = ++processingSeq
    processingStack.push({ token, label })
    processingAction.value = label
    return token
  }
  const endProcessing = (token) => {
    const index = processingStack.findIndex((entry) => entry.token === token)
    if (index >= 0) processingStack.splice(index, 1)
    processingAction.value = processingStack.length ? processingStack[processingStack.length - 1].label : ''
    if (!processingStack.length && uploadActivityCount.value === 0 && uploadProgress.phase === 'checking') {
      uploadProgress.active = false
      uploadProgress.phase = 'idle'
      uploadProgress.fileName = ''
      uploadProgress.receivedBytes = 0
      uploadProgress.totalBytes = 0
      uploadProgress.percent = 0
    }
  }
  const uploadProgress = reactive({
    active: false,
    fileName: '',
    receivedBytes: 0,
    totalBytes: 0,
    percent: 0,
    phase: 'idle'
  })
  const uploadActivityCount = ref(0)
  const startUploadProgress = (fileName = '') => {
    uploadActivityCount.value += 1
    uploadProgress.active = true
    uploadProgress.fileName = String(fileName || '')
    uploadProgress.receivedBytes = 0
    uploadProgress.totalBytes = 0
    uploadProgress.percent = 0
    uploadProgress.phase = 'uploading'
  }
  const setUploadProgress = (progress, fileName = '') => {
    const totalBytes = Math.max(0, Number(progress?.totalBytes ?? progress?.total) || 0)
    const receivedBytes = Math.max(0, Number(progress?.receivedBytes ?? progress?.loaded) || 0)
    uploadProgress.fileName = String(fileName || uploadProgress.fileName || '')
    uploadProgress.totalBytes = totalBytes
    uploadProgress.receivedBytes = totalBytes > 0 ? Math.min(receivedBytes, totalBytes) : receivedBytes
    uploadProgress.percent = totalBytes > 0
      ? Math.min(100, Math.max(0, Math.round((uploadProgress.receivedBytes / totalBytes) * 100)))
      : 0
  }
  const setUploadPhase = (phase) => {
    uploadProgress.phase = phase === 'checking' ? 'checking' : 'uploading'
  }
  const finishUploadProgress = () => {
    uploadActivityCount.value = Math.max(0, uploadActivityCount.value - 1)
    uploadProgress.active = uploadActivityCount.value > 0
    if (!uploadProgress.active && uploadProgress.percent >= 100) uploadProgress.phase = 'checking'
  }
  const uploadWithProgress = async (uploadRequest, file, ...args) => {
    const fileName = file?.name || ''
    startUploadProgress(fileName)
    try {
      const options = args.at(-1)
      const hasOptions = options && typeof options === 'object' && !Array.isArray(options)
      const uploadOptions = hasOptions ? options : {}
      const requestOptions = {
        ...uploadOptions,
        onProgress: (progress) => {
          setUploadProgress(progress, fileName)
          uploadOptions.onProgress?.(progress)
        },
        onUploadPhaseChange: (phase) => {
          setUploadPhase(phase)
          uploadOptions.onUploadPhaseChange?.(phase)
        }
      }
      const requestArgs = hasOptions ? [...args.slice(0, -1), requestOptions] : [...args, requestOptions]
      return await uploadRequest(file, ...requestArgs)
    } finally {
      finishUploadProgress()
    }
  }
  const uploadFile = (file, purpose, options = {}) => uploadWithProgress(uploadFileRequest, file, purpose, options)
  const uploadCoursewareFile = (file, options = {}) => uploadWithProgress(uploadCoursewareFileRequest, file, options)
  const jobProgress = reactive({})
  let jobProgressFor = null
  const jobWatchers = new Map()
  const toast = ref('')
  const toasts = ref([])
  const studentRecordUploadStates = reactive({})
  const studentDraftStates = reactive({})
  const studentDraftRows = new Map()
  const studentDraftSaveTimers = new Map()
  const studentDraftSaveChains = new Map()
  const totalFeedbackSaveTimer = new Map()
  const totalFeedbackSaveChains = new Map()
  const attendanceSaveChains = new Map()
  const parentSendSaveChains = new Map()
  const shareDraftSaveTimers = new Map()
  let removeShareDraftPagehide = () => {}
  const archiveRunState = reactive({
    open: false,
    phase: 'idle',
    currentKey: '',
    items: [],
    errorMessage: '',
    successMessage: ''
  })
  let archiveRunCloseTimer = null
  let lastArchiveGuardMessage = ''
  const previewPulse = ref(false)
  const commentPulse = ref(false)
  const reportPulse = ref(false)

  const createStudentDeliveries = (task, useInitialSeed = false) => {
    if (!task?.id) return []
      const targetClass = classes.find((item) => sameId(item.id, task.classId))
    if (useInitialSeed) return []

    return (targetClass?.studentIds || []).map((studentId) => {
      return {
        id: studentId,
        lessonId: task.id,
        studentId,
        // 班级名单只代表应到学生，不能在远端出勤记录加载前视为已到课。
        attendance: '未标记',
        originalImage: '',
        processedImage: '',
        imageProcessStatus: '未处理',
        imageProcessError: '',
        image: '',
        images: [],
        imageMatched: false,
        processed: false,
        imageConfirmed: false,
        record: '',
        focus: '色彩',
        comment: '',
        confirmed: false,
        artworks: [],
        studentRecords: [],
        activeArtworkId: null,
        highlight: false,
        highlightNote: '',
        shareReady: false,
        archived: false
      }
    })
  }

  const createArchiveChecklist = () => ({
    parentTouch: { status: '待创建', detail: '', method: '', sentCount: 0, dispatchStatus: '', updatedAt: '' },
    studentCloudArchive: { status: '待上传', detail: '', syncAttemptStatus: '', updatedAt: '' },
    teacherEffectArchive: { status: '待生成', detail: '', title: '', imageCount: 0, updatedAt: '' },
    wheatTrace: {
      status: '待确认',
      detail: '',
      traceId: null,
      version: 0,
      updatedAt: ''
    }
  })

  const createLessonWorkspace = (task, useInitialSeed = false) => {
    const seededTotalFeedback = typeof task?.totalFeedback === 'string'
      ? task.totalFeedback
      : task?.totalFeedback?.content || ''
    const seededTotalStatus = task?.totalFeedback?.status
      || (String(seededTotalFeedback).trim() ? 'CONFIRMED' : 'DRAFT')
    return {
    lessonId: task.id,
    studentDeliveries: createStudentDeliveries(task, useInitialSeed),
    totalFeedback: {
      id: null,
      lessonId: task.id,
      status: seededTotalStatus,
      currentVersionId: null,
      confirmedVersionId: null,
      content: seededTotalFeedback,
      version: 0,
      confirmedBy: null,
      confirmedAt: '',
      versions: [],
      draftStatus: 'SAVED',
      draftError: '',
      draftRevision: 0,
      savedRevision: 0,
      jobId: null
    },
    attendanceDraft: createAttendanceDraftState(),
    parentSendDraft: createParentSendDraftState(),
    shareDraft: createShareDraftState(),
    materials: [],
    materialsConfirmedEmpty: false,
    materialsVersion: null,
    preparationMemory: {
      source: 'NONE',
      memorySource: 'NONE',
      memoryId: null,
      memoryVersion: null,
      autoApplied: false,
      covered: false,
      suppressed: false,
      hasDefault: false,
      counts: {}
    },
    homework: { lessonId: task.id, taskMode: 'NONE', content: '', requirement: '', dueDate: '', visible: false, externalLinkIds: [], version: 0 },
    displayConfig: { lessonId: task.id, expiresInDays: 30, showMaterials: true, showHomework: false, showHighlight: true, showLessonType: true },
    bulkRecord: '',
    selectedImageTemplate: [],
    selectedCommentTemplate: 0,
    activeShareMode: 'student',
    activeStudentId: null,
    activeArtworkId: null,
    teacherEffect: null,
    cloudJobs: [],
    cloudBatch: null,
    cloudProgress: null,
    archiveVersions: [],
    selectedArchiveTargets: ['system', 'wheat'],
    archiveChecklist: createArchiveChecklist(),
    currentStep: 0,
    showReport: false,
    sharePage: {
      id: null,
      status: '草稿',
      version: 0,
      draftVersion: 1,
      publishedVersion: 0,
      publishedSnapshot: null,
      studentTokens: {},
      accessLinks: [],
      lastPublishedHash: '',
      revokedReason: '',
      publishedAt: '',
      revokedAt: '',
      expiresAtTimestamp: null
    }
    }
  }

  const lessonWorkspaces = reactive({})
  const emptyLessonWorkspace = reactive(createLessonWorkspace({ id: null }, false))

  const ensureLessonWorkspace = (task) => {
    if (!task?.id) return emptyLessonWorkspace
    if (!lessonWorkspaces[task.id]) lessonWorkspaces[task.id] = createLessonWorkspace(task)
    const workspace = lessonWorkspaces[task.id]
    if (!workspace.preparationMemory) {
      workspace.preparationMemory = mapPreparationMemory()
    }
    if (!workspace.attendanceDraft) workspace.attendanceDraft = createAttendanceDraftState()
    if (!workspace.attendanceDraft.changes) workspace.attendanceDraft.changes = {}
    if (!workspace.attendanceDraft.baselines) workspace.attendanceDraft.baselines = {}
    if (!workspace.parentSendDraft) workspace.parentSendDraft = createParentSendDraftState()
    if (!workspace.parentSendDraft.changes) workspace.parentSendDraft.changes = {}
    if (!workspace.parentSendDraft.baselines) workspace.parentSendDraft.baselines = {}
    if (!workspace.shareDraft) workspace.shareDraft = createShareDraftState()
    if (!workspace.totalFeedback) {
      workspace.totalFeedback = {
        id: null,
        lessonId: task.id,
        status: 'DRAFT',
        currentVersionId: null,
        confirmedVersionId: null,
        content: '',
        version: 0,
        confirmedBy: null,
        confirmedAt: '',
        versions: [],
        draftStatus: 'SAVED',
        draftError: '',
        draftRevision: 0,
        savedRevision: 0,
        jobId: null
      }
    }
    if (!workspace.activeStudentId) {
      workspace.activeStudentId =
        workspace.studentDeliveries.find((row) => row.attendance === '到课')?.studentId ||
        workspace.studentDeliveries[0]?.studentId ||
        null
    }
    return workspace
  }

  const persistSharePage = (lessonId, page) => {
    return page
  }

  const activeWorkspace = computed(() => ensureLessonWorkspace(activeTask.value))
  const sessionStudents = computed(() => activeWorkspace.value.studentDeliveries)
  const attendanceSaveStatus = computed(() => attendanceDraftStatusFor())
  const materials = computed(() => activeWorkspace.value.materials)
  const demoMaterials = computed(() => materials.value.filter((item) => item.type === '范画'))
  const stepMaterials = computed(() => materials.value.filter((item) => item.type === '步骤图'))
  const referenceImageMaterials = computed(() => materials.value.filter((item) => isReferenceMaterialType(item.type) || isReferenceMaterialType(item.assetType)))
  const classroomMediaMaterials = computed(() => materials.value.filter((item) => ['课堂照片', '课堂视频'].includes(item.type)))
  const referenceMaterials = computed(() => materials.value.filter((item) => item.type !== '课件'))
  const coursewareMaterials = computed(() => materials.value.filter((item) => item.type === '课件'))
  const materialsConfirmedEmpty = computed({
    get: () => Boolean(activeWorkspace.value.materialsConfirmedEmpty),
    set: (value) => { activeWorkspace.value.materialsConfirmedEmpty = Boolean(value) }
  })
  const homework = computed(() => activeWorkspace.value.homework)
  const displayConfig = computed(() => activeWorkspace.value.displayConfig)
  const totalFeedback = computed(() => activeWorkspace.value.totalFeedback)
  const sharePage = computed(() => activeWorkspace.value.sharePage)
  const activeStudentId = computed({
    get: () => activeWorkspace.value.activeStudentId,
    set: (value) => { activeWorkspace.value.activeStudentId = value === '' || value === undefined ? null : value }
  })
  const activeArtworkId = computed({
    get: () => activeWorkspace.value.activeArtworkId,
    set: (value) => { activeWorkspace.value.activeArtworkId = value === '' || value === undefined ? null : value }
  })
  const currentStep = computed({
    get: () => activeWorkspace.value.currentStep,
    set: (value) => { activeWorkspace.value.currentStep = Number(value) }
  })
  const selectedImageTemplates = computed({
    get: () => {
      const value = activeWorkspace.value.selectedImageTemplate
      if (Array.isArray(value)) return value.map((item) => Number(item)).filter((item) => Number.isInteger(item))
      if (value === '' || value === null || value === undefined) return []
      return [Number(value)].filter((item) => Number.isInteger(item))
    },
    set: (value) => {
      activeWorkspace.value.selectedImageTemplate = [...new Set((Array.isArray(value) ? value : [value]).map((item) => Number(item)).filter((item) => Number.isInteger(item)))]
    }
  })
  const selectedImageTemplate = computed({
    get: () => selectedImageTemplates.value[0] ?? 0,
    set: (value) => { selectedImageTemplates.value = [Number(value)] }
  })
  const selectedCommentTemplate = computed({
    get: () => activeWorkspace.value.selectedCommentTemplate,
    set: (value) => { activeWorkspace.value.selectedCommentTemplate = Number(value) }
  })
  const bulkRecord = computed({
    get: () => activeWorkspace.value.bulkRecord,
    set: (value) => { activeWorkspace.value.bulkRecord = value }
  })
  const activeShareMode = computed({
    get: () => activeWorkspace.value.activeShareMode,
    set: (value) => { activeWorkspace.value.activeShareMode = value }
  })
  const selectedArchiveTargets = computed({
    get: () => activeWorkspace.value.selectedArchiveTargets || ['system', 'wheat'],
    set: (value) => { activeWorkspace.value.selectedArchiveTargets = value }
  })
  const archiveChecklist = computed(() => {
    if (!activeWorkspace.value.archiveChecklist) activeWorkspace.value.archiveChecklist = createArchiveChecklist()
    return activeWorkspace.value.archiveChecklist
  })
  const showReport = computed({
    get: () => activeWorkspace.value.showReport,
    set: (value) => { activeWorkspace.value.showReport = Boolean(value) }
  })
  const aiCallLogs = computed(() => aiCallLogStore.filter((log) => sameId(log.lessonId, activeTaskId.value)))

  const currentUser = computed(() => {
    const user = storedMe.value?.user
    if (user) {
      const role = identityRoleNames(storedMe.value?.roles) || '未分配角色'
      const teacherId = currentTeacherProfile.value?.id || null
      return {
        id: fromApiId(user.id),
        name: user.displayName || user.username || user.phone || '',
        username: user.username,
        phone: user.phone,
        role,
        teacherId,
        teacherLinked: Boolean(teacherId),
        roles: storedMe.value?.roles || [],
        permissions: storedMe.value?.permissions || [],
        classes: classes.filter((klass) => sameId(klass.teacherId, teacherId)).map((klass) => klass.id)
      }
    }
    const teacher = teachers.find((item) => sameId(item.id, currentUserId.value))
    if (!teacher) return null
    return {
      ...teacher,
      teacherId: teacher.id,
      teacherLinked: true,
      role: teacher.role || '老师'
    }
  })
  const availableCampuses = computed(() => (storedMe.value?.campuses || []).filter((campus) => campus?.status === 'ENABLED'))
  const activeCampusId = computed(() => storedMe.value?.activeCampusId || '')
  const uiTheme = computed(() => String(storedMe.value?.preferences?.uiTheme || ''))
  const isAdmin = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && permissions.some((permission) => String(permission).includes('identity.') || String(permission).includes('configuration.')))
  })
  const canManageIdentityUsers = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('identity.user.manage')))
  })
  const canManageIdentityRoles = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('identity.role.manage')))
  })
  const canManageIdentityMemberships = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('identity.membership.manage')))
  })
  const canEditMasterData = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && permissions.includes('masterdata.edit'))
  })
  const canEditLessons = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && permissions.includes('lesson.edit'))
  })
  const canReadCourseware = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('courseware.read')))
  })
  const canManageCourseware = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('courseware.manage')))
  })
  const canQualityReview = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('quality.review')))
  })
  const canQualityRead = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('quality.read') || permissions.includes('quality.review')))
  })
  const canEditExtraTaskArtwork = computed(() => {
    const permissions = storedMe.value?.permissions || []
    return Boolean(currentUser.value && (isAdmin.value || permissions.includes('extra-task.edit')))
  })
  const authorizedClassIds = computed(() => {
    if (isAdmin.value) return classes.map((klass) => klass.id)
    const assigned = classes.filter((klass) => sameId(klass.teacherId, currentTeacherProfile.value?.id)).map((klass) => klass.id)
    const lessonAssigned = tasks
      .filter((task) => sameId(task.teacherId, currentTeacherProfile.value?.id))
      .map((task) => task.classId)
      .filter(Boolean)
    return [...new Set([...(currentUser.value?.classes || []), ...assigned, ...lessonAssigned])]
  })
  const visibleTasks = computed(() =>
    tasks.filter((task) => isAdmin.value || authorizedClassIds.value.some((id) => sameId(id, task.classId)))
  )
  const visibleInboxLessons = computed(() => {
    const scope = currentTodoScope()
    if (!scope) return []
    return inboxLessons.filter((lesson) =>
      sameId(lesson.teacherId, scope.teacherId)
      && lesson.dateValue
      && lesson.dateValue <= scope.dateTo
    )
  })
  const visibleNavItems = computed(() => {
    const permissions = new Set(storedMe.value?.permissions || [])
    const can = (...keys) => isAdmin.value || keys.some((key) => permissions.has(key))
    const requiredPermissions = {
      tasks: ['lesson.read'],
      supervision: ['quality.read', 'quality.review'],
      students: ['masterdata.read'],
      classes: ['masterdata.read'],
      courseCategories: ['masterdata.read'],
      teachers: ['masterdata.read'],
      externalLinks: ['masterdata.read'],
      courses: ['masterdata.read'],
      courseware: ['courseware.read'],
      archives: ['archive.read'],
      extraTasks: ['extra-task.read'],
      imports: ['import.create', 'import.preview', 'import.confirm'],
      schedule: ['lesson.read'],
      templates: ['lesson.read'],
      campuses: ['masterdata.read'],
      accountManagement: ['identity.user.manage'],
      roleManagement: ['identity.role.manage'],
      permissionResources: ['identity.role.manage'],
      settings: ['identity.user.manage', 'configuration.provider.read', 'configuration.manage']
    }
    return Object.entries(requiredPermissions)
      .filter(([navId, keys]) => navId === 'campuses'
        ? !permissions.has('masterdata.read')
        : !can(...keys))
      .map(([navId]) => navId)
  })
  const activeTask = computed(() => {
    const selected = visibleTasks.value.find((task) => sameId(task.id, activeTaskId.value)) ||
      scheduleLessons.find((lesson) => sameId(lesson.id, activeTaskId.value)) ||
      (sameId(selectedTaskSnapshot.value?.id, activeTaskId.value) ? selectedTaskSnapshot.value : null)
    return selected || visibleTasks.value[0] || {
      id: null, classId: null, className: '', courseCategoryId: null, courseCategoryName: '', courseId: null, courseTitle: '', topic: '', teacherId: null, teacher: '', date: '', dateValue: '', time: '', lessonType: '其他', status: '待处理', version: 0, wheatStatus: '待确认'
    }
  })
  const studentRecordUploadKey = (row, lessonId = activeTask.value?.id) => `${String(lessonId || row?.lessonId || '')}:${String(row?.studentId || '')}`
  const studentRecordUploadStateFor = (row) => studentRecordUploadStates[studentRecordUploadKey(row)] || null
  const studentRecordUploadStatusFor = (row) => {
    const state = studentRecordUploadStateFor(row)
    if (!state) return ''
    if (state.phase === 'uploading') return `上传中 ${state.processed}/${state.total}`
    if (state.phase === 'binding') return '保存中'
    if (state.phase === 'failed') return `上传失败 ${state.failed} 个`
    return ''
  }
  const studentRecordUploadSummary = computed(() => {
    const prefix = `${String(activeTask.value?.id || '')}:`
    const states = Object.entries(studentRecordUploadStates)
      .filter(([key]) => key.startsWith(prefix))
      .map(([, state]) => state)
    const active = states.filter((state) => ['uploading', 'binding'].includes(state.phase))
    if (active.length) {
      const total = active.reduce((sum, state) => sum + Number(state.total || 0), 0)
      const processed = active.reduce((sum, state) => sum + Number(state.processed || 0), 0)
      return { active: true, label: `学生记录上传中 · ${processed}/${total}` }
    }
    const failed = states.reduce((sum, state) => sum + Number(state.phase === 'failed' ? state.failed || 0 : 0), 0)
    return failed ? { active: false, label: `有 ${failed} 个学生记录上传失败` } : { active: false, label: '' }
  })
  const activeClass = computed(() => classes.find((item) => sameId(item.id, activeTask.value?.classId)) || { id: activeTask.value?.classId || null, name: activeTask.value?.className || '未选择班级', studentIds: [], time: '' })
  const activeCourse = computed(() => courses.find((item) => sameId(item.id, activeTask.value?.courseId)) || {
    id: activeTask.value?.courseId || null,
    title: activeTask.value?.courseTitle || activeTask.value?.topic || activeTask.value?.courseCategoryName || '本节课程',
    materials: '',
    defaultFocus: ''
  })
  const activeSessionStudent = computed(() => sessionStudents.value.find((item) => sameId(item.studentId, activeStudentId.value)))
  const sessionStudentFor = (studentId = activeStudentId.value) => sessionStudents.value.find((item) => sameId(item.studentId, studentId))
  const artworksForRow = (row) => Array.isArray(row?.artworks) ? row.artworks : []
  const artworkForTarget = (target = activeArtworkId.value) => {
    if (target && typeof target === 'object' && target.artworkId) return target
    const targetId = target === null || target === undefined ? activeArtworkId.value : target
    for (const row of sessionStudents.value) {
      const found = artworksForRow(row).find((artwork) => sameId(artwork.artworkId || artwork.id, targetId))
      if (found) return found
    }
    const row = sessionStudentFor(targetId)
    return artworksForRow(row)[0] || (row?.artworkId ? row : null)
  }

  const artworkTargetsForDelivery = (row) => {
    const artworks = artworksForRow(row).filter((artwork) => artwork?.artworkId)
    return artworks.length ? artworks : row?.artworkId ? [row] : []
  }

  const artworkCandidateForDelivery = (artwork) => {
    if (!artwork) return null
    const processedAvailable = Boolean(artwork.processedVersionId && (artwork.processedFileId || artwork.processedImage))
    if (processedAvailable) {
      return { mode: 'processed', versionId: artwork.processedVersionId }
    }
    const originalAvailable = Boolean(artwork.originalVersionId && (artwork.originalFileId || artwork.originalImage))
    if (originalAvailable) {
      return { mode: 'original', versionId: artwork.originalVersionId }
    }
    if (artwork.selectedVersionId && (artwork.displayFileId || artwork.fileId || artwork.image)) {
      return { mode: 'selected', versionId: artwork.selectedVersionId }
    }
    return null
  }

  const artworkOperationStatus = (row) => {
    const targets = artworkTargetsForDelivery(row)
    if (!targets.length) {
      return row?.imageMatched && (row.displayFileId || row.fileId || row.originalFileId || row.image) ? 'READY' : 'MISSING'
    }
    if (!row?.imageMatched) return 'MISSING'
    const progress = targets.map((target) => jobProgressFor?.(target, 'ARTWORK')).filter(Boolean)
    if (progress.some((value) => !['SUCCEEDED', 'FAILED', 'CANCELED'].includes(String(value.status || '').toUpperCase()))) return 'PROCESSING'
    if (progress.some((value) => ['FAILED', 'CANCELED'].includes(String(value.status || '').toUpperCase()))) return 'FAILED'
    const statuses = targets.map((target) => String(target.imageProcessStatus || '').toUpperCase())
    if (statuses.some((status) => ['处理中', 'PROCESSING', 'QUEUED', 'RUNNING'].includes(status))) return 'PROCESSING'
    if (statuses.some((status) => ['失败', '处理失败', 'FAILED', 'CANCELED'].includes(status))) return 'FAILED'
    if (targets.some((target) => !artworkCandidateForDelivery(target))) return 'MISSING'
    return 'READY'
  }

  const artworkReadyForDelivery = (row) => artworkOperationStatus(row) === 'READY'
  const activeArtwork = computed(() => artworkForTarget(activeArtworkId.value) || artworksForRow(activeSessionStudent.value)[0] || null)
  const activeStudent = computed(() => students.find((item) => sameId(item.id, activeStudentId.value)) || sessionStudents.value.find((item) => sameId(item.studentId, activeStudentId.value)) && {
    id: activeStudentId.value,
    name: sessionStudents.value.find((item) => sameId(item.studentId, activeStudentId.value))?.studentName || '未命名学生',
    parent: sessionStudents.value.find((item) => sameId(item.studentId, activeStudentId.value))?.parent || ''
  })
  const classStudents = computed(() => (activeClass.value.studentIds || []).map((id) => students.find((item) => sameId(item.id, id))).filter(Boolean))
  const attendingRows = computed(() => sessionStudents.value.filter((item) => item.attendance === '到课'))
  const activeImageTemplates = computed(() => {
    const picked = selectedImageTemplates.value.map((index) => templates.image[index])
      .filter((template) => template && templateIsEnabled(template))
    const firstEnabled = templates.image.find(templateIsEnabled)
    return picked.length ? picked : firstEnabled ? [firstEnabled] : []
  })
  const activeImageTemplate = computed(() => activeImageTemplates.value[0] || null)
  // A template selection is preview-only until the teacher adopts it. Keep a
  // lightweight client-side marker so clicking "采用处理图" repeatedly does
  // not upload the same render again during the current session.
  const clientRenderSignatureByArtwork = new Map()
  const clientRenderSignature = (row, template) => [
    String(row?.originalVersionId || ''),
    String(template?.id || template?.templateKey || ''),
    String(template?.templateVersion || 1)
  ].join(':')
  const hasCurrentClientRender = (row, template) => Boolean(
    row?.processedVersionId &&
    clientRenderSignatureByArtwork.get(String(row.artworkId)) === clientRenderSignature(row, template)
  )
  const activeCommentTemplate = computed(() => {
    const selected = templates.comment[selectedCommentTemplate.value]
    return selected && templateIsEnabled(selected)
      ? selected
      : templates.comment.find(templateIsEnabled) || { name: '默认课评', tone: '', length: '' }
  })
  const isProcessing = computed(() => Boolean(processingAction.value))
  const hasActiveFileUploads = computed(() => uploadActivityCount.value > 0)
  const stepNavigationLocked = computed(() => Boolean(isProcessing.value || hasActiveFileUploads.value))
  const selectedExternalLinks = computed(() => externalLinks.filter((link) => (homework.value.externalLinkIds || []).some((id) => sameId(id, link.id))))
  const permissionSummary = computed(() => ({
    role: currentUser.value?.role || '未登录',
    visibleClasses: authorizedClassIds.value.map((id) => classes.find((klass) => sameId(klass.id, id))?.name).filter(Boolean),
    taskScope: isAdmin.value ? '全部课次' : '本人授权班级课次',
    canManageSettings: isAdmin.value,
    canProcessLesson: Boolean(activeTask.value && (isAdmin.value || authorizedClassIds.value.some((id) => sameId(id, activeTask.value.classId))))
  }))
  const importStats = computed(() => ({
    total: importPreviewRows.length,
    ok: importPreviewRows.filter((row) => row.status === '可导入').length,
    warning: importPreviewRows.filter((row) => row.status !== '可导入').length
  }))
  const cloudDriveSetting = computed(() => settings.find((item) => item.type === 'cloudDrive' || item.name === '网盘配置'))
  const wecomEnabled = computed(() => wecomConfiguration.status === 'ENABLED')
  const enabledCloudProviders = computed(() => {
    const cloudGroup = providerGroups.find((group) => String(group.category || '').toLowerCase() === 'cloud')
    const providers = cloudGroup
      ? (cloudGroup.value?.providers || [])
      : (cloudDriveSetting.value?.value?.providers || [])
    return providers.filter((provider) => provider.enabled)
  })
  const archiveTargets = computed(() => [
    {
      id: 'system',
      label: '系统作品档案',
      required: true,
      status: '必选'
    },
    ...enabledCloudProviders.value.map((provider) => ({
      id: `cloud:${provider.id}`,
      label: provider.name,
      required: false,
      status: provider.tokenStatus || '已配置'
    })),
    {
      id: 'wheat',
      label: '小麦消课确认',
      required: true,
      status: activeTask.value?.wheatStatus || '待确认'
    }
  ])
  const archiveFilter = reactive({
    studentId: 'all',
    classId: 'all',
    teacher: 'all',
    dateStart: '',
    dateEnd: '',
    sourceType: 'all',
    highlightOnly: false,
    frameStatus: 'all'
  })
  const filteredArchiveRecords = computed(() =>
    archiveRecords.filter((record) => {
      const studentOk = archiveFilter.studentId === 'all' || sameId(record.studentId, archiveFilter.studentId)
      const classOk = archiveFilter.classId === 'all' || sameId(record.classId, archiveFilter.classId)
      const teacherOk = archiveFilter.teacher === 'all' || record.teacher === archiveFilter.teacher
      const dateOk = isWithinDateRange(record.dateValue, archiveFilter.dateStart, archiveFilter.dateEnd)
      const source = record.sourceType || 'lesson'
      const sourceOk = archiveFilter.sourceType === 'all' || source === archiveFilter.sourceType
      const highlightOk = !archiveFilter.highlightOnly || record.highlight
      const frameOk =
        archiveFilter.frameStatus === 'all' ||
        (archiveFilter.frameStatus === 'framed' && record.framed) ||
        (archiveFilter.frameStatus === 'unframed' && !record.framed)
      return studentOk && classOk && teacherOk && dateOk && sourceOk && highlightOk && frameOk
    })
  )
  const lessonArchiveRecords = computed(() => {
    const taskRecords = visibleTasks.value.map((task) => {
      const workspace = ensureLessonWorkspace(task)
      const klass = classes.find((item) => sameId(item.id, task.classId))
      const course = courses.find((item) => sameId(item.id, task.courseId))
      const trace = wheatTraces.find((item) => sameId(item.lessonId, task.id))
      const savedWorks = archiveRecords.filter((record) => sameId(record.lessonId, task.id))
      const toStudentWork = (record) => {
        const nested = Array.isArray(record.artworks) ? record.artworks : []
        const artworks = nested.length ? nested : (record.fileId || record.artwork ? [{
          artworkId: record.artworkId || record.sourceId || record.id,
          fileId: record.fileId,
          fileUrl: record.artwork || '',
          title: record.title || '学生作品',
          sortOrder: 0,
          highlight: Boolean(record.highlight),
          highlightNote: record.highlightNote || ''
        }] : [])
        const current = artworks[0] || {}
        return {
          ...record,
          artworks,
          artworkCount: artworks.length,
          fileId: record.fileId || current.fileId || null,
          artwork: record.artwork || current.fileUrl || current.artwork || '',
          imageMatched: Boolean(artworks.length),
          imageConfirmed: artworks.every((artwork) => artwork.fileId || artwork.fileUrl),
          highlight: artworks.some((artwork) => artwork.highlight),
          highlightNote: artworks.find((artwork) => artwork.highlight)?.highlightNote || record.highlightNote || '',
          shareReady: record.shareReady ?? Boolean(record.shareUrl),
          archived: record.archived ?? task.archived
        }
      }
      const studentWorks = (savedWorks.length ? savedWorks.map(toStudentWork) : workspace.studentDeliveries.filter((row) => row.attendance === '到课').map((row) => {
        const student = students.find((item) => sameId(item.id, row.studentId))
        return {
          id: `${task.id}-${row.studentId}`,
          lessonId: task.id,
          studentId: row.studentId,
          studentName: student?.name || row.studentName || '学生',
          artworks: artworksForRow(row).map((artwork) => ({
            artworkId: artwork.artworkId,
            fileId: artwork.displayFileId || artwork.fileId,
            fileUrl: artwork.image || '',
            title: artwork.artworkTitle || artwork.title || '学生作品',
            sortOrder: artwork.sortOrder,
            highlight: artwork.highlight,
            highlightNote: artwork.highlightNote || ''
          })),
          fileId: row.displayFileId || row.fileId || null,
          artwork: row.image,
          feedback: workspace.totalFeedback?.content || row.comment,
          totalFeedback: workspace.totalFeedback?.content || '',
          personalFeedback: row.comment || '',
          highlight: row.highlight,
          highlightNote: row.highlightNote,
          shareReady: row.shareReady,
          archived: row.archived,
          imageMatched: row.imageMatched,
          imageConfirmed: row.imageConfirmed,
          artworkCount: artworksForRow(row).length
        }
      }).map(toStudentWork))
      const materialItems = (workspace.materials || []).map((material) => ({
        ...material,
        archiveRole: isReferenceMaterialType(material.type) || isReferenceMaterialType(material.assetType)
            ? '范画'
            : ['课堂照片', '课堂视频'].includes(material.type) ? '课堂记录' : '范画'
      }))
      return {
        id: `task-${task.id}`,
        source: 'task',
        lessonId: task.id,
        date: task.date,
        dateValue: task.dateValue,
        time: task.time,
        classId: task.classId,
        className: klass?.name || '班级',
        classArchived: Boolean(task.classArchived || klass?.archived),
        classType: klass?.classType || '固定班',
        teacher: task.teacher,
        teacherArchived: Boolean(task.teacherArchived),
        course: course?.title || task.courseTitle || task.topic || task.course || task.courseCategoryName || '课程主题',
        courseArchived: Boolean(task.courseArchived || course?.archived),
        lessonType: task.lessonType,
        status: task.status,
        progress: progressForTask(task),
        totalFeedback: workspace.totalFeedback?.content || task.totalFeedback || '',
        totalFeedbackReady: (workspace.totalFeedback?.status === 'CONFIRMED'
          && Boolean(String(workspace.totalFeedback?.content || '').trim()))
          || Boolean(task.deliverySummary?.feedbackConfirmed || task.totalFeedbackReady),
        materials: materialItems,
        referenceMaterials: materialItems,
        coursewares: [],
        classroomMedia: materialItems.filter((item) => ['课堂照片', '课堂视频'].includes(item.type)),
        studentWorks,
        worksCount: studentWorks.reduce((total, item) => total + Number(item.artworkCount || 0), 0),
        shareReadyCount: studentWorks.filter((item) => item.shareReady).length,
        archivedCount: studentWorks.filter((item) => item.archived).length,
        highlights: studentWorks.reduce((total, item) => total + (item.artworks || []).filter((artwork) => artwork.highlight).length, 0),
        wheatStatus: trace?.status || task.wheatStatus || '待确认',
        cloudArchiveStatus: task.cloudArchiveStatus || '待上传',
        teacherEffect: workspace.archiveChecklist?.teacherEffectArchive || createArchiveChecklist().teacherEffectArchive,
        studentArchive: workspace.archiveChecklist?.studentCloudArchive || createArchiveChecklist().studentCloudArchive,
        archiveVersions: workspace.archiveVersions || [],
        shareStatus: workspace.sharePage?.status || '草稿'
      }
    })

    const historicalRecords = archives
      .filter((archive) => !archive.lessonId || !taskRecords.some((record) => record.lessonId === archive.lessonId))
      .map((archive) => {
        const relatedWorks = archiveRecords.filter((record) =>
          record.date === archive.date &&
          record.className === archive.className &&
          record.course === archive.course &&
          record.teacher === archive.teacher
        )
        const firstWork = relatedWorks[0]
        return {
          id: `archive-${archive.id}`,
          source: 'history',
          lessonId: archive.lessonId || null,
          date: archive.date,
          dateValue: archive.dateValue || firstWork?.dateValue || '',
          time: firstWork?.time || '',
          classId: firstWork?.classId || null,
          className: archive.className,
          classType: archive.classType || '固定班',
          teacher: archive.teacher,
          course: archive.course,
          lessonType: firstWork?.lessonType || '课次归档',
          status: '已完成',
          progress: 100,
          materials: [],
          referenceMaterials: [],
          coursewares: [],
          classroomMedia: [],
          studentWorks: relatedWorks.map((record) => {
            const artworks = Array.isArray(record.artworks) && record.artworks.length ? record.artworks : record.fileId || record.artwork ? [{
              artworkId: record.artworkId || record.sourceId || record.id,
              fileId: record.fileId,
              fileUrl: record.artwork || '',
              title: record.title || '学生作品',
              sortOrder: 0,
              highlight: Boolean(record.highlight),
              highlightNote: record.highlightNote || ''
            }] : []
            return {
              ...record,
              artworks,
              artworkCount: artworks.length,
              imageMatched: artworks.length > 0,
              imageConfirmed: artworks.length > 0,
              shareReady: Boolean(record.shareUrl),
              archived: true,
              highlight: artworks.some((artwork) => artwork.highlight)
            }
          }),
          worksCount: archive.works || relatedWorks.reduce((total, record) => total + Number(record.artworkCount || (record.artworks?.length || (record.artwork ? 1 : 0))), 0),
          shareReadyCount: relatedWorks.filter((record) => record.shareUrl).length,
          archivedCount: archive.works || relatedWorks.length,
          highlights: archive.highlights || relatedWorks.reduce((total, record) => total + (record.artworks || []).filter((artwork) => artwork.highlight).length, 0),
          wheatStatus: archive.wheatStatus || '已确认',
          cloudArchiveStatus: archive.cloudArchiveStatus || '历史归档',
          teacherEffect: {
            status: '已归档',
            title: `${archive.date}《${archive.className}--${archive.course}》${archive.teacher}`,
            imageCount: archive.works || relatedWorks.length,
            detail: `${archive.teacher}历史课效图 · ${archive.className} · ${archive.course}`,
            updatedAt: archive.date
          },
          studentArchive: { status: '已同步', detail: '历史学生作品档案已归档' },
          shareStatus: '已归档'
        }
      })

    return [...taskRecords, ...historicalRecords]
  })
  const teacherEffectArchiveRecords = computed(() => {
    if (teacherArchives.length) {
      return teacherArchives.map((effect) => {
        const sourceLesson = lessonArchiveRecords.value.find((lesson) => sameId(lesson.lessonId, effect.lessonId)) || {
          lessonId: effect.lessonId,
          classId: effect.classId,
          className: effect.className,
          classType: '固定班',
          date: effect.date,
          dateValue: effect.dateValue,
          time: effect.time,
          teacher: effect.teacher,
          course: effect.course,
          studentWorks: [],
          referenceMaterials: []
        }
        return {
          ...effect,
          imageCount: effect.imageCount || 0,
          detail: effect.failureReason || '老师课效长图已归档',
        cloudPath: effect.targetPath || '',
          sourceWorks: sourceLesson.studentWorks || [],
          sourceLesson
        }
      })
    }
    return lessonArchiveRecords.value
      .filter((lesson) => ['已生成', '已确认', '已同步', '已归档'].includes(lesson.teacherEffect?.status))
      .map((lesson) => ({
        id: `effect-${lesson.id}`,
        lessonId: lesson.lessonId,
        date: lesson.date,
        dateValue: lesson.dateValue,
        time: lesson.time,
        teacher: lesson.teacher,
        className: lesson.className,
        classType: lesson.classType,
        course: lesson.course,
        title: lesson.teacherEffect.title || `${lesson.date}《${lesson.className}--${lesson.course}》${lesson.teacher} ${lesson.time}`,
        status: lesson.teacherEffect.status,
        imageCount: lesson.teacherEffect.imageCount || lesson.worksCount,
        detail: lesson.teacherEffect.detail || '课效长图已生成',
        cloudPath: lesson.teacherEffect.detail?.includes('教学资料归档') ? lesson.teacherEffect.detail : '',
        cover: lesson.studentWorks.find((work) => work.artwork)?.artwork || lesson.referenceMaterials.find((material) => material.image)?.image || '',
        outputFileId: lesson.teacherEffect?.outputFileId
          || lesson.studentWorks.find((work) => work.artwork || work.fileId)?.fileId
          || lesson.referenceMaterials.find((material) => material.image || material.fileId)?.fileId
          || null,
        sourceWorks: lesson.studentWorks,
        sourceLesson: lesson
      }))
  })
  const latestLessonDate = computed(() =>
    [...new Set(tasks.map((task) => task.dateValue).filter(Boolean))].sort().at(-1) || ''
  )
  const qualityReviewForLesson = (lessonId) => {
    if (!lessonId) return null
    return qualityReviews.find((review) => sameId(review.lessonId, lessonId)) || null
  }
  // 根据课次列表摘要推算历史课次完成百分比，便于在非今日课次上回显进度。
  const progressFromDeliverySummary = (status, detail) => {
    if (['已完成', '无人到课'].includes(status)) return 100
    const summary = detail?.deliverySummary
    const attend = Number(summary?.attendedStudents || 0)
    if (!attend) return 0
    const done =
      attend +
      (Number(detail?.materialCount || 0) > 0 ? attend : 0) +
      Math.min(attend, Number(summary?.artworkReady || 0)) +
      (summary?.feedbackConfirmed ? attend : 0) +
      (summary?.archived ? attend : 0)
    return Math.min(100, Math.round((done / (attend * 5)) * 100))
  }

  const supervisionLessonRecords = computed(() => {
    const dashboardByLesson = new Map(supervisionDashboard.map((item) => [String(item.lessonId), item]))
    const detailByLesson = new Map(supervisionLessonDetails.map((item) => [String(item.id), item]))
    const seenLessonIds = new Set()

    const resolveReview = (lessonId, dashboard, status) => {
      const currentReview = qualityReviewForLesson(lessonId)
      const review = currentReview || dashboard?.review || (dashboard?.reviewId
        ? {
            id: dashboard.reviewId,
            lessonId: dashboard.lessonId,
            teacher: dashboard.teacherName,
            score: dashboard.score,
            comment: dashboard.reviewComment || '',
            status: dashboard.reviewStatus || '待评分',
            reviewedAt: dashboard.reviewedAt,
            version: dashboard.reviewVersion || 0
          }
        : null)
      const reviewStatus = status === '已完成'
        ? (review?.status || currentReview?.status || dashboard?.reviewStatus || '待评分')
        : status === '无人到课'
          ? '免评分'
          : (dashboard?.status || '未完成')
      return { review, reviewStatus }
    }

    const archiveRecordsList = lessonArchiveRecords.value.map((lesson) => {
      if (lesson.lessonId) seenLessonIds.add(String(lesson.lessonId))
      const dashboard = dashboardByLesson.get(String(lesson.lessonId))
      const detail = detailByLesson.get(String(lesson.lessonId))
      const { review, reviewStatus } = resolveReview(lesson.lessonId, dashboard, lesson.status)
      return {
        ...lesson,
        time: lesson.time || detail?.time || '',
        className: dashboard?.className || detail?.className || lesson.className,
        teacher: dashboard?.teacherName || detail?.teacher || lesson.teacher,
        course: dashboard?.courseTitle || detail?.course || lesson.course,
        review,
        totalFeedbackReady: Boolean(
          lesson.totalFeedbackReady
          || dashboard?.totalFeedbackReady
          || dashboard?.deliverySummary?.feedbackConfirmed
          || detail?.deliverySummary?.feedbackConfirmed
        ),
        reviewStatus
      }
    })

    // 补全未出现在今日任务列表中的历史/周期教管课次，确保按日期与周期趋势统计完整。
    const remoteOnlyList = supervisionDashboard
      .filter((item) => item?.lessonId && !seenLessonIds.has(String(item.lessonId)))
      .map((item) => {
        const detail = detailByLesson.get(String(item.lessonId))
        const status = item.lessonStatus || item.status || detail?.status || '待处理'
        const { review, reviewStatus } = resolveReview(item.lessonId, item, status)
        const summary = detail?.deliverySummary
        const wheatRaw = detail?.wheat?.status || ''
        const wheatStatus = wheatRaw === 'CONFIRMED'
          ? '已确认'
          : wheatRaw === 'EXEMPTED'
            ? '已免除'
            : wheatRaw === 'PENDING'
              ? '待确认'
              : (status === '无人到课' ? '已免除' : '待确认')
        return {
          id: `supervision-${item.lessonId}`,
          source: 'supervision',
          lessonId: item.lessonId,
          dateValue: item.dateValue || detail?.dateValue || '',
          date: item.date || detail?.date || displayDate(item.dateValue),
          time: detail?.time || item.time || '',
          classId: item.classId || detail?.classId || null,
          className: item.className || detail?.className || '班级',
          teacherId: item.teacherId || detail?.teacherId || null,
          teacher: item.teacherName || detail?.teacher || '',
          course: item.courseTitle || detail?.course || '课程主题',
          lessonType: item.lessonType || detail?.lessonType || '其他',
          status,
          progress: progressFromDeliverySummary(status, detail),
          materials: Number(detail?.materialCount || 0) > 0 ? new Array(Number(detail.materialCount)).fill({}) : [],
          worksCount: Number(summary?.artworkReady || 0),
          totalFeedbackReady: Boolean(item.totalFeedbackReady || summary?.feedbackConfirmed),
          shareReadyCount: Number(summary?.shareReady || 0),
          archivedCount: summary?.archived || status === '已完成' ? 1 : 0,
          wheatStatus,
          cloudArchiveStatus: summary?.archived || status === '已完成' ? '已归档' : '待上传',
          review,
          reviewStatus
        }
      })

    return [...archiveRecordsList, ...remoteOnlyList]
  })
  const pendingQualityReviews = computed(() =>
    supervisionLessonRecords.value.filter((lesson) => lesson.lessonId && lesson.status === '已完成' && lesson.review?.status !== '已评分')
  )
  const saveQualityReview = (payload) => {
    if (!isAdmin.value) {
      notify('无权限')
      return null
    }
    const lesson = supervisionLessonRecords.value.find((item) => sameId(item.lessonId, payload.lessonId))
    if (!lesson) {
      notify('没有找到要评分的课次')
      return null
    }
    if (lesson.status !== '已完成') {
      notify('课次完成后才能提交质量评分')
      return null
    }
    const score = Number(payload.score)
    if (!Number.isFinite(score) || score < 0 || score > 10) {
      notify('评分需要在 0-10 分之间')
      return null
    }
    const existing = qualityReviewForLesson(lesson.lessonId)
    const next = {
      id: existing?.id || nextId(qualityReviews),
      lessonId: lesson.lessonId,
      teacher: lesson.teacher,
      reviewer: currentUser.value?.name || '管理员',
      score,
      comment: payload.comment?.trim() || '',
      status: '已评分',
      reviewedAt: nowText()
    }
    if (existing) Object.assign(existing, next)
    else qualityReviews.unshift(next)
    return next
  }
  const studentHistoryFor = (studentId) => archiveRecords.filter((record) => sameId(record.studentId, studentId))
  const communicationRecordsFor = (studentId) =>
    communicationRecords
      .filter((record) => sameId(record.studentId, studentId))
      .sort((a, b) => String(b.recordedAt || '').localeCompare(String(a.recordedAt || '')))
  const archiveCollectionsForRecord = (recordId) => archiveCollections.filter((collection) => collection.recordIds.includes(recordId))
  const archiveEditLogsForRecord = (recordId) => archiveEditLogs.filter((log) => log.recordId === recordId)
  const canEditArchiveRecord = (record) => Boolean(
    record &&
    record.archiveStatus !== 'CURRENT' &&
    (isAdmin.value || authorizedClassIds.value.some((id) => sameId(id, record.classId)))
  )
  const archiveFieldLabels = {
    title: '作品标题',
    description: '作品说明',
    tags: '标签',
    note: '档案备注',
    highlight: '高光状态',
    highlightNote: '高光说明',
    framed: '装裱状态',
    framedAt: '装裱日期',
    frameFee: '装裱费用',
    framerName: '装裱人',
    frameNote: '装裱备注'
  }
  const archiveValueText = (key, value) => {
    if (key === 'highlight' || key === 'framed') return value ? '是' : '否'
    if (key === 'tags') return (value || []).join('、') || '无'
    if (key === 'frameFee') return `¥${Number(value || 0).toFixed(2)}`
    return value === '' || value === null || value === undefined ? '空' : String(value)
  }
  const updateArchiveRecord = (recordId, payload) => {
    const record = archiveRecords.find((item) => item.id === recordId)
    if (!record || !canEditArchiveRecord(record)) {
      notify('无权限')
      return null
    }

    const next = {
      title: payload.title?.trim() || '',
      description: payload.description?.trim() || '',
      tags: [...new Set((payload.tags || []).map((tag) => tag.trim()).filter(Boolean))],
      note: payload.note?.trim() || '',
      highlight: Boolean(payload.highlight),
      highlightNote: payload.highlight ? payload.highlightNote?.trim() || '' : '',
      framed: Boolean(payload.framed),
      framedAt: payload.framedAt || '',
      frameFee: Number(payload.frameFee || 0),
      framerId: payload.framerId || null,
      framerName: payload.framerName?.trim() || '',
      frameNote: payload.frameNote?.trim() || ''
    }
    const trackedKeys = Object.keys(archiveFieldLabels)
    const changes = trackedKeys
      .filter((key) => JSON.stringify(record[key] ?? (key === 'tags' ? [] : '')) !== JSON.stringify(next[key]))
      .map((key) => ({
        field: key,
        label: archiveFieldLabels[key],
        before: archiveValueText(key, record[key]),
        after: archiveValueText(key, next[key])
      }))

    if (!changes.length) {
      notify('作品档案没有需要保存的修改')
      return record
    }

    const updatedAt = nowText()
    const updatedBy = currentUser.value?.name || '未登录用户'
    Object.assign(record, next, { updatedAt, updatedBy })
    archiveEditLogs.unshift({
      id: nextId(archiveEditLogs),
      recordId,
      operator: updatedBy,
      time: updatedAt,
      reason: payload.changeReason?.trim() || '编辑作品档案',
      changes
    })
    return record
  }
  const createArchiveCollection = (payload) => {
    const selectedRecords = payload.recordIds
      .map((id) => archiveRecords.find((record) => record.id === id))
      .filter(Boolean)
    if (!selectedRecords.length) {
      notify('请先选择要发布的作品')
      return null
    }
    const id = nextId(archiveCollections)
    const firstRecord = selectedRecords[0]
    const title = payload.title?.trim() || `${firstRecord.studentName} · 高光作品集`
    const collection = {
      id,
      type: payload.type,
      title,
      owner: currentUser.value.name,
      target: payload.target?.trim() || `${firstRecord.studentName}家长`,
      className: firstRecord.className,
      createdAt: nowText(),
      status: '已发布',
      recordIds: selectedRecords.map((record) => record.id),
      link: '',
      intro: payload.intro?.trim() || '',
      summary: payload.summary?.trim() || '',
      teacherMessage: payload.teacherMessage?.trim() || '',
      displayConfig: {
        showDate: payload.showDate !== false,
        showCourse: payload.showCourse !== false,
        showComment: payload.showComment === true,
        showHighlight: payload.showHighlight !== false,
        showWatermark: payload.showWatermark !== false
      },
      note: payload.note?.trim() || ''
    }
    archiveCollections.unshift(collection)
    selectedRecords.forEach((record) => {
      record.collectionIds = [...new Set([...(record.collectionIds || []), id])]
    })
    notify('作品集已生成，可复制链接发送给家长')
    return collection
  }
  const copyArchiveCollectionLink = async (collection) => {
    await navigator.clipboard.writeText(`${collection.title}\n${collection.link}`)
    notify('已复制')
  }

  const isAttendanceMarked = (row) => row?.attendance && row.attendance !== '未标记'
  const artworkCountForRow = (row) => {
    const artworks = artworksForRow(row)
    if (artworks.length) return artworks.length
    return row?.imageMatched ? (row.imageFileIds?.length || 1) : 0
  }
  const isDeliveryConfirmed = (row) => {
    const artworks = artworksForRow(row)
    const imagesReady = artworks.length
      ? artworks.every((artwork) => artwork.imageMatched && artwork.imageConfirmed)
      : Boolean(row?.imageConfirmed)
    return row?.attendance === '到课' && imagesReady
  }
  const confirmedDeliveryCount = (rows = []) => rows.filter(isDeliveryConfirmed).length

  const counts = computed(() => ({
    total: sessionStudents.value.length,
    attendanceConfirmed: sessionStudents.value.length > 0 && sessionStudents.value.every(isAttendanceMarked),
    attend: sessionStudents.value.filter((item) => item.attendance === '到课').length,
    matched: sessionStudents.value.filter((item) => item.attendance === '到课' && item.imageMatched).length,
    imageConfirmed: sessionStudents.value.filter((item) => item.attendance === '到课' && item.imageConfirmed).length,
    records: sessionStudents.value.filter((item) => item.attendance === '到课' && item.record?.trim()).length,
    processed: sessionStudents.value.filter((item) => item.attendance === '到课' && item.processed).length,
    comments: sessionStudents.value.filter((item) => item.attendance === '到课' && item.comment?.trim()).length,
    totalFeedbackReady: totalFeedbackReady() ? 1 : 0,
    confirmed: sessionStudents.value.filter((item) => item.attendance === '到课' && item.confirmed).length,
    deliveryConfirmed: confirmedDeliveryCount(sessionStudents.value),
    studentDeliveryCompleted: sessionStudents.value.filter((item) => item.attendance === '到课'
      && studentDeliveryReadinessFor(item).ready && totalFeedbackReady()).length,
    highlights: sessionStudents.value.filter((item) => item.attendance === '到课' && item.highlight).length,
    artworkCount: sessionStudents.value.reduce((total, row) => total + artworkCountForRow(row), 0),
    confirmedArtworkCount: sessionStudents.value.reduce((total, row) => total + artworksForRow(row).filter((artwork) => artwork.imageMatched && artwork.imageConfirmed).length, 0),
    processedArtworkCount: sessionStudents.value.reduce((total, row) => total + artworksForRow(row).filter((artwork) => artwork.processed).length, 0),
    highlightArtworkCount: sessionStudents.value.reduce((total, row) => total + artworksForRow(row).filter((artwork) => artwork.highlight).length, 0),
    shareReady: sessionStudents.value.filter((item) => item.attendance === '到课' && item.shareReady).length,
    archived: sessionStudents.value.filter((item) => item.attendance === '到课' && item.archived).length,
    homeworkReady: homeworkIsAssigned(homework.value) && !homeworkPlainText(homework.value) ? 0 : 1,
    demoMaterials: demoMaterials.value.length,
    stepMaterials: stepMaterials.value.length,
    referenceImages: referenceImageMaterials.value.length,
    classroomMedia: classroomMediaMaterials.value.length,
    referenceMaterials: referenceMaterials.value.length,
    coursewares: 0,
    classroomMaterials: materials.value.length,
    classroomMaterialsDone: materials.value.length || materialsConfirmedEmpty.value ? 1 : 0,
    artworks: referenceImageMaterials.value.length,
    visibleMaterials: materials.value.filter((item) => item.visible).length
  }))

  /** 判断当前课次是否全员点名完成且无人到课 */
  const allStudentsAbsent = computed(() => isAllStudentsAbsent(sessionStudents.value))

  const steps = computed(() => {
    const noAttendanceSkip = activeTask.value?.status === '无人到课' || allStudentsAbsent.value
    const closedNoAttendance = activeTask.value?.status === '无人到课'
    return [
      { title: '课堂素材', done: noAttendanceSkip ? 1 : counts.value.classroomMaterialsDone, total: 1, skipped: noAttendanceSkip },
      { title: '课次与出勤', done: counts.value.attendanceConfirmed ? 1 : 0, total: 1, skipped: false },
      { title: '学生作品与课评', done: noAttendanceSkip ? 1 : counts.value.studentDeliveryCompleted, total: noAttendanceSkip ? 1 : counts.value.attend, skipped: noAttendanceSkip },
      { title: '课后任务与家长页面', done: noAttendanceSkip ? 1 : counts.value.homeworkReady, total: 1, skipped: noAttendanceSkip },
      { title: '提交归档', done: closedNoAttendance ? 1 : counts.value.archived, total: closedNoAttendance ? 1 : (noAttendanceSkip ? 1 : counts.value.attend), skipped: false }
    ]
  })

  const taskProgress = computed(() => {
    if (['已完成', '无人到课'].includes(activeTask.value?.status)) return 100
    if (allStudentsAbsent.value) return 80
    const total = counts.value.attend * 5 || 1
    const done =
      (counts.value.attendanceConfirmed ? counts.value.attend : 0) +
      (counts.value.classroomMaterialsDone ? counts.value.attend : 0) +
      counts.value.studentDeliveryCompleted +
      (counts.value.homeworkReady ? counts.value.attend : 0) +
      counts.value.archived
    return Math.min(100, Math.round((done / total) * 100))
  })

  const progressForTask = (task) => {
    if (['已完成', '无人到课'].includes(task.status)) return 100
    const workspace = ensureLessonWorkspace(task)
    const attendanceConfirmed = workspace.studentDeliveries.length > 0 && workspace.studentDeliveries.every(isAttendanceMarked)
    if (isAllStudentsAbsent(workspace.studentDeliveries)) return 80
    const rows = workspace.studentDeliveries.filter((row) => row.attendance === '到课')
    if (!rows.length) return 0
    const completed =
      (attendanceConfirmed ? rows.length : 0) +
      (workspace.materials.length || workspace.materialsConfirmedEmpty ? rows.length : 0) +
      rows.filter((row) => studentDeliveryReadinessFor(row).ready && workspace.totalFeedback?.status === 'CONFIRMED'
        && String(workspace.totalFeedback?.content || '').trim()).length +
      (homeworkIsAssigned(workspace.homework) && !homeworkPlainText(workspace.homework) ? 0 : rows.length) +
      rows.filter((row) => row.archived).length
    const workspaceProgress = Math.min(100, Math.round((completed / (rows.length * 5)) * 100))
    if (sameId(task.id, activeTaskId.value)) return taskProgress.value
    return workspaceProgress
  }

  const currentWarningItems = computed(() => buildLessonWarningItems({
    lessonStatus: activeTask.value?.status,
    hasRoster: sessionStudents.value.length > 0,
    attendanceAllMarked: sessionStudents.value.every(isAttendanceMarked),
    allStudentsAbsent: allStudentsAbsent.value,
    materialsReady: Boolean(materials.value.length || materialsConfirmedEmpty.value),
    homeworkMissing: Boolean(homeworkIsAssigned(homework.value) && !homeworkPlainText(homework.value)),
    hasAttending: attendingRows.value.length > 0,
    totalFeedbackReady: totalFeedbackReady(),
    totalFeedbackHasContent: String(totalFeedback.value?.content || '').trim().length > 0,
    studentFailures: attendingRows.value.map((row) => {
      const student = students.find((item) => sameId(item.id, row.studentId))
      return {
        studentId: row.studentId,
        studentName: student?.name || row.studentName || '学生',
        failures: studentDeliveryFailuresFor(row)
      }
    })
  }))

  const currentWarnings = computed(() => currentWarningItems.value.map((item) => item.label))

  const archiveDoneStatuses = ['已同步', '已上传', '已归档', '已生成', '已确认', '免确认', '已免除', '已跳过', '待老师确认发送', '已发送', '人工发送', '发送失败']
  const archiveRecordedStatuses = [...archiveDoneStatuses, '待绑定家长群']
  const archiveWorkingStatuses = ['上传中', '生成中', '创建中']
  const isArchiveDone = (item) => archiveDoneStatuses.includes(item.status)
  const isArchiveRecorded = (item) => archiveRecordedStatuses.includes(item.status)
  const touchDispatchStatus = (task) => String(task?.wecomDispatchStatusCode || task?.wecomDispatchStatus
    || task?.dispatchStatus || task?.statusCode || '').toUpperCase()
  const touchBusinessStatus = (task) => String(task?.statusCode || '').toUpperCase()
  const isWecomDispatchWorking = (task) => touchDispatchStatus(task) === 'PENDING_CREATE'
  const canResendWecomTask = (task) => Boolean(task?.id
    && ['PENDING_MEMBER_CONFIRM', 'SENT', 'MANUALLY_COMPLETED'].includes(touchBusinessStatus(task))
    && !isWecomDispatchWorking(task))
  const isParentTouchResending = (item) => String(item?.dispatchStatus || '').toUpperCase() === 'PENDING_CREATE'
  const cloudAttemptStatus = (value) => String(value?.syncAttemptStatus || '').toUpperCase()
  const cloudBatchIsWorking = (value) => {
    const attempt = cloudAttemptStatus(value)
    const status = String(value?.status || '').toUpperCase()
    return ['QUEUED', 'RUNNING'].includes(attempt) || (!attempt && ['QUEUED', 'RUNNING'].includes(status))
  }
  const cloudBatchIsFinished = (value) => {
    if (cloudBatchIsWorking(value)) return false
    return ['SUCCEEDED', 'FAILED', 'PARTIAL_FAILED', 'CANCELED'].includes(String(value?.status || '').toUpperCase())
  }
  const providerForId = (providerConfigId) => enabledCloudProviders.value.find((provider) => sameId(provider.id, providerConfigId))
  const isBaiduProvider = (provider) => String(provider?.providerType || provider?.type || '').toUpperCase() === 'BAIDU_NETDISK'
  const isBaiduCloudBatch = (value) => isBaiduProvider(providerForId(value?.providerConfigId))
  const isCloudOverwriteFailed = (value) => String(value?.status || '').toUpperCase() === 'SUCCEEDED'
    && cloudAttemptStatus(value) === 'FAILED'
  const isArchiveWorking = (item) => archiveWorkingStatuses.includes(item.status)
    || isParentTouchResending(item)
    || ['QUEUED', 'RUNNING'].includes(String(item?.syncAttemptStatus || '').toUpperCase())
  const studentArchivePathPreview = computed(() =>
    activeWorkspace.value.cloudJobs?.find((job) => job.targetPath)?.targetPath || '待生成'
  )
  const teacherEffectPathPreview = computed(() =>
    activeWorkspace.value.teacherEffect?.outputFileId ? '已生成' : '待生成'
  )
  const archiveChecklistItems = computed(() => {
    if (activeTask.value?.status === '无人到课' || allStudentsAbsent.value) {
      // 无人到课时状态标签已明确提示“已免除/免确认”，不重复附加说明文案
      return [
        {
          key: 'parentTouch',
          title: '家长发送与课堂交付',
          meta: '',
          action: '免处理',
          required: false,
          item: { status: '已免除', detail: '' }
        },
        {
          key: 'studentCloudArchive',
          title: '学生作品与照片百度归档',
          meta: '',
          action: '免处理',
          required: false,
          item: { status: '已免除', detail: '' }
        },
        {
          key: 'teacherEffectArchive',
          title: '老师课效长图归档',
          meta: '',
          action: '免处理',
          required: false,
          item: { status: '已免除', detail: '' }
        },
        {
          key: 'wheatTrace',
          title: '小麦消课确认',
          meta: '',
          action: '免确认',
          required: false,
          item: {
            ...archiveChecklist.value.wheatTrace,
            status: archiveChecklist.value.wheatTrace?.status === '已确认' ? '已确认' : '免确认',
            detail: ''
          }
        }
      ]
    }
    return [
      {
        key: 'parentTouch',
        title: activeTask.value?.status === '已完成' ? '家长发送记录' : '逐学生发给家长',
        meta: '',
        action: '逐人发送并勾选',
        required: true,
        item: activeTask.value?.status === '已完成' ? parentTouchHistoryFor({
          fallbackItem: archiveChecklist.value.parentTouch,
          lessonId: activeTask.value.id,
          checklistLessonId: parentSendChecklist.value.lessonId,
          checklistStudents: parentSendChecklist.value.students,
          attendingStudentIds: attendingRows.value.map((row) => row.studentId)
        }) : {
          ...archiveChecklist.value.parentTouch,
          status: sameId(parentSendChecklist.value.lessonId, activeTask.value?.id)
            && attendingRows.value.length > 0
            && attendingRows.value.every((row) => parentSendCheckFor(row)?.checked)
            ? '已发送' : '待发送',
          dispatchStatus: ''
        }
      },
      {
        key: 'studentCloudArchive',
        title: '学生作品与照片百度归档',
        meta: studentArchivePathPreview.value,
        action: '上传到网盘',
        required: Boolean(cloudArchiveRule.required || activeWorkspace.value.cloudBatch?.rosterInvalidated),
        item: archiveChecklist.value.studentCloudArchive
      },
      {
        key: 'teacherEffectArchive',
        title: '老师课效长图归档',
        meta: activeWorkspace.value.teacherEffect?.id
          ? (archiveChecklist.value.teacherEffectArchive.title || teacherEffectPathPreview.value)
          : defaultTeacherEffectTitle(activeTask.value || {}),
        action: '配置并生成',
        required: false,
        item: archiveChecklist.value.teacherEffectArchive
      },
      {
        key: 'wheatTrace',
        title: '小麦消课确认',
        // 状态标签和下方的勾选框已经说明了要做什么、做没做，不再重复提示文案
        meta: '',
        action: '确认已完成',
        required: true,
        item: archiveChecklist.value.wheatTrace
      }
    ]
  })
  const archiveChecklistProgress = computed(() => {
    const total = archiveChecklistItems.value.filter((item) => item.required).length || 1
    const done = archiveChecklistItems.value.filter((item) => item.required && isArchiveRecorded(item.item)).length
    return { done, total, percent: Math.round((done / total) * 100) }
  })
  const archiveChecklistReady = computed(() =>
    !currentWarnings.value.length && archiveChecklistItems.value.every((item) => !item.required || isArchiveRecorded(item.item))
  )
  const archiveChecklistPending = computed(() =>
    archiveChecklistItems.value.filter((item) => item.required && !isArchiveRecorded(item.item)).map((item) => item.title)
  )

  const toggleArchiveTarget = (target) => {
    if (target.required) return
    const selected = new Set(selectedArchiveTargets.value)
    if (selected.has(target.id)) selected.delete(target.id)
    else selected.add(target.id)
    selectedArchiveTargets.value = ['system', ...[...selected].filter((id) => id !== 'system' && id !== 'wheat'), 'wheat']
  }

  const selectCloudArchiveProvider = (providerConfigId) => {
    if (!providerConfigId) return
    const otherTargets = selectedArchiveTargets.value.filter((id) =>
      id !== 'system' && id !== 'wheat' && !String(id).startsWith('cloud:')
    )
    selectedArchiveTargets.value = ['system', ...otherTargets, `cloud:${providerConfigId}`, 'wheat']
  }

  const createShareToken = () => {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID().replaceAll('-', '')
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
  }

  const ensureStudentToken = (lessonId, studentId) => {
    const workspace = ensureLessonWorkspace(tasks.find((task) => sameId(task.id, lessonId)))
    if (!workspace.sharePage.studentTokens) workspace.sharePage.studentTokens = {}
    if (!workspace.sharePage.studentTokens[studentId]) workspace.sharePage.studentTokens[studentId] = createShareToken()
    return workspace.sharePage.studentTokens[studentId]
  }

  const studentShareUrlFor = (rowOrId) => {
    return ''
  }

  const parentShareUrl = computed(() => studentShareUrlFor(activeStudentId.value))

  const qrText = computed(() => `QR · ${activeShareMode.value === 'class' ? activeClass.value.name : activeStudent.value?.name || ''}`)

  const fileNameFor = (row) => {
    const student = students.find((item) => sameId(item.id, row.studentId))
    return `${activeTask.value.date}-${activeClass.value.name}-${student.name}-${activeCourse.value.title}.jpg`
  }

  const exportText = computed(() =>
    attendingRows.value
      .map((row, index) => {
        const student = students.find((item) => item.id === row.studentId)
        const link = studentShareUrlFor(row)
        return `${index + 1}. ${student.name}\n作品文件：${fileNameFor(row)}\n家长页面：${link}\n总课评：${totalFeedback.value?.content || '待填写'}${row.comment ? `\n学生补充课评：${row.comment}` : ''}`
      })
      .join('\n\n')
  )

  // 提示按类型决定停留时间：错误要留够时间让老师看清，成功提示则尽快退场。
  const TOAST_DURATIONS = { success: 2600, info: 3200, warning: 5000, error: 7000 }
  const TOAST_LIMIT = 4
  const toastTimers = new Map()
  let toastSeq = 0
  const classifyToast = (message) => {
    if (/^已|已[复保存创建删除更新提交发送恢复确认]|成功|完成/.test(message)) return 'success'
    return 'info'
  }
  const dismissToast = (id) => {
    clearTimeout(toastTimers.get(id))
    toastTimers.delete(id)
    toasts.value = toasts.value.filter((item) => item.id !== id)
  }
  const armToast = (item) => {
    clearTimeout(toastTimers.get(item.id))
    toastTimers.set(item.id, setTimeout(() => dismissToast(item.id), TOAST_DURATIONS[item.type] || TOAST_DURATIONS.info))
  }
  const notify = (message, type = 'auto') => {
    const text = String(message ?? '').trim()
    if (!text) return
    // 旧代码在失败后会立刻读取 toast 当作错误文案，保留这个短暂的最近一条消息。
    toast.value = text
    setTimeout(() => {
      if (toast.value === text) toast.value = ''
    }, 2200)
    const resolved = type === 'auto' ? classifyToast(text) : type
    const duration = TOAST_DURATIONS[resolved] || TOAST_DURATIONS.info
    const existing = toasts.value.find((item) => item.message === text && item.type === resolved)
    if (existing) {
      existing.count += 1
      existing.duration = duration
      armToast(existing)
      return
    }
    const item = { id: ++toastSeq, type: resolved, message: text, count: 1, duration }
    const next = [...toasts.value, item]
    while (next.length > TOAST_LIMIT) dismissToast(next.shift().id)
    toasts.value = next
    armToast(item)
  }

  const markStudentLinkCopied = (studentId) => {
    copiedStudentId.value = studentId
    setTimeout(() => {
      if (copiedStudentId.value === studentId) copiedStudentId.value = null
    }, 1600)
  }

  const nowText = () => new Date().toLocaleString('zh-CN', { hour12: false })
  const nextId = (collection) => Math.max(0, ...collection.map((item) => item.id || 0)) + 1
  // 按创建时间倒序插入内存列表顶部（若同 ID 已存在则原地更新），保持与后端 created_at DESC 一致。
  const prependOrReplaceRecord = (collection, record) => {
    if (!Array.isArray(collection) || !record) return
    const index = collection.findIndex((item) => sameId(item?.id, record?.id))
    if (index >= 0) collection.splice(index, 1, record)
    else collection.unshift(record)
  }
  const addStatusLog = (objectType, objectId, before, after, reason, source = '工作台', lessonId = activeTask.value?.id || null) => {
    statusChangeLogs.unshift({
      id: nextId(statusChangeLogs),
      lessonId,
      objectType,
      objectId,
      before,
      after,
      operator: currentUser.value?.name || '未登录用户',
      time: nowText(),
      reason,
      source
    })
  }

  const lessonStatusLogs = computed(() => statusChangeLogs.filter((log) => sameId(log.lessonId, activeTask.value.id)))

  const transitionLesson = (action, reason, exceptionType = '') => {
    const task = activeTask.value
    const before = task.status
    const rules = {
      start: { from: ['待处理'], to: '处理中' },
      exception: { from: ['待处理', '处理中'], to: '异常' },
      recover: { from: ['异常'], to: '处理中' },
      reopen: { from: ['已完成', '无人到课'], to: '处理中', admin: true }
    }
    const rule = rules[action]
    if (!rule || !rule.from.includes(before)) {
      notify(`当前状态是“${before}”，不能执行这个操作`)
      return false
    }
    if (rule.admin && !isAdmin.value) {
      notify('无权限')
      return false
    }
    if (action !== 'start' && !reason?.trim()) {
      notify('请填写本次状态变更原因')
      return false
    }
    if (action === 'exception' && !exceptionType) {
      notify('请先选择异常类型')
      return false
    }
    task.status = rule.to
    task.exceptionType = action === 'exception' ? exceptionType : task.exceptionType || ''
    task.exceptionReason = action === 'exception' ? reason.trim() : task.exceptionReason || ''
    if (action === 'recover') task.recoveryReason = reason.trim()
    if (action === 'reopen') {
      task.reopenReason = reason.trim()
      task.archived = false
      showReport.value = false
    }
    addStatusLog('课次', task.id, before, rule.to, action === 'start' ? '开始课后处理' : reason.trim())
    return true
  }

  const runAction = async (label, message, action) => {
    const token = beginProcessing(label)
    try {
      await wait(420)
      await action()
      await wait(220)
    } finally {
      endProcessing(token)
    }
    notify(message)
  }

  const pulsePreview = () => {
    previewPulse.value = false
    requestAnimationFrame(() => {
      previewPulse.value = true
      setTimeout(() => {
        previewPulse.value = false
      }, 900)
    })
  }

  const pulseComment = () => {
    commentPulse.value = false
    requestAnimationFrame(() => {
      commentPulse.value = true
      setTimeout(() => {
        commentPulse.value = false
      }, 900)
    })
  }

  const selectTask = (task) => {
    if (!isAdmin.value && !authorizedClassIds.value.some((id) => sameId(id, task.classId))) {
      notify('无权限')
      return
    }
    cancelJobWatchers()
    selectedTaskSnapshot.value = task
    ensureLessonWorkspace(task)
    activeTaskId.value = task.id
  }

  const applyAttendanceLocally = (row, value) => {
    if (!row?.studentId || !value) return false
    const workspace = lessonWorkspaces[String(row.lessonId)] || activeWorkspace.value
    const draft = workspace.attendanceDraft || (workspace.attendanceDraft = createAttendanceDraftState())
    const key = String(row.studentId)
    const baseline = draft.baselines[key] || {
      status: row.attendance || '未标记',
      note: String(row.note || ''),
      attendanceVersion: Number(row.attendanceVersion ?? row.version ?? 0)
    }
    draft.baselines[key] = baseline
    const nextStatus = String(value)
    row.attendance = nextStatus
    if (value !== '到课') {
      row.imageMatched = false
      row.imageConfirmed = false
      row.processed = false
      row.confirmed = false
      row.shareReady = false
      row.archived = false
    } else {
      if (!row.images?.length && row.image) row.images = [row.image]
      row.imageMatched = Boolean(row.images?.length)
      row.imageConfirmed = row.imageMatched
    }
    if (nextStatus === baseline.status && String(row.note || '') === baseline.note) {
      delete draft.changes[key]
      delete draft.baselines[key]
    } else {
      draft.changes[key] = {
        studentId: row.studentId,
        status: toApiAttendanceStatus(nextStatus),
        uiStatus: nextStatus,
        note: String(row.note || '') || null,
        attendanceVersion: baseline.attendanceVersion
      }
    }
    draft.status = attendanceDraftHasUnsavedChanges(draft) ? 'DIRTY' : 'SAVED'
    draft.error = ''
    return true
  }

  const applyAttendanceToAll = (value) => {
    let changed = 0
    sessionStudents.value.forEach((row) => {
      if (applyAttendanceLocally(row, value)) changed += 1
    })
    return changed
  }

  const attendanceDraftStatusFor = (lessonId = activeTaskId.value) => {
    const draft = lessonWorkspaces[String(lessonId)]?.attendanceDraft
    const status = String(draft?.status || '').toUpperCase()
    if (status === 'SAVING') return '保存中'
    if (status === 'ERROR') return '保存失败'
    if (status === 'DIRTY' || attendanceDraftHasUnsavedChanges(draft)) return '未保存'
    return '已保存'
  }

  const parentSendDraftStatusFor = (lessonId = activeTaskId.value) => {
    const draft = lessonWorkspaces[String(lessonId)]?.parentSendDraft
    const status = String(draft?.status || '').toUpperCase()
    if (status === 'SAVING') return '保存中'
    if (status === 'ERROR') return '保存失败'
    if (status === 'DIRTY' || parentSendDraftHasUnsavedChanges(draft)) return '未保存'
    return '已保存'
  }

  const toggleMaterialVisible = (material) => {
    if (isReferenceMaterialType(material?.type) || isReferenceMaterialType(material?.assetType)) {
      material.visible = false
      return
    }
    material.visible = !material.visible
  }

  const releaseLocalMaterialUrl = (material) => {
    if (material?.fileUrl && String(material.fileUrl).startsWith('blob:')) URL.revokeObjectURL(material.fileUrl)
  }

  const addMaterial = (type = MATERIAL_CATEGORIES.REFERENCE) => {
    materials.value.push({
      id: Date.now(),
      lessonId: activeTaskId.value,
      type,
      title: `新上传${type} ${materials.value.length + 1}`,
      image: '',
      visible: defaultMaterialVisible(type)
    })
  }

  const uploadLessonMaterial = (input, category = MATERIAL_CATEGORIES.REFERENCE) => {
    const files = filesFromInput(input)
    if (!files.length) return
    files.forEach((file, index) => {
      const url = URL.createObjectURL(file)
      const extension = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : ''
      materials.value.push({
        id: Date.now() + index,
        lessonId: activeTaskId.value,
        type: uiMaterialTypeForUpload(category, file),
        title: category === '课件' ? file.name : file.name.replace(/\.[^.]+$/, ''),
        image: category === '课件' ? '' : url,
        fileUrl: url,
        fileName: file.name,
        fileExt: extension,
        fileSize: file.size,
        visible: defaultMaterialVisible(category)
      })
    })
    materialsConfirmedEmpty.value = false
    if (input?.target) input.target.value = ''
  }

  const removeLessonMaterial = (material) => {
    const index = materials.value.findIndex((item) => item.id === material.id)
    if (index < 0) return
    releaseLocalMaterialUrl(material)
    materials.value.splice(index, 1)
    if (!materials.value.length) materialsConfirmedEmpty.value = false
  }

  const replaceLessonMaterial = (material, file, category = materialCategoryForType(material?.type)) => {
    if (!material || !file) return false
    const index = materials.value.findIndex((item) => item.id === material.id)
    if (index < 0) return false
    const previousUrl = material.fileUrl
    const url = URL.createObjectURL(file)
    const extension = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : ''
    materials.value.splice(index, 1, {
      ...material,
      id: Date.now(),
      type: uiMaterialTypeForUpload(category, file),
      title: category === '课件' ? file.name : file.name.replace(/\.[^.]+$/, ''),
      image: category === '课件' ? '' : url,
      fileUrl: url,
      fileName: file.name,
      fileExt: extension,
      fileSize: file.size,
      visible: category === MATERIAL_CATEGORIES.CLASSROOM ? Boolean(material.visible) : defaultMaterialVisible(category)
    })
    if (previousUrl && String(previousUrl).startsWith('blob:')) URL.revokeObjectURL(previousUrl)
    return true
  }

  const confirmNoLessonMaterials = () => {
    materialsConfirmedEmpty.value = !materialsConfirmedEmpty.value
  }

  const chooseImageTemplate = (index) => {
    const picked = new Set(selectedImageTemplates.value)
    if (index === 0) {
      selectedImageTemplates.value = [0]
      pulsePreview()
      return
    }
    picked.delete(0)
    if (picked.has(index)) picked.delete(index)
    else picked.add(index)
    selectedImageTemplates.value = [...picked]
    pulsePreview()
  }

  const removeImageTemplate = (index) => {
    selectedImageTemplates.value = selectedImageTemplates.value.filter((item) => item !== Number(index))
    pulsePreview()
  }

  const chooseCommentTemplate = (index) => {
    selectedCommentTemplate.value = index
    pulseComment()
  }

  const parseBulkRecord = () => {
    bulkRecord.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => {
        const [rawName, ...rest] = line.split(/[:：]/)
        const student = students.find((item) => item.name === rawName.trim() || item.nickname === rawName.trim())
        const row = student ? sessionStudents.value.find((item) => item.studentId === student.id) : null
        if (row && rest.length) row.record = rest.join('：').trim()
      })
  }

  const simulateVoice = async () => {
    const row = activeSessionStudent.value
    const student = activeStudent.value
    if (!row || row.attendance !== '到课') return
    await runAction('正在将语音转成文字...', '语音内容已添加到当前学生记录', async () => {
      const samples = {
        彤彤: '今天用色很大胆，叶子比上次更舒展，背景留白可以再注意。',
        浩浩: '今天的画面很有故事感，涂色均匀了很多，细节可以继续深入。',
        安安: '今天构图很完整，画面排列有节奏，背景层次可以再丰富。'
      }
      const text = samples[student?.name] || '今天课堂参与认真，能够跟随步骤完成作品，也有自己的表达。'
      row.record = row.record?.trim() ? `${row.record.trim()} ${text}` : text
    })
  }

  const matchImages = async () => {
    await runAction('正在匹配作品图片...', `已匹配 ${counts.value.attend} 张作品`, async () => {
      sessionStudents.value.forEach((row) => {
        if (row.attendance === '到课') row.imageMatched = true
      })
    })
  }

  const addAiLog = (type, target, status, message, retry = 0) => {
    aiCallLogStore.unshift({
      id: Date.now() + aiCallLogStore.length,
      lessonId: activeTaskId.value,
      time: '刚刚',
      type,
      target,
      status,
      retry,
      cost: status === '成功' ? '0.012' : '0.000',
      message
    })
  }

  const confirmImages = () => {
    attendingRows.value.forEach((row) => {
      if (row.imageMatched) {
        if (row.processedImage && row.imageProcessStatus === '成功') row.image = row.processedImage
        row.imageConfirmed = true
      }
    })
  }

  const confirmCurrentImage = (mode = 'processed') => {
    const row = activeSessionStudent.value
    if (!row) return false
    if (mode === 'processed' && row.processedImage) row.image = row.processedImage
    else row.image = row.originalImage || row.image
    row.imageConfirmed = true
    return true
  }

  const processImages = async () => {
    const effectNames = activeImageTemplates.value.map((template) => template.name).join('、')
    await runAction('正在进行作品美化和水印处理...', `已按“${effectNames}”处理 ${counts.value.matched} 张作品`, async () => {
      sessionStudents.value.forEach((row) => {
        if (row.attendance === '到课' && row.imageMatched) {
          const student = students.find((item) => item.id === row.studentId)
          row.imageProcessStatus = '成功'
          row.imageProcessError = ''
          row.processedImage = row.originalImage || row.image
          row.processed = true
          row.imageConfirmed = false
          addAiLog('图片处理', student?.name || '学生', '成功', '已生成处理图，等待老师确认')
        }
      })
      pulsePreview()
    })
  }

  const failCurrentImageProcess = () => {
    const row = activeSessionStudent.value
    const student = activeStudent.value
    row.imageProcessStatus = '失败'
    row.imageProcessError = '接口返回质量不足，请重试或保留原图'
    row.processed = false
    row.processedImage = ''
    row.imageConfirmed = false
    addAiLog('图片处理', student?.name || '当前学生', '失败', row.imageProcessError, 1)
    notify(`${student?.name || '当前学生'}图片处理失败，可重试或确认原图`)
  }

  const retryCurrentImageProcess = async () => {
    const row = activeSessionStudent.value
    const student = activeStudent.value
    await runAction('正在重试图片处理...', `${student?.name || '当前学生'}处理图已重新生成`, async () => {
      row.imageProcessStatus = '成功'
      row.imageProcessError = ''
      row.processedImage = row.originalImage || row.image
      row.processed = true
      row.imageConfirmed = false
      addAiLog('图片处理', student?.name || '当前学生', '成功', '重试成功，等待老师确认', 1)
      pulsePreview()
    })
  }

  const generateOne = (row) => {
    const student = students.find((item) => item.id === row.studentId)
    row.confirmed = false
    const record = row.record || ''
    const inferredFocus = /色|涂|暖|冷/.test(record) ? '色彩' : /想法|故事|创意|想象/.test(record) ? '想象力' : /构图|画面|主体|层次|空间/.test(record) ? '构图' : '细节'
    const complimentMap = {
      色彩: '今天的色彩选择很大胆，画面一下子就亮了起来',
      想象力: '今天的想法很丰富，能把自己的故事放进画面里',
      构图: '今天画面安排很完整，主体和周围元素关系更清楚了',
      细节: '今天观察得很认真，小细节处理得比之前更稳定'
    }
    const suggestionMap = {
      色彩: '下次可以试着让背景留白更舒服，画面会更透气',
      想象力: '下次可以把关键角色的细节再刻画得更明确',
      构图: '下次可以继续加强前后层次，让画面更有空间感',
      细节: '下次可以在主体和背景之间做一点更清楚的区分'
    }
    const observation = record.trim() ? `课堂记录中可以看到：${record.trim()}` : '课堂中能够认真跟随步骤完成作品'
    row.comment = `${student.nickname}今天表现很棒，${complimentMap[inferredFocus]}。${observation} 本节课围绕“${activeCourse.value.title}”完成练习，也保留了自己的表达。${suggestionMap[inferredFocus]}。继续保持这份专注和大胆。`
    if (activeCommentTemplate.value.name === '低龄鼓励版') {
      row.comment = `${student.nickname}今天特别投入，${complimentMap[inferredFocus]}。${observation} 老师能看到他很愿意大胆尝试。下次我们继续鼓励他把喜欢的细节画得更多一些，相信会越来越棒。`
    }
    if (activeCommentTemplate.value.name === '专业简洁版') {
      row.comment = `${student.nickname}本节课能围绕“${activeCourse.value.title}”完成主体表达，${complimentMap[inferredFocus]}。${observation} 下一步建议继续关注画面层次和细节完整度，让作品呈现更稳定。`
    }
    row.confirmed = Boolean(row.comment.trim())
  }

  const generateAll = async () => {
    const token = beginProcessing('正在生成全班 1v1 课评...')
    try {
      for (const row of attendingRows.value) {
        await wait(260)
        generateOne(row)
        activeStudentId.value = row.studentId
        addAiLog('课评生成', students.find((item) => item.id === row.studentId)?.name || '学生', '成功', '生成 1v1 课评并自动保存')
        pulseComment()
      }
      await wait(180)
    } finally {
      endProcessing(token)
    }
  }

  const confirmAll = () => {
    attendingRows.value.forEach((row) => {
      if (row.comment) row.confirmed = true
    })
  }

  const confirmCurrentComment = () => {
    const row = activeSessionStudent.value
    if (!row?.comment?.trim()) {
      notify('当前学生还没有课评内容')
      return false
    }
    row.confirmed = true
    return true
  }

  const toggleHighlight = (row) => {
    row.highlight = !row.highlight
    if (row.highlight && !row.highlightNote) row.highlightNote = '作品表现突出，可作为本节课高光展示。'
  }

  const toggleHomeworkLink = (id) => {
    if (!Array.isArray(homework.value.externalLinkIds)) homework.value.externalLinkIds = []
    const normalizedId = fromApiId(id)
    if (normalizedId === null || normalizedId === undefined) return
    const before = shareDraftSignatureForWorkspace(activeWorkspace.value)
    const index = homework.value.externalLinkIds.findIndex((item) => sameId(item, normalizedId))
    if (index >= 0) homework.value.externalLinkIds.splice(index, 1)
    else homework.value.externalLinkIds.push(normalizedId)
    if (before !== shareDraftSignatureForWorkspace(activeWorkspace.value)) markShareDraftDirty()
  }

  const setHomeworkMode = (mode, { markDirty = true } = {}) => {
    const before = shareDraftSignatureForWorkspace(activeWorkspace.value)
    const nextMode = mode === 'ASSIGNED' ? 'ASSIGNED' : 'NONE'
    homework.value.taskMode = nextMode
    if (nextMode === 'NONE') {
      homework.value.visible = false
      displayConfig.value.showHomework = false
    } else {
      homework.value.visible = true
      displayConfig.value.showHomework = true
    }
    const changed = before !== shareDraftSignatureForWorkspace(activeWorkspace.value)
    if (changed && markDirty) markShareDraftDirty()
    return changed
  }

  const applyHomeworkExample = ({ content = '', requirement = '' } = {}) => {
    const before = shareDraftSignatureForWorkspace(activeWorkspace.value)
    setHomeworkMode('ASSIGNED', { markDirty: false })
    homework.value.content = content
    homework.value.requirement = requirement
    if (before !== shareDraftSignatureForWorkspace(activeWorkspace.value)) markShareDraftDirty()
  }

  const shareDraftPayload = () => ({
    lesson: clone(activeTask.value),
    klass: clone(activeClass.value),
    course: clone(activeCourse.value),
    // 课次总课评属于本节课，不复制到学生记录中。
    totalFeedback: {
      content: totalFeedback.value?.content || '',
      version: Number(totalFeedback.value?.version || 0)
    },
    // 学生记录只属于老师内部档案，不能随家长页面草稿保存或参与展示版本内容。
    studentDeliveries: sessionStudents.value.map(({ studentRecords, ...row }) => clone(row)),
    students: clone(students),
    materials: clone(materials.value),
    homework: clone(homework.value),
    displayConfig: clone(displayConfig.value),
    school: clone(school),
    externalLinks: clone(selectedExternalLinks.value)
  })

  const shareContentHash = () => JSON.stringify({
    lesson: {
      id: activeTask.value.id,
      date: activeTask.value.date,
      time: activeTask.value.time,
      lessonType: activeTask.value.lessonType,
      classId: activeTask.value.classId,
      courseId: activeTask.value.courseId
    },
    studentDeliveries: sessionStudents.value.map(({ shareReady, archived, studentRecords, ...row }) => row),
    totalFeedback: totalFeedback.value?.content || '',
    materials: materials.value,
    homework: homework.value,
    displayConfig: Object.fromEntries(Object.entries(displayConfig.value).filter(([key]) => !['publicStatus', 'expiresAt', 'expiresAtTimestamp'].includes(key))),
    externalLinks: selectedExternalLinks.value
  })

  const saveShareDraft = (reason = '调整展示内容') => {
    const before = sharePage.value.status
    if (before === '草稿') {
      notify('内容没有变化')
      return false
    }
    sharePage.value.status = '草稿'
    sharePage.value.draftVersion = Math.max(sharePage.value.draftVersion, sharePage.value.publishedVersion + 1)
    displayConfig.value.publicStatus = '草稿'
    persistSharePage(activeTask.value.id, sharePage.value)
    addStatusLog('家长页面', activeTask.value.id, before, '草稿', reason)
    notify('已保存，发布后家长才会看到新内容')
    return true
  }

  const generateSharePages = async () => {
    if (!totalFeedbackReady()) {
      notify('发布失败：请先填写总课评并等待自动保存完成')
      return false
    }
    const missing = attendingRows.value.filter((row) => !isDeliveryConfirmed(row))
    if (missing.length) {
      notify(`发布失败：还有 ${missing.length} 名学生的作品未确认`)
      return false
    }
    attendingRows.value.forEach((row) => ensureStudentToken(activeTask.value.id, row.studentId))
    const payload = shareDraftPayload()
    const payloadHash = shareContentHash()
    if (sharePage.value.publishedVersion && sharePage.value.lastPublishedHash === payloadHash) {
      const before = sharePage.value.status
      sharePage.value.status = '已发布'
      sharePage.value.draftVersion = sharePage.value.publishedVersion
      displayConfig.value.publicStatus = '已发布'
      persistSharePage(activeTask.value.id, sharePage.value)
      if (before !== '已发布') addStatusLog('家长页面', activeTask.value.id, before, '已发布', '草稿内容与已发布版本一致，恢复原发布状态')
      notify('无需重复操作')
      return false
    }
    await runAction('正在发布家长页面和二维码...', '', async () => {
      const before = sharePage.value.status
      attendingRows.value.forEach((row) => {
        ensureStudentToken(activeTask.value.id, row.studentId)
        row.shareReady = true
      })
      sharePage.value.publishedVersion += 1
      sharePage.value.draftVersion = sharePage.value.publishedVersion
      sharePage.value.status = '已发布'
      sharePage.value.publishedSnapshot = payload
      sharePage.value.lastPublishedHash = payloadHash
      sharePage.value.publishedAt = nowText()
      displayConfig.value.expiresAtTimestamp = Date.now() + Math.max(1, Number(displayConfig.value.expiresInDays) || 1) * 24 * 60 * 60 * 1000
      sharePage.value.expiresAtTimestamp = displayConfig.value.expiresAtTimestamp
      displayConfig.value.expiresAt = new Date(displayConfig.value.expiresAtTimestamp).toLocaleString('zh-CN', { hour12: false })
      sharePage.value.revokedAt = ''
      sharePage.value.revokedReason = ''
      persistSharePage(activeTask.value.id, sharePage.value)
      activeTask.value.shareGenerated = true
      displayConfig.value.publicStatus = '已发布'
      addStatusLog('家长页面', activeTask.value.id, before, '已发布', `发布 V${sharePage.value.publishedVersion}`)
      pulsePreview()
    })
    notify('家长页面已发布')
    return true
  }

  const revokeSharePage = (reason) => {
    if (!isAdmin.value) {
      notify('无权限')
      return false
    }
    if (!reason?.trim()) {
      notify('请填写撤销原因')
      return false
    }
    if (sharePage.value.status === '已失效') {
      notify('无需重复操作')
      return false
    }
    const before = sharePage.value.status
    sharePage.value.status = '已失效'
    sharePage.value.revokedAt = nowText()
    sharePage.value.revokedReason = reason.trim()
    displayConfig.value.publicStatus = '已失效'
    persistSharePage(activeTask.value.id, sharePage.value)
    addStatusLog('家长页面', activeTask.value.id, before, '已失效', reason.trim())
    notify('家长页面已撤销，现有链接已失效')
    return true
  }

  const getLessonWorkspace = (lessonId) => lessonWorkspaces[String(lessonId)]
  const isShareAccessible = (route) => {
    const workspace = getLessonWorkspace(route.lessonId)
    return Boolean(
      route.type === 'student' &&
      workspace?.sharePage?.publishedSnapshot &&
      workspace.sharePage.status !== '已失效' &&
      (!workspace.sharePage.expiresAtTimestamp || Date.now() < workspace.sharePage.expiresAtTimestamp) &&
      route.token &&
      route.token === workspace.sharePage.studentTokens?.[route.studentId]
    )
  }

  const currentWheatLessonLabel = () => `${activeTask.value.date} ${activeTask.value.time} · ${activeClass.value.name}`

  const confirmWheatTrace = () => {
    const lesson = currentWheatLessonLabel()
    let trace = wheatTraces.find((item) => sameId(item.lessonId, activeTask.value.id) || item.lesson === lesson)
    if (!trace) {
      trace = {
        id: Date.now(),
        lessonId: activeTask.value.id,
        lesson,
        course: activeCourse.value.title,
        teacher: activeTask.value.teacher,
        type: activeTask.value.lessonType,
        status: '已确认',
        source: '归档第五步确认',
        note: '已在小麦完成本节课消课',
        processedAt: nowText()
      }
      wheatTraces.unshift(trace)
    } else {
      Object.assign(trace, {
        lessonId: activeTask.value.id,
        lesson,
        status: '已确认',
        note: '已在小麦完成本节课消课',
        processedAt: nowText()
      })
    }
    activeTask.value.wheatStatus = '已确认'
    setArchiveChecklistItem('wheatTrace', {
      status: '已确认',
      traceId: trace.id,
      version: Number(trace.version || 0),
      detail: ''
    })
    return trace
  }

  const confirmWheatTraceTask = async () => {
    if (archiveActionBlocked()) return false
    if (archiveChecklist.value.wheatTrace.status === '已确认') {
      notify('无需重复操作')
      return false
    }
    await runAction('正在确认小麦消课...', '已确认在小麦完成本节课消课', async () => {
      confirmWheatTrace()
    })
    return true
  }

  const setArchiveChecklistItem = (key, patch) => {
    const item = archiveChecklist.value[key]
    if (!item) return
    Object.assign(item, patch, { updatedAt: nowText() })
  }

  const archiveActionBlocked = () => {
    if (activeTask.value.status === '异常') {
      notify('请先恢复异常课次再执行归档动作')
      return true
    }
    if (activeTask.value.status !== '处理中') {
      notify(`课次当前为“${activeTask.value.status}”，请先开始处理`)
      return true
    }
    if (currentWarnings.value.length) {
      notify(`还有 ${currentWarnings.value.length} 项前置内容未完成`)
      return true
    }
    return false
  }

  const writeLessonArchiveRecords = (trace = null, storageTarget = '系统作品档案') => {
    attendingRows.value.forEach((row) => {
      if (row.shareReady) row.archived = true
    })
    const wheatStatus = trace?.status || activeTask.value.wheatStatus || '待确认'
    const summary = archives.find((item) => item.lessonId === activeTask.value.id)
    const summaryPayload = {
      lessonId: activeTask.value.id,
      date: activeTask.value.date,
      dateValue: activeTask.value.dateValue,
      className: activeClass.value.name,
      course: activeCourse.value.title,
      works: counts.value.attend,
      comments: counts.value.totalFeedbackReady ? counts.value.attend : 0,
      highlights: counts.value.highlights,
      teacher: activeTask.value.teacher,
      wheatStatus,
      cloudArchiveStatus: activeTask.value.cloudArchiveStatus || '待上传'
    }
    if (summary) Object.assign(summary, summaryPayload)
    else archives.unshift({ id: Date.now() + 1, ...summaryPayload })
    attendingRows.value.forEach((row) => {
      const student = students.find((item) => item.id === row.studentId)
      if (!student) return
      const existing = archiveRecords.find((record) => record.lessonId === activeTask.value.id && record.studentId === row.studentId)
      const payload = {
        lessonId: activeTask.value.id,
        date: activeTask.value.date,
        dateValue: activeTask.value.dateValue,
        time: activeTask.value.time,
        classId: activeClass.value.id,
        className: activeClass.value.name,
        teacher: activeTask.value.teacher,
        course: activeCourse.value.title,
        lessonType: activeTask.value.lessonType,
        studentId: row.studentId,
        studentName: student.name,
        artwork: row.image,
        title: existing?.title || `${student.name}的${activeCourse.value.title}`,
        description: existing?.description || '',
        tags: existing?.tags || [],
        note: existing?.note || '',
        feedback: totalFeedback.value?.content || row.comment,
        totalFeedback: totalFeedback.value?.content || '',
        personalFeedback: row.comment || '',
        homework: homework.value.content,
        highlight: existing?.highlight ?? row.highlight,
        highlightNote: existing?.highlightNote ?? row.highlightNote,
        framed: existing?.framed || false,
        framedAt: existing?.framedAt || '',
        frameFee: existing?.frameFee || 0,
        framerId: existing?.framerId || null,
        framerName: existing?.framerName || '',
        frameNote: existing?.frameNote || '',
        updatedBy: existing?.updatedBy || '',
        updatedAt: existing?.updatedAt || '',
        shareUrl: existing?.shareUrl || '',
        collectionIds: existing?.collectionIds || [],
        wheatStatus,
        storageTarget,
        sourceType: 'lesson',
        archiveCategory: '课堂作品'
      }
      if (existing) Object.assign(existing, payload)
      else archiveRecords.unshift({ id: Date.now() + row.studentId, ...payload })
    })
  }

  const pushArchiveItem = async (key) => {
    if (archiveActionBlocked()) return false
    if (!enabledCloudProviders.value.length) {
      setArchiveChecklistItem(key, { status: '已跳过', detail: '未启用网盘通道，本项不阻断课次完成' })
      notify('未启用网盘通道，已标记为跳过')
      return false
    }
    const labels = {
      studentCloudArchive: '学生作品与照片'
    }
    setArchiveChecklistItem(key, { status: '上传中' })
    await runAction(`正在上传${labels[key]}到百度网盘...`, `${labels[key]}已同步到百度网盘`, async () => {
      activeTask.value.cloudArchiveStatus = '已同步'
      setArchiveChecklistItem(key, { status: '已同步', detail: studentArchivePathPreview.value })
    })
    return true
  }

  const archiveTeacherEffectImage = async () => {
    if (archiveActionBlocked()) return false
    const title = `${activeTask.value.date}《${activeClass.value.name}--${activeCourse.value.title}》${activeTask.value.teacher} ${activeTask.value.time}`
    setArchiveChecklistItem('teacherEffectArchive', { status: '生成中' })
    await runAction('正在生成并归档老师课效长图...', '老师课效长图已生成并进入归档', async () => {
      setArchiveChecklistItem('teacherEffectArchive', {
        status: enabledCloudProviders.value.length ? '已归档' : '已跳过',
        title,
        imageCount: counts.value.matched,
        detail: enabledCloudProviders.value.length
          ? `${title} · ${counts.value.matched} 张图片 · 已同步 ${teacherEffectPathPreview.value}`
          : `${title} · ${counts.value.matched} 张图片 · 已保存到老师归档中心，未启用网盘`
      })
    })
    return true
  }

  const wecomTaskFor = (lessonId, studentId) =>
    wecomSendTasks.find((task) => sameId(task.lessonId, lessonId) && sameId(task.studentId, studentId))

  const refreshParentTouchSummary = (lessonId = activeTask.value.id) => {
    const workspace = getLessonWorkspace(lessonId)
    if (!workspace?.archiveChecklist?.parentTouch) return
    const lessonTasks = wecomSendTasks.filter((task) => sameId(task.lessonId, lessonId))
    if (!lessonTasks.length) return
    const sent = lessonTasks.filter((task) => touchBusinessStatus(task) === 'SENT').length
    const manual = lessonTasks.filter((task) => touchBusinessStatus(task) === 'MANUALLY_COMPLETED').length
    const failed = lessonTasks.filter((task) => touchBusinessStatus(task) === 'FAILED').length
    const pendingBinding = lessonTasks.filter((task) => touchBusinessStatus(task) === 'PENDING_GROUP_BINDING').length
    const pending = lessonTasks.filter((task) => touchBusinessStatus(task) === 'PENDING_MEMBER_CONFIRM').length
    const dispatchWorking = lessonTasks.filter((task) => isWecomDispatchWorking(task)).length
    const dispatchFailed = lessonTasks.filter((task) => ['PENDING_MEMBER_CONFIRM', 'SENT', 'MANUALLY_COMPLETED'].includes(touchBusinessStatus(task))
      && touchDispatchStatus(task) === 'FAILED').length
    const allSent = lessonTasks.every((task) => touchBusinessStatus(task) === 'SENT')
    const allManual = lessonTasks.every((task) => touchBusinessStatus(task) === 'MANUALLY_COMPLETED')
    const status = pendingBinding ? '待绑定家长群' : pending ? '待老师确认发送' : failed ? '发送失败' : allSent ? '已发送' : allManual ? '人工发送' : '待老师确认发送'
    Object.assign(workspace.archiveChecklist.parentTouch, {
      status,
      dispatchStatus: dispatchWorking ? 'PENDING_CREATE' : dispatchFailed ? 'FAILED' : '',
      sentCount: sent + manual,
      detail: `企业微信已发送 ${sent} · 人工发送 ${manual} · 待绑定 ${pendingBinding} · 待确认发送 ${pending}${failed ? ` · 初次发送失败 ${failed}（已进入待办中心，不阻断归档）` : ''}${dispatchWorking ? ` · 重新发送中 ${dispatchWorking}` : ''}${dispatchFailed ? ` · 最近发送失败 ${dispatchFailed}（可重新发送）` : ''}`,
      updatedAt: nowText()
    })
  }

  const pushParentTouch = async () => {
    if (archiveActionBlocked()) return false
    if (!wecomEnabled.value) {
      notify('企业微信未启用，请先配置')
      return false
    }
    const item = archiveChecklist.value.parentTouch
    if (isArchiveDone(item)) {
      notify('无需重复操作')
      return false
    }
    const missing = attendingRows.value.filter((row) => !isDeliveryConfirmed(row))
    if (missing.length) {
      notify(`发布失败：还有 ${missing.length} 名学生的作品未确认`)
      return false
    }
    if (!totalFeedbackReady()) {
      notify('发布失败：请先填写总课评并等待自动保存完成')
      return false
    }
    if (sharePage.value.status !== '已发布') await generateSharePages()
    if (sharePage.value.status !== '已发布') return false
    const before = item.status
    setArchiveChecklistItem('parentTouch', { status: '创建中' })
    const nextStatus = '待老师确认发送'
    await runAction(
      '正在创建企业微信发送任务...',
      '',
      async () => {
        attendingRows.value.forEach((row) => {
          const student = students.find((entry) => entry.id === row.studentId)
          const payload = {
            lessonId: activeTask.value.id,
            lesson: `${activeTask.value.date} ${activeTask.value.time} · ${activeClass.value.name}`,
            studentId: row.studentId,
            studentName: student?.name || '学生',
            targetName: student?.parent || '家长',
            shareUrl: studentShareUrlFor(row),
            shareVersion: sharePage.value.publishedVersion,
            status: nextStatus,
            fallbackMethod: '',
            failureReason: '',
            createdAt: nowText(),
            sentAt: ''
          }
          const existing = wecomTaskFor(activeTask.value.id, row.studentId)
          if (existing) Object.assign(existing, payload)
          else wecomSendTasks.unshift({ id: nextId(wecomSendTasks), ...payload })
        })
        setArchiveChecklistItem('parentTouch', {
          status: nextStatus,
          method: '企业微信发送',
          sentCount: 0,
          detail: `已创建 ${attendingRows.value.length} 个企业微信发送任务，等待负责人在企业微信客户端确认发送`
        })
        addStatusLog(
          '家长通知',
          activeTask.value.id,
          before,
          nextStatus,
          `发布家长页面 V${sharePage.value.publishedVersion} 并创建 ${attendingRows.value.length} 个企业微信发送任务`
        )
      }
    )
    notify(`已创建 ${attendingRows.value.length} 个企业微信发送任务`)
    return true
  }

  const markWecomSendTask = (task, status, reason = '') => {
    const before = task.status
    if (before === status) {
      notify('无需重复操作')
      return false
    }
    if (status === '发送失败' && !reason.trim()) {
      notify('请填写发送失败原因')
      return false
    }
    task.status = status
    if (status === '已发送') {
      task.sentAt = nowText()
      task.failureReason = ''
    }
    if (status === '发送失败') task.failureReason = reason.trim()
    addStatusLog('企微通知', task.id, before, status, reason.trim() || (status === '已发送' ? '老师已在企业微信确认发送' : ''), '待办中心', task.lessonId)
    refreshParentTouchSummary(task.lessonId)
    return true
  }

  const manualCopyWecomTask = async (task) => {
    let clipboardOk = true
    try {
      await navigator.clipboard.writeText(task.shareUrl)
    } catch {
      clipboardOk = false
    }
    const before = task.status
    if (task.status !== '已发送') {
      task.status = '人工发送'
      task.sentAt = nowText()
    }
    task.fallbackMethod = '复制链接人工发送'
    if (before !== task.status) addStatusLog('企微通知', task.id, before, task.status, '企微不可用或未绑定，复制链接人工发送', '家长通知', task.lessonId)
    refreshParentTouchSummary(task.lessonId)
    copiedStudentId.value = task.studentId
    notify(clipboardOk ? '已复制链接，并记录人工发送' : '已记录人工发送，请手动复制链接')
    setTimeout(() => {
      if (copiedStudentId.value === task.studentId) copiedStudentId.value = null
    }, 1600)
    return true
  }

  const manualCopyStudentLink = async (row) => {
    const task = wecomTaskFor(activeTask.value.id, row.studentId)
    if (task) return manualCopyWecomTask(task)
    return copyStudentLink(row)
  }

  const archiveAll = async () => {
    if (activeTask.value.status === '已完成' || activeTask.value.archived) {
      const trace = wheatTraces.find((item) => item.lessonId === activeTask.value.id)
      notify('无需重复操作')
      return false
    }
    if (activeTask.value.status === '异常') {
      notify('归档失败：请先恢复异常课次再完成归档')
      return false
    }
    if (activeTask.value.status !== '处理中') {
      notify(`归档失败：课次当前为“${activeTask.value.status}”，请先开始处理`)
      return false
    }
    if (currentWarnings.value.length) {
      notify(`归档失败：仍有 ${currentWarnings.value.length} 项完成门槛未通过`)
      return false
    }
    if (!archiveChecklistReady.value) {
      notify(`归档失败：还有 ${archiveChecklistPending.value.slice(0, 3).join('、')} 未完成`)
      return false
    }
    const cloudTargets = archiveTargets.value.filter((target) => target.id.startsWith('cloud:') && selectedArchiveTargets.value.includes(target.id))
    const targetLabel = cloudTargets.length ? `，并同步 ${cloudTargets.map((target) => target.label).join('、')}` : ''
    await runAction(`正在完成本节归档...`, `本节课已完成归档${targetLabel}`, async () => {
      const before = activeTask.value.status
      const trace = wheatTraces.find((item) => sameId(item.lessonId, activeTask.value.id))
      if (!trace || trace.status !== '已确认') {
        notify('归档失败：请先在小麦完成消课，再返回当前页面确认')
        return
      }
      activeTask.value.wheatStatus = '已确认'
      activeTask.value.archived = true
      activeTask.value.archiveTargets = selectedArchiveTargets.value
      activeTask.value.cloudArchiveStatus = cloudTargets.length ? '已同步' : '未选择网盘'
      activeTask.value.archiveVersion = (activeTask.value.archiveVersion || 0) + 1
      activeTask.value.status = '已完成'
      addStatusLog('课次', activeTask.value.id, before, '已完成', '归档清单全部完成')
      showReport.value = true
      reportPulse.value = true
      setTimeout(() => {
        reportPulse.value = false
      }, 1200)
      writeLessonArchiveRecords(trace, cloudTargets.map((target) => target.label).join('、') || '系统作品档案')
    })
    return true
  }

  const copyExport = async () => {
    await navigator.clipboard.writeText(exportText.value)
    copied.value = true
    notify('已复制')
    setTimeout(() => {
      copied.value = false
    }, 1600)
  }

  const copyStudentLink = async (row) => {
    await navigator.clipboard.writeText(studentShareUrlFor(row))
    copiedStudentId.value = row.studentId
    notify('已复制')
    setTimeout(() => {
      if (copiedStudentId.value === row.studentId) copiedStudentId.value = null
    }, 1600)
  }

  const updateImage = (input, row, replaceIndex = null) => {
    const files = filesFromInput(input)
    if (!files.length) return
    if (!Array.isArray(row.images)) row.images = row.image ? [row.image] : []
    const urls = files.map((file) => URL.createObjectURL(file))
    if (replaceIndex === null) row.images.push(...urls)
    else row.images.splice(replaceIndex, 1, urls[0])
    row.image = row.images[0] || ''
    row.originalImage = row.image
    row.imageMatched = row.images.length > 0
    row.imageConfirmed = row.imageMatched
    row.processed = false
    row.processedImage = ''
    row.imageProcessStatus = '未处理'
    row.imageProcessError = ''
    if (input?.target) input.target.value = ''
  }

  const removeStudentImage = (row, index) => {
    if (!Array.isArray(row.images)) row.images = row.image ? [row.image] : []
    row.images.splice(index, 1)
    row.image = row.images[0] || ''
    row.originalImage = row.image
    row.imageMatched = row.images.length > 0
    row.imageConfirmed = row.imageMatched
    row.processed = false
    row.processedImage = ''
    row.imageProcessStatus = '未处理'
    row.imageProcessError = ''
    if (!row.imageMatched) notify('该学生暂无作品，请重新上传')
  }

  const addLesson = (payload) => {
    const klass = classes.find((item) => item.id === Number(payload.classId))
    const course = courses.find((item) => item.id === Number(payload.courseId))
    const teacher = teachers.find((item) => item.id === Number(payload.teacherId))
    const lesson = {
      id: nextId(tasks),
      date: payload.date || displayDateFromValue(payload.dateValue) || '6月21日',
      dateValue: payload.dateValue || '2026-06-21',
      time: payload.time || '17:40',
      classId: klass?.id || classes[0]?.id,
      courseCategoryId: payload.courseCategoryId || klass?.courseCategoryId || null,
      courseCategoryName: payload.courseCategoryName || klass?.courseCategoryName || '',
      courseId: course?.id || null,
      teacher: teacher?.name || klass?.teacher || '待配置',
      lessonType: payload.lessonType || '收费课',
      status: payload.status || '待处理',
      wheatStatus: '待确认',
      importedFrom: payload.importedFrom || '手动补录',
      shareGenerated: false,
      archived: false
    }
    tasks.unshift(lesson)
    activeTaskId.value = lesson.id
    ensureLessonWorkspace(lesson)
    return lesson
  }

  const addStudent = (payload) => {
    const student = {
      ...payload,
      id: nextId(students),
      name: payload.name || '新学生',
      nickname: payload.nickname || payload.name || '新学生',
      age: Number(payload.age) || 6,
      parent: payload.parent || '待补充',
      phone: payload.phone || '',
      classId: Number(payload.classId) || classes[0]?.id,
      status: payload.status || '在读',
      note: payload.note || '',
      works: payload.works || 0,
      highlights: payload.highlights || 0
    }
    prependOrReplaceRecord(students, student)
    const klass = classes.find((item) => item.id === student.classId)
    if (klass && !klass.studentIds.includes(student.id)) klass.studentIds.push(student.id)
    return student
  }

  const updateStudent = (id, payload) => {
    const student = students.find((item) => item.id === id)
    if (!student) return null
    const oldClassId = student.classId
    Object.assign(student, {
      ...payload,
      age: Number(payload.age) || student.age,
      classId: Number(payload.classId) || student.classId
    })
    if (oldClassId !== student.classId) {
      const oldClass = classes.find((item) => item.id === oldClassId)
      const nextClass = classes.find((item) => item.id === student.classId)
      if (oldClass) oldClass.studentIds = oldClass.studentIds.filter((studentId) => studentId !== student.id)
      if (nextClass && !nextClass.studentIds.includes(student.id)) nextClass.studentIds.push(student.id)
    }
    return student
  }

  const addCommunicationRecord = (payload) => {
    const student = students.find((item) => item.id === Number(payload.studentId))
    if (!student) {
      notify('请先选择学生')
      return null
    }
    const record = {
      id: nextId(communicationRecords),
      studentId: student.id,
      contactPerson: payload.contactPerson || student.parent || '家长',
      contactRole: payload.contactRole || '家长',
      contactMethod: payload.contactMethod || '微信',
      content: payload.content || '',
      followUpAction: payload.followUpAction || '',
      recordedBy: payload.recordedBy || currentUser.value?.name || '当前用户',
      recordedAt: payload.recordedAt || nowText(),
      updatedAt: ''
    }
    communicationRecords.unshift(record)
    return record
  }

  const updateCommunicationRecord = (id, payload) => {
    const record = communicationRecords.find((item) => item.id === Number(id))
    if (!record) return null
    Object.assign(record, {
      ...payload,
      studentId: Number(payload.studentId) || record.studentId,
      updatedAt: nowText()
    })
    const student = students.find((item) => item.id === record.studentId)
    return record
  }

  const deleteCommunicationRecord = (id) => {
    const index = communicationRecords.findIndex((item) => item.id === Number(id))
    if (index < 0) return null
    const [record] = communicationRecords.splice(index, 1)
    const student = students.find((item) => item.id === record.studentId)
    return record
  }

  const addClass = (payload) => {
    const teacher = teachers.find((item) => item.id === Number(payload.teacherId))
    const category = courseCategories.find((item) => item.id === Number(payload.courseCategoryId))
    const klass = {
      id: nextId(classes),
      name: payload.name || '新班级',
      time: payload.time || '待排课',
      scheduleSlots: payload.scheduleSlots || [],
      teacherId: Number(payload.teacherId) || teachers[0]?.id,
      teacher: teacher?.name || payload.teacher || '待配置',
      status: payload.status || '筹备中',
      studentIds: payload.studentIds || [],
      courseCategoryId: payload.courseCategoryId ? (Number(payload.courseCategoryId) || payload.courseCategoryId) : (courseCategories[0]?.id ?? null),
      courseCategoryName: category?.name || payload.courseCategoryName || '',
      courseId: payload.courseId ? Number(payload.courseId) || payload.courseId : null
    }
    prependOrReplaceRecord(classes, klass)
    return klass
  }

  const updateClass = (id, payload) => {
    const klass = classes.find((item) => item.id === id)
    if (!klass) return null
    const teacher = teachers.find((item) => item.id === Number(payload.teacherId))
    const nextCategoryId = Object.prototype.hasOwnProperty.call(payload || {}, 'courseCategoryId')
      ? (payload.courseCategoryId || null)
      : klass.courseCategoryId
    const category = courseCategories.find((item) => String(item.id) === String(nextCategoryId))
    const { group: _legacyGroup, ...classPayload } = payload || {}
    Object.assign(klass, {
      ...classPayload,
      teacherId: Number(payload.teacherId) || klass.teacherId,
      teacher: teacher?.name || klass.teacher,
      courseCategoryId: nextCategoryId,
      courseCategoryName: category?.name || klass.courseCategoryName || '',
      courseId: null,
      studentIds: payload.studentIds || klass.studentIds
    })
    delete klass.group
    students.forEach((student) => {
      if (klass.studentIds.includes(student.id)) student.classId = klass.id
    })
    return klass
  }

  const addCourse = (payload) => {
    const course = {
      id: nextId(courses),
      title: payload.title || '新课程主题',
      age: payload.age || '5-7岁',
      goal: payload.goal || '',
      materials: payload.materials || '',
      reference: payload.reference || '',
      defaultFocus: payload.defaultFocus || '色彩',
      commentTemplate: payload.commentTemplate || templates.comment[0]?.name,
      imageTemplate: payload.imageTemplate || templates.image[0]?.name,
      onlineLinks: payload.onlineLinks || []
    }
    prependOrReplaceRecord(courses, course)
    return course
  }

  const updateCourse = (id, payload) => {
    const course = courses.find((item) => item.id === id)
    if (!course) return null
    Object.assign(course, payload)
    return course
  }

  const addExternalLink = (payload) => {
    const link = {
      id: nextId(externalLinks),
      title: payload.title || '新学习资源',
      url: payload.url || 'https://example.com/course',
      platform: payload.platform || '通用链接',
      note: payload.note || '',
      courseIds: payload.courseIds || [],
      status: payload.status || '启用'
    }
    prependOrReplaceRecord(externalLinks, link)
    return link
  }

  const updateExternalLink = (id, payload) => {
    const link = externalLinks.find((item) => item.id === id)
    if (!link) return null
    Object.assign(link, payload, { courseIds: payload.courseIds || [] })
    return link
  }

  const addTeacher = (payload) => {
    const teacher = {
      id: nextId(teachers),
      name: payload.name || '新老师',
      phone: payload.phone || '',
      password: payload.password || '123456',
      role: payload.role || '老师',
      availableRoles: [payload.role || '老师'],
      status: payload.status || '启用',
      classes: []
    }
    prependOrReplaceRecord(teachers, teacher)
    return teacher
  }

  const updateTeacher = (id, payload) => {
    const teacher = teachers.find((item) => item.id === id)
    if (!teacher) return null
    Object.assign(teacher, payload)
    return teacher
  }

  const applyImportRows = () => {
    const rows = importPreviewRows.filter((row) => row.status === '可导入')
    rows.forEach((row) => {
      if (row.type === 'student') {
        const klass = classes.find((item) => item.name === row.className)
        addStudent({ name: row.name, nickname: row.nickname, parent: row.parent, phone: row.phone, classId: klass?.id, status: '在读' })
      }
      if (row.type === 'class') {
        const teacher = teachers.find((item) => item.name === row.teacher)
        const category = courseCategories.find((item) => item.name === (row.courseCategoryName || row.course))
        addClass({ name: row.name, teacherId: teacher?.id, time: row.time, courseCategoryId: category?.id, status: '筹备中' })
      }
    })
    importBatches.unshift({
      id: Date.now(),
      source: '导入预览确认',
      time: '6月21日 16:30',
      success: rows.length,
      failed: importPreviewRows.length - rows.length,
      note: '可导入记录已写入基础数据，异常记录保留待补录'
    })
  }

  const updateSetting = (id, payload) => {
    const setting = settings.find((item) => item.id === id)
    if (!setting) return null
    Object.assign(setting, payload)
    if (setting.name === 'AI 接口') school.aiProvider = setting.value
    if (setting.name === '作品存储') school.objectStorage = setting.value
    if (setting.name === '水印配置') school.watermark = setting.value
    return setting
  }

  const addTemplate = (type, payload) => {
    const defaults = {
      image: { ratio: '4:5', brightness: '+10%', watermark: '右下角校区水印', border: '米白作品框', crop: '居中裁切', quality: '高清', status: '启用' },
      comment: { tone: '温暖自然', length: '60-80字', structure: '亮点、建议、鼓励', taboo: '不夸大、不排名', sample: '', status: '启用' },
      prompt: { model: '学生记录 + 课程参考 + 模板规则', scene: 'feedback', systemPrompt: '', userPrompt: '', temperature: 0.7, maxTokens: 220, status: '启用' }
    }
    const template = { name: payload.name || '新模板', ...defaults[type], ...payload }
    templates[type].unshift(template)
    return template
  }

  const updateTemplate = (type, index, payload) => {
    if (!templates[type]?.[index]) return null
    Object.assign(templates[type][index], payload)
    return templates[type][index]
  }

  const addExtraTask = (payload) => {
    const lesson = tasks.find((task) => task.id === Number(payload.relatedLessonId))
    const klass = lesson ? classes.find((item) => item.id === lesson.classId) : null
    const task = {
      id: nextId(extraTaskArchives),
      title: payload.title || '新课外任务',
      taskType: payload.taskType || '学生课外任务',
      owner: payload.owner || currentUser.value?.name || '待发布老师',
      relatedLessonId: payload.relatedLessonId ? Number(payload.relatedLessonId) : null,
      relatedLesson: lesson ? `${lesson.date} ${lesson.time} · ${klass?.name || '班级'}` : '无归属课次',
      content: payload.content || '',
      dueDate: payload.dueDate || '',
      status: payload.status || '待发布',
      note: payload.note || ''
    }
    extraTaskArchives.unshift(task)
    return task
  }

  const extraTaskWorksForTask = (taskId) =>
    archiveRecords.filter((record) => record.sourceType === 'extraTask' && record.extraTaskId === Number(taskId))

  const buildExtraTaskWorkPayload = (extraTask, payload, existing = null) => {
    const student = students.find((item) => item.id === Number(payload.studentId ?? existing?.studentId))
    if (!extraTask || !student) return null
    const relatedLesson = tasks.find((task) => task.id === Number(extraTask.relatedLessonId))
    const relatedClass = relatedLesson ? classes.find((item) => item.id === relatedLesson.classId) : null
    const studentClass = classes.find((item) => item.id === student.classId)
    const dateValue = payload.dateValue || existing?.dateValue || relatedLesson?.dateValue || ''
    const teacher = extraTask.owner || relatedLesson?.teacher || currentUser.value?.name || '待记录老师'

    return {
      lessonId: relatedLesson?.id || null,
      date: displayDateFromValue(dateValue) || payload.date || existing?.date || extraTask.dueDate || '未记录日期',
      dateValue,
      time: relatedLesson?.time || existing?.time || '课外',
      classId: relatedClass?.id || studentClass?.id || existing?.classId || null,
      className: relatedClass?.name || studentClass?.name || existing?.className || '未归属班级',
      teacher,
      course: extraTask.title,
      lessonType: '课外作品',
      studentId: student.id,
      studentName: student.name,
      artwork: payload.artwork || existing?.artwork || '',
      pixelWidth: existing?.pixelWidth || 1600,
      pixelHeight: existing?.pixelHeight || 1200,
      title: payload.title?.trim() || existing?.title || `${student.name}的课外作品`,
      description: payload.description?.trim() || existing?.description || '',
      tags: [...new Set((payload.tags || []).map((tag) => tag.trim()).filter(Boolean))],
      note: payload.note?.trim() || existing?.note || '',
      feedback: existing?.feedback || '',
      homework: extraTask.content || '',
      highlight: Boolean(payload.highlight ?? existing?.highlight),
      highlightNote: payload.highlight ? payload.highlightNote?.trim() || '' : '',
      framed: existing?.framed || false,
      framedAt: existing?.framedAt || '',
      frameFee: existing?.frameFee || 0,
      framerId: existing?.framerId || null,
      framerName: existing?.framerName || '',
      frameNote: existing?.frameNote || '',
      updatedBy: currentUser.value?.name || teacher,
      updatedAt: nowText(),
      shareUrl: existing?.shareUrl || '',
      collectionIds: existing?.collectionIds || [],
      wheatStatus: '非课次',
      storageTarget: '系统作品档案',
      sourceType: 'extraTask',
      archiveCategory: '课外作品',
      extraTaskId: extraTask.id,
      extraTaskTitle: extraTask.title,
      extraTaskStatus: extraTask.status
    }
  }

  const addExtraTaskWork = (extraTaskId, payload) => {
    const extraTask = extraTaskArchives.find((item) => item.id === Number(extraTaskId))
    const next = buildExtraTaskWorkPayload(extraTask, payload)
    if (!next || !next.artwork) {
      notify('请先选择学生并上传作品图片')
      return null
    }
    const record = { id: nextId(archiveRecords), ...next }
    archiveRecords.unshift(record)
    if (extraTask && extraTask.status !== '已归档') extraTask.status = '待归档'
    return record
  }

  const updateExtraTaskWork = (recordId, payload) => {
    const record = archiveRecords.find((item) => item.id === Number(recordId) && item.sourceType === 'extraTask')
    if (!record || !canEditArchiveRecord(record)) {
      notify('无权限')
      return null
    }
    const extraTask = extraTaskArchives.find((item) => item.id === Number(record.extraTaskId))
    const next = buildExtraTaskWorkPayload(extraTask, payload, record)
    if (!next || !next.artwork) {
      notify('请保留学生和作品图片')
      return null
    }
    Object.assign(record, next)
    return record
  }

  const deleteExtraTaskWork = (recordId) => {
    const index = archiveRecords.findIndex((item) => item.id === Number(recordId) && item.sourceType === 'extraTask')
    const record = archiveRecords[index]
    if (!record || !canEditArchiveRecord(record)) {
      notify('无权限')
      return false
    }
    archiveCollections.forEach((collection) => {
      collection.recordIds = collection.recordIds.filter((id) => id !== record.id)
    })
    archiveRecords.splice(index, 1)
    return true
  }

  const updateExtraTask = (id, payload) => {
    const task = extraTaskArchives.find((item) => item.id === id)
    if (!task) return null
    const lesson = tasks.find((item) => item.id === Number(payload.relatedLessonId))
    const klass = lesson ? classes.find((item) => item.id === lesson.classId) : null
    Object.assign(task, payload, {
      relatedLessonId: payload.relatedLessonId ? Number(payload.relatedLessonId) : null,
      relatedLesson: lesson ? `${lesson.date} ${lesson.time} · ${klass?.name || '班级'}` : '无归属课次'
    })
    return task
  }

  const goToStep = async (target) => {
    const numericTarget = Number(target)
    const next = Number.isFinite(numericTarget)
      ? Math.max(0, Math.min(steps.value.length - 1, numericTarget))
      : currentStep.value
    const previous = currentStep.value
    if (next === previous) return true
    if (stepNavigationLocked.value) {
      notify(hasActiveFileUploads.value ? '文件仍在上传，请等待完成后再切换步骤' : '当前操作尚未完成，请等待完成后再切换步骤')
      return false
    }
    if (previous === 1 && next !== 1) {
      const saved = await flushAttendance(activeTaskId.value, { notifyOnError: true })
      if (!saved) return false
    }
    if (previous === 4 && next !== 4) {
      const saved = await flushParentSendChecks(activeTaskId.value, { notifyOnError: true })
      if (!saved) return false
    }
    if (previous === 3 && next !== 3) {
      try {
        await flushShareDraft(activeTaskId.value, {
          reason: '离开第 4 步前自动保存课后任务',
          notifyOnError: true
        })
      } catch {
        notify('草稿保存失败，请重试')
      }
    }
    currentStep.value = next
    // 进入第 4 步（家长展示）或第 5 步（发送与归档）时，若展示页因名单变更处于待自动更新发布则静默更新
    if (next === 3 || next === 4) {
      void remoteAutoRepublishIfPending(activeTask.value?.id)
    }
    return true
  }

  const nextStep = () => goToStep(currentStep.value + 1)

  const prevStep = () => goToStep(currentStep.value - 1)

  const replaceReactive = (target, values = []) => {
    target.splice(0, target.length, ...(Array.isArray(values) ? values : []))
  }

  const remoteErrorMessage = (error, fallback = '操作失败，请稍后重试') => {
    const presentation = presentApiError(error, { fallback })
    return presentation.message || fallback
  }

  const notifyRemoteError = (error, fallback = '操作失败', { background = false } = {}) => {
    const presentation = presentApiError(error, { fallback, background })
    if (presentation.placement === 'silent' || (presentation.kind === 'VALIDATION' && Object.keys(presentation.details).length)) {
      return presentation
    }
    if (presentation.message) notify(presentation.message, toastTypeForError(presentation))
    return presentation
  }

  const runRemote = async (label, action, success = '', onConflict = null, onError = null) => {
    const processingToken = beginProcessing(label)
    try {
      const result = await action()
      if (success) notify(success)
      return result
    } catch (error) {
      let recovered = null
      if (error?.status === 409 && remoteReady.value) {
        try {
          if (typeof onConflict === 'function') recovered = await onConflict(error)
          else if (activeTaskId.value) await refreshRemoteLesson(activeTaskId.value, { force: true })
          else await refreshWorkbenchSummary()
        } catch {
          // 原始冲突信息仍由统一错误提示展示。
        }
      }
      if (recovered?.handled) {
        if (recovered.message) notify(recovered.message)
        return recovered.value ?? true
      }
      if (recovered) return recovered
      const errorMessage = typeof onError === 'function' ? onError(error) : ''
      if (errorMessage) {
        notify(errorMessage, 'error')
        return null
      }
      notifyRemoteError(error)
      return null
    } finally {
      endProcessing(processingToken)
    }
  }

  const runRemoteVoid = async (label, action, success = '', onConflict = null) => {
    const processingToken = beginProcessing(label)
    try {
      await action()
      if (success) notify(success)
      return true
    } catch (error) {
      if (error?.status === 409 && remoteReady.value) {
        try {
          if (typeof onConflict === 'function') await onConflict()
          else if (activeTaskId.value) await refreshRemoteLesson(activeTaskId.value, { force: true })
          else await refreshWorkbenchSummary()
        } catch {
          // 原始冲突信息仍由统一错误提示展示。
        }
      }
      notifyRemoteError(error)
      return false
    } finally {
      endProcessing(processingToken)
    }
  }

  const runIdentity = async (label, action, success = '', onConflict = null) => {
    const processingToken = beginProcessing(label)
    try {
      const value = await action()
      if (success) notify(success)
      return { ok: true, value }
    } catch (error) {
      if (error?.status === 409 && onConflict) {
        try {
          await onConflict()
        } catch {
          // 保留原始版本冲突提示。
        }
      }
      notifyRemoteError(error)
      return { ok: false, value: null }
    } finally {
      endProcessing(processingToken)
    }
  }

  const identityIdStrings = (values) => (Array.isArray(values)
    ? values.filter((value) => value !== null && value !== undefined && value !== '').map(String)
    : [])

  const loadCampuses = async ({ force = false } = {}) => {
    if (campusLoadPromise) return campusLoadPromise
    if (campusLoaded.value && !force) return campuses
    campusLoading.value = true
    campusError.value = ''
    const requestGeneration = campusRequestGeneration
    campusLoadPromise = loadAllPageItems(api.master.campuses, mapCampus, {}, 200)
      .then((result) => {
        if (requestGeneration !== campusRequestGeneration) return campuses
        replaceReactive(campuses, result.items)
        campusLoaded.value = true
        return campuses
      })
      .catch((error) => {
        if (requestGeneration !== campusRequestGeneration) return null
        campusError.value = remoteErrorMessage(error, '校区列表加载失败')
        return null
      })
      .finally(() => {
        if (requestGeneration !== campusRequestGeneration) return
        campusLoading.value = false
        campusLoadPromise = null
      })
    return campusLoadPromise
  }

  const loadIdentityPermissions = async ({ force = false } = {}) => {
    if (identityLoading.permissions) return identityPermissions
    if (identityLoaded.permissions && !force) return identityPermissions
    identityLoading.permissions = true
    identityErrors.permissions = ''
    try {
      const values = await api.auth.permissions()
      replaceReactive(identityPermissions, Array.isArray(values) ? values.map(mapIdentityPermission) : [])
      identityLoaded.permissions = true
      return identityPermissions
    } catch (error) {
      identityErrors.permissions = remoteErrorMessage(error, '权限资源加载失败')
      return null
    } finally {
      identityLoading.permissions = false
    }
  }

  const loadIdentityRoles = async ({ force = false } = {}) => {
    if (identityLoading.roles) return identityRoles
    if (identityLoaded.roles && !force) return identityRoles
    identityLoading.roles = true
    identityErrors.roles = ''
    try {
      const values = await api.auth.roles()
      replaceReactive(identityRoles, Array.isArray(values) ? values.map(mapIdentityRole) : [])
      identityLoaded.roles = true
      return identityRoles
    } catch (error) {
      identityErrors.roles = remoteErrorMessage(error, '角色列表加载失败')
      return null
    } finally {
      identityLoading.roles = false
    }
  }

  const loadIdentityUsers = async ({ page = 1, pageSize = identityUserPage.pageSize, query = identityUserQuery.value, status = identityUserStatus.value } = {}) => {
    const scopeGeneration = campusScopeGeneration
    identityLoading.users = true
    identityErrors.users = ''
    const nextPage = Math.max(1, Number(page) || 1)
    const nextPageSize = Math.max(1, Number(pageSize) || 20)
    identityUserQuery.value = query || ''
    identityUserStatus.value = status || ''
    try {
      const result = mapPage(await api.auth.users({
        page: nextPage,
        pageSize: nextPageSize,
        query: identityUserQuery.value || undefined,
        status: identityUserStatus.value || undefined
      }), mapIdentityUser)
      if (scopeGeneration !== campusScopeGeneration) return null
      replaceReactive(identityUsers, result.items)
      Object.assign(identityUserPage, {
        page: result.page,
        pageSize: result.pageSize,
        total: result.total
      })
      identityLoaded.users = true
      return result
    } catch (error) {
      if (scopeGeneration === campusScopeGeneration) identityErrors.users = remoteErrorMessage(error, '账号列表加载失败')
      return null
    } finally {
      if (scopeGeneration === campusScopeGeneration) identityLoading.users = false
    }
  }

  const loadIdentityMemberships = async (userId) => {
    identityLoading.memberships = true
    identityErrors.memberships = ''
    try {
      const values = await api.auth.memberships(userId)
      return Array.isArray(values) ? values.map(mapCampusMembership) : []
    } catch (error) {
      identityErrors.memberships = remoteErrorMessage(error, '账号数据范围加载失败')
      return null
    } finally {
      identityLoading.memberships = false
    }
  }

  const refreshIdentityUsers = () => loadIdentityUsers({
    page: identityUserPage.page,
    pageSize: identityUserPage.pageSize,
    query: identityUserQuery.value,
    status: identityUserStatus.value
  })

  const refreshIdentityRoles = () => Promise.all([
    loadIdentityRoles({ force: true }),
    loadIdentityPermissions({ force: true })
  ])

  const remoteCreateIdentityUser = async (payload = {}) => {
    const outcome = await runIdentity('正在创建账号...', () => api.auth.createUser({
      username: String(payload.username || '').trim() || undefined,
      phone: String(payload.phone || '').trim(),
      displayName: String(payload.displayName || '').trim(),
      password: String(payload.password || ''),
      roleIds: identityIdStrings(payload.roleIds),
      campusIds: identityIdStrings(payload.campusIds)
    }), '', refreshIdentityUsers)
    if (!outcome.ok) return null
    await refreshIdentityUsers()
    return mapIdentityUser(outcome.value)
  }

  const remoteUpdateIdentityUser = async (userId, payload = {}) => {
    const current = identityUsers.find((user) => sameId(user.id, userId))
    if (!current) {
      notify('操作未完成')
      return null
    }
    const body = {
      phone: String(payload.phone ?? current?.phone ?? '').trim(),
      displayName: String(payload.displayName ?? current?.displayName ?? '').trim(),
      status: payload.status || current?.status || 'ENABLED',
      version: Number(payload.version ?? current?.version ?? 0)
    }
    if (Array.isArray(payload.campusIds)) body.campusIds = identityIdStrings(payload.campusIds)
    const outcome = await runIdentity('正在保存账号资料...', () => api.auth.updateUser(userId, body), '', refreshIdentityUsers)
    if (!outcome.ok) return null
    await refreshIdentityUsers()
    return mapIdentityUser(outcome.value)
  }

  const remoteResetIdentityPassword = async (userId, password) => {
    const outcome = await runIdentity('正在重置账号密码...', () => api.auth.resetPassword(userId, {
      password: String(password || '')
    }), '密码已重置', refreshIdentityUsers)
    return outcome.ok
  }

  const remoteReplaceIdentityUserRoles = async (userId, version, roleIds) => {
    const outcome = await runIdentity('正在保存账号角色...', () => api.auth.replaceUserRoles(userId, {
      version: Number(version || 0),
      roleIds: identityIdStrings(roleIds)
    }), '', refreshIdentityUsers)
    if (!outcome.ok) return false
    await refreshIdentityUsers()
    return true
  }

  const remoteReplaceIdentityUserMemberships = async (userId, version, campusIds) => {
    const outcome = await runIdentity('正在保存数据范围...', () => api.auth.replaceMemberships(userId, {
      version: Number(version || 0),
      campusIds: identityIdStrings(campusIds)
    }), '', refreshIdentityUsers)
    if (!outcome.ok) return false
    await refreshIdentityUsers()
    return true
  }

  const remoteCreateCampus = async (payload = {}) => {
    const refreshAfterConflict = async () => {
      await loadCampuses({ force: true })
      return null
    }
    const result = await runRemote('正在创建校区...', () => api.master.createCampus({
      code: String(payload.code || '').trim(),
      name: String(payload.name || '').trim(),
      address: String(payload.address || '').trim() || undefined,
      contactPhone: String(payload.contactPhone || '').trim() || undefined
    }), '', refreshAfterConflict)
    if (!result) return null
    await loadCampuses({ force: true })
    return mapCampus(result)
  }

  const remoteUpdateCampus = async (campusId, payload = {}) => {
    const current = campuses.find((campus) => sameId(campus.id, campusId))
    if (!current) {
      notify('操作未完成')
      return null
    }
    const refreshAfterConflict = async () => {
      await loadCampuses({ force: true })
      return null
    }
    const result = await runRemote('正在保存校区...', () => api.master.updateCampus(campusId, {
      name: String(payload.name ?? current?.name ?? '').trim(),
      address: String(payload.address ?? current?.address ?? '').trim() || undefined,
      contactPhone: String(payload.contactPhone ?? current?.contactPhone ?? '').trim() || undefined,
      status: payload.status || current?.status || 'ENABLED',
      version: Number(payload.version ?? current?.version ?? 0)
    }), '', refreshAfterConflict)
    if (!result) return null
    await loadCampuses({ force: true })
    return mapCampus(result)
  }

  const remoteCreateIdentityRole = async (payload = {}) => {
    const outcome = await runIdentity('正在创建角色...', () => api.auth.createRole({
      roleKey: String(payload.roleKey || '').trim(),
      name: String(payload.name || '').trim(),
      description: String(payload.description || '').trim() || undefined,
      status: payload.status || 'ENABLED'
    }), '', refreshIdentityRoles)
    if (!outcome.ok) return null
    await refreshIdentityRoles()
    return mapIdentityRole(outcome.value)
  }

  const remoteUpdateIdentityRole = async (roleId, payload = {}) => {
    const current = identityRoles.find((role) => sameId(role.id, roleId))
    if (!current) {
      notify('操作未完成')
      return null
    }
    const outcome = await runIdentity('正在保存角色...', () => api.auth.updateRole(roleId, {
      roleKey: String(payload.roleKey ?? current?.roleKey ?? '').trim(),
      name: String(payload.name ?? current?.name ?? '').trim(),
      description: String(payload.description ?? current?.description ?? '').trim() || undefined,
      status: payload.status || current?.status || 'ENABLED',
      version: Number(payload.version ?? current?.version ?? 0)
    }), '', refreshIdentityRoles)
    if (!outcome.ok) return null
    await refreshIdentityRoles()
    return mapIdentityRole(outcome.value)
  }

  const remoteReplaceIdentityRolePermissions = async (roleId, version, permissionIds) => {
    if (!identityRoles.some((role) => sameId(role.id, roleId))) {
      notify('操作未完成')
      return null
    }
    const outcome = await runIdentity('正在保存角色权限...', () => api.auth.replaceRolePermissions(roleId, {
      version: Number(version || 0),
      permissionIds: identityIdStrings(permissionIds)
    }), '已保存', refreshIdentityRoles)
    if (!outcome.ok) return null
    await refreshIdentityRoles()
    return mapIdentityRole(outcome.value)
  }

  const mapImportBatch = (value = {}) => ({
    ...value,
    id: fromApiId(value.id),
    source: value.originalFilename || value.sourceType || '数据导入',
    time: displayDateTime(value.createdAt),
    statusCode: value.status || '',
    statusLabel: ({
      UPLOADED: '待识别',
      PARSING: '识别中',
      PREVIEW_READY: '待确认',
      IMPORTING: '写入中',
      IMPORTED: '已完成',
      FAILED: '失败'
    }[value.status] || value.status || ''),
    readyRows: Number(value.readyRows || 0),
    importedRows: Number(value.importedRows || 0),
    failed: Number(value.invalidRows || 0) + Number(value.duplicateRows || 0),
    success: Number(value.importedRows || value.readyRows || 0),
    note: value.failedStage || value.status || '',
    version: Number(value.version || 0)
  })

  const mapImportRow = (value = {}) => {
    const normalized = value.normalizedValues || {}
    return {
      ...value,
      id: fromApiId(value.id),
      type: String(value.recordType || '').toLowerCase().includes('student') ? 'student' : String(value.recordType || '').toLowerCase().includes('class') ? 'class' : 'lesson',
      name: normalized.name || normalized.studentName || normalized.className || normalized.title || value.rawValues?.name || '',
      className: normalized.className || normalized.class_name || value.rawValues?.className || '',
      teacher: normalized.teacher || normalized.teacherName || value.rawValues?.teacher || '',
      teacherId: fromApiId(normalized.teacherId || value.teacherId),
      teacherMatchStatus: normalized.teacherMatchStatus || value.teacherMatchStatus || '',
      teacherCandidates: Array.isArray(normalized.teacherCandidates) ? normalized.teacherCandidates : Array.isArray(value.teacherCandidates) ? value.teacherCandidates : [],
      dateValue: normalized.date || value.rawValues?.date || '',
      time: normalized.time || normalized.timeRange || normalized.scheduleText || value.rawValues?.time || '',
      course: normalized.course || normalized.courseTitle || value.rawValues?.course || '',
      topic: normalized.topic || normalized.content || value.rawValues?.topic || value.rawValues?.content || '',
      nickname: normalized.nickname || '',
      parent: normalized.parentName || normalized.parent || '',
      phone: normalized.parentPhone || normalized.phone || '',
      statusCode: value.status || '',
      status: value.status === 'READY' ? '可导入' : value.status === 'SKIPPED' ? '已跳过' : value.status === 'IMPORTED' ? '已导入' : '需处理',
      issue: value.reasonCode === 'USER_SKIPPED' ? '确认导入时被跳过（原始原因未保留）' : value.reasonDetail || value.reasonCode || ''
    }
  }

  const mapProviderCategory = (provider = {}) => {
    const category = String(provider.category || '').trim().toUpperCase()
    if (['CLOUD', 'WECOM', 'AI', 'DINGTALK', 'OTHER'].includes(category)) return category
    const type = String(provider.providerType || provider.type || '').trim().toUpperCase()
    if (type.includes('WECOM') || type.includes('WE_COM') || type.includes('WECHAT')) return 'WECOM'
    if (type.includes('AI') || type.includes('OPENAI') || type.includes('CLAUDE') || type.includes('DEEPSEEK')) return 'AI'
    if (type.includes('DINGTALK')) return 'DINGTALK'
    return 'CLOUD'
  }

  const mapProvider = (provider = {}) => {
    const providerType = provider.providerType || provider.type || ''
    const isBaidu = String(providerType).toUpperCase() === 'BAIDU_NETDISK'
    const isAi = mapProviderCategory({ ...provider, providerType }) === 'AI'
    const isDingTalk = mapProviderCategory({ ...provider, providerType }) === 'DINGTALK'
    const config = provider.config && typeof provider.config === 'object' ? { ...provider.config } : {}
    const directoryRule = provider.directoryRule || config.directoryRule || DEFAULT_ARCHIVE_RULE
    const filenameTemplate = provider.filenameTemplate ?? (
      Object.prototype.hasOwnProperty.call(config, 'filenameTemplate')
        ? config.filenameTemplate
        : ''
    )
    if (isAi) {
      config.protocol = config.protocol || 'OPENAI_COMPATIBLE'
      config.textProtocol = config.textProtocol || config.protocol || 'OPENAI_COMPATIBLE'
      config.textEndpoint = config.textEndpoint || config.endpoint || ''
      config.textModel = config.textModel || config.modelName || ''
      config.imageProtocol = config.imageProtocol || 'WAN_NATIVE'
      config.imageEndpoint = config.imageEndpoint || ''
      config.imageModel = config.imageModel || ''
      config.imageSize = config.imageSize || '1K'
      config.watermark = config.watermark === true
      config.thinkingMode = config.thinkingMode === true
    }
    if (isDingTalk) {
      config.appKey = config.appKey || provider.appKey || ''
      config.robotCode = config.robotCode || provider.robotCode || ''
      config.openConversationId = config.openConversationId || provider.openConversationId || ''
    }
    const rawBackendBaseUrl = provider.backendBaseUrl || provider.config?.backendBaseUrl || ''
    const rawFrontendBaseUrl = provider.frontendBaseUrl || provider.config?.frontendBaseUrl || ''
    const rawFrontendReturnPath = provider.frontendReturnPath || provider.config?.frontendReturnPath || ''
    return {
      ...provider,
      config,
      category: mapProviderCategory({ ...provider, providerType }),
      endpoint: provider.endpoint || config.endpoint || config.textEndpoint || '',
      appKey: provider.appKey || config.appKey || '',
      robotCode: provider.robotCode || config.robotCode || '',
      openConversationId: provider.openConversationId || config.openConversationId || '',
      appId: provider.appId || provider.config?.appId || '',
      directoryRule: isBaidu
        ? String(directoryRule).startsWith('/') ? directoryRule : `/${directoryRule}`
        : provider.directoryRule || config.directoryRule || '',
      filenameTemplate: isBaidu ? filenameTemplate || '' : provider.filenameTemplate ?? config.filenameTemplate ?? '',
      backendBaseUrl: isBaidu
        ? normalizeBaiduBaseUrl(rawBackendBaseUrl, DEFAULT_BAIDU_BACKEND_BASE_URL)
        : rawBackendBaseUrl,
      frontendBaseUrl: isBaidu
        ? normalizeBaiduBaseUrl(rawFrontendBaseUrl, DEFAULT_BAIDU_FRONTEND_BASE_URL)
        : rawFrontendBaseUrl,
      frontendReturnPath: isBaidu
        ? normalizeBaiduReturnPath(rawFrontendReturnPath)
        : rawFrontendReturnPath,
      authorizeUrl: provider.authorizeUrl || provider.config?.authorizeUrl || '',
      tokenUrl: provider.tokenUrl || provider.config?.tokenUrl || '',
      scope: provider.scope || provider.config?.scope || '',
      callbackPath: provider.callbackPath || provider.config?.callbackPath || '',
      apiBaseUrl: provider.apiBaseUrl || provider.config?.apiBaseUrl || '',
      uploadBaseUrl: provider.uploadBaseUrl || provider.config?.uploadBaseUrl || '',
      stateTtl: provider.stateTtl || provider.config?.stateTtl || 'PT10M',
      chunkSizeBytes: provider.chunkSizeBytes || provider.config?.chunkSizeBytes || 4194304,
      tokenRefreshSkew: provider.tokenRefreshSkew || provider.config?.tokenRefreshSkew || 'PT5M',
      baiduSecretKeyConfigured: Boolean(provider.baiduSecretConfigured),
      authType: provider.authType || provider.config?.authType || '',
      id: fromApiId(provider.id),
      type: providerType,
      providerType,
      name: provider.name,
      enabled: ['ENABLED', '启用', 'ACTIVE'].includes(provider.status),
      status: ['ENABLED', 'ACTIVE'].includes(provider.status) ? '已启用' : provider.status || '未启用',
      tokenStatus: provider.secretStatus || (provider.secretRefPresent ? '已配置' : '未配置')
    }
  }

  const providerGroupDefinitions = [
    { key: 'cloud', name: '网盘配置', category: 'CLOUD' },
    { key: 'wecom', name: '企业微信配置', category: 'WECOM' },
    { key: 'ai', name: 'AI 配置', category: 'AI' },
    { key: 'dingtalk', name: '钉钉群机器人', category: 'DINGTALK' }
  ]

  const providerGroupStatusLabel = (providers = []) => {
    if (!providers.length) return '未配置'
    return providers.some((provider) => provider.enabled) ? '已启用' : '未启用'
  }

  const mapArchiveRule = (value = {}) => {
    cloudArchiveRule.id = fromApiId(value.id)
    cloudArchiveRule.pathTemplate = value.pathTemplate || DEFAULT_ARCHIVE_RULE
    cloudArchiveRule.filenameTemplate = value.filenameTemplate || ''
    cloudArchiveRule.required = Boolean(value.required)
    cloudArchiveRule.duplicateStrategy = value.duplicateStrategy || 'SUFFIX'
    cloudArchiveRule.configured = value.configured !== false
    return cloudArchiveRule
  }

  const mapProviderGroupsFromProviders = (providers = []) => {
    replaceReactive(providerGroups, providerGroupDefinitions.map((definition) => {
      const groupProviders = providers.filter((provider) => provider.category === definition.category)
      return {
        id: definition.key,
        key: definition.key,
        name: definition.name,
        category: definition.category.toLowerCase(),
        status: providerGroupStatusLabel(groupProviders),
        value: {
          providers: groupProviders,
          defaultArchiveTargets: []
        }
      }
    }))
  }

  const mapProviderGroups = (groups = []) => {
    replaceReactive(providerGroups, groups.filter((group) => String(group.category || '').toLowerCase() !== 'wecom').map((group) => {
      const providers = (group.providers || []).map(mapProvider)
      const category = String(group.category || '').toLowerCase()
      return {
        ...group,
        id: group.key || group.id,
        name: group.name,
        category,
        status: ['ENABLED', 'ACTIVE'].includes(group.status) ? '已启用' : group.status === 'UNCONFIGURED' ? '未配置' : ['DISABLED', '停用'].includes(group.status) ? '未启用' : group.status || providerGroupStatusLabel(providers),
        value: {
          providers,
          defaultArchiveTargets: group.defaultArchiveTargets || []
        }
      }
    }))
  }

  const mapWecomConfiguration = (value = null) => {
    if (value) Object.assign(wecomConfiguration, value)
    else Object.assign(wecomConfiguration, {
      id: null,
      name: '企业微信客户群',
      corpId: '',
      corpSecret: '',
      apiBaseUrl: 'https://qyapi.weixin.qq.com/cgi-bin',
      status: 'DISABLED',
      lastTestSuccess: null,
      lastTestCode: '',
      lastTestMessage: '',
      lastTestedAt: null,
      version: 0
    })
    wecomConfigurationLoaded.value = true
    wecomConfigurationLoadError.value = ''
    const group = {
      id: 'wecom',
      key: 'wecom',
      name: '企业微信',
      category: 'wecom',
      status: wecomConfiguration.id ? (wecomConfiguration.status === 'ENABLED' ? '已启用' : '未启用') : '未配置',
      value: { providers: [], configuration: wecomConfiguration }
    }
    const withoutWecom = providerGroups.filter((item) => String(item.category || '').toLowerCase() !== 'wecom')
    replaceReactive(providerGroups, [...withoutWecom, group])
    return wecomConfiguration
  }

  const mapWecomStatus = (value = null) => {
    Object.assign(wecomConfiguration, {
      id: value?.id ?? null,
      status: value?.status || (value?.enabled ? 'ENABLED' : 'DISABLED'),
      lastTestSuccess: value?.lastTestSuccess ?? null,
      lastTestCode: value?.lastTestCode || '',
      lastTestedAt: value?.lastTestedAt || null
    })
    wecomConfigurationLoaded.value = true
    wecomConfigurationLoadError.value = ''
    return wecomConfiguration
  }

  const ensureWecomConfiguration = async ({ force = false } = {}) => {
    if (!isLoggedIn.value || !remoteReady.value) return wecomConfiguration
    if (!force && wecomConfigurationLoaded.value) return wecomConfiguration
    if (wecomConfigurationLoadPromise) return wecomConfigurationLoadPromise
    wecomConfigurationLoadPromise = (async () => {
      wecomConfigurationLoading.value = true
      wecomConfigurationLoadError.value = ''
      try {
        return mapWecomStatus(await api.wecom.status())
      } catch (error) {
        wecomConfigurationLoadError.value = error?.message || '企业微信配置读取失败'
        throw error
      } finally {
        wecomConfigurationLoading.value = false
      }
    })()
    try {
      return await wecomConfigurationLoadPromise
    } finally {
      wecomConfigurationLoadPromise = null
    }
  }

  const mapProviderSetting = (providers = []) => {
    const mapped = providers
      .filter((provider) => !['WECOM', 'FAKE_WECOM'].includes(String(provider.providerType || provider.type || '').toUpperCase()))
      .map(mapProvider)
    replaceReactive(settings, [{ id: 'providers', type: 'cloudDrive', name: '第三方通道配置', status: mapped.some((item) => item.enabled) ? '已启用' : '未启用', value: { providers: mapped }, version: 0 }])
    mapProviderGroupsFromProviders(mapped)
  }

  const applyBaiduOAuthStatus = (provider, status = {}) => {
    if (!provider || !status) return
    provider.oauthStatus = status.status || ''
    provider.oauthAuthorized = Boolean(status.authorized)
    provider.oauthConfigured = status.oauthConfigured !== false
    provider.baiduUid = status.baiduUid || ''
    provider.baiduDisplayName = status.displayName || ''
    provider.authorizedAt = status.authorizedAt || ''
    provider.expiresAt = status.expiresAt || ''
    provider.oauthScope = status.scope || ''
    provider.authErrorCode = status.errorCode || ''
    provider.authErrorMessage = status.errorMessage || ''
    provider.callbackUrl = status.callbackUrl || ''
    provider.frontendReturnUrl = status.frontendReturnUrl || ''
    provider.tokenStatus = provider.oauthAuthorized ? '已授权' : provider.oauthStatus || '未授权'
  }

  const allMappedProviders = () => [
    ...settings.flatMap((setting) => setting.value?.providers || []),
    ...providerGroups.flatMap((group) => group.value?.providers || [])
  ]

  const updateMappedBaiduOAuthStatus = (providerId, status) => {
    allMappedProviders()
      .filter((provider) => sameId(provider.id, providerId))
      .forEach((provider) => applyBaiduOAuthStatus(provider, status))
  }

  const refreshBaiduProviderStatuses = async (providers = []) => {
    const candidates = providers.filter((provider) => provider?.id &&
      String(provider.providerType || provider.type).toUpperCase() === 'BAIDU_NETDISK' &&
      !String(provider.id).startsWith('provider-'))
    await Promise.all(candidates.map(async (provider) => {
      try {
        const status = await api.m5.baiduOAuthStatus(provider.id)
        updateMappedBaiduOAuthStatus(provider.id, status)
      } catch {
        // 授权状态读取失败时不把账号误判为可用，后续设置页仍可重试读取。
      }
    }))
    // 授权状态是设置页的补充信息，失败时由状态卡片保留重试入口，不打断当前页面。
    return candidates
  }

  const ensureCloudProviderCatalog = async () => {
    const existing = providerGroups.find((group) => String(group.category || '').toLowerCase() === 'cloud')
    if (existing) return providerGroups
    if (cloudProviderCatalogPromise) return cloudProviderCatalogPromise

    const load = (async () => {
      const [providers, groups] = await Promise.all([api.m5.providers(), api.m5.providerGroups()])
      mapProviderSetting(providers?.items || providers || [])
      if (groups) mapProviderGroups(groups)
      return providerGroups
    })()
    cloudProviderCatalogPromise = load
    try {
      return await load
    } finally {
      if (cloudProviderCatalogPromise === load) cloudProviderCatalogPromise = null
    }
  }

  const loadCloudProvidersForSelection = async () => {
    await ensureCloudProviderCatalog()
    const cloudGroup = providerGroups.find((group) => String(group.category || '').toLowerCase() === 'cloud')
    const providers = cloudGroup?.value?.providers || []
    await refreshBaiduProviderStatuses(providers)
    return providers.filter((provider) => provider.enabled &&
      String(provider.providerType || provider.type).toUpperCase() === 'BAIDU_NETDISK' &&
      provider.oauthAuthorized)
  }

  const requestCloudProvider = (lessonId) => {
    if (cloudProviderSelectionPromise) return cloudProviderSelectionPromise
    const request = (async () => {
      let available = []
      try {
        available = await loadCloudProvidersForSelection()
      } catch (error) {
        notify(remoteErrorMessage(error, '百度网盘账号加载失败，请稍后重试'), 'error')
        return null
      }
      if (!available.length) {
        notify('请先在系统配置中启用并授权百度网盘账号')
        return null
      }
      if (available.length === 1) return available[0].id
      cloudProviderPicker.open = true
      cloudProviderPicker.lessonId = lessonId
      cloudProviderPicker.providers = available
      cloudProviderPicker.selectedProviderId = available[0].id
      const pickerPromise = new Promise((resolve) => {
        cloudProviderPickerResolver = resolve
      })
      cloudProviderPickerPromise = pickerPromise
      return pickerPromise.finally(() => {
        if (cloudProviderPickerPromise !== pickerPromise) return
        cloudProviderPickerPromise = null
        cloudProviderPickerResolver = null
        cloudProviderPicker.open = false
        cloudProviderPicker.lessonId = null
        cloudProviderPicker.providers = []
        cloudProviderPicker.selectedProviderId = null
      })
    })()
    const trackedRequest = request.finally(() => {
      if (cloudProviderSelectionPromise === trackedRequest) cloudProviderSelectionPromise = null
    })
    cloudProviderSelectionPromise = trackedRequest
    return trackedRequest
  }

  const resolveCloudProviderPicker = (providerConfigId) => {
    if (!cloudProviderPickerResolver) return false
    const selected = cloudProviderPicker.providers.find((provider) => sameId(provider.id, providerConfigId))
    const resolver = cloudProviderPickerResolver
    resolver(selected?.id || null)
    return true
  }

  const cancelCloudProviderPicker = () => resolveCloudProviderPicker(null)

  const mergeSharePageForWorkspace = (workspace, page) => {
    const existingLinks = workspace.sharePage?.accessLinks || []
    const accessLinks = page.statusCode === 'PUBLISHED' && !page.accessLinks?.length
      ? existingLinks
      : (page.accessLinks || [])
    return {
      ...workspace.sharePage,
      ...page,
      accessLinks,
      studentTokens: Object.fromEntries(accessLinks.map((link) => [String(link.studentId), link.token]).filter(([, token]) => token))
    }
  }

  const providerTypeOptions = computed(() => providerCatalog.cloud)
  const providerTypeCatalog = computed(() => providerCatalog)

  const defaultTeacherEffectTitle = (lesson = {}) => {
    const selectedCourse = courses.find((item) => sameId(item.id, lesson.courseId))
    return resolveTeacherEffectDefaultTitle({
      lesson,
      courseTitle: selectedCourse?.title || ''
    })
  }

  const createTeacherEffectPlaceholder = (lesson) => ({
    id: null,
    lessonId: lesson?.id || null,
    title: defaultTeacherEffectTitle(lesson),
    width: 1080,
    imageGap: 24,
    sources: [],
    layoutConfig: {},
    status: 'PENDING',
    jobId: null,
    generatedVersionId: null,
    outputFileId: null,
    outputUrl: null,
    failureCode: null,
    failureReason: '',
    version: 0,
    skipReason: '',
    history: []
  })

  const statusForArchiveItem = (value) => ({
    DRAFT: '待配置', PENDING: '待配置', QUEUED: '创建中', CREATING: '创建中', RUNNING: '上传中', GENERATING: '生成中', GENERATED: '已生成', CONFIRMED: '已确认', SUCCEEDED: '已同步', SYNCED: '已同步', COMPLETED: '已归档', SKIPPED: '已跳过', FAILED: '生成失败', CANCELED: '已取消'
  }[value] || value || '待处理')
  const cloudBatchDetail = (batch) => {
    if (!batch) return ''
    if (batch.rosterInvalidated) {
      return batch.rosterInvalidatedReason || '出勤名单已变更，请重新同步网盘'
    }
    const status = String(batch.status || '').toUpperCase()
    const attempt = String(batch.syncAttemptStatus || '').toUpperCase()
    if (status === 'SUCCEEDED' && attempt === 'FAILED') {
      return `上传失败：${batch.failureSummary || `${batch.failedFiles || 0} 个文件失败`}（可重新上传）`
    }
    if (status === 'SUCCEEDED' && ['QUEUED', 'RUNNING'].includes(attempt)) {
      return `重新上传中 · ${batch.percent || 0}% · ${batch.currentFilename || '准备中'}`
    }
    if (status === 'SUCCEEDED') return `${batch.completedFiles || 0} 个文件 · ${batch.percent || 0}%`
    return batch.failureSummary || `${batch.failedFiles || 0} 个文件失败`
  }

  const artworkUploadFailures = new Map()

  const artworkVersionsForUi = (artwork) => [...(artwork?.versions || [])].sort((left, right) =>
    Number(right.versionNo || 0) - Number(left.versionNo || 0)
    || String(right.id || '').localeCompare(String(left.id || ''), undefined, { numeric: true })
  )

  const decorateArtworkForRow = (artwork, studentName, fallbackAsset = null) => {
    const versions = artworkVersionsForUi(artwork)
    const availableVersions = versions.filter((version) => !version.status || version.status === 'AVAILABLE')
    const selectedVersion = availableVersions.find((version) => sameId(version.id, artwork?.selectedVersionId)) || null
    const originalVersion = availableVersions.find((version) => version.versionKind === 'ORIGINAL') || null
    const processedVersion = availableVersions.find((version) =>
      version.versionKind === 'PROCESSED' &&
      (!originalVersion?.id || !version.sourceVersionId || sameId(version.sourceVersionId, originalVersion.id))
    ) || null
    const fallbackVersion = fallbackAsset ? {
      id: null,
      fileId: fallbackAsset?.fileId || null,
      file: fallbackAsset?.file || null,
      versionKind: 'ORIGINAL'
    } : null
    const currentVersion = selectedVersion || originalVersion || fallbackVersion
    let processedSnapshot = {}
    if (processedVersion?.templateSnapshot && typeof processedVersion.templateSnapshot === 'object') {
      processedSnapshot = processedVersion.templateSnapshot
    } else if (typeof processedVersion?.templateSnapshot === 'string') {
      try { processedSnapshot = JSON.parse(processedVersion.templateSnapshot) || {} } catch { /* 历史处理图快照可能不是 JSON */ }
    }
    const displayFileId = currentVersion?.fileId || null
    const displayImage = currentVersion?.file?.downloadUrl || ''
    const originalFileId = originalVersion?.fileId || fallbackAsset?.fileId || null
    const originalImage = originalVersion?.file?.downloadUrl || fallbackAsset?.file?.downloadUrl || ''
    return {
      ...artwork,
      artworkId: artwork?.id || artwork?.artworkId || null,
      studentId: artwork?.studentId || fallbackAsset?.studentId || null,
      studentName,
      title: artwork?.title || originalVersion?.file?.originalFilename || fallbackAsset?.title || '',
      artworkTitle: artwork?.title || originalVersion?.file?.originalFilename || fallbackAsset?.title || '',
      sortOrder: Number(artwork?.sortOrder || 0),
      versions,
      selectedVersionId: artwork?.selectedVersionId || null,
      effectiveVersionId: currentVersion?.id || null,
      originalVersionId: originalVersion?.id || null,
      processedVersionId: processedVersion?.id || null,
      originalFileId,
      processedFileId: processedVersion?.fileId || null,
      displayFileId,
      fileId: displayFileId,
      image: displayImage,
      images: displayImage ? [displayImage] : [],
      originalImage,
      processedImage: processedVersion?.file?.downloadUrl || '',
      imageMatched: Boolean(displayFileId),
      imageConfirmed: Boolean(currentVersion?.id || displayFileId),
      processed: Boolean(processedVersion),
      processedTemplateKey: processedSnapshot.templateKey || null,
      processedTemplateVersion: Number(processedSnapshot.templateVersion || 0) || null,
      processedRenderer: processedSnapshot.renderer || (processedSnapshot.operation ? 'AI_ASYNC' : null),
      processedOperation: processedSnapshot.operation || null,
      imageProcessStatus: artwork?.job?.statusLabel || artwork?.statusLabel || '未处理',
      imageProcessError: artwork?.job?.failureReason || artwork?.failureReason || '',
      highlight: Boolean(artwork?.highlight),
      highlightNote: artwork?.highlightNote || '',
      artworkVersion: Number(artwork?.version || 0)
    }
  }

  const summarizeRowArtworks = (row, artworks, studentAssets = []) => {
    const items = artworks.filter((artwork) => artwork?.imageMatched)
    const first = items[0] || null
    const displayFileIds = items.map((artwork) => artwork.displayFileId || artwork.fileId).filter(Boolean)
    const fallbackFileIds = studentAssets.map((asset) => asset.fileId).filter(Boolean)
    const currentFileIds = [...new Set([...displayFileIds, ...fallbackFileIds])]
    const allArtworksReady = artworks.length > 0 && artworks.every((artwork) => artwork?.imageMatched)
    const hasLegacyAssets = artworks.length === 0 && fallbackFileIds.length > 0
    row.artworks = artworks
    row.imageFileIds = currentFileIds
    row.fileId = first?.displayFileId || first?.fileId || fallbackFileIds[0] || null
    row.displayFileId = row.fileId
    row.image = first?.image || ''
    row.images = items.map((artwork) => artwork.image).filter(Boolean)
    row.originalImage = first?.originalImage || ''
    row.processedImage = first?.processedImage || ''
    row.originalFileId = first?.originalFileId || null
    row.processedFileId = first?.processedFileId || null
    row.imageMatched = allArtworksReady || hasLegacyAssets
    row.imageConfirmed = row.imageMatched && (artworks.length === 0 || artworks.every((artwork) => artwork.imageConfirmed))
    row.processed = items.some((artwork) => artwork.processed)
    row.imageProcessStatus = first?.imageProcessStatus || '未处理'
    row.imageProcessError = first?.imageProcessError || ''
    row.artworkId = first?.artworkId || null
    row.artworkVersion = first?.artworkVersion || 0
    row.selectedVersionId = first?.selectedVersionId || null
    row.originalVersionId = first?.originalVersionId || null
    row.processedVersionId = first?.processedVersionId || null
    row.artworkTitle = first?.artworkTitle || ''
    row.highlight = items.some((artwork) => artwork.highlight)
    row.highlightNote = items.find((artwork) => artwork.highlight)?.highlightNote || ''
    row.highlightCount = items.filter((artwork) => artwork.highlight).length
    row.artworkCount = artworks.length || fallbackFileIds.length
    return row
  }

  const applyRemoteLesson = async (lessonId, value) => {
    const lesson = mapLesson(value?.lesson || lessonForInboxId(lessonId) || {})
    if (lesson.id) {
      if (sameId(activeTaskId.value, lesson.id)) selectedTaskSnapshot.value = { ...selectedTaskSnapshot.value, ...lesson }
      const existing = tasks.findIndex((item) => sameId(item.id, lesson.id))
      if (existing >= 0) tasks.splice(existing, 1, { ...tasks[existing], ...lesson })
      else tasks.unshift(lesson)
      const inboxExisting = inboxLessons.findIndex((item) => sameId(item.id, lesson.id))
      if (inboxExisting >= 0) inboxLessons.splice(inboxExisting, 1, { ...inboxLessons[inboxExisting], ...lesson })
    }
    const assetsModule = value?.assets || value?.m3?.asset || value?.m3?.assets || {}
    const feedbackModule = value?.feedback || value?.m3?.feedback || {}
    const parentModule = value?.parentDelivery || value?.m3?.parentDelivery || {}
    let attendance = (value?.attendance || []).map(mapAttendance)
    const assets = (assetsModule.classroomMaterials || assetsModule.assets || [])
      .map(mapAsset)
      .filter((asset) => String(asset.assetType || '').toUpperCase() !== 'COURSEWARE')
    const preparationMemory = mapPreparationMemory(assetsModule.preparationMemory || {})
    const artworks = (assetsModule.artworks || []).map(mapArtwork)
    const feedbacks = (feedbackModule.feedbacks || []).map(mapFeedback)
    const draft = mapSharePage(parentModule.sharePage || {})
    const currentDraft = draft.draftSnapshot || {}
    const totalFeedbackRemote = mapTotalFeedback(feedbackModule.totalFeedback || currentDraft.totalFeedback || {})
    // 课次接口返回的草稿快照可能包含已选资源详情。先合并进全局资源目录，
    // 这样重新进入课次时，即使资源列表请求稍后完成，已保存的选择也能立即回显。
    const savedExternalLinks = Array.isArray(currentDraft.externalLinks)
      ? currentDraft.externalLinks.map(mapExternalLink).filter((link) => link.id !== null && link.id !== undefined)
      : []
    if (savedExternalLinks.length) {
      const mergedExternalLinks = [...externalLinks]
      savedExternalLinks.forEach((link) => {
        const index = mergedExternalLinks.findIndex((item) => sameId(item.id, link.id))
        if (index >= 0) mergedExternalLinks.splice(index, 1, link)
        else mergedExternalLinks.push(link)
      })
      replaceReactive(externalLinks, mergedExternalLinks)
    }
    const touchTasks = (parentModule.touchTasks || []).map((value) => decorateTouchTask(value, lesson))
    const wheat = mapWheat(parentModule.wheatTrace || {})
    const teacherEffectValue = value?.teacherEffect?.teacherEffect || value?.m3?.teacherEffect?.teacherEffect
    const teacherEffect = teacherEffectValue || createTeacherEffectPlaceholder(lesson)
    const workspace = ensureLessonWorkspace(lesson)
    const lessonClass = classes.find((item) => sameId(item.id, lesson.classId))
    attendance = mergeAttendanceWithClassRoster({
      attendance,
      classStudentIds: lessonClass?.studentIds || [],
      existingRows: workspace.studentDeliveries,
      students,
      lessonId: lesson.id
    })
    const attendanceDraft = workspace.attendanceDraft || (workspace.attendanceDraft = createAttendanceDraftState())
    const shareDraftState = workspace.shareDraft || (workspace.shareDraft = createShareDraftState())
    const preserveLocalShareDraft = shareDraftHasUnsavedChanges(shareDraftState)
      ? {
          homework: clone(workspace.homework),
          showHomework: workspace.displayConfig?.showHomework
        }
      : null
    const preserveLocalTotalFeedback = totalFeedbackDraftHasUnsavedChanges(workspace.totalFeedback)
      ? { ...workspace.totalFeedback }
      : null
    const cloudArchiveModule = value?.cloudArchive || value?.m3?.cloudArchive || {}
    const cloudJobs = (cloudArchiveModule.jobs || []).map(mapCloudArchiveJob)
    const cloudBatch = cloudArchiveModule.batch ? mapCloudArchiveBatch(cloudArchiveModule.batch) : workspace.cloudBatch
    const archiveVersions = (value?.archive?.versions || []).map(mapArchiveVersion)
    const homeworkRecordMissing = parentModule.homework === null || parentModule.homework === undefined
    const draftDisplayConfig = {
      ...workspace.displayConfig,
      ...(currentDraft.displayConfig || draft.displayConfig || {})
    }
    ;['showMaterials', 'showHomework', 'showHighlight', 'showLessonType'].forEach((key) => {
      if (currentDraft[key] !== undefined) draftDisplayConfig[key] = Boolean(currentDraft[key])
    })
    const draftStudentById = new Map()
    ;(Array.isArray(currentDraft.students) ? currentDraft.students : []).forEach((student) => {
      if (student?.studentId !== undefined && student?.studentId !== null) draftStudentById.set(String(student.studentId), student)
    })
    // studentDeliveries 是工作区高光的权威来源，覆盖同一 studentId 的基础学生快照。
    ;(Array.isArray(currentDraft.studentDeliveries) ? currentDraft.studentDeliveries : []).forEach((student) => {
      if (student?.studentId !== undefined && student?.studentId !== null) draftStudentById.set(String(student.studentId), student)
    })
    const artworksByStudent = new Map()
    artworks.forEach((artwork) => {
      const key = String(artwork.studentId)
      if (!artworksByStudent.has(key)) artworksByStudent.set(key, [])
      artworksByStudent.get(key).push(artwork)
    })
    artworksByStudent.forEach((items) => items.sort((left, right) => Number(left.sortOrder || 0) - Number(right.sortOrder || 0) || String(left.id || '').localeCompare(String(right.id || ''), undefined, { numeric: true })))
    const feedbackByStudent = new Map(feedbacks.map((feedback) => [String(feedback.studentId), feedback]))
    const assetsByStudent = new Map()
    assets.filter((asset) => asset.studentId && !isStudentRecordAssetType(asset.assetType)).forEach((asset) => {
      const key = String(asset.studentId)
      if (!assetsByStudent.has(key)) assetsByStudent.set(key, [])
      assetsByStudent.get(key).push(asset)
    })
    const studentRecordsByStudent = new Map()
    assets.filter((asset) => asset.studentId && isStudentRecordAssetType(asset.assetType)).forEach((asset) => {
      const key = String(asset.studentId)
      if (!studentRecordsByStudent.has(key)) studentRecordsByStudent.set(key, [])
      studentRecordsByStudent.get(key).push(asset)
    })
    studentRecordsByStudent.forEach((items) => items.sort((left, right) =>
      String(left.createdAt || '').localeCompare(String(right.createdAt || ''))
      || Number(left.id || 0) - Number(right.id || 0)))
    const rows = attendance.map((attendanceRow) => {
      const feedback = feedbackByStudent.get(String(attendanceRow.studentId))
      const studentAssets = assetsByStudent.get(String(attendanceRow.studentId)) || []
      const studentRecords = studentRecordsByStudent.get(String(attendanceRow.studentId)) || []
      const studentName = attendanceRow.studentName || ''
      const rowArtworks = (artworksByStudent.get(String(attendanceRow.studentId)) || [])
        .map((artwork) => decorateArtworkForRow(artwork, studentName))
      const draftStudent = draftStudentById.get(String(attendanceRow.studentId))
      if (draftStudent?.highlight && rowArtworks.length && !rowArtworks.some((artwork) => artwork.highlight)) {
        rowArtworks[0].highlight = true
        rowArtworks[0].highlightNote = draftStudent.highlightNote || ''
      }
      const row = {
        id: attendanceRow.studentId,
        lessonId: lesson.id,
        studentId: attendanceRow.studentId,
        studentName: attendanceRow.studentName || '',
        artworkTitle: rowArtworks[0]?.artworkTitle || '',
        studentArchived: Boolean(attendanceRow.studentArchived),
        attendance: attendanceRow.attendance,
        rosterSource: attendanceRow.rosterSource || 'CLASS_ROSTER',
        isTemporary: Boolean(attendanceRow.isTemporary),
        attendanceVersion: attendanceRow.version,
        note: attendanceRow.note || '',
        record: feedback?.classroomRecord || '',
        comment: feedback?.content || '',
        feedbackId: feedback?.id || null,
        feedbackVersion: feedback?.version || 0,
        feedbackVersionId: feedback?.currentVersionId || null,
        confirmed: feedback?.status === 'CONFIRMED' || Boolean(feedback?.confirmedVersionId),
        highlight: rowArtworks.some((artwork) => artwork.highlight) || Boolean(draftStudent?.highlight),
        highlightNote: rowArtworks.find((artwork) => artwork.highlight)?.highlightNote || draftStudent?.highlightNote || '',
        artworks: rowArtworks,
        studentRecords,
        activeArtworkId: rowArtworks[0]?.artworkId || null,
        uploadFailures: artworkUploadFailures.get(String(attendanceRow.studentId)) || [],
        shareReady: Boolean(draft.accessLinks?.some((link) => sameId(link.studentId, attendanceRow.studentId))),
        archived: lesson.status === '已完成'
      }
      const localAttendance = attendanceDraft.changes?.[String(attendanceRow.studentId)]
      if (localAttendance) {
        row.attendance = localAttendance.uiStatus
        row.note = localAttendance.note || ''
        row.attendanceVersion = localAttendance.attendanceVersion
      }
      summarizeRowArtworks(row, rowArtworks, studentAssets)
      syncRemoteStudentDraft(row)
      return row
    })
    const materialItems = assets.filter((asset) => !asset.studentId).map((asset) => ({
      ...asset,
      image: '',
      lessonId: lesson.id
    }))
    const homeworkData = mapHomework(parentModule.homework || draft.homework || draft.publishedSnapshot?.homework || {})
    const nextHomework = preserveLocalShareDraft
      ? {
          ...homeworkData,
          ...preserveLocalShareDraft.homework,
          lessonId: lesson.id,
          version: Number(homeworkData.version ?? preserveLocalShareDraft.homework.version ?? 0),
          externalLinkIds: fromApiIds(preserveLocalShareDraft.homework.externalLinkIds || [])
        }
      : { ...homeworkData, lessonId: lesson.id, externalLinkIds: fromApiIds(homeworkData.externalLinkIds || []) }
    draftDisplayConfig.showHomework = homeworkIsAssigned(nextHomework)
      && nextHomework.visible !== false
      && (preserveLocalShareDraft ? preserveLocalShareDraft.showHomework !== false : draftDisplayConfig.showHomework !== false)
    const nextTotalFeedback = preserveLocalTotalFeedback
      ? {
          ...totalFeedbackRemote,
          ...preserveLocalTotalFeedback,
          lessonId: lesson.id,
          version: Number(totalFeedbackRemote.version ?? preserveLocalTotalFeedback.version ?? 0),
          status: 'DRAFT',
          draftStatus: String(preserveLocalTotalFeedback.draftStatus || '').toUpperCase() === 'ERROR' ? 'ERROR' : 'DIRTY',
          draftError: preserveLocalTotalFeedback.draftError || '',
          draftRevision: Number(preserveLocalTotalFeedback.draftRevision || 0),
          savedRevision: Number(preserveLocalTotalFeedback.savedRevision || 0),
          jobId: preserveLocalTotalFeedback.jobId || null
        }
      : {
          ...workspace.totalFeedback,
          ...totalFeedbackRemote,
          lessonId: lesson.id,
          draftStatus: 'SAVED',
          draftError: '',
          draftRevision: workspace.totalFeedback?.draftRevision || 0,
          savedRevision: workspace.totalFeedback?.draftRevision || 0,
          jobId: null
        }
    const totalFeedbackWorkspaceValue = preserveLocalTotalFeedback
      ? Object.assign(workspace.totalFeedback, nextTotalFeedback)
      : nextTotalFeedback
    Object.assign(workspace, {
      lessonId: lesson.id,
      studentDeliveries: rows,
      totalFeedback: totalFeedbackWorkspaceValue,
      materials: materialItems,
      materialsConfirmedEmpty: Boolean(assetsModule.materialsConfirmedEmpty),
      materialsVersion: assetsModule.materialsVersion === null || assetsModule.materialsVersion === undefined
        ? workspace.materialsVersion ?? null
        : Number(assetsModule.materialsVersion || 0),
      preparationMemory,
      homework: { ...workspace.homework, ...nextHomework },
      displayConfig: draftDisplayConfig,
      sharePage: mergeSharePageForWorkspace(workspace, draft),
      teacherEffect,
      cloudJobs,
      cloudBatch: cloudBatch || null,
      cloudProgress: cloudBatch || workspace.cloudProgress || null,
      archiveVersions,
      artworkJobs: {},
      completion: value?.completion || value?.completionCheck || null,
      availableCommands: value?.availableCommands || []
    })
    if (preserveLocalShareDraft) {
      shareDraftState.status = String(shareDraftState.status || '').toUpperCase() === 'ERROR' ? 'ERROR' : 'DIRTY'
    } else {
      shareDraftState.status = 'SAVED'
      shareDraftState.error = ''
      shareDraftState.savedRevision = Number(shareDraftState.revision || 0)
      shareDraftState.savedSignature = shareDraftSignatureForWorkspace(workspace)
    }
    // 旧课次可能只有展示草稿快照，没有正式的 homework_tasks 记录；归档检查读取的是后者。
    // 首次加载时补一次普通自动保存，让“未布置”也能明确落库，避免必须手动切换开关才能触发保存。
    if (!preserveLocalShareDraft
      && homeworkRecordMissing
      && !isLessonClosed(lesson.status)
      && sameId(activeTask.value?.id, lesson.id)) {
      markShareDraftDirty(lesson.id)
    }
    const activeRow = rows.find((row) => sameId(row.studentId, workspace.activeStudentId)) || rows.find((row) => row.attendance === '到课')
    if (workspace.activeStudentId && !rows.some((row) => sameId(row.studentId, workspace.activeStudentId))) {
      workspace.activeStudentId = activeRow?.studentId || null
    }
    if (!activeRow?.artworks?.some((artwork) => sameId(artwork.artworkId, workspace.activeArtworkId))) {
      workspace.activeArtworkId = activeRow?.artworks?.[0]?.artworkId || null
    }
    const pendingBinding = touchTasks.filter((task) => touchBusinessStatus(task) === 'PENDING_GROUP_BINDING').length
    const pendingConfirm = touchTasks.filter((task) => touchBusinessStatus(task) === 'PENDING_MEMBER_CONFIRM').length
    const failed = touchTasks.filter((task) => touchBusinessStatus(task) === 'FAILED').length
    const dispatchWorking = touchTasks.filter((task) => isWecomDispatchWorking(task)).length
    const dispatchFailed = touchTasks.filter((task) => ['PENDING_MEMBER_CONFIRM', 'SENT', 'MANUALLY_COMPLETED'].includes(touchBusinessStatus(task))
      && touchDispatchStatus(task) === 'FAILED').length
    const allSent = touchTasks.length > 0 && touchTasks.every((task) => touchBusinessStatus(task) === 'SENT')
    const allManual = touchTasks.length > 0 && touchTasks.every((task) => touchBusinessStatus(task) === 'MANUALLY_COMPLETED')
    const touchStatus = pendingBinding ? '待绑定家长群' : pendingConfirm ? '待老师确认发送' : failed ? '发送失败' : allSent ? '已发送' : allManual ? '人工发送' : touchTasks.length ? '待老师确认发送' : '待创建'
    Object.assign(workspace.archiveChecklist, {
      parentTouch: {
        ...workspace.archiveChecklist.parentTouch,
        status: touchStatus,
        dispatchStatus: dispatchWorking ? 'PENDING_CREATE' : dispatchFailed ? 'FAILED' : '',
        sentCount: touchTasks.filter((task) => ['SENT', 'MANUALLY_COMPLETED'].includes(touchBusinessStatus(task))).length,
        detail: touchTasks.length
          ? `已创建 ${touchTasks.length} 个发送任务${pendingBinding ? `，${pendingBinding} 个待绑定家长群` : ''}${dispatchWorking ? `，${dispatchWorking} 个正在重新发送` : ''}${dispatchFailed ? `，最近 ${dispatchFailed} 个发送失败，可重新发送` : ''}`
          : ''
      },
      studentCloudArchive: {
        ...workspace.archiveChecklist.studentCloudArchive,
        status: cloudBatch
          ? (cloudBatch.rosterInvalidated ? '待重新同步' : (cloudBatch.status === 'SUCCEEDED' ? '已同步' : statusForArchiveItem(cloudBatch.status)))
          : statusForArchiveItem(cloudJobs.find((job) => job.required || ['LESSON_ASSET', 'ARCHIVE_RECORD', 'TEACHER_EFFECT'].includes(job.sourceType))?.status),
        syncAttemptStatus: cloudBatch?.syncAttemptStatus || '',
        detail: cloudBatch ? cloudBatchDetail(cloudBatch) : workspace.archiveChecklist.studentCloudArchive.detail || ''
      },
      teacherEffectArchive: { ...workspace.archiveChecklist.teacherEffectArchive, status: statusForArchiveItem(teacherEffect.status), title: teacherEffect.title || '', imageCount: teacherEffect.sources?.length || 0, detail: teacherEffect.failureReason || '' },
      wheatTrace: {
        ...workspace.archiveChecklist.wheatTrace,
        status: wheat.status === '已确认' ? '已确认' : wheat.status === '免确认' ? '免确认' : '待确认',
        traceId: wheat.id || null,
        version: Number(wheat.version || 0),
        detail: ''
      }
    })
    replaceReactive(wheatTraces, [...wheatTraces.filter((item) => !sameId(item.lessonId, lesson.id)), wheat.id ? { ...wheat, lesson: `${lesson.date} ${lesson.time} · ${lesson.className}`, course: lesson.courseTitle, teacher: lesson.teacher } : null].filter(Boolean))
    const otherTouchTasks = wecomSendTasks.filter((item) => !sameId(item.lessonId, lesson.id))
    replaceReactive(wecomSendTasks, [...otherTouchTasks, ...touchTasks])
    return workspace
  }

  const lessonWorkspacePromises = new Map()
  const lessonWorkspaceControllers = new Map()
  const lessonWorkspaceEpochs = new Map()
  const lessonWorkspaceLoaded = new Set()
  const preparationAutoApplyAttempts = new Set()
  const lessonStartPromises = new Map()
  let lessonSelectionSequence = 0
  // 展示草稿会同时被高光勾选、说明输入框失焦等事件触发；按课次串行保存，
  // 确保后一个请求使用前一个请求返回的 page/homework 版本。
  const shareDraftSaveChains = new Map()
  const refreshRemoteLesson = async (lessonId, { force = false } = {}) => {
    if (!lessonId) return null
    const key = String(lessonId)
    if (!force && lessonWorkspacePromises.has(key)) return lessonWorkspacePromises.get(key)
    if (force) lessonWorkspaceControllers.get(key)?.abort()
    const epoch = (lessonWorkspaceEpochs.get(key) || 0) + 1
    lessonWorkspaceEpochs.set(key, epoch)
    const controller = new AbortController()
    const promise = (async () => {
      try {
        const value = await api.lessons.workspace(lessonId, { signal: controller.signal })
        if (controller.signal.aborted || lessonWorkspaceEpochs.get(key) !== epoch) return null
        const workspace = applyRemoteLesson(lessonId, value)
        lessonWorkspaceLoaded.add(key)
        return workspace
      } catch (error) {
        if (controller.signal.aborted) return null
        throw error
      }
    })()
    lessonWorkspacePromises.set(key, promise)
    lessonWorkspaceControllers.set(key, controller)
    promise.finally(() => {
      if (lessonWorkspacePromises.get(key) === promise) lessonWorkspacePromises.delete(key)
      if (lessonWorkspaceControllers.get(key) === controller) lessonWorkspaceControllers.delete(key)
    }).catch(() => {})
    return promise
  }

  const preparationApplyReasonMessage = (reason) => ({
    NO_TOPIC: '当前课次缺少主题或班级信息，无法自动带入材料',
    NO_MATCH_SCOPE: '当前课次缺少主题或班级信息，无法自动带入材料',
    HAS_PREPARATION_MATERIALS: '本课已有范画，系统不会合并材料',
    MATERIALS_CONFIRMED_EMPTY: '本节已确认无资料，如需带入材料请先取消无资料确认',
    SUPPRESSED: '本课已暂不自动带入材料，可在空状态下手动重新带入',
    NOT_EDITABLE: '当前课次不可编辑，暂时不能带入材料',
    MEMORY_FILE_UNAVAILABLE: '默认材料中的文件已不可用，请重新上传',
    NO_MEMORY: '当前课次还没有已记住的默认材料'
  }[reason] || '')

  const maybeAutoApplyPreparation = async (lessonId, workspace, { retry = false } = {}) => {
    if (!lessonId || !workspace) return workspace
    const key = String(lessonId)
    if (retry) preparationAutoApplyAttempts.delete(key)
    if (preparationAutoApplyAttempts.has(key)) return workspace
    preparationAutoApplyAttempts.add(key)
    const materials = Array.isArray(workspace.materials) ? workspace.materials : []
    if (materials.some((item) => PREPARATION_MATERIAL_LABELS.has(item.type) || isReferenceMaterialType(item.assetType)) || workspace.materialsConfirmedEmpty) {
      return workspace
    }
    const memory = workspace.preparationMemory || {}
    // 后端已明确没有默认材料时，不额外发起一次无结果请求；autoApplied 保留
    // 是为了让“删除全部后重新带入”仍可通过显式 force 操作恢复上一组材料。
    if (!memory.hasDefault && !memory.autoApplied) return workspace
    try {
      const result = await api.assets.autoApplyPreparation(lessonId, { force: false })
      if (result?.applied) {
        return (await refreshRemoteLesson(lessonId, { force: true })) || workspace
      }
      if (result?.reason === 'MEMORY_FILE_UNAVAILABLE') notify(preparationApplyReasonMessage(result.reason))
    } catch (error) {
      if (error?.name !== 'AbortError') notify(remoteErrorMessage(error, '主题材料自动带入失败'), 'error')
    }
    return workspace
  }

  const loadLessonWorkspace = async (lessonId, { force = false } = {}) => {
    const key = String(lessonId || '')
    if (!key) return null
    if (!force && lessonWorkspaceLoaded.has(key) && lessonWorkspaces[key]) {
      recordApiCacheHit(`/api/v1/lessons/${encodeURIComponent(key)}/workspace`)
      return maybeAutoApplyPreparation(lessonId, lessonWorkspaces[key])
    }
    const workspace = await refreshRemoteLesson(lessonId, { force })
    return maybeAutoApplyPreparation(lessonId, workspace, { retry: force })
  }

  const mergeLessonRecord = (value) => {
    const lesson = mapLesson(value?.lesson || value || {})
    if (!lesson.id) return lesson
    ;[tasks, inboxLessons, scheduleLessons].forEach((collection) => {
      const index = collection.findIndex((item) => sameId(item.id, lesson.id))
      if (index >= 0) collection.splice(index, 1, { ...collection[index], ...lesson })
    })
    if (sameId(activeTaskId.value, lesson.id)) {
      selectedTaskSnapshot.value = { ...selectedTaskSnapshot.value, ...lesson }
    }
    return lesson
  }

  const fetchLatestLessonRecord = async (lessonId) => {
    if (!lessonId) return null
    const value = await runRemote('正在刷新课次状态...', () => api.lessons.get(lessonId))
    if (!value) return null
    const lesson = mergeLessonRecord(value)
    return lesson.id ? lesson : null
  }

  const startLessonProcessingOnOpen = async (task) => {
    if (!task?.id || toApiLessonStatus(task.status) !== 'PENDING') return task
    const key = String(task.id)
    if (lessonStartPromises.has(key)) return lessonStartPromises.get(key)
    const promise = (async () => {
      const result = await runRemote(
        '正在开始处理课次...',
        () => api.lessons.transition(task.id, {
          command: 'START_PROCESSING',
          version: task.version
        }),
        '',
        async () => {
          // 其他页面或账号可能已经完成了状态推进；读取最新课次后继续打开工作台。
          const latest = mapLesson(await api.lessons.get(task.id))
          return toApiLessonStatus(latest.status) === 'PROCESSING'
            ? { handled: true, value: latest }
            : null
        }
      )
      if (!result) return null
      const lesson = mergeLessonRecord(result)
      if (toApiLessonStatus(lesson.status) !== 'PROCESSING') {
        notify('课次状态未进入处理中，请重试')
        return null
      }
      return lesson
    })()
    lessonStartPromises.set(key, promise)
    try {
      return await promise
    } finally {
      if (lessonStartPromises.get(key) === promise) lessonStartPromises.delete(key)
    }
  }

  const ensureLessonProcessingForArchive = async (task) => {
    lastArchiveGuardMessage = ''
    const latest = await fetchLatestLessonRecord(task?.id)
    if (!latest) {
      lastArchiveGuardMessage = '课次状态刷新失败，请重试'
      return { kind: 'BLOCKED', detail: lastArchiveGuardMessage }
    }
    const guard = lessonArchiveGuard(latest.status)
    if (guard.action === 'PROCEED') return { kind: 'READY', lesson: latest }
    if (guard.action === 'START_PROCESSING') {
      const started = await startLessonProcessingOnOpen(latest)
      if (started && toApiLessonStatus(started.status) === 'PROCESSING') return { kind: 'READY', lesson: started }
      lastArchiveGuardMessage = '课次状态未进入处理中，请重试'
      return { kind: 'BLOCKED', detail: lastArchiveGuardMessage }
    }
    if (isLessonArchiveComplete(guard.status)) {
      return { kind: 'ALREADY_COMPLETED', lesson: latest }
    }
    lastArchiveGuardMessage = guard.message
    notify(guard.message)
    return { kind: 'BLOCKED', detail: guard.message }
  }

  const cloudBatchWatchers = new Map()
  const cloudBatchTerminal = (value) => {
    const payload = value && typeof value === 'object' ? value : { status: value }
    if (cloudBatchIsWorking(payload)) return false
    return ['SUCCEEDED', 'FAILED', 'PARTIAL_FAILED', 'CANCELED'].includes(String(payload.status || '').toUpperCase())
  }
  const cloudBatchPayload = (value) => {
    if (!value) return null
    if (typeof value === 'string') {
      try { return JSON.parse(value) } catch { return null }
    }
    return value
  }
  const applyCloudBatchProgress = (lessonId, value) => {
    const payload = cloudBatchPayload(value)
    const batchId = payload?.batchId || payload?.id
    if (!batchId) return null
    payload.batchId = batchId
    const workspace = ensureLessonWorkspace(tasks.find((task) => sameId(task.id, lessonId)) || { id: lessonId })
    const sameBatch = sameId(workspace.cloudBatch?.batchId, batchId)
    workspace.cloudBatch = {
      ...(sameBatch ? (workspace.cloudBatch || {}) : {}),
      ...payload,
      rosterInvalidated: payload.rosterInvalidated !== undefined
        ? Boolean(payload.rosterInvalidated)
        : (sameBatch ? Boolean(workspace.cloudBatch?.rosterInvalidated) : false),
      rosterInvalidatedReason: payload.rosterInvalidatedReason !== undefined
        ? (payload.rosterInvalidatedReason || '')
        : (sameBatch ? (workspace.cloudBatch?.rosterInvalidatedReason || '') : '')
    }
    workspace.cloudProgress = workspace.cloudBatch
    const status = String(payload.status || '').toUpperCase()
    const attempt = String(payload.syncAttemptStatus || (status === 'SUCCEEDED' ? 'SUCCEEDED' : status)).toUpperCase()
    workspace.cloudBatch.syncAttemptStatus = attempt
    if (workspace.cloudBatch.rosterInvalidated) {
      workspace.archiveChecklist.studentCloudArchive = {
        ...workspace.archiveChecklist.studentCloudArchive,
        status: '待重新同步',
        syncAttemptStatus: attempt,
        detail: workspace.cloudBatch.rosterInvalidatedReason || '出勤名单已变更，请重新同步网盘'
      }
    } else if (status === 'SUCCEEDED') {
      workspace.archiveChecklist.studentCloudArchive = {
        ...workspace.archiveChecklist.studentCloudArchive,
        status: '已同步',
        syncAttemptStatus: attempt,
        detail: attempt === 'FAILED'
          ? `上传失败：${payload.failureSummary || `${payload.failedFiles || 0} 个文件失败`}（可重新上传）`
          : ['QUEUED', 'RUNNING'].includes(attempt)
            ? `重新上传中 · ${payload.percent || 0}% · ${payload.currentFilename || '准备中'}`
            : `${payload.completedFiles || 0} 个文件 · ${payload.percent || 0}%`
      }
    } else if (['FAILED', 'PARTIAL_FAILED'].includes(status)) {
      workspace.archiveChecklist.studentCloudArchive = {
        ...workspace.archiveChecklist.studentCloudArchive,
        status: '同步失败',
        syncAttemptStatus: attempt,
        detail: payload.failureSummary || `${payload.failedFiles || 0} 个文件失败`
      }
    } else if (['QUEUED', 'RUNNING'].includes(status)) {
      workspace.archiveChecklist.studentCloudArchive = {
        ...workspace.archiveChecklist.studentCloudArchive,
        status: '上传中',
        syncAttemptStatus: attempt,
        detail: `${payload.percent || 0}% · ${payload.currentFilename || '准备中'}`
      }
    }
    return workspace.cloudBatch
  }
  const watchCloudArchiveBatch = (batchId, lessonId) => {
    const key = String(batchId)
    if (cloudBatchWatchers.has(key)) return cloudBatchWatchers.get(key)
    const controller = new AbortController()
    let settled = false
    let resolveResult
    let rejectResult
    const promise = new Promise((resolve, reject) => {
      resolveResult = resolve
      rejectResult = reject
    })
    const finish = (value) => {
      if (settled) return
      settled = true
      cloudBatchWatchers.delete(key)
      controller.abort()
      resolveResult(value)
    }
    const loop = async () => {
      while (!controller.signal.aborted && !settled) {
        try {
          await subscribeSse(api.m5.cloudArchiveEventsPath(batchId), {
            signal: controller.signal,
            onEvent: (event) => {
              const payload = applyCloudBatchProgress(lessonId, event.data)
              if (payload && cloudBatchTerminal(payload)) finish(payload)
            }
          })
          if (settled || controller.signal.aborted) return
          const latest = await api.m5.cloudArchiveBatchGet(batchId)
          const payload = applyCloudBatchProgress(lessonId, latest)
          if (payload && cloudBatchTerminal(payload)) {
            finish(payload)
            return
          }
        } catch (error) {
          if (controller.signal.aborted || settled) return
          if (error?.status === 401 || error?.code === 'PERMISSION_DENIED') {
            rejectResult(error)
            cloudBatchWatchers.delete(key)
            return
          }
        }
        if (!controller.signal.aborted && !settled) await wait(800)
      }
    }
    const watcher = { promise, controller, cancel: () => controller.abort() }
    cloudBatchWatchers.set(key, watcher)
    loop().catch((error) => {
      if (!settled) rejectResult(error)
      cloudBatchWatchers.delete(key)
    })
    return watcher
  }
  const ensureCloudArchiveBatch = async (lessonId, { waitForCompletion = false, providerConfigId = null } = {}) => {
    const workspace = ensureLessonWorkspace(tasks.find((task) => sameId(task.id, lessonId)) || { id: lessonId })
    const current = workspace.cloudBatch
    const invalidated = Boolean(current?.rosterInvalidated)
    if (current?.batchId && !invalidated && ['FAILED', 'PARTIAL_FAILED'].includes(String(current.status).toUpperCase())) {
      const retried = await runRemote('正在重试网盘归档...', () => api.m5.retryCloudBatch(current.batchId,
        createIdempotencyKey(`cloud-archive-batch-retry:${current.batchId}`)), '')
      if (!retried) return null
      applyCloudBatchProgress(lessonId, retried)
      const watcher = watchCloudArchiveBatch(retried.id || retried.batchId || current.batchId, lessonId)
      return waitForCompletion && !cloudBatchTerminal(retried) ? watcher.promise : retried
    }
    if (current?.batchId && !invalidated) {
      const watcher = watchCloudArchiveBatch(current.batchId, lessonId)
      return waitForCompletion && !cloudBatchTerminal(current) ? watcher.promise : current
    }
    const candidateProviderId = providerConfigId && !String(providerConfigId).startsWith('provider-')
      ? providerConfigId
      : (invalidated && current?.providerConfigId ? current.providerConfigId : null)
    const selectedProviderConfigId = candidateProviderId || await requestCloudProvider(lessonId)
    if (!selectedProviderConfigId) return null
    const result = await runRemote('正在创建网盘归档...', () => api.m5.cloudArchiveBatch(lessonId, {
      providerConfigId: selectedProviderConfigId,
      includeTeacherEffect: false,
      items: []
    }, createIdempotencyKey(`cloud-archive-batch:${lessonId}`)), '', () => refreshRemoteLesson(lessonId, { force: true }))
    if (!result) return null
    applyCloudBatchProgress(lessonId, result)
    const watcher = watchCloudArchiveBatch(result.id || result.batchId, lessonId)
    if (waitForCompletion && !cloudBatchTerminal(result)) return watcher.promise
    return result
  }

  const jobTerminalStatuses = new Set(['SUCCEEDED', 'FAILED', 'CANCELED'])
  const jobSseAttemptTimeoutMs = 30000
  const jobStaleNotices = new Set()

  const jobPayload = (value) => {
    let source = value
    if (typeof source === 'string') {
      try { source = JSON.parse(source) } catch { return null }
    }
    if (!source || typeof source !== 'object') return null
    const jobId = source.jobId ?? source.id
    if (jobId === null || jobId === undefined || jobId === '') return null
    const status = String(source.status || 'QUEUED').toUpperCase()
    const failureCode = source.failureCode || null
    const stale = failureCode === 'STALE_JOB_ATTEMPT'
    const progressPercent = Number.isFinite(Number(source.progressPercent))
      ? Math.max(0, Math.min(100, Number(source.progressPercent)))
      : status === 'SUCCEEDED' ? 100 : 0
    const stage = source.stage || (stale ? 'STALE' : {
      QUEUED: 'QUEUED', RUNNING: 'GENERATING', SUCCEEDED: 'SUCCEEDED', FAILED: 'FAILED', CANCELED: 'CANCELED'
    }[status] || 'QUEUED')
    const message = source.message || (stale
      ? '输入已变化，本次结果未应用'
      : source.failureReason || ({ QUEUED: '排队中', RUNNING: '正在处理', SUCCEEDED: '已完成', FAILED: '处理失败', CANCELED: '已取消' }[status] || '正在处理'))
    return {
      ...source,
      jobId: String(jobId),
      status,
      progressPercent,
      stage,
      message,
      failureCode,
      failureReason: source.failureReason || '',
      businessObjectId: source.businessObjectId === null || source.businessObjectId === undefined
        ? null : String(source.businessObjectId),
      receivedAt: Date.now()
    }
  }

  const applyJobProgress = (value) => {
    const payload = jobPayload(value)
    if (!payload) return null
    const previous = jobProgress[payload.jobId]
    jobProgress[payload.jobId] = previous?.streamSeq !== undefined
      ? { ...payload, streamSeq: previous.streamSeq, streamContent: previous.streamContent || '', streamStatus: previous.streamStatus || 'RUNNING' }
      : payload
    if (payload.status === 'FAILED' && payload.failureCode === 'STALE_JOB_ATTEMPT'
      && !jobStaleNotices.has(payload.jobId)) {
      jobStaleNotices.add(payload.jobId)
      notify('内容已变化，AI 结果未应用，请重新生成')
    }
    return payload
  }

  const applyJobStream = (value, eventName) => {
    let source = value
    if (typeof source === 'string') {
      try { source = JSON.parse(source) } catch { return null }
    }
    const merged = mergeJobStream(jobProgress[String(source?.jobId ?? source?.id ?? '')] || {}, source, eventName)
    if (!merged) return null
    jobProgress[merged.jobId] = {
      ...merged.state,
      streamUpdatedAt: Date.now()
    }
    return merged
  }

  const jobResultFor = (jobId, key) => {
    const payload = jobProgress[String(jobId)]
    return payload?.result?.[key] || payload?.[key] || null
  }

  const workspaceContainsJobResults = (workspace, jobIds = []) => {
    const rows = Array.isArray(workspace?.studentDeliveries) ? workspace.studentDeliveries : []
    return jobIds.every((jobId) => {
      const processedVersionId = jobResultFor(jobId, 'processedVersionId')
      const feedbackVersionId = jobResultFor(jobId, 'feedbackVersionId')
      const feedbackId = jobResultFor(jobId, 'feedbackId')
      if (processedVersionId && !rows.some((row) => sameId(row.processedVersionId, processedVersionId))) return false
      if (feedbackVersionId && !rows.some((row) => sameId(row.feedbackVersionId, feedbackVersionId))) return false
      if (feedbackId && !rows.some((row) => sameId(row.feedbackId, feedbackId))) return false
      return true
    })
  }

  // A worker publishes the terminal job event from inside its transaction.
  // The SSE client can therefore receive SUCCEEDED a few milliseconds before
  // the lesson workspace query can see the new artwork/feedback version. Keep
  // the realtime UX, but refetch until the result IDs are visible (or the
  // short compatibility window is exhausted).
  const refreshRemoteLessonAfterJobs = async (lessonId, jobIds = []) => {
    if (!lessonId) return null
    const ids = [...new Set(jobIds.filter(Boolean).map(String))]
    const hasResultIds = ids.some((jobId) =>
      jobResultFor(jobId, 'processedVersionId')
      || jobResultFor(jobId, 'feedbackVersionId')
      || jobResultFor(jobId, 'feedbackId')
    )
    const attempts = hasResultIds ? 4 : 2
    let workspace = null
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) await wait(Math.min(800, 180 * attempt))
      workspace = await refreshRemoteLesson(lessonId, { force: true })
      if (workspace && ((hasResultIds && workspaceContainsJobResults(workspace, ids)) || attempt === attempts - 1)) {
        return workspace
      }
    }
    return workspace
  }

  jobProgressFor = (row, type) => {
    if (!row) return null
    const businessObjectType = String(type || '').toUpperCase() === 'ARTWORK' ? 'ARTWORK' : 'FEEDBACK'
    const businessObjectId = businessObjectType === 'ARTWORK' ? row.artworkId : row.feedbackId
    if (businessObjectId === null || businessObjectId === undefined || businessObjectId === '') return null
    const candidates = Object.values(jobProgress).filter((job) =>
      String(job.businessObjectType || '').toUpperCase() === businessObjectType
      && String(job.businessObjectId ?? '') === String(businessObjectId))
    if (!candidates.length) return null
    const active = candidates.filter((job) => !jobTerminalStatuses.has(job.status))
    return [...(active.length ? active : candidates)].sort((left, right) =>
      (right.receivedAt || 0) - (left.receivedAt || 0) || String(right.jobId).localeCompare(String(left.jobId), undefined, { numeric: true })
    )[0] || null
  }

  const loadJobSnapshots = async (jobIds) => {
    const snapshots = await api.jobs.list({ ids: jobIds })
    const values = Array.isArray(snapshots) ? snapshots : snapshots?.items || []
    values.forEach((snapshot) => applyJobProgress({ ...snapshot, jobId: snapshot.jobId || snapshot.id }))
    return values
  }

  const areJobsTerminal = (jobIds) => jobIds.every((jobId) =>
    jobTerminalStatuses.has(String(jobProgress[String(jobId)]?.status || ''))
  )

  // Polling remains the compatibility path for an older API deployment, a
  // proxy that strips SSE, or a temporary Redis/pub-sub outage.
  const waitForJobs = async (jobIds = [], lessonId) => {
    const pendingIds = [...new Set(jobIds.filter(Boolean).map(String))]
    if (!pendingIds.length) {
      if (lessonId) await refreshRemoteLesson(lessonId, { force: true })
      return []
    }
    let snapshots = []
    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (attempt > 0) await wait(1000)
      try {
        snapshots = await loadJobSnapshots(pendingIds)
      } catch {
        // Preserve the old behavior: a failed status refresh must not hide the
        // result that the worker may already have committed.
      }
      if (pendingIds.every((jobId) => jobTerminalStatuses.has(String(
        snapshots.find((snapshot) => String(snapshot.id || snapshot.jobId) === jobId)?.status || ''
      )))) break
    }
    if (lessonId) await refreshRemoteLessonAfterJobs(lessonId, pendingIds)
    return snapshots
  }

  const watchJobs = (jobIds = [], lessonId, options = {}) => {
    const ids = [...new Set(jobIds.filter(Boolean).map(String))]
    if (!ids.length) return waitForJobs([], lessonId)
    const key = ids.slice().sort((left, right) => left.localeCompare(right, undefined, { numeric: true })).join(',')
    const existing = jobWatchers.get(key)
    if (existing) return existing.promise

    const controller = new AbortController()
    const promise = (async () => {
      let refreshed = false
      let snapshots = []
      let completed = false
      for (let attempt = 0; attempt < 3 && !controller.signal.aborted; attempt += 1) {
        if (attempt > 0) await wait(600)
        let terminalFromStream = false
        let streamTimedOut = false
        const streamController = new AbortController()
        const forwardAbort = () => streamController.abort()
        if (controller.signal.aborted) streamController.abort()
        else controller.signal.addEventListener('abort', forwardAbort, { once: true })
        let timeoutId = null
        let resolveTimeout
        const resetStreamTimeout = () => {
          if (timeoutId) clearTimeout(timeoutId)
          timeoutId = setTimeout(() => {
            if (!terminalFromStream && !areJobsTerminal(ids)) {
              streamTimedOut = true
              streamController.abort()
            }
            resolveTimeout?.('timeout')
          }, jobSseAttemptTimeoutMs)
        }
        const timeoutPromise = new Promise((resolve) => {
          resolveTimeout = resolve
        })
        resetStreamTimeout()
        const streamPromise = subscribeSse(api.jobs.eventsPath(ids), {
          signal: streamController.signal,
          onEvent: (event) => {
            resetStreamTimeout()
            if (event.event === 'stream-snapshot' || event.event === 'stream-delta') {
              const stream = applyJobStream(event.data, event.event)
              if (stream) options.onStreamText?.(stream)
              return
            }
            const payload = applyJobProgress(event.data)
            if (payload && jobTerminalStatuses.has(payload.status) && areJobsTerminal(ids)) {
              terminalFromStream = true
              completed = true
              controller.abort()
            }
          }
        }).catch(() => null)
        try {
          await Promise.race([streamPromise, timeoutPromise])
          await streamPromise
        } finally {
          if (timeoutId) clearTimeout(timeoutId)
          controller.signal.removeEventListener('abort', forwardAbort)
          streamController.abort()
        }
        if (controller.signal.aborted) break
        if (areJobsTerminal(ids)) break
        try {
          snapshots = await loadJobSnapshots(ids)
        } catch {
          // The polling fallback below will retry the same query.
        }
        if (areJobsTerminal(ids)) break
        if (streamTimedOut) continue
      }

      if (!controller.signal.aborted && !areJobsTerminal(ids)) {
        snapshots = await waitForJobs(ids, lessonId)
        refreshed = Boolean(lessonId)
      }
      const terminal = completed || areJobsTerminal(ids)
      if (lessonId && !refreshed && terminal && (completed || !controller.signal.aborted)) {
        await refreshRemoteLessonAfterJobs(lessonId, ids)
      }
      const progress = ids.map((jobId) => jobProgress[String(jobId)]).filter(Boolean)
      return progress.length ? progress : snapshots
    })().catch((error) => {
      if (controller.signal.aborted) return []
      throw error
    }).finally(() => {
      if (jobWatchers.get(key)?.promise === promise) jobWatchers.delete(key)
    })
    jobWatchers.set(key, { promise, controller, cancel: () => controller.abort() })
    return promise
  }

  const cancelJobWatchers = () => {
    jobWatchers.forEach((watcher) => watcher.cancel())
    jobWatchers.clear()
  }

  onMounted(() => {
    if (typeof window === 'undefined') return
    const handlePageHide = () => {
      const lessonId = activeTaskId.value
      const workspace = lessonId ? lessonWorkspaces[String(lessonId)] : null
      if (!workspace) return
      if (shareDraftHasUnsavedChanges(workspace.shareDraft)) {
        void flushShareDraft(lessonId, {
          reason: '页面关闭前自动保存课后任务',
          keepalive: true,
          silent: true,
          notifyOnError: false
        })
      }
      if (totalFeedbackDraftHasUnsavedChanges(workspace.totalFeedback)) {
        void flushTotalFeedback({ keepalive: true })
      }
      if (attendanceDraftHasUnsavedChanges(workspace.attendanceDraft)) {
        void flushAttendance(lessonId, { keepalive: true, notifyOnError: false })
      }
      if (parentSendDraftHasUnsavedChanges(workspace.parentSendDraft)) {
        void flushParentSendChecks(lessonId, { keepalive: true, notifyOnError: false })
      }
    }
    window.addEventListener('pagehide', handlePageHide)
    removeShareDraftPagehide = () => window.removeEventListener('pagehide', handlePageHide)
  })

  onBeforeUnmount(() => {
    removeShareDraftPagehide()
    removeShareDraftPagehide = () => {}
    cancelJobWatchers()
    if (cloudProviderPickerResolver) cloudProviderPickerResolver(null)
    studentDraftSaveTimers.forEach((timer) => clearTimeout(timer))
    studentDraftSaveTimers.clear()
    totalFeedbackSaveTimer.forEach((timer) => clearTimeout(timer))
    totalFeedbackSaveTimer.clear()
    shareDraftSaveTimers.forEach((timer) => clearTimeout(timer))
    shareDraftSaveTimers.clear()
    if (archiveRunCloseTimer) clearTimeout(archiveRunCloseTimer)
  })

  let portfolioStudioRef = null

  const applyMe = (me) => {
    if (!me) return
    if (storedMe.value?.activeCampusId && me.activeCampusId
      && !sameId(storedMe.value.activeCampusId, me.activeCampusId)) {
      clearProtectedMediaCache()
    }
    storedMe.value = me
    updateStoredMe(me)
    currentUserId.value = me.user?.id || null
    const campus = me.campuses?.find((item) => sameId(item.id, me.activeCampusId)) || me.campuses?.[0]
    if (campus) Object.assign(school, { campus: campus.name, address: campus.address || '' })
  }

  const lessonForInboxId = (lessonId) => [...inboxLessons, ...tasks, ...scheduleLessons, selectedTaskSnapshot.value]
    .filter(Boolean)
    .find((lesson) => sameId(lesson.id, lessonId)) || null

  const decorateTouchTask = (value, lessonOverride = null) => {
    const task = mapTouchTask(value)
    const lesson = lessonOverride || lessonForInboxId(task.lessonId)
    const student = students.find((item) => sameId(item.id, task.studentId))
    return {
      ...task,
      studentName: student?.name || task.studentName,
      targetName: student?.parent || task.targetName || '家长',
      parent: student?.parent || task.targetName || '',
      lesson: lesson
        ? `${lesson.date} ${lesson.time} · ${lesson.className || ''}`.trim()
        : `课次 ${task.lessonId || '未知'}`
    }
  }

  const refreshInboxLessons = async () => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const scope = currentTodoScope()
    if (!scope) {
      replaceReactive(inboxLessons)
      updateListPageMeta('inboxLessons', { page: 1, pageSize: 200, total: 0 })
      return []
    }
    // Keep all of the current teacher's historical lessons in the local
    // context. The drawer filters out completed lessons, while WeCom/wheat
    // records may still need their lesson context for display.
    const page = await loadAllPageItems(api.lessons.list, mapLesson, scope)
    if (scopeGeneration !== campusScopeGeneration) return null
    const items = page.items.filter((lesson) =>
      lesson?.id && lesson.dateValue && lesson.dateValue <= scope.dateTo
    )
    const statusOrder = { 异常: 0, 处理中: 1, 待处理: 2 }
    items.sort((left, right) =>
      (statusOrder[left.status] ?? 9) - (statusOrder[right.status] ?? 9)
      || `${left.dateValue || ''} ${left.time || ''}`.localeCompare(`${right.dateValue || ''} ${right.time || ''}`)
    )
    replaceReactive(inboxLessons, items)
    updateListPageMeta('inboxLessons', { page: 1, pageSize: 200, total: items.length })
    return items
  }

  const refreshCloudArchiveTodos = async () => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const scope = currentTodoScope()
    if (!scope) {
      replaceReactive(cloudArchiveTodos)
      updateListPageMeta('cloudArchiveTodos', { page: 1, pageSize: 200, total: 0 })
      return []
    }
    const page = await loadAllPageItems(api.m5.cloudJobs, mapCloudArchiveJob, { ...scope, status: 'FAILED' })
    if (scopeGeneration !== campusScopeGeneration) return null
    const items = page.items.filter((job) => job?.statusCode === 'FAILED' || job?.status === '同步失败')
    replaceReactive(cloudArchiveTodos, items)
    updateListPageMeta('cloudArchiveTodos', { page: 1, pageSize: 200, total: items.length })
    return items
  }

  const refreshWecomSendTasks = async () => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const scope = currentTodoScope()
    if (!scope) {
      replaceReactive(wecomSendTasks)
      return []
    }
    const values = await api.parent.touchTasksForLesson(null, scope)
    if (scopeGeneration !== campusScopeGeneration) return null
    const items = (Array.isArray(values) ? values : []).map((value) => decorateTouchTask(value))
    replaceReactive(wecomSendTasks, items)
    return items
  }

  const refreshPendingReviewQueue = async () => {
    if (!isLoggedIn.value || !canQualityReview.value) {
      replaceReactive(pendingReviewQueue)
      return []
    }
    const scopeGeneration = campusScopeGeneration
    const pages = await Promise.all(['PENDING_REVIEW', 'RETURNED'].map((status) =>
      loadAllPageItems(api.m6.qualityReviews, mapQualityReview, { status })
    ))
    if (scopeGeneration !== campusScopeGeneration) return null
    const byId = new Map()
    pages.flatMap((page) => page.items).forEach((review) => {
      if (review?.id) byId.set(String(review.id), review)
    })
    const items = [...byId.values()].filter((review) => ['待评分', '已退回'].includes(review?.status))
    replaceReactive(pendingReviewQueue, items)
    updateListPageMeta('pendingReviews', { page: 1, pageSize: 200, total: items.length })
    return items
  }

  const updatePageMeta = (target, page) => {
    Object.assign(target, {
      page: Number(page?.page || 1),
      pageSize: Number(page?.pageSize || 20),
      total: Number(page?.total || 0)
    })
  }

  const updateListPageMeta = (key, page) => {
    if (!pageMeta[key]) pageMeta[key] = { page: 1, pageSize: 20, total: 0 }
    updatePageMeta(pageMeta[key], page)
  }

  const loadScheduleLessons = async (params = {}, { force = false, allPages = false } = {}) => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const page = Math.max(1, Number(params.page || scheduleMeta.page || 1))
    const pageSize = Math.min(200, Math.max(1, Number(params.pageSize || scheduleMeta.pageSize || 200)))
    const filters = { ...params }
    delete filters.page
    delete filters.pageSize
    const promiseKey = `${allPages ? 'all' : page}:${pageSize}:${JSON.stringify(filters)}`
    if (!force && schedulePromises.has(promiseKey)) return schedulePromises.get(promiseKey)
    const load = (async () => {
      scheduleLoading.value = true
      scheduleError.value = ''
      try {
        if (allPages) {
          const result = await loadAllPageItems(api.lessons.list, mapLesson, filters, pageSize)
          if (scopeGeneration !== campusScopeGeneration) return null
          const byId = new Map()
          result.items.forEach((lesson) => {
            const hasId = lesson?.id !== null && lesson?.id !== undefined && lesson?.id !== ''
            const key = hasId ? String(lesson.id) : `${lesson?.dateValue || ''}:${lesson?.time || ''}:${lesson?.classId || ''}`
            if (!byId.has(key)) byId.set(key, lesson)
          })
          const mapped = { items: [...byId.values()], page: 1, pageSize, total: result.total }
          replaceReactive(scheduleLessons, mapped.items)
          Object.assign(scheduleMeta, { page: 1, pageSize, total: mapped.total, filters, allPages: true })
          return mapped
        }
        const mapped = mapPage(await api.lessons.list({ ...filters, page, pageSize }), mapLesson)
        if (scopeGeneration !== campusScopeGeneration) return null
        replaceReactive(scheduleLessons, mapped.items)
        Object.assign(scheduleMeta, { page: mapped.page, pageSize: mapped.pageSize, total: mapped.total, filters, allPages: false })
        return mapped
      } catch (error) {
        if (scopeGeneration === campusScopeGeneration) scheduleError.value = remoteErrorMessage(error, '课表加载失败')
        throw error
      } finally {
        if (scopeGeneration === campusScopeGeneration) {
          scheduleLoading.value = false
          schedulePromises.delete(promiseKey)
        }
      }
    })()
    schedulePromises.set(promiseKey, load)
    return load
  }

  const masterCollectionFor = (entity) => ({ teachers, students, classes, courseCategories, courses }[entity] || null)
  const masterRecordFor = (entity, recordId) => {
    const collectionRecord = masterCollectionFor(entity)?.find((item) => sameId(item.id, recordId))
    if (collectionRecord) return collectionRecord
    return directoryPages[entity]?.items?.find((item) => sameId(item.id, recordId)) || null
  }
  const masterMapperFor = (entity) => ({ teachers: mapTeacher, students: mapStudent, classes: mapClass, courseCategories: mapCourseCategory, courses: mapCourse }[entity] || null)
  const masterApiFor = (entity) => ({
    teachers: api.master.teachers,
    students: api.master.students,
    classes: api.master.classes,
    courseCategories: api.master.courseCategories,
    courses: api.master.courses
  }[entity] || null)

  const loadMasterData = async (entity, { archiveState = masterArchiveState[entity] || 'ACTIVE', force = true, allPages = false } = {}) => {
    const collection = masterCollectionFor(entity)
    const mapper = masterMapperFor(entity)
    const loader = masterApiFor(entity)
    if (!collection || !mapper || !loader || !isLoggedIn.value) return null
    const masterPageKey = `master:${entity}:${archiveState}`
    const allPagesKey = `${masterPageKey}:all`
    const shouldLoadAllPages = allPages || Boolean(pageLoaded[allPagesKey])
    if (!force && pageLoaded[shouldLoadAllPages ? allPagesKey : masterPageKey]) return pageMeta[entity]
    const scopeGeneration = campusScopeGeneration
    const loadingKey = `master:${entity}`
    pageLoading[loadingKey] = true
    pageErrors[loadingKey] = ''
    try {
      const loaded = shouldLoadAllPages
        ? await loadAllPageItems(loader, mapper, { archiveState }, 200)
        : mapPage(await loader({ page: 1, pageSize: 50, archiveState }), mapper)
      const result = {
        items: loaded.items,
        page: Number(loaded.page || 1),
        pageSize: Number(loaded.pageSize || (shouldLoadAllPages ? 200 : 50)),
        total: Number(loaded.total || loaded.items.length)
      }
      if (scopeGeneration !== campusScopeGeneration) return null
      replaceReactive(collection, result.items)
      masterArchiveState[entity] = archiveState
      updateListPageMeta(entity, result)
      pageLoaded[shouldLoadAllPages ? allPagesKey : masterPageKey] = true
      return result
    } catch (error) {
      if (scopeGeneration === campusScopeGeneration) pageErrors[loadingKey] = remoteErrorMessage(error, '基础数据加载失败')
      throw error
    } finally {
      if (scopeGeneration === campusScopeGeneration) pageLoading[loadingKey] = false
    }
  }

  const directoryLoaderFor = {
    teachers: (params) => api.master.teachers(params),
    students: (params) => api.master.students(params),
    classes: (params) => api.master.classes(params),
    courseCategories: (params) => api.master.courseCategories(params),
    courses: (params) => api.master.courses(params),
    externalLinks: (params) => api.master.externalLinks(params),
    extraTasks: (params) => api.m6.extraTasks(params),
    archiveRecords: (params) => api.archive.records(params),
    classroomArchives: (params) => api.lessons.list(params),
    teacherArchives: (params) => api.archive.teacherArchives(params)
  }
  const directoryMapperFor = {
    teachers: mapTeacher,
    students: mapStudent,
    classes: mapClass,
    courseCategories: mapCourseCategory,
    courses: mapCourse,
    externalLinks: mapExternalLink,
    extraTasks: mapExtraTask,
    archiveRecords: mapArchiveRecord,
    classroomArchives: mapLesson,
    teacherArchives: mapTeacherArchive
  }

  const loadDirectoryPage = async (key, params = {}) => {
    const pageState = directoryPages[key]
    const loader = directoryLoaderFor[key]
    const mapper = directoryMapperFor[key]
    if (!pageState || !loader || !mapper || !isLoggedIn.value) return null
    const page = Math.max(1, Number(params.page || pageState.page || 1))
    const pageSize = Math.max(1, Number(params.pageSize || pageState.pageSize || 20))
    const filters = { ...params }
    delete filters.page
    delete filters.pageSize
    if (key === 'archiveRecords' && !filters.sourceType) filters.sourceType = 'ALL'
    if (key === 'classroomArchives') {
      if (filters.archiveVisible) {
        delete filters.status
        delete filters.archived
      } else {
        if (!filters.status) filters.status = 'COMPLETED'
        filters.archived = true
      }
    }
    const promiseKey = `${key}:${page}:${pageSize}:${JSON.stringify(filters)}`
    if (directoryPromises.has(promiseKey)) return directoryPromises.get(promiseKey)
    const scopeGeneration = campusScopeGeneration
    const load = (async () => {
      directoryLoading[key] = true
      directoryErrors[key] = ''
      try {
        const mapped = mapPage(await loader({ ...filters, page, pageSize }), mapper)
        if (scopeGeneration !== campusScopeGeneration) return null
        if (key === 'students' && mapped.items.length) {
          let bindings = []
          try {
            bindings = await api.wecom.studentGroups(mapped.items.map((item) => item.id))
          } catch { /* 客户群补充信息失败不阻断学生主列表。 */ }
          if (scopeGeneration !== campusScopeGeneration) return null
          const byStudent = new Map((Array.isArray(bindings) ? bindings : []).map((binding) => [String(binding.studentId), {
            ...binding,
            id: fromApiId(binding.id),
            studentId: fromApiId(binding.studentId),
            group: binding.group ? mapWecomGroup(binding.group) : null
          }]))
          mapped.items = mapped.items.map((item) => ({ ...item, wecomGroup: byStudent.get(String(item.id))?.group || null }))
        }
        replaceReactive(pageState.items, mapped.items)
        Object.assign(pageState, { page: mapped.page, pageSize: mapped.pageSize, total: mapped.total, filters })
        return mapped
      } catch (error) {
        if (scopeGeneration === campusScopeGeneration) directoryErrors[key] = remoteErrorMessage(error, '列表加载失败')
        throw error
      } finally {
        if (scopeGeneration === campusScopeGeneration) {
          directoryLoading[key] = false
          directoryPromises.delete(promiseKey)
        }
      }
    })()
    directoryPromises.set(promiseKey, load)
    return load
  }

  const loadResourceExternalLinks = async () => {
    if (!isLoggedIn.value) return []
    const scopeGeneration = campusScopeGeneration
    const page = mapPage(await api.master.externalLinks({ page: 1, pageSize: 200, status: 'ENABLED' }), mapExternalLink)
    if (scopeGeneration !== campusScopeGeneration) return externalLinks
    replaceReactive(externalLinks, page.items)
    return externalLinks
  }

  const loadDirectoryDetail = async (key, recordOrId) => {
    const record = recordOrId && typeof recordOrId === 'object' ? recordOrId : null
    const value = record || { id: recordOrId }
    if (!value.id && !value.lessonId) return null
    try {
      if (key === 'teachers') return mapTeacher(await api.master.teacher(value.id))
      if (key === 'students') return mapStudent(await api.master.student(value.id))
      if (key === 'classes') return mapClass(await api.master.class(value.id))
      if (key === 'courseCategories') return mapCourseCategory(await api.master.courseCategory(value.id))
      if (key === 'courses') return mapCourse(await api.master.course(value.id))
      if (key === 'externalLinks') return mapExternalLink(await api.master.externalLink(value.id))
      if (key === 'extraTasks') return mapExtraTask(await api.m6.extraTask(value.id))
      if (key === 'archiveRecords') {
        if (String(value.sourceType || '').toLowerCase() === 'extratask' || value.extraTaskId) {
          return mapExtraArtwork(await api.m6.extraArtwork(value.id))
        }
        if (value.archiveStatus === 'CURRENT') return mapArchiveRecord(value)
        return mapArchiveRecord(await api.archive.record(value.id))
      }
      if (key === 'classroomArchives') return loadLessonWorkspace(value.id)
      if (key === 'teacherArchives') return api.m5.teacherEffect(value.lessonId || value.id)
      return null
    } catch (error) {
      directoryErrors[key] = remoteErrorMessage(error, '详情加载失败')
      throw error
    }
  }

  const loadDirectoryExtraTaskWorks = async (taskId) => {
    if (!taskId) return []
    const scopeGeneration = campusScopeGeneration
    try {
      const values = await api.m6.extraArtworks(taskId)
      if (scopeGeneration !== campusScopeGeneration) return []
      const mapped = (Array.isArray(values) ? values : []).map(mapExtraArtwork)
      replaceReactive(extraTaskWorks, mapped)
      return mapped
    } catch (error) {
      if (scopeGeneration === campusScopeGeneration) directoryErrors.extraTasks = remoteErrorMessage(error, '课外作品加载失败')
      throw error
    }
  }

  const loadClassTypes = async ({ force = false } = {}) => {
    if (!isLoggedIn.value) return []
    if (classTypes.length && !force) return classTypes
    const scopeGeneration = campusScopeGeneration
    const page = await api.master.classTypes({ page: 1, pageSize: 100, status: 'ENABLED' })
    if (scopeGeneration !== campusScopeGeneration) return []
    const values = mapPage(page, (value) => ({
      ...value,
      id: fromApiId(value.id),
      name: value.name || '',
      status: value.status || 'ENABLED',
      version: Number(value.version || 0)
    })).items
    replaceReactive(classTypes, values)
    return classTypes
  }

  const loadCurrentTeacherProfile = async () => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    try {
      const teacher = await api.master.currentTeacher()
      const value = teacher ? mapTeacher(teacher) : null
      if (scopeGeneration !== campusScopeGeneration) return null
      currentTeacherProfile.value = value
      return value
    } catch {
      if (scopeGeneration === campusScopeGeneration) currentTeacherProfile.value = null
      return null
    }
  }

  const loadTeacherSourceMappings = async (params = {}) => {
    const scopeGeneration = campusScopeGeneration
    try {
      const values = await api.master.teacherSourceMappings(params)
      if (scopeGeneration !== campusScopeGeneration) return null
      replaceReactive(teacherSourceMappings, Array.isArray(values) ? values.map((value) => ({
        ...value,
        id: fromApiId(value.id),
        teacherId: fromApiId(value.teacherId),
        teacherUserId: fromApiId(value.teacherUserId),
        version: Number(value.version || 0)
      })) : [])
      return teacherSourceMappings
    } catch {
      return null
    }
  }

  const refreshWorkbenchSummary = async () => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const value = await api.workbench.summary()
    if (scopeGeneration !== campusScopeGeneration) return null
    if (value) Object.assign(shellSummary, value)
    return shellSummary
  }

  const refreshTodayLessons = async () => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const page = mapPage(await api.lessons.today({ page: 1, pageSize: 20 }), mapLesson)
    if (scopeGeneration !== campusScopeGeneration) return null
    replaceReactive(tasks, page.items)
    updatePageMeta(shellPages.lessons, page)
    updateListPageMeta('tasks', page)
    if (!activeTaskId.value && tasks[0]) activeTaskId.value = tasks[0].id
    return page
  }

  const refreshTodos = async () => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const page = mapPage(await api.todo.list({ status: 'OPEN', page: 1, pageSize: 20 }), mapTodo)
    if (scopeGeneration !== campusScopeGeneration) return null
    replaceReactive(todos, page.items)
    updatePageMeta(shellPages.todos, page)
    updateListPageMeta('todos', page)
    return page
  }

  const loadShellData = async ({ force = false, initialMe = null } = {}) => {
    if (!isLoggedIn.value) return null
    if (remoteReady.value && !force && pageLoaded.shell) return shellSummary
    const scopeGeneration = campusScopeGeneration
    remoteLoading.value = true
    pageErrors.shell = ''
    try {
      const results = await Promise.allSettled([
        initialMe ? Promise.resolve(initialMe) : api.auth.me(),
        api.lessons.today({ page: 1, pageSize: 20 }),
        api.workbench.summary()
      ])
      if (scopeGeneration !== campusScopeGeneration) return null
      if (results[0].status === 'rejected') throw results[0].reason
      const valueAt = (index) => results[index].status === 'fulfilled' ? results[index].value : null
      applyMe(valueAt(0))
      await loadCurrentTeacherProfile()
      const lessonPage = mapPage(valueAt(1), mapLesson)
      replaceReactive(tasks, lessonPage.items)
      updatePageMeta(shellPages.lessons, lessonPage)
      updateListPageMeta('tasks', lessonPage)
      if (valueAt(2)) Object.assign(shellSummary, valueAt(2))
      // The drawer is an action inbox, so load each business source directly.
      // The generic todo projection remains available for source modules but is
      // intentionally not rendered as a separate user-facing category.
      // Load lessons first because the WeCom list is decorated with lesson
      // context and must also cover lessons outside today's page.
      await Promise.allSettled([refreshInboxLessons()])
      await Promise.allSettled([
        refreshCloudArchiveTodos(),
        refreshWecomSendTasks(),
        refreshPendingReviewQueue()
      ])
      if (scopeGeneration !== campusScopeGeneration) return null
      if (!activeTaskId.value && tasks[0]) activeTaskId.value = tasks[0].id
      pageLoaded.shell = true
      remoteReady.value = true
      return shellSummary
    } catch (error) {
      if (scopeGeneration === campusScopeGeneration) pageErrors.shell = remoteErrorMessage(error, '加载失败')
      throw error
    } finally {
      if (scopeGeneration === campusScopeGeneration) remoteLoading.value = false
    }
  }

  const mapImageTemplate = (item = {}) => {
    const config = normalizeImageTemplate(item)
    return {
      ...item,
      id: fromApiId(item.id),
      templateVersion: Number(item.templateVersion || 1),
      version: Number(item.version || 0),
      config,
      renderer: config.renderer,
      ratio: config.canvas.aspectRatio,
      brightness: config.adjustments.brightness,
      watermark: config.watermark.enabled ? '启用水印' : '隐藏水印',
      border: config.border.enabled ? '启用边框' : '无边框',
      quality: config.output.quality,
      summary: imageTemplateSummary({ ...item, config })
    }
  }

  const loadTemplates = async ({ force = false } = {}) => {
    if (pageLoaded.templates && !force) return templates
    const scopeGeneration = campusScopeGeneration
    try {
      const [feedbackValues, imageValues] = await Promise.all([
        api.feedback.templates(),
        api.feedback.imageTemplates()
      ])
      if (scopeGeneration !== campusScopeGeneration) return templates
      templates.comment = (feedbackValues || []).map(mapFeedbackTemplate)
      templates.image = (imageValues || []).map(mapImageTemplate)
      pageLoaded.templates = true
      return templates
    } catch (error) {
      pageErrors.templates = remoteErrorMessage(error, '模板列表加载失败')
      throw error
    }
  }

  const mergeSupervisionRange = (target, incoming, dateFrom, dateTo, keyFor) => {
    const byKey = new Map()
    target.forEach((item) => {
      const key = keyFor(item)
      const dateValue = item?.dateValue || ''
      // 刷新某日期区间时清除该区间内的旧记录，同时保留区间外已回填的已完成待评课次。
      const insideRange = dateValue && (!dateFrom || dateValue >= dateFrom) && (!dateTo || dateValue <= dateTo)
      if (key && !insideRange) byKey.set(key, item)
    })
    incoming.forEach((item) => {
      const key = keyFor(item)
      if (key) byKey.set(key, item)
    })
    replaceReactive(target, [...byKey.values()])
  }

  /**
   * 按日期区间加载教管看板数据，并同步补齐课次详情（时间/检查点）与在职老师列表。
   * 仅将 /supervision/lessons 设为必选源，避免仅有质量督导权限的账号被课次接口拦截。
   */
  const loadSupervisionData = async ({ dateFrom, dateTo, force = false } = {}) => {
    if (!isLoggedIn.value) return null
    const scopeGeneration = campusScopeGeneration
    const today = localTodayValue()
    const defaultTo = supervisionLoadedRange.dateTo || today
    const defaultFrom = supervisionLoadedRange.dateFrom || addDaysValue(today, -29)
    const targetTo = dateTo || defaultTo
    const targetFrom = dateFrom || defaultFrom

    const alreadyCovered = !force
      && supervisionLoadedRange.dateFrom
      && supervisionLoadedRange.dateTo
      && supervisionLoadedRange.dateFrom <= targetFrom
      && supervisionLoadedRange.dateTo >= targetTo
    if (alreadyCovered) return supervisionDashboard

    let fetchFrom = targetFrom
    let fetchTo = targetTo
    if (!force && supervisionLoadedRange.dateFrom && supervisionLoadedRange.dateTo) {
      const minFrom = supervisionLoadedRange.dateFrom < targetFrom ? supervisionLoadedRange.dateFrom : targetFrom
      const maxTo = supervisionLoadedRange.dateTo > targetTo ? supervisionLoadedRange.dateTo : targetTo
      if (rangeDayCount(minFrom, maxTo) <= 120) {
        fetchFrom = minFrom
        fetchTo = maxTo
      }
    }

    const requestKey = `${fetchFrom}:${fetchTo}`
    if (!force && supervisionLoadPromise && supervisionLoadKey === requestKey) {
      return supervisionLoadPromise
    }

    const includeCompletedBackfill = !supervisionLoadedRange.dateFrom || force
    const load = (async () => {
      supervisionLoading.value = true
      try {
        const [supervisionPage, lessonsSettled, teachersSettled, completedSettled] = await Promise.all([
          loadAllPageItems(api.m6.supervision, mapSupervisionLesson, { dateFrom: fetchFrom, dateTo: fetchTo }, 200),
          Promise.allSettled([
            loadAllPageItems(api.lessons.list, mapLesson, { dateFrom: fetchFrom, dateTo: fetchTo }, 200)
          ]).then(([res]) => (res.status === 'fulfilled' ? res.value : null)),
          teachers.length
            ? Promise.resolve(null)
            : Promise.allSettled([
                loadAllPageItems(api.master.teachers, mapTeacher, { archiveState: 'ACTIVE' }, 200)
              ]).then(([res]) => (res.status === 'fulfilled' ? res.value : null)),
          includeCompletedBackfill
            ? Promise.allSettled([
                api.m6.supervision({ lessonStatus: 'COMPLETED', page: 1, pageSize: 200 })
              ]).then(([res]) => (res.status === 'fulfilled' ? mapPage(res.value, mapSupervisionLesson) : null))
            : Promise.resolve(null)
        ])
        if (scopeGeneration !== campusScopeGeneration) return null

        const mergedSupervision = [...(completedSettled?.items || []), ...(supervisionPage?.items || [])]
        mergeSupervisionRange(supervisionDashboard, mergedSupervision, fetchFrom, fetchTo, (item) => String(item?.lessonId || ''))
        if (lessonsSettled?.items) {
          mergeSupervisionRange(supervisionLessonDetails, lessonsSettled.items, fetchFrom, fetchTo, (item) => String(item?.id || ''))
        }
        if (teachersSettled?.items && !teachers.length) {
          replaceReactive(teachers, teachersSettled.items)
          updateListPageMeta('teachers', { page: 1, pageSize: 200, total: teachersSettled.total })
        }
        Object.assign(supervisionLoadedRange, { dateFrom: fetchFrom, dateTo: fetchTo })
        updateListPageMeta('supervision', {
          page: 1,
          pageSize: 200,
          total: supervisionDashboard.length
        })
        return supervisionDashboard
      } finally {
        if (scopeGeneration === campusScopeGeneration) {
          supervisionLoading.value = false
          if (supervisionLoadPromise === load) {
            supervisionLoadPromise = null
            supervisionLoadKey = ''
          }
        }
      }
    })()

    supervisionLoadPromise = load
    supervisionLoadKey = requestKey
    return load
  }

  const pagePromises = new Map()
  const loadPageData = async (pageName, { force = false } = {}) => {
    if (!isLoggedIn.value) return null
    if (pageLoaded[pageName] && !force) return true
    if (pagePromises.has(pageName) && !force) return pagePromises.get(pageName)
    const scopeGeneration = campusScopeGeneration
    const load = (async () => {
      pageLoading[pageName] = true
      pageErrors[pageName] = ''
      try {
        switch (pageName) {
          case 'tasks': {
            // Keep opening a lesson within five JSON requests: four small reference
            // pages plus the single aggregated workspace request. Class types are
            // only needed by the lesson-maintenance dialog and are loaded with that
            // page instead of adding another request to the delivery workflow.
            const [teacherPage, studentPage, classPage, coursePage] = await Promise.all([
              api.master.teachers({ page: 1, pageSize: 200, archiveState: 'ACTIVE' }), api.master.students({ page: 1, pageSize: 200, archiveState: 'ACTIVE' }),
              api.master.classes({ page: 1, pageSize: 200, archiveState: 'ACTIVE' }), api.master.courses({ page: 1, pageSize: 200, archiveState: 'ACTIVE' })
            ])
            const mappedTeachers = mapPage(teacherPage, mapTeacher)
            const mappedStudents = mapPage(studentPage, mapStudent)
            const mappedClasses = mapPage(classPage, mapClass)
            const mappedCourses = mapPage(coursePage, mapCourse)
            if (scopeGeneration !== campusScopeGeneration) return null
            replaceReactive(teachers, mappedTeachers.items)
            replaceReactive(students, mappedStudents.items)
            replaceReactive(classes, mappedClasses.items)
            replaceReactive(courses, mappedCourses.items)
            updateListPageMeta('teachers', mappedTeachers)
            updateListPageMeta('students', mappedStudents)
            updateListPageMeta('classes', mappedClasses)
            updateListPageMeta('courses', mappedCourses)
            await loadCurrentTeacherProfile()
            break
          }
          case 'schedule': {
            const [teacherPage, classPage, categoryPage, coursePage] = await Promise.all([
              api.master.teachers({ page: 1, pageSize: 200, archiveState: 'ACTIVE' }),
              api.master.classes({ page: 1, pageSize: 200, archiveState: 'ACTIVE' }),
              api.master.courseCategories({ page: 1, pageSize: 200, archiveState: 'ACTIVE' }),
              api.master.courses({ page: 1, pageSize: 200, archiveState: 'ACTIVE' })
            ])
            const mappedTeachers = mapPage(teacherPage, mapTeacher)
            const mappedClasses = mapPage(classPage, mapClass)
            const mappedCategories = mapPage(categoryPage, mapCourseCategory)
            const mappedCourses = mapPage(coursePage, mapCourse)
            if (scopeGeneration !== campusScopeGeneration) return null
            replaceReactive(teachers, mappedTeachers.items)
            replaceReactive(classes, mappedClasses.items)
            replaceReactive(courseCategories, mappedCategories.items)
            replaceReactive(courses, mappedCourses.items)
            updateListPageMeta('teachers', mappedTeachers)
            updateListPageMeta('classes', mappedClasses)
            updateListPageMeta('courseCategories', mappedCategories)
            updateListPageMeta('courses', mappedCourses)
            await loadCurrentTeacherProfile()
            break
          }
          case 'teachers': await loadDirectoryPage('teachers', { page: 1, pageSize: 20, archiveState: masterArchiveState.teachers }); break
          case 'students': await loadDirectoryPage('students', { page: 1, pageSize: 20, archiveState: masterArchiveState.students }); break
          case 'classes': await loadDirectoryPage('classes', { page: 1, pageSize: 20, archiveState: masterArchiveState.classes }); break
          case 'courseCategories': await loadDirectoryPage('courseCategories', { page: 1, pageSize: 20, archiveState: masterArchiveState.courseCategories }); break
          case 'courses': await loadDirectoryPage('courses', { page: 1, pageSize: 20, archiveState: masterArchiveState.courses }); break
          case 'courseware': await loadCoursewareFolders(null, { force }); break
          case 'externalLinks': await loadDirectoryPage('externalLinks', { page: 1, pageSize: 20 }); break
          case 'supervision': {
            await loadSupervisionData({ force })
            if (scopeGeneration !== campusScopeGeneration) return null
            break
          }
          case 'archives': await loadDirectoryPage('archiveRecords', { page: 1, pageSize: 20, sourceType: 'ALL' }); break
          case 'imports': {
            const page = mapPage(await api.imports.list({ page: 1, pageSize: 20 }), mapImportBatch)
            if (scopeGeneration !== campusScopeGeneration) return null
            replaceReactive(importBatches, page.items)
            updateListPageMeta('imports', page)
            break
          }
          case 'extraTasks': await loadDirectoryPage('extraTasks', { page: 1, pageSize: 20 }); break
          case 'templates': await loadTemplates({ force }); break
          case 'campuses': await loadCampuses({ force }); break
          case 'production': {
            const [archivePage, , studentData, classData] = await Promise.all([
              api.archive.records({ page: 1, pageSize: 20 }),
              portfolioStudioRef?.loadPortfolioData?.(),
              loadAllPageItems(api.master.students, mapStudent, { archiveState: masterArchiveState.students }),
              loadAllPageItems(api.master.classes, mapClass, { archiveState: masterArchiveState.classes })
            ])
            const mappedArchives = mapPage(archivePage, mapArchiveRecord)
            const mappedStudents = { items: studentData.items, page: 1, pageSize: 200, total: studentData.total }
            const mappedClasses = { items: classData.items, page: 1, pageSize: 200, total: classData.total }
            if (scopeGeneration !== campusScopeGeneration) return null
            replaceReactive(archiveRecords, mappedArchives.items)
            pageLoaded.archives = true
            replaceReactive(students, mappedStudents.items)
            replaceReactive(classes, mappedClasses.items)
            updateListPageMeta('archives', mappedArchives)
            updateListPageMeta('students', mappedStudents)
            updateListPageMeta('classes', mappedClasses)
            break
          }
          case 'settings': {
            const [providers, providerTypes, groups, wecom] = await Promise.all([
              api.m5.providers({ page: 1, pageSize: 20 }),
              api.m5.providerTypes(),
              api.m5.providerGroups(),
              api.wecom.configuration().catch(() => null)
            ])
            if (scopeGeneration !== campusScopeGeneration) return null
            mapProviderSetting(providers?.items || providers || [])
            Object.assign(providerCatalog, providerTypes || {})
            if (groups) mapProviderGroups(groups)
            mapWecomConfiguration(wecom)
            break
          }
          case 'permissions': {
            const values = await api.auth.permissions()
            if (scopeGeneration !== campusScopeGeneration) return null
            replaceReactive(permissionCatalog, (values || []).map((permission) => typeof permission === 'string' ? permission : permission?.permissionKey).filter(Boolean))
            break
          }
          default: break
        }
        if (scopeGeneration !== campusScopeGeneration) return null
        pageLoaded[pageName] = true
        return true
      } catch (error) {
        if (scopeGeneration === campusScopeGeneration) pageErrors[pageName] = remoteErrorMessage(error, '页面数据加载失败')
        throw error
      } finally {
        if (scopeGeneration === campusScopeGeneration) {
          pageLoading[pageName] = false
          pagePromises.delete(pageName)
        }
      }
    })()
    pagePromises.set(pageName, load)
    return load
  }

  const invalidateResource = async (key, { lessonId = null, force = true } = {}) => {
    switch (key) {
      case 'workbench.summary': return refreshWorkbenchSummary()
      case 'lessons.today': return refreshTodayLessons()
      case 'inbox-lessons': return refreshInboxLessons()
      case 'lessons.schedule': {
        if (!Object.keys(scheduleMeta.filters || {}).length) return null
        return loadScheduleLessons({ ...scheduleMeta.filters, page: scheduleMeta.page, pageSize: scheduleMeta.pageSize }, { force, allPages: Boolean(scheduleMeta.allPages) })
      }
      case 'cloud-archive-todos': return refreshCloudArchiveTodos()
      case 'touch-tasks': return refreshWecomSendTasks()
      case 'pending-reviews': return refreshPendingReviewQueue()
      case 'todos': return refreshTodos()
      case 'lesson.workspace': return lessonId ? refreshRemoteLesson(lessonId, { force }) : null
      case 'archive.records': return loadPageData('archives', { force })
      case 'imports': return loadPageData('imports', { force })
      default: return loadPageData(key, { force })
    }
  }

  const resetCampusScopedState = () => {
    campusScopeGeneration += 1
    cancelJobWatchers()
    if (cloudProviderPickerResolver) cloudProviderPickerResolver(null)
    lessonWorkspaceControllers.forEach((controller) => controller.abort())
    lessonWorkspaceControllers.clear()
    lessonWorkspacePromises.clear()
    lessonWorkspaceEpochs.clear()
    lessonWorkspaceLoaded.clear()
    preparationAutoApplyAttempts.clear()
    lessonStartPromises.clear()
    lessonSelectionSequence += 1
    portfolioStudioRef?.clearPortfolioSession?.()

    ;[
      teachers, students, classes, courseCategories, courses, scheduleLessons, tasks, inboxLessons,
      archiveRecords, communicationRecords, extraTaskArchives, extraTaskWorks,
      externalLinks, wheatTraces, todos, cloudArchiveTodos, pendingReviewQueue,
      importBatches, importPreviewRows, qualityReviews, terms, supervisionDashboard,
      supervisionLessonDetails, teacherArchives, studentProfileFields, wecomSendTasks, templates.image,
      templates.comment, classTypes, settings, providerGroups, wecomGroups,
      aiCallLogStore, statusChangeLogs, archiveEditLogs
    ].forEach((collection) => replaceReactive(collection))
    supervisionLoading.value = false
    Object.assign(supervisionLoadedRange, { dateFrom: '', dateTo: '' })
    supervisionLoadPromise = null
    supervisionLoadKey = ''

    Object.values(providerCatalog).forEach((collection) => replaceReactive(collection))
    Object.keys(studentProfiles).forEach((key) => delete studentProfiles[key])
    Object.keys(studentProfileAudits).forEach((key) => delete studentProfileAudits[key])
    Object.keys(lessonWorkspaces).forEach((key) => delete lessonWorkspaces[key])
    Object.keys(pageLoaded).forEach((key) => delete pageLoaded[key])
    Object.keys(pageErrors).forEach((key) => delete pageErrors[key])
    Object.keys(pageMeta).forEach((key) => delete pageMeta[key])
    Object.keys(pageLoading).forEach((key) => delete pageLoading[key])
    Object.keys(directoryLoading).forEach((key) => delete directoryLoading[key])
    Object.keys(directoryErrors).forEach((key) => delete directoryErrors[key])
    Object.values(directoryPages).forEach((page) => {
      replaceReactive(page.items)
      Object.assign(page, { page: 1, total: 0, filters: {} })
    })
    pagePromises.clear()
    directoryPromises.clear()
    schedulePromises.clear()

    replaceReactive(coursewareFolders)
    Object.keys(coursewareFolderChildren).forEach((key) => delete coursewareFolderChildren[key])
    replaceReactive(coursewareItems)
    coursewareCurrentFolderId.value = null
    coursewarePreviewRequestId += 1
    coursewarePreview.value = null
    coursewareError.value = ''
    Object.assign(coursewareLoading, { folders: false, items: false, mutation: false })
    replaceReactive(permissionCatalog)
    replaceReactive(identityUsers)
    replaceReactive(teacherSourceMappings)
    currentTeacherProfile.value = null
    Object.assign(masterArchiveState, { teachers: 'ACTIVE', students: 'ACTIVE', classes: 'ACTIVE', courseCategories: 'ACTIVE', courses: 'ACTIVE' })
    Object.assign(identityUserPage, { page: 1, total: 0 })
    identityUserQuery.value = ''
    identityUserStatus.value = ''
    Object.assign(identityLoaded, { users: false })
    Object.assign(identityErrors, { users: '', memberships: '' })
    replaceReactive(archiveCollections)
    replaceReactive(archives)
    Object.assign(archiveFilter, {
      studentId: 'all', classId: 'all', teacher: 'all', dateStart: '', dateEnd: '',
      sourceType: 'all', highlightOnly: false, frameStatus: 'all'
    })
    Object.assign(cloudArchiveRule, {
      id: null, pathTemplate: DEFAULT_ARCHIVE_RULE, filenameTemplate: '', required: false,
      duplicateStrategy: 'SUFFIX', configured: false
    })
    Object.assign(wecomConfiguration, {
      id: null, name: '企业微信客户群', corpId: '', corpSecret: '',
      apiBaseUrl: 'https://qyapi.weixin.qq.com/cgi-bin', status: 'DISABLED',
      lastTestSuccess: null, lastTestCode: '', lastTestMessage: '', lastTestedAt: null, version: 0
    })
    wecomConfigurationLoaded.value = false
    wecomConfigurationLoading.value = false
    wecomConfigurationLoadError.value = ''
    wecomConfigurationLoadPromise = null
    cloudProviderPicker.open = false
    cloudProviderPicker.lessonId = null
    cloudProviderPicker.providers = []
    cloudProviderPicker.selectedProviderId = null
    cloudProviderPickerPromise = null
    cloudProviderSelectionPromise = null
    cloudProviderCatalogPromise = null
    studentDraftRows.clear()
    Object.keys(studentDraftStates).forEach((key) => delete studentDraftStates[key])
    Object.keys(studentRecordUploadStates).forEach((key) => delete studentRecordUploadStates[key])
    shareDraftSaveTimers.forEach((timer) => clearTimeout(timer))
    shareDraftSaveTimers.clear()
    shareDraftSaveChains.clear()
    totalFeedbackSaveTimer.forEach((timer) => clearTimeout(timer))
    totalFeedbackSaveTimer.clear()
    totalFeedbackSaveChains.clear()
    parentSendSaveChains.clear()
    studentDraftSaveTimers.forEach((timer) => clearTimeout(timer))
    studentDraftSaveTimers.clear()
    studentDraftSaveChains.clear()
    if (archiveRunCloseTimer) {
      clearTimeout(archiveRunCloseTimer)
      archiveRunCloseTimer = null
    }
    Object.assign(archiveRunState, { open: false, phase: 'idle', currentKey: '', items: [], errorMessage: '', successMessage: '' })
    parentSendChecklist.value = { lessonId: null, students: [] }
    selectedTaskSnapshot.value = null
    activeTaskId.value = null
    Object.assign(shellPages.lessons, { page: 1, pageSize: 20, total: 0 })
    Object.assign(shellPages.todos, { page: 1, pageSize: 20, total: 0 })
    Object.assign(shellSummary, { pendingLessons: 0, openTodos: 0, importIssues: 0, cloudArchiveFailures: 0, pendingQualityReviews: 0, pendingParentTouches: 0 })
    Object.assign(scheduleMeta, { page: 1, pageSize: 200, total: 0, filters: {}, allPages: false })
    scheduleError.value = ''
    remoteReady.value = false
  }

  const switchCampusSession = async (campusId) => {
    const auth = await api.auth.switchCampus({ campusId: String(campusId) })
    setSession(auth)
    applyMe(auth.me)
    return auth
  }

  const remoteConfirmLoginCampus = async (campusId) => {
    if (!pendingCampusSelection.value || !campusId) return false
    campusSwitching.value = true
    remoteLoading.value = true
    try {
      const auth = await switchCampusSession(campusId)
      pendingCampusSelection.value = false
      isLoggedIn.value = true
      await loadShellData({ force: true, initialMe: auth.me })
      return true
    } catch (error) {
      if (!getAccessToken()) {
        storedMe.value = null
        pendingCampusSelection.value = false
        isLoggedIn.value = false
      }
      notify(remoteErrorMessage(error, '校区进入失败，请重试'), 'error')
      return false
    } finally {
      remoteLoading.value = false
      campusSwitching.value = false
    }
  }

  const remoteSwitchCampus = async (campusId) => {
    if (!isLoggedIn.value || !campusId || sameId(activeCampusId.value, campusId)) return true
    if (campusSwitching.value) return false
    if (hasActiveFileUploads.value) {
      notify('文件仍在上传，请等待完成后再切换校区')
      return false
    }
    campusSwitching.value = true
    try {
      if (!(await flushShareDraft())) {
        notify('课后任务草稿保存失败，暂不能切换校区', 'error')
        return false
      }
      if (!(await flushTotalFeedback())) {
        notify('总课评保存失败，暂不能切换校区', 'error')
        return false
      }
      if (!(await flushStudentDrafts())) {
        notify('有内容未保存，暂不能切换校区', 'error')
        return false
      }
      const auth = await switchCampusSession(campusId)
      resetCampusScopedState()
      await loadShellData({ force: true, initialMe: auth.me })
      return true
    } catch (error) {
      notify(remoteErrorMessage(error, '校区切换失败，请重试'), 'error')
      return false
    } finally {
      campusSwitching.value = false
    }
  }

  const remoteLoginWithForm = async () => {
    remoteLoading.value = true
    try {
      const auth = await api.auth.login({ account: loginForm.phone.trim(), password: loginForm.password })
      setSession(auth)
      applyMe(auth.me)
      if ((auth.me?.campuses || []).length > 1) {
        pendingCampusSelection.value = true
        return true
      }
      isLoggedIn.value = true
      await loadShellData({ initialMe: auth.me })
      return true
    } catch (error) {
      // Authentication is atomic from the UI's perspective. If shell loading
      // fails after the server has issued tokens, do not leave a half-logged-in
      // browser session behind.
      clearSession()
      storedMe.value = null
      currentUserId.value = null
      isLoggedIn.value = false
      pendingCampusSelection.value = false
      remoteReady.value = false
      notify(remoteErrorMessage(error, '登录失败，请检查账号密码或稍后重试'), 'error')
      return false
    } finally {
      remoteLoading.value = false
    }
  }

  const remoteLogout = async () => {
    if (hasActiveFileUploads.value) {
      notify('文件仍在上传，请等待完成后再退出登录')
      return false
    }
    let shareDraftSaved = true
    try {
      shareDraftSaved = await flushShareDraft()
    } catch {
      shareDraftSaved = false
    }
    if (!shareDraftSaved) {
      notify('草稿保存失败，仍将退出登录')
    }
    let totalFeedbackSaved = true
    try {
      totalFeedbackSaved = await flushTotalFeedback()
    } catch {
      totalFeedbackSaved = false
    }
    if (!totalFeedbackSaved) {
      notify('总课评保存失败，仍将退出登录')
    }
    if (!(await flushStudentDrafts())) {
      notify('有内容未保存，请重试后再退出')
      return false
    }
    if (cloudProviderPickerResolver) cloudProviderPickerResolver(null)
    try {
      if (getAccessToken()) await api.auth.logout()
    } catch {
      // 服务端会话失效时仍清理本地凭据。
    }
    clearSession()
    campusScopeGeneration += 1
    cancelJobWatchers()
    lessonWorkspaceControllers.forEach((controller) => controller.abort())
    lessonWorkspaceControllers.clear()
    lessonWorkspacePromises.clear()
    lessonWorkspaceEpochs.clear()
    lessonWorkspaceLoaded.clear()
    preparationAutoApplyAttempts.clear()
    lessonStartPromises.clear()
    lessonSelectionSequence += 1
    clearProtectedMediaCache()
    portfolioStudioRef?.clearPortfolioSession?.()
    storedMe.value = null
    currentUserId.value = null
    pendingCampusSelection.value = false
    campusSwitching.value = false
    loginForm.phone = ''
    loginForm.password = ''
    isLoggedIn.value = false
    remoteReady.value = false
    replaceReactive(teachers)
    replaceReactive(students)
    replaceReactive(classes)
    replaceReactive(courseCategories)
    replaceReactive(courses)
    replaceReactive(scheduleLessons)
    replaceReactive(tasks)
    replaceReactive(inboxLessons)
    replaceReactive(archiveRecords)
    replaceReactive(communicationRecords)
    replaceReactive(extraTaskArchives)
    replaceReactive(extraTaskWorks)
    replaceReactive(externalLinks)
    replaceReactive(wheatTraces)
    replaceReactive(todos)
    replaceReactive(cloudArchiveTodos)
    replaceReactive(pendingReviewQueue)
    replaceReactive(importBatches)
    replaceReactive(importPreviewRows)
    replaceReactive(qualityReviews)
    replaceReactive(terms)
    replaceReactive(supervisionDashboard)
    replaceReactive(supervisionLessonDetails)
    supervisionLoading.value = false
    Object.assign(supervisionLoadedRange, { dateFrom: '', dateTo: '' })
    supervisionLoadPromise = null
    supervisionLoadKey = ''
    replaceReactive(permissionCatalog)
    replaceReactive(campuses)
    replaceReactive(identityUsers)
    replaceReactive(identityRoles)
    replaceReactive(identityPermissions)
    replaceReactive(teacherSourceMappings)
    currentTeacherProfile.value = null
    Object.assign(masterArchiveState, { teachers: 'ACTIVE', students: 'ACTIVE', classes: 'ACTIVE', courseCategories: 'ACTIVE', courses: 'ACTIVE' })
    Object.assign(identityUserPage, { page: 1, pageSize: 20, total: 0 })
    identityUserQuery.value = ''
    identityUserStatus.value = ''
    Object.assign(identityLoaded, { users: false, roles: false, permissions: false })
    Object.assign(identityErrors, { users: '', roles: '', permissions: '', memberships: '' })
    campusLoading.value = false
    campusLoaded.value = false
    campusError.value = ''
    campusRequestGeneration += 1
    campusLoadPromise = null
    replaceReactive(studentProfileFields)
    replaceReactive(wecomSendTasks)
    Object.keys(studentProfiles).forEach((key) => delete studentProfiles[key])
    Object.keys(studentProfileAudits).forEach((key) => delete studentProfileAudits[key])
    Object.keys(lessonWorkspaces).forEach((key) => delete lessonWorkspaces[key])
    shareDraftSaveTimers.forEach((timer) => clearTimeout(timer))
    shareDraftSaveTimers.clear()
    shareDraftSaveChains.clear()
    totalFeedbackSaveTimer.forEach((timer) => clearTimeout(timer))
    totalFeedbackSaveTimer.clear()
    totalFeedbackSaveChains.clear()
    studentDraftSaveTimers.forEach((timer) => clearTimeout(timer))
    studentDraftSaveTimers.clear()
    studentDraftSaveChains.clear()
    studentDraftRows.clear()
    Object.keys(studentDraftStates).forEach((key) => delete studentDraftStates[key])
    Object.keys(studentRecordUploadStates).forEach((key) => delete studentRecordUploadStates[key])
    if (archiveRunCloseTimer) {
      clearTimeout(archiveRunCloseTimer)
      archiveRunCloseTimer = null
    }
    archiveRunState.open = false
    archiveRunState.phase = 'idle'
    archiveRunState.items = []
    selectedTaskSnapshot.value = null
    Object.keys(pageLoaded).forEach((key) => delete pageLoaded[key])
    Object.keys(pageErrors).forEach((key) => delete pageErrors[key])
    Object.keys(pageMeta).forEach((key) => delete pageMeta[key])
    pagePromises.clear()
    directoryPromises.clear()
    Object.assign(scheduleMeta, { page: 1, pageSize: 200, total: 0, filters: {}, allPages: false })
    scheduleError.value = ''
    schedulePromises.clear()
    Object.assign(shellSummary, { pendingLessons: 0, openTodos: 0, importIssues: 0, cloudArchiveFailures: 0, pendingQualityReviews: 0, pendingParentTouches: 0 })
    Object.assign(shellPages.lessons, { page: 1, pageSize: 20, total: 0 })
    Object.assign(shellPages.todos, { page: 1, pageSize: 20, total: 0 })
    activeTaskId.value = null
  }

  const remoteSavePreferences = async (uiTheme) => {
    const preferences = storedMe.value?.preferences || {}
    const result = await runRemote('正在保存界面偏好...', () => api.auth.preferences({
      uiTheme,
      language: preferences.language || 'zh-CN',
      timezone: preferences.timezone || 'Asia/Shanghai'
    }), '', () => api.auth.me().then((me) => { applyMe(me); return me }))
    if (!result) return false
    storedMe.value = { ...storedMe.value, preferences: result }
    updateStoredMe(storedMe.value)
    return true
  }

  const remoteSelectTask = async (task, selectionSequenceOverride = null) => {
    if (!task?.id) return null
    const selectionSequence = selectionSequenceOverride ?? ++lessonSelectionSequence
    const previousTaskId = activeTaskId.value
    if (previousTaskId && !sameId(previousTaskId, task.id)) {
      if (hasActiveFileUploads.value) {
        notify('文件仍在上传，请等待完成后再切换课次')
        return null
      }
      if (!(await flushAttendance(previousTaskId, { notifyOnError: true }))) {
        notify('出勤保存失败，请重试后再切换')
        return null
      }
      if (!(await flushParentSendChecks(previousTaskId, { notifyOnError: true }))) {
        notify('发送确认保存失败，请重试后再切换')
        return null
      }
      let shareDraftSaved = true
      try {
        shareDraftSaved = await flushShareDraft(previousTaskId, {
          reason: '切换课次前自动保存课后任务',
          retryOnError: false
        })
      } catch {
        shareDraftSaved = false
      }
      if (!shareDraftSaved) {
        notify('草稿保存失败，仍将切换课次')
      }
      let totalFeedbackSaved = true
      try {
        totalFeedbackSaved = await flushTotalFeedback()
      } catch {
        totalFeedbackSaved = false
      }
      if (!totalFeedbackSaved) {
        notify('总课评保存失败，仍将切换课次')
      }
      if (!(await flushStudentDrafts(previousTaskId))) {
        notify('有内容未保存，请重试后再切换')
        return null
      }
    }
    cancelJobWatchers()
    const latestTask = await fetchLatestLessonRecord(task.id)
    if (selectionSequence !== lessonSelectionSequence) return null
    if (!latestTask) return null
    const openedTask = await startLessonProcessingOnOpen(latestTask)
    if (selectionSequence !== lessonSelectionSequence) return null
    if (!openedTask) return null
    activeTaskId.value = openedTask.id
    selectedTaskSnapshot.value = openedTask
    const workspace = ensureLessonWorkspace(openedTask)
    if (workspace) workspace.currentStep = 0
    if (!pageLoaded.tasks) await loadPageData('tasks')
    if (selectionSequence !== lessonSelectionSequence) return null
    return runRemote('正在加载课次工作区...', async () => {
      // 课次工作区只保存资源 ID；预览还需要资源详情和图片模板，因此在加载草稿前一并准备。
      // 资源目录失败不应阻断课次打开，预览组件本身还有安全兜底。
      // 已有网盘批次的按钮需要通过 providerConfigId 识别 Provider 类型，不能等到新建批次时才加载配置。
      await Promise.allSettled([loadTemplates(), loadResourceExternalLinks(), ensureCloudProviderCatalog()])
      const workspaceResult = await loadLessonWorkspace(openedTask.id)
      return selectionSequence === lessonSelectionSequence ? workspaceResult : null
    })
  }

  const remoteSelectTaskById = async (lessonId) => {
    const key = String(lessonId || '')
    if (!key) return null
    const selectionSequence = ++lessonSelectionSequence
    const existing = visibleTasks.value.find((task) => sameId(task.id, key)) ||
      inboxLessons.find((lesson) => sameId(lesson.id, key)) ||
      scheduleLessons.find((lesson) => sameId(lesson.id, key))
    if (existing) return remoteSelectTask(existing, selectionSequence)
    try {
      const value = await api.lessons.get(key)
      if (selectionSequence !== lessonSelectionSequence) return null
      const task = mapLesson(value?.lesson || value)
      if (!task.id) {
        notify('未找到该课次或当前账号无权访问')
        return null
      }
      return remoteSelectTask(task, selectionSequence)
    } catch (error) {
      if (selectionSequence !== lessonSelectionSequence) return null
      notify(remoteErrorMessage(error, '课次加载失败'), 'error')
      return null
    }
  }

  const remoteTransitionLesson = async (action, reason = '', exceptionType = '') => {
    const task = activeTask.value
    if (!task?.id) return false
    const commands = { start: 'START_PROCESSING', exception: 'MARK_EXCEPTION', recover: 'RECOVER_PROCESSING', reopen: 'REOPEN' }
    if (!commands[action]) return false
    const result = await runRemote('正在更新课次状态...', () => api.lessons.transition(task.id, {
      command: commands[action], version: task.version, reason: reason?.trim() || undefined, exceptionType: exceptionType || undefined
    }))
    if (!result) return false
    const mapped = mergeLessonRecord(result)
    await Promise.all([
      refreshRemoteLesson(task.id, { force: true }),
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons'),
      invalidateResource('pending-reviews'),
      invalidateResource('supervision'),
      invalidateResource('todos'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const flushAttendance = async (lessonId = activeTaskId.value, { keepalive = false, notifyOnError = true } = {}) => {
    const key = String(lessonId || '')
    const workspace = lessonWorkspaces[key]
    const draft = workspace?.attendanceDraft
    if (!workspace || !draft || !attendanceDraftHasUnsavedChanges(draft)) return true
    const currentChain = attendanceSaveChains.get(key)
    if (currentChain) return currentChain
    const task = [activeTask.value, ...tasks, ...inboxLessons, ...scheduleLessons]
      .find((item) => sameId(item?.id, lessonId))
    if (!task?.id) return false

    const submittedChanges = Object.values(draft.changes).map((item) => ({ ...item }))
    const body = {
      version: Number(task.version || 0),
      items: submittedChanges.map((item) => ({
        studentId: String(item.studentId),
        status: item.status,
        note: item.note,
        attendanceVersion: item.attendanceVersion
      }))
    }
    draft.status = 'SAVING'
    draft.error = ''
    const submit = () => api.lessons.updateAttendanceBatch(
      lessonId,
      body,
      createIdempotencyKey('LESSON_ATTENDANCE_BATCH'),
      { keepalive }
    )
    const operation = (async () => {
      let result = null
      if (notifyOnError) {
        result = await runRemote('正在保存出勤...', submit, '', async () => {
          await refreshRemoteLesson(lessonId, { force: true })
          return null
        })
      } else {
        const processingToken = beginProcessing('正在保存出勤...')
        try {
          result = await submit()
        } catch {
          result = null
        } finally {
          endProcessing(processingToken)
        }
      }
      if (!result) {
        draft.status = 'ERROR'
        draft.error = '出勤保存失败'
        return false
      }

      const returnedAttendance = (result.attendance || []).map(mapAttendance)
      const returnedByStudent = new Map(returnedAttendance.map((item) => [String(item.studentId), item]))
      const missing = submittedChanges.filter((item) => !returnedByStudent.has(String(item.studentId)))
      if (missing.length) {
        draft.status = 'ERROR'
        draft.error = '出勤保存结果不完整'
        if (notifyOnError) notify(draft.error, 'error')
        return false
      }

      mergeLessonRecord(result.lesson || {})
      submittedChanges.forEach((submitted) => {
        const currentChange = draft.changes[String(submitted.studentId)]
        const returned = returnedByStudent.get(String(submitted.studentId))
        const row = workspace.studentDeliveries.find((item) => sameId(item.studentId, submitted.studentId))
        if (row && (!currentChange || currentChange.status === submitted.status)) {
          row.attendance = returned.attendance
          row.note = returned.note || ''
          row.attendanceVersion = returned.version
        }
        if (currentChange
          && currentChange.status === submitted.status
          && currentChange.note === submitted.note
          && currentChange.attendanceVersion === submitted.attendanceVersion) {
          delete draft.changes[String(submitted.studentId)]
          delete draft.baselines[String(submitted.studentId)]
        }
      })
      draft.status = attendanceDraftHasUnsavedChanges(draft) ? 'DIRTY' : 'SAVED'
      draft.error = ''
      return true
    })()
    attendanceSaveChains.set(key, operation)
    operation.finally(() => {
      if (attendanceSaveChains.get(key) === operation) attendanceSaveChains.delete(key)
    }).catch(() => {})
    return operation
  }

  // 将选中的已有学生合入本地学生目录缓存，避免跨页搜索加入的学生在列表/卡片中缺少信息
  const mergeStudentCatalogEntry = (student) => {
    if (!student?.id) return
    const existingIndex = students.findIndex((item) => sameId(item.id, student.id))
    if (existingIndex >= 0) {
      students.splice(existingIndex, 1, { ...students[existingIndex], ...student })
    } else {
      students.push(student)
    }
  }

  // 在处理中课次第二步搜索可临时加入的已有学生，范围与新建临时课保持一致（未归档且为在读或请假）
  const searchTemporaryStudentCandidates = async (keyword = '') => {
    const query = String(keyword || '').trim()
    const result = await api.master.students({
      query: query || undefined,
      archiveState: 'ACTIVE',
      page: 1,
      pageSize: 100
    })
    const mapped = mapPage(result, mapStudent).items
      .filter((student) => !student.archived && ['在读', '请假'].includes(student.status))
    mapped.forEach(mergeStudentCatalogEntry)
    return mapped
  }

  // 在处理中课次点名阶段临时加入已有学生（默认到课），并同步更新下游发送/展示/网盘状态
  const remoteAddTemporaryStudent = async (student) => {
    const task = activeTask.value
    if (!task?.id || !student?.id) return false
    if (task.status !== '处理中') {
      notify('只有正在处理中的课次可以临时加入学生', 'warning')
      return false
    }
    mergeStudentCatalogEntry(student)
    if (!(await flushAttendance(task.id, { notifyOnError: true }))) return false
    const workspacePayload = await runRemote(
      '正在临时加入学生...',
      () => api.lessons.addTemporaryStudent(task.id, {
        studentId: String(student.id),
        version: task.version
      }),
      `已临时加入：${student.name}（默认到课）`
    )
    if (!workspacePayload) return false
    await applyRemoteLesson(task.id, workspacePayload)
    lessonWorkspaceLoaded.add(String(task.id))
    parentSendChecklist.value = { lessonId: null, students: [] }
    if (currentStep.value === 4) {
      await remoteLoadParentSendChecklist().catch(() => {})
    }
    await Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const refreshClassRosterCache = async (classId, studentId) => {
    let mappedClass = null
    try {
      const saved = await api.master.class(classId)
      if (saved?.id !== null && saved?.id !== undefined) mappedClass = mapClass(saved)
    } catch {
      // 课次操作已经成功时，班级详情刷新失败不应阻断当前工作区更新；下面会使用本地名单兜底。
    }
    const currentClass = classes.find((item) => sameId(item.id, classId))
    const nextClass = mappedClass || (currentClass && {
      ...currentClass,
      studentIds: (currentClass.studentIds || []).filter((memberId) => !sameId(memberId, studentId)),
      studentCount: Math.max(0, Number(currentClass.studentCount || currentClass.studentIds?.length || 0) - 1)
    })
    if (nextClass) {
      ;[classes, directoryPages.classes.items].forEach((collection) => {
        const index = collection.findIndex((item) => sameId(item.id, classId))
        if (index >= 0) collection.splice(index, 1, nextClass)
      })
    }
    ;[students, directoryPages.students.items].forEach((collection) => {
      const student = collection.find((item) => sameId(item.id, studentId))
      if (student?.classIds) student.classIds = student.classIds.filter((classValue) => !sameId(classValue, classId))
    })
  }

  // 从处理中课次移除临时加入的学生，连带清理该生关联的作品、记录并触发下游状态更新
  const remoteRemoveTemporaryStudent = async (row) => {
    const task = activeTask.value
    if (!task?.id || !row?.studentId) return false
    if (task.status !== '处理中') {
      notify('只有正在处理中的课次可以移除临时学生', 'warning')
      return false
    }
    if (!row.isTemporary) {
      notify('只能移除点名时临时加入的学生，班级学生请使用请假或旷课', 'warning')
      return false
    }
    if (!(await flushAttendance(task.id, { notifyOnError: true }))) return false
    const workspacePayload = await runRemote(
      '正在移除临时学生...',
      () => api.lessons.removeTemporaryStudent(task.id, row.studentId, {
        version: task.version,
        attendanceVersion: row.attendanceVersion || undefined
      }),
      '已移除临时学生并清理相关数据'
    )
    if (!workspacePayload) return false
    await applyRemoteLesson(task.id, workspacePayload)
    lessonWorkspaceLoaded.add(String(task.id))
    parentSendChecklist.value = { lessonId: null, students: [] }
    if (currentStep.value === 4) {
      await remoteLoadParentSendChecklist().catch(() => {})
    }
    await Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  // 从处理中课次将固定班级名单学生永久移出，并同步后续未开始课次
  const remoteRemoveClassStudent = async (row) => {
    const task = activeTask.value
    if (!task?.id || !row?.studentId) return false
    if (task.status !== '处理中') {
      notify('只有正在处理中的课次可以移出班级学生', 'warning')
      return false
    }
    if (row.isTemporary) {
      notify('临时学生请使用临时学生移除操作', 'warning')
      return false
    }
    if (!task.classId) {
      notify('当前课次没有关联班级', 'warning')
      return false
    }
    if (!(await flushAttendance(task.id, { notifyOnError: true }))) return false
    const workspacePayload = await runRemote(
      '正在移出班级学生...',
      () => api.lessons.removeClassStudent(task.id, row.studentId, {
        version: task.version,
        attendanceVersion: row.attendanceVersion || undefined
      }),
      '已移出班级并清理本节相关数据'
    )
    if (!workspacePayload) return false
    await refreshClassRosterCache(task.classId, row.studentId)
    const workspace = ensureLessonWorkspace(task)
    const rowIndex = workspace.studentDeliveries.findIndex((item) => sameId(item.studentId, row.studentId))
    if (rowIndex >= 0) workspace.studentDeliveries.splice(rowIndex, 1)
    if (sameId(workspace.activeStudentId, row.studentId)) {
      workspace.activeStudentId = workspace.studentDeliveries[0]?.studentId || null
    }
    await applyRemoteLesson(task.id, workspacePayload)
    lessonWorkspaceLoaded.add(String(task.id))
    parentSendChecklist.value = { lessonId: null, students: [] }
    if (currentStep.value === 4) {
      await remoteLoadParentSendChecklist().catch(() => {})
    }
    await Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  // 当旧发布展示页因名单变更过期时，在条件重新满足后自动无感更新发布页面
  const remoteAutoRepublishIfPending = async (lessonId = activeTask.value?.id) => {
    if (!lessonId || isLessonClosed(activeTask.value?.status)) return false
    const workspace = ensureLessonWorkspace(tasks.find((task) => sameId(task.id, lessonId)) || { id: lessonId })
    if (!workspace?.sharePage?.pendingAutoRepublish) return false
    try {
      const result = await api.parent.autoRepublish(lessonId)
      if (!sameId(activeTask.value?.id, lessonId) || !result) return false
      const mapped = mapSharePage(result)
      workspace.sharePage = mergeSharePageForWorkspace(workspace, mapped)
      workspace.studentDeliveries.forEach((item) => {
        item.shareReady = mapped.statusCode === 'PUBLISHED'
      })
      return mapped.statusCode === 'PUBLISHED'
    } catch {
      return false
    }
  }

  const remoteToggleMaterialVisible = async (material) => {
    if (!material?.id) return false
    const isReference = isReferenceMaterialType(material.type) || isReferenceMaterialType(material.assetType)
    const result = await runRemote('正在更新素材展示状态...', () => api.assets.update(material.id, {
      studentId: material.studentId === null || material.studentId === undefined ? undefined : String(material.studentId),
      title: material.title || undefined,
      visible: isReference ? false : !material.visible,
      sortOrder: material.sortOrder || 0,
      version: material.version
    }))
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteRenameLessonMaterial = async (material, title) => {
    if (!material?.id) return false
    const nextTitle = String(title || '').trim()
    if (!nextTitle) {
      notify('名称不能为空')
      return false
    }
    if (nextTitle.length > 255) {
      return false
    }
    if (nextTitle === String(material.title || '').trim()) return true
    const isReference = isReferenceMaterialType(material.type) || isReferenceMaterialType(material.assetType)
    const result = await runRemote('正在保存素材名称...', () => api.assets.update(material.id, {
      studentId: material.studentId === null || material.studentId === undefined ? undefined : String(material.studentId),
      title: nextTitle,
      visible: isReference ? false : material.visible,
      sortOrder: material.sortOrder || 0,
      version: material.version
    }), '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteUploadLessonMaterialFiles = async (files, category = MATERIAL_CATEGORIES.REFERENCE, replacement = null) => {
    if (!files.length || !activeTask.value?.id) return false
    if (category === MATERIAL_CATEGORIES.COURSEWARE) {
      notify('课件已迁移至课件库，请从课件库上传')
      return false
    }
    const isReference = isReferenceMaterialType(category)
    const result = await runRemote(
      replacement ? '正在替换课堂素材...' : '正在上传课堂资料...',
      async () => {
        const items = []
        for (const file of files) {
          const uploaded = await uploadFile(file, `lesson-${activeTask.value.id}-asset`)
          items.push({
            fileId: String(uploaded.id),
            assetType: apiAssetTypeForUpload(category, file),
            title: file.name,
            visible: isReference ? false : replacement ? Boolean(replacement.visible) : defaultMaterialVisible(category),
            sortOrder: replacement ? Number(replacement.sortOrder || 0) : materials.value.length + items.length
          })
        }
        await api.assets.createBatch(activeTask.value.id, items)
        if (replacement?.id) {
          try {
            await api.assets.remove(replacement.id, replacement.version)
          } catch (error) {
            await refreshRemoteLesson(activeTask.value.id, { force: true })
            throw error
          }
        }
        await refreshRemoteLesson(activeTask.value.id)
        return true
      },
      replacement ? '课堂素材已替换' : `已上传 ${files.length} 个${category}`
    )
    return result === true
  }

  const remoteUploadHomeworkImage = async (file) => {
    if (!file || !activeTask.value?.id) return null
    if (!String(file.type || '').startsWith('image/')) {
      notify('任务图片只支持图片文件')
      return null
    }
    return runRemote('正在上传任务图片...',
      () => uploadFile(file, `lesson-${activeTask.value.id}-homework-image`),
      '')
  }

  const remoteUploadLessonMaterial = async (input, category = MATERIAL_CATEGORIES.REFERENCE) => {
    const files = filesFromInput(input)
    if (input?.target) input.target.value = ''
    return remoteUploadLessonMaterialFiles(files, category)
  }

  const remoteReplaceLessonMaterial = async (material, file, category = materialCategoryForType(material?.type)) => {
    if (!material || !file) return false
    return remoteUploadLessonMaterialFiles([file], category, material)
  }

  const remoteRemoveLessonMaterial = async (material) => {
    if (!material?.id) return false
    const result = await runRemote('正在删除课堂资料...', () => api.assets.remove(material.id, material.version))
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const coursewareFolderKey = (parentId) => parentId === null || parentId === undefined || parentId === ''
    ? 'root' : String(parentId)

  const loadCoursewareFolders = async (parentId = null, { force = false } = {}) => {
    if (!isLoggedIn.value || !canReadCourseware.value) return []
    const scopeGeneration = campusScopeGeneration
    const safeParentId = parentId === '' || parentId === undefined ? null : parentId
    const key = coursewareFolderKey(safeParentId)
    if (!force && Object.prototype.hasOwnProperty.call(coursewareFolderChildren, key)) {
      if (sameId(coursewareCurrentFolderId.value, safeParentId)) {
        replaceReactive(coursewareFolders, coursewareFolderChildren[key])
      }
      return coursewareFolderChildren[key]
    }
    coursewareLoading.folders = true
    coursewareError.value = ''
    try {
      const values = await api.courseware.folders(safeParentId)
      if (scopeGeneration !== campusScopeGeneration) return []
      const mapped = (Array.isArray(values) ? values : []).map(mapCoursewareFolder)
      coursewareFolderChildren[key] = mapped
      if (sameId(coursewareCurrentFolderId.value, safeParentId)) replaceReactive(coursewareFolders, mapped)
      return mapped
    } catch (error) {
      if (scopeGeneration === campusScopeGeneration) coursewareError.value = remoteErrorMessage(error, '课件目录加载失败')
      throw error
    } finally {
      if (scopeGeneration === campusScopeGeneration) coursewareLoading.folders = false
    }
  }

  const loadCoursewareItems = async (folderId = coursewareCurrentFolderId.value) => {
    if (!isLoggedIn.value || !canReadCourseware.value) return []
    const scopeGeneration = campusScopeGeneration
    const safeFolderId = folderId === '' || folderId === undefined ? null : folderId
    coursewareCurrentFolderId.value = safeFolderId
    coursewareLoading.items = true
    coursewareError.value = ''
    try {
      const values = await api.courseware.items(safeFolderId)
      if (scopeGeneration !== campusScopeGeneration) return []
      replaceReactive(coursewareItems, (Array.isArray(values) ? values : []).map(mapCoursewareItem))
      await loadCoursewareFolders(safeFolderId)
      return coursewareItems
    } catch (error) {
      if (scopeGeneration === campusScopeGeneration) coursewareError.value = remoteErrorMessage(error, '课件列表加载失败')
      throw error
    } finally {
      if (scopeGeneration === campusScopeGeneration) coursewareLoading.items = false
    }
  }

  const openCoursewareFolder = async (folderId = null) => {
    coursewareCurrentFolderId.value = folderId === '' || folderId === undefined ? null : folderId
    await Promise.all([loadCoursewareFolders(coursewareCurrentFolderId.value), loadCoursewareItems(coursewareCurrentFolderId.value)])
    return coursewareItems
  }

  const refreshCoursewareLocation = async (folderId = coursewareCurrentFolderId.value) => {
    await Promise.all([
      loadCoursewareFolders(folderId, { force: true }),
      loadCoursewareItems(folderId)
    ])
    return coursewareItems
  }

  const remoteCreateCoursewareFolder = async (name, parentId = coursewareCurrentFolderId.value) => {
    const value = await runRemote('正在创建课件目录...', () => api.courseware.createFolder({
      name: String(name || '').trim(),
      parentId: parentId === null || parentId === undefined ? undefined : String(parentId)
    }), '')
    if (!value) return null
    const folder = mapCoursewareFolder(value)
    await loadCoursewareFolders(parentId, { force: true })
    return folder
  }

  const remoteUpdateCoursewareFolder = async (folder, patch = {}) => {
    if (!folder?.id) return null
    const parentId = Object.prototype.hasOwnProperty.call(patch, 'parentId') ? patch.parentId : folder.parentId
    const value = await runRemote('正在保存课件目录...', () => api.courseware.updateFolder(folder.id, {
      parentId: parentId === null || parentId === undefined ? undefined : String(parentId),
      moveToRoot: Boolean(patch.moveToRoot),
      name: patch.name ?? folder.name,
      version: folder.version
    }), '')
    if (!value) return null
    await loadCoursewareFolders(folder.parentId, { force: true })
    await loadCoursewareFolders(parentId, { force: true })
    return mapCoursewareFolder(value)
  }

  const remoteRemoveCoursewareFolder = async (folder) => {
    if (!folder?.id) return false
    const success = await runRemoteVoid('正在删除课件目录...', () => api.courseware.deleteFolder(folder.id, folder.version), '')
    if (!success) return false
    await loadCoursewareFolders(folder.parentId, { force: true })
    return true
  }

  const remoteUploadCourseware = async (file, folderId = coursewareCurrentFolderId.value, title = '') => {
    if (!file) return null
    const value = await runRemote('正在上传课件...', async () => {
      const uploaded = await uploadCoursewareFile(file)
      return api.courseware.createItem({
        folderId: folderId === null || folderId === undefined ? undefined : String(folderId),
        fileId: String(uploaded.id),
        title: String(title || file.name || '').trim()
      })
    }, '')
    if (!value) return null
    await loadCoursewareItems(folderId)
    await loadCoursewareFolders(folderId, { force: true })
    return mapCoursewareItem(value)
  }

  const remoteUpdateCourseware = async (item, patch = {}) => {
    if (!item?.id) return null
    const folderId = Object.prototype.hasOwnProperty.call(patch, 'folderId') ? patch.folderId : item.folderId
    const value = await runRemote('正在保存课件...', () => api.courseware.updateItem(item.id, {
      folderId: folderId === null || folderId === undefined ? undefined : String(folderId),
      moveToRoot: Boolean(patch.moveToRoot),
      title: patch.title ?? item.title,
      version: item.version
    }), '')
    if (!value) return null
    await loadCoursewareItems(coursewareCurrentFolderId.value)
    return mapCoursewareItem(value)
  }

  const remoteRemoveCourseware = async (item) => {
    if (!item?.id) return false
    const success = await runRemoteVoid('正在删除课件...', () => api.courseware.deleteItem(item.id, item.version), '')
    if (!success) return false
    await loadCoursewareItems(coursewareCurrentFolderId.value)
    await loadCoursewareFolders(coursewareCurrentFolderId.value, { force: true })
    return true
  }

  const remotePreviewCourseware = async (item) => {
    if (!item?.id) return null
    const requestId = ++coursewarePreviewRequestId
    coursewarePreview.value = null
    const value = await runRemote('正在准备课件预览...', () => api.courseware.preview(item.id))
    if (!value || requestId !== coursewarePreviewRequestId) return null
    coursewarePreview.value = mapCoursewarePreview(value)
    return coursewarePreview.value
  }

  const studentRecordsFor = (row) => Array.isArray(row?.studentRecords) ? row.studentRecords : []

  const studentRecordSortOrderFor = (row) => studentRecordsFor(row).reduce((max, record) =>
    Math.max(max, Number(record?.sortOrder ?? -1)), -1) + 1

  const beginStudentRecordUpload = (row, total) => {
    const key = studentRecordUploadKey(row)
    const state = {
      phase: 'uploading',
      total: Math.max(0, Number(total) || 0),
      processed: 0,
      failed: 0,
      failedNames: [],
      failedFiles: []
    }
    studentRecordUploadStates[key] = state
    return state
  }

  const finishStudentRecordUpload = (state, result, fallbackFiles = []) => {
    const failed = Array.isArray(result?.failed)
      ? result.failed
      : result
        ? []
        : fallbackFiles.map((file) => ({ file, name: file?.name || '未命名文件' }))
    Object.assign(state, {
      phase: failed.length ? 'failed' : 'saved',
      failed: failed.length,
      failedNames: failed.map((item) => item.name || '未命名文件'),
      failedFiles: failed.map((item) => item.file).filter(Boolean)
    })
  }

  const studentRecordUploadItems = async (files, row, { onFileSettled } = {}) => {
    const safeFiles = (files || []).filter(Boolean)
    if (!safeFiles.length || !row?.studentId || !activeTask.value?.id) return { items: [], failed: [] }
    const items = []
    const failed = []
    const baseSortOrder = studentRecordSortOrderFor(row)
    for (const file of safeFiles) {
      try {
        const uploaded = await uploadFile(file, `lesson-${activeTask.value.id}-student-record-${row.studentId}`)
        items.push({
          file,
          payload: {
            studentId: String(row.studentId),
            fileId: String(uploaded.id),
            assetType: studentRecordAssetTypeFor(file),
            title: file.name,
            visible: false,
            sortOrder: baseSortOrder + items.length
          }
        })
        onFileSettled?.({ file, ok: true })
      } catch (error) {
        failed.push({ file, name: file.name || '未命名文件', message: error?.message || '上传失败' })
        onFileSettled?.({ file, ok: false })
      }
    }
    return { items, failed }
  }

  const remoteUploadStudentRecordFiles = async (files, row) => {
    const safeFiles = (files || []).filter(Boolean)
    if (!safeFiles.length || !row?.studentId || !activeTask.value?.id) return { items: [], failed: [] }
    const uploadState = beginStudentRecordUpload(row, safeFiles.length)
    let result = null
    try {
      result = await runRemote('正在上传学生记录...', async () => {
        const prepared = await studentRecordUploadItems(files, row, {
          onFileSettled: ({ file, ok }) => {
            uploadState.processed += 1
            if (!ok) {
              uploadState.failed += 1
              uploadState.failedNames.push(file?.name || '未命名文件')
            }
          }
        })
        const boundItems = []
        const failed = [...prepared.failed]
        uploadState.phase = 'binding'
        if (prepared.items.length) {
          try {
            await api.assets.createBatch(activeTask.value.id, prepared.items.map((item) => item.payload))
            boundItems.push(...prepared.items)
          } catch (batchError) {
            for (const item of prepared.items) {
              try {
                await api.assets.create(activeTask.value.id, item.payload)
                boundItems.push(item)
              } catch (error) {
                failed.push({ file: item.file, name: item.file.name || '未命名文件', message: error?.message || batchError?.message || '绑定学生记录失败' })
              }
            }
          }
        }
        await refreshRemoteLesson(activeTask.value.id)
        return { uploaded: boundItems.length, failed }
      }, '')
    } finally {
      finishStudentRecordUpload(uploadState, result, safeFiles)
    }
    if (result?.failed?.length) notify(`${result.failed.length} 个学生记录上传失败：${result.failed.map((item) => item.name).join('、')}`)
    return result
  }

  const remoteUploadStudentRecord = async (input, row) => {
    const files = filesFromInput(input)
    if (input?.target) input.target.value = ''
    if (!files.length || !row?.studentId || !activeTask.value?.id) return false
    const result = await remoteUploadStudentRecordFiles(files, row)
    return Boolean(result?.uploaded)
  }

  const remoteRetryStudentRecordUpload = async (row) => {
    const state = studentRecordUploadStateFor(row)
    const files = Array.isArray(state?.failedFiles) ? state.failedFiles.filter(Boolean) : []
    if (!files.length) return false
    const result = await remoteUploadStudentRecordFiles(files, row)
    return Boolean(result?.uploaded)
  }

  const remoteRenameStudentRecord = async (record, row, title) => {
    if (!record?.id || !row?.studentId) return false
    const nextTitle = String(title || '').trim()
    if (!nextTitle) {
      notify('名称不能为空')
      return false
    }
    const result = await runRemote('正在保存学生记录名称...', () => api.assets.update(record.id, {
      studentId: String(row.studentId),
      title: nextTitle,
      visible: false,
      sortOrder: Number(record.sortOrder || 0),
      version: record.version
    }), '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteRemoveStudentRecord = async (record, row) => {
    if (!record?.id || !row?.studentId) return false
    const result = await runRemote('正在删除学生记录...', () => api.assets.remove(record.id, record.version), '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteReplaceStudentRecord = async (input, row, record) => {
    const file = filesFromInput(input)[0]
    if (input?.target) input.target.value = ''
    if (!file || !row?.studentId || !record?.id || !activeTask.value?.id) return false
    const uploadState = beginStudentRecordUpload(row, 1)
    let result = null
    try {
      result = await runRemote('正在重新上传学生记录...', async () => {
        const uploaded = await uploadFile(file, `lesson-${activeTask.value.id}-student-record-${row.studentId}`)
        uploadState.processed = 1
        uploadState.phase = 'binding'
        const replacement = await api.assets.create(activeTask.value.id, {
          studentId: String(row.studentId),
          fileId: String(uploaded.id),
          assetType: studentRecordAssetTypeFor(file),
          title: record.title || file.name,
          visible: false,
          sortOrder: Number(record.sortOrder || 0)
        })
        try {
          await api.assets.remove(record.id, record.version)
        } catch (error) {
          if (replacement?.id) {
            await api.assets.remove(replacement.id, replacement.version).catch(() => {})
          }
          throw error
        }
        await refreshRemoteLesson(activeTask.value.id)
        return true
      }, '')
    } finally {
      finishStudentRecordUpload(uploadState, result, [file])
    }
    return result === true
  }

  const remoteConfirmNoLessonMaterials = async () => {
    const result = await runRemote('正在保存无资料确认...', () => api.assets.emptyConfirmation(activeTask.value.id, {
      confirmedEmpty: !materialsConfirmedEmpty.value,
      version: activeWorkspace.value.materialsVersion ?? undefined
    }))
    if (!result) return false
    activeWorkspace.value.materialsVersion = Number(result.version || 0)
    activeWorkspace.value.materialsConfirmedEmpty = Boolean(result.materialsConfirmedEmpty)
    if (materialsConfirmedEmpty.value) {
      await refreshRemoteLesson(activeTask.value.id)
    } else {
      await loadLessonWorkspace(activeTask.value.id, { force: true })
    }
    return true
  }

  const remoteReapplyLessonPreparation = async () => {
    const lessonId = activeTask.value?.id
    if (!lessonId) return false
    const result = await runRemote('正在重新带入默认材料...', () => api.assets.autoApplyPreparation(lessonId, {
      force: true
    }))
    if (!result) return false
    if (!result.applied) {
      const message = preparationApplyReasonMessage(result.reason)
      if (message) notify(message)
      return false
    }
    await refreshRemoteLesson(lessonId, { force: true })
    return true
  }

  const rememberArtworkUploadFailures = (row, failures) => {
    const key = String(row?.studentId || '')
    if (!key) return
    if (failures.length) artworkUploadFailures.set(key, failures)
    else artworkUploadFailures.delete(key)
    const fresh = sessionStudentFor(row.studentId)
    if (fresh) fresh.uploadFailures = failures
  }

  const uploadArtworkFiles = async (files, row) => {
    const safeFiles = (files || []).filter(Boolean)
    if (!safeFiles.length || !row?.studentId || !activeTask.value?.id) return { uploaded: 0, failed: [] }
    const items = []
    const failed = []
    const baseSortOrder = artworksForRow(row).reduce((max, artwork) =>
      Math.max(max, Number(artwork?.sortOrder ?? -1)), -1) + 1
    for (const file of safeFiles) {
      try {
        const uploaded = await uploadFile(file, `lesson-${activeTask.value.id}-artwork-${row.studentId}`)
        items.push({
          file,
          payload: {
            studentId: String(row.studentId),
            fileId: String(uploaded.id),
            sortOrder: baseSortOrder + items.length
          }
        })
      } catch (error) {
        failed.push({ kind: 'ADD', file, name: file.name || '未命名文件', message: error?.message || '上传失败' })
      }
    }
    const boundItems = []
    if (items.length) {
      try {
        await api.assets.createArtworksBatch(activeTask.value.id, items.map((item) => item.payload))
        boundItems.push(...items)
      } catch (batchError) {
        // 批量绑定失败时逐文件重试，确保部分文件失败不会掩盖已经成功的文件。
        for (const item of items) {
          try {
            await api.assets.createArtwork(activeTask.value.id, item.payload)
            boundItems.push(item)
          } catch (error) {
            failed.push({ kind: 'ADD', file: item.file, name: item.file.name || '未命名文件', message: error?.message || batchError?.message || '绑定作品失败' })
          }
        }
      }
    }
    await refreshRemoteLesson(activeTask.value.id)
    rememberArtworkUploadFailures(row, failed)
    return { uploaded: boundItems.length, failed }
  }

  const remoteUpdateImage = async (input, row, replaceIndex = null) => {
    const files = filesFromInput(input)
    if (input?.target) input.target.value = ''
    if (!files.length || !row?.studentId || !activeTask.value?.id) return
    const result = await runRemote('正在上传学生作品...', () => uploadArtworkFiles(files, row), '')
    if (result?.failed?.length) notify(`${result.failed.length} 个作品上传失败，可点击失败文件重试：${result.failed.map((item) => item.name).join('、')}`)
    return Boolean(result?.uploaded)
  }

  const remoteReplaceStudentImage = async (input, row) => {
    const files = filesFromInput(input)
    if (input?.target) input.target.value = ''
    const file = files[0]
    if (!file || !row?.studentId || !activeTask.value?.id) return false

    const result = await runRemote('正在替换学生作品...', async () => {
      try {
        const uploaded = await uploadFile(file, `lesson-${activeTask.value.id}-artwork-${row.studentId}`)
        if (row.artworkId) {
          await api.assets.updateArtwork(row.artworkId, {
            fileId: String(uploaded.id),
            sortOrder: Number(row.sortOrder || 0),
            version: row.artworkVersion
          })
        } else {
          await api.assets.createArtworksBatch(activeTask.value.id, [{
            studentId: String(row.studentId),
            fileId: String(uploaded.id),
            sortOrder: Number(row.sortOrder || 0)
          }])
        }
        await refreshRemoteLesson(activeTask.value.id)
        rememberArtworkUploadFailures(row, [])
        return true
      } catch (error) {
        rememberArtworkUploadFailures(row, [{
          kind: row.artworkId ? 'REPLACE' : 'ADD',
          artworkId: row.artworkId || null,
          artworkVersion: row.artworkVersion || 0,
          sortOrder: Number(row.sortOrder || 0),
          file,
          name: file.name || '未命名文件',
          message: error?.message || '上传失败'
        }])
        throw error
      }
    }, '')
    return result === true
  }

  const remoteRetryArtworkUploads = async (row) => {
    const failures = artworkUploadFailures.get(String(row?.studentId || '')) || row?.uploadFailures || []
    if (!failures.length) return false
    const replacementFailures = failures.filter((item) => item.kind === 'REPLACE' && item.artworkId)
    const addFailures = failures.filter((item) => !(item.kind === 'REPLACE' && item.artworkId))
    let uploaded = 0
    let remaining = []
    if (replacementFailures.length) {
      const replacementResult = await runRemote('正在重试失败作品替换...', async () => {
        const failed = []
        for (const item of replacementFailures) {
          const artwork = artworkForTarget(item.artworkId) || {
            artworkId: item.artworkId,
            artworkVersion: item.artworkVersion,
            sortOrder: item.sortOrder
          }
          try {
            const uploadedFile = await uploadFile(item.file, `lesson-${activeTask.value.id}-artwork-${row.studentId}`)
            await api.assets.updateArtwork(artwork.artworkId, {
              fileId: String(uploadedFile.id),
              sortOrder: Number(artwork.sortOrder || item.sortOrder || 0),
              version: artwork.artworkVersion ?? item.artworkVersion
            })
            uploaded += 1
          } catch (error) {
            failed.push({ ...item, message: error?.message || '替换失败' })
          }
        }
        await refreshRemoteLesson(activeTask.value.id)
        return { uploaded, failed }
      }, '')
      if (replacementResult?.failed?.length) remaining.push(...replacementResult.failed)
    }
    if (addFailures.length) {
      const addResult = await runRemote('正在重试失败作品上传...', () => uploadArtworkFiles(addFailures.map((item) => item.file), row), '')
      uploaded += Number(addResult?.uploaded || 0)
      if (addResult?.failed?.length) remaining.push(...addResult.failed)
    }
    rememberArtworkUploadFailures(row, remaining)
    if (remaining.length) notify(`${remaining.length} 个作品仍上传失败：${remaining.map((item) => item.name).join('、')}`)
    return Boolean(uploaded)
  }

  const remoteRenameArtwork = async (row, title) => {
    if (!row?.artworkId) {
      notify('请先上传作品')
      return false
    }
    const nextTitle = String(title || '').trim()
    if (!nextTitle) {
      notify('名称不能为空')
      return false
    }
    if (nextTitle.length > 255) {
      return false
    }
    if (nextTitle === String(row.artworkTitle || row.title || '').trim()) return true
    const result = await runRemote('正在保存作品名称...', () => api.assets.updateArtwork(row.artworkId, {
      title: nextTitle,
      version: row.artworkVersion
    }), '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteRemoveStudentImage = async (row) => {
    if (!row?.artworkId) return false
    const result = await runRemote('正在删除作品...', () => api.assets.removeArtwork(row.artworkId, row.artworkVersion))
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteRemoveArtworkVersion = async (row) => {
    if (!row?.artworkId || !row?.processedVersionId) return false
    const result = await runRemote('正在删除处理图...', () => api.assets.removeArtworkVersion(
      row.artworkId,
      row.processedVersionId,
      row.artworkVersion
    ))
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const imageRenderContextFor = (row) => {
    const student = students.find((item) => sameId(item.id, row?.studentId))
    return {
      campusName: school.campus || school.name || '',
      schoolName: school.name || school.campus || '',
      studentName: student?.name || row?.studentName || ''
    }
  }

  const renderClientArtwork = async (row, template, maxDimension = 2400) => {
    if (!row?.artworkId || !row?.originalVersionId) throw new Error('当前作品没有可处理的原图版本')
    if (!isClientCanvasTemplate(template)) throw new Error('当前模板需要后端异步处理')
    const rendered = await renderArtworkFile({ fileId: row.originalFileId, src: row.originalImage || row.image }, template,
      imageRenderContextFor(row), { maxDimension })
    const extension = rendered.blob.type === 'image/png' ? 'png' : 'jpg'
    const file = new File([rendered.blob], `artwork-${row.studentId}-processed.${extension}`, { type: rendered.blob.type })
    const uploaded = await uploadFile(file, `lesson-${activeTask.value.id}-artwork-processed-${row.studentId}`)
    const committed = await api.assets.commitRenderedArtwork(row.artworkId, {
      sourceVersionId: String(row.originalVersionId),
      fileId: String(uploaded.id),
      templateId: String(template.id),
      templateVersion: Number(template.templateVersion || 1)
    })
    clientRenderSignatureByArtwork.set(String(row.artworkId), clientRenderSignature(row, template))
    return committed
  }

  const remoteRenderCurrentImage = async (row = activeArtwork.value || activeSessionStudent.value) => {
    const template = activeImageTemplate.value
    if (!row?.artworkId) return false
    if (!template || !isClientCanvasTemplate(template)) return false
    const result = await runRemote('正在生成处理图预览并保存...', async () => {
      await renderClientArtwork(row, template)
      await refreshRemoteLesson(activeTask.value.id, { force: true })
      return true
    }, '')
    return result === true
  }

  const remoteAdoptCurrentImage = async (target = activeArtworkId.value || activeStudentId.value) => {
    const row = artworkForTarget(target)
    if (!row?.artworkId) return false
    const template = activeImageTemplate.value
    const hasPersistedProcessedCandidate = Boolean(row.processedVersionId && row.processedFileId)
    const persistedRenderer = String(row.processedRenderer || '').toUpperCase()
    const isPersistedAiCandidate = hasPersistedProcessedCandidate && persistedRenderer !== 'CLIENT_CANVAS'
    const isOriginalTemplate = String(template?.templateKey || '').trim().toLowerCase() === 'original'

    // An AI result is already an immutable server-side version. Confirm that
    // version directly; the selected client template must not cause the AI
    // result to be replaced by a second browser-rendered candidate.
    if (isPersistedAiCandidate) return remoteConfirmCurrentImage('processed', row)
    if (!hasPersistedProcessedCandidate && isOriginalTemplate) return remoteConfirmCurrentImage('original', row)

    const selectedTemplateKey = String(template?.templateKey || '').trim().toLowerCase()
    const processedTemplateKey = String(row.processedTemplateKey || '').trim().toLowerCase()
    const selectedTemplateVersion = Number(template?.templateVersion || 1)
    const processedTemplateVersion = Number(row.processedTemplateVersion || 0)
    const persistedClientCandidateMatchesTemplate = Boolean(
      hasPersistedProcessedCandidate &&
      persistedRenderer === 'CLIENT_CANVAS' &&
      selectedTemplateKey &&
      selectedTemplateKey === processedTemplateKey &&
      (!processedTemplateVersion || processedTemplateVersion === selectedTemplateVersion)
    )

    // Reuse a persisted browser-rendered candidate only when it represents
    // the template currently selected by the teacher. Otherwise continue with
    // the normal render-and-confirm flow below.
    if (persistedClientCandidateMatchesTemplate) return remoteConfirmCurrentImage('processed', row)

    if (!template || !isClientCanvasTemplate(template)) {
      return remoteConfirmCurrentImage(hasPersistedProcessedCandidate ? 'processed' : 'original', row)
    }

    const result = await runRemote('正在保存并采用处理图...', async () => {
      if (!hasCurrentClientRender(row, template)) {
        await renderClientArtwork(row, template)
        await refreshRemoteLesson(activeTask.value.id, { force: true })
      }
      const current = artworkForTarget(row.artworkId)
      const versionId = current?.processedVersionId
      if (!current?.artworkId || !versionId) throw new Error('当前预览尚未生成处理图，请稍后重试')
      await api.assets.confirmArtwork(current.artworkId, {
        versionId: String(versionId),
        version: current.artworkVersion
      })
      await refreshRemoteLesson(activeTask.value.id)
      return true
    }, '')
    return result === true
  }

  const remoteConfirmCurrentImage = async (mode = 'processed', target = activeArtworkId.value || activeStudentId.value) => {
    const row = artworkForTarget(target)
    if (!row?.artworkId) return false
    const versionId = mode === 'processed' ? row.processedVersionId : (row.originalVersionId || row.selectedVersionId)
    if (!versionId) {
      notify(mode === 'processed' ? '当前作品没有可确认的处理图，请选择原图' : '当前作品没有可确认的图片版本')
      return false
    }
    const result = await runRemote('正在确认作品图片...', () => api.assets.confirmArtwork(row.artworkId, { versionId: String(versionId), version: row.artworkVersion }))
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteProcessImages = async () => {
    const artworks = attendingRows.value.flatMap((row) => artworksForRow(row).filter((artwork) => artwork.artworkId && artwork.imageMatched))
    if (!artworks.length) {
      notify('请先上传作品')
      return false
    }
    const template = activeImageTemplate.value
    if (template && isClientCanvasTemplate(template)) {
      if (String(template.templateKey).toLowerCase() === 'original') {
        notify('当前选择为保留原图，无需生成处理图')
        return true
      }
      const result = await runRemote('正在生成并保存批量处理图...', async () => {
        for (const artwork of artworks) await renderClientArtwork(artwork, template)
        await refreshRemoteLesson(activeTask.value.id, { force: true })
        return true
      }, '')
      return result === true
    }
    const result = await runRemote('正在提交图片处理任务...', async () => {
      const jobs = await api.assets.processArtworksBatch(activeTask.value.id, artworks.map((artwork) => artwork.artworkId), {
        templateKey: template?.templateKey || template?.name || undefined,
        parameters: JSON.stringify({})
      })
      const jobIds = (Array.isArray(jobs) ? jobs : jobs?.items || []).map((job) => job?.jobId).filter(Boolean)
      const progress = await watchJobs(jobIds, activeTask.value.id)
      const failed = progress.filter((job) => ['FAILED', 'CANCELED'].includes(job.status))
      if (failed.length) {
        notify(failed.length === 1 ? failed[0].message : `${failed.length} 个作品处理任务失败，请按学生重试`)
        return null
      }
      return true
    }, '')
    return result === true
  }

  const remoteRetryCurrentImageProcess = async () => {
    const row = activeArtwork.value || activeSessionStudent.value
    if (!row?.artworkId) return false
    if (activeImageTemplate.value && isClientCanvasTemplate(activeImageTemplate.value)) {
      if (String(activeImageTemplate.value.templateKey).toLowerCase() === 'original') {
        return remoteConfirmCurrentImage('original', row)
      }
      return remoteRenderCurrentImage(row)
    }
    const result = await runRemote('正在重试图片处理...', async () => {
      const submitted = await api.assets.processArtwork(row.artworkId, {
        templateKey: activeImageTemplate.value?.templateKey || undefined,
        parameters: JSON.stringify({})
      })
      const progress = await watchJobs([submitted?.jobId], activeTask.value.id)
      if (progress.some((job) => ['FAILED', 'CANCELED'].includes(job.status))) {
        notify(progress.find((job) => ['FAILED', 'CANCELED'].includes(job.status))?.message || '图片处理失败，可直接重试')
        return null
      }
      return submitted
    }, '')
    if (!result) return false
    return true
  }

  const remoteProcessCurrentImageWithPrompt = async (prompt, target = activeArtworkId.value || activeStudentId.value) => {
    const safePrompt = String(prompt || '').trim()
    if (!safePrompt) {
      notify('请输入处理要求')
      return false
    }
    const row = artworkForTarget(target)
    if (!row?.artworkId) {
      notify('请先上传作品')
      return false
    }
    const result = await runRemote('正在提交 AI 图片处理任务...', async () => {
      const submitted = await api.assets.processArtwork(row.artworkId, {
        templateKey: activeImageTemplate.value?.templateKey || 'original',
        parameters: JSON.stringify({ prompt: safePrompt })
      })
      const progress = await watchJobs([submitted?.jobId], activeTask.value.id)
      if (progress.some((job) => ['FAILED', 'CANCELED'].includes(job.status))) {
        notify(progress.find((job) => ['FAILED', 'CANCELED'].includes(job.status))?.message || 'AI 图片处理失败，可直接重试')
        return null
      }
      return submitted
    }, '')
    if (!result) return false
    return true
  }

  const feedbackBodyFor = (row) => ({
    classroomRecord: row.record || '',
    content: row.comment || '',
    clear: false,
    version: row.feedbackVersion || 0
  })

  const totalFeedbackBodyFor = () => ({
    content: totalFeedback.value?.content || '',
    clear: false,
    version: Number(totalFeedback.value?.version || 0)
  })

  const totalFeedbackDraftStatusFor = () => String(totalFeedback.value?.draftStatus || 'SAVED').toUpperCase()
  const totalFeedbackDraftErrorFor = () => totalFeedback.value?.draftError || ''
  const totalFeedbackJobActive = () => Boolean(totalFeedback.value?.jobId)
  const totalFeedbackReady = () => String(totalFeedback.value?.content || '').trim().length > 0
    && totalFeedback.value?.status === 'CONFIRMED'

  const saveTotalFeedbackNow = (targetWorkspace = null, targetLessonId = null, { keepalive = false } = {}) => {
    const workspace = targetWorkspace || ensureLessonWorkspace(activeTask.value)
    const value = workspace.totalFeedback
    const lessonId = targetLessonId || workspace.lessonId || activeTask.value?.id
    if (!value || !lessonId) return Promise.resolve(false)
    const key = String(lessonId)
    const timer = totalFeedbackSaveTimer.get(key)
    if (timer) {
      clearTimeout(timer)
      totalFeedbackSaveTimer.delete(key)
    }
    const currentChain = totalFeedbackSaveChains.get(key)
    if (currentChain) return currentChain
    const previous = currentChain || Promise.resolve(true)
    const operation = previous.catch(() => false).then(async () => {
      let conflictRetried = false
      while (totalFeedbackDraftHasUnsavedChanges(value)) {
        const revision = Number(value.draftRevision || 0)
        const content = String(value.content || '')
        value.draftStatus = 'SAVING'
        value.draftError = ''
        try {
          const saved = await api.feedback.saveTotal(lessonId, {
            content,
            clear: false,
            version: Number(value.version || 0)
          }, { keepalive })
          const changedDuringRequest = Number(value.draftRevision || 0) !== revision
          const latestContent = String(value.content || '')
          const mapped = mapTotalFeedback(saved)
          Object.assign(value, mapped, {
            // 请求期间如果继续输入，只同步服务端版本信息，保留本地最新文本，
            // 下一轮循环会继续保存这次输入，避免旧响应覆盖老师刚输入的内容。
            content: changedDuringRequest ? latestContent : mapped.content,
            status: changedDuringRequest ? 'DRAFT' : mapped.status,
            draftStatus: changedDuringRequest ? 'DIRTY' : 'SAVED',
            draftError: '',
            savedRevision: revision,
            jobId: null
          })
          if (!changedDuringRequest) return true
        } catch (error) {
          if (error?.status === 409 && !conflictRetried) {
            conflictRetried = true
            try {
              const latest = mapTotalFeedback(await api.feedback.total(lessonId))
              const latestContent = String(value.content || '')
              Object.assign(value, latest, {
                // 版本冲突只更新服务端版本，老师本地尚未保存的文本必须保留。
                content: latestContent,
                status: 'DRAFT',
                draftStatus: 'DIRTY',
                draftError: '',
                jobId: null
              })
              continue
            } catch {
              // 刷新服务端版本失败时，保留原始冲突并显示重试状态。
            }
          }
          value.draftStatus = 'ERROR'
          value.draftError = remoteErrorMessage(error, '总课评自动保存失败，请重试')
          return false
        }
      }
      return true
    })
    totalFeedbackSaveChains.set(key, operation)
    operation.finally(() => {
      if (totalFeedbackSaveChains.get(key) === operation) totalFeedbackSaveChains.delete(key)
    }).catch(() => {})
    return operation
  }

  const markTotalFeedbackDirty = () => {
    const workspace = activeWorkspace.value
    const value = workspace.totalFeedback
    if (!value) return false
    value.draftRevision = Number(value.draftRevision || 0) + 1
    value.draftStatus = 'DIRTY'
    value.draftError = ''
    const lessonId = workspace.lessonId || activeTask.value?.id
    if (!lessonId) return false
    const previousTimer = totalFeedbackSaveTimer.get(String(lessonId))
    if (previousTimer) clearTimeout(previousTimer)
    totalFeedbackSaveTimer.set(String(lessonId), setTimeout(() => {
      totalFeedbackSaveTimer.delete(String(lessonId))
      void saveTotalFeedbackNow(workspace, lessonId)
    }, 800))
    return true
  }

  const flushTotalFeedback = async ({ keepalive = false } = {}) => {
    const workspace = activeWorkspace.value
    const value = workspace.totalFeedback
    if (!value) return true
    const lessonId = workspace.lessonId || activeTask.value?.id
    const timer = lessonId ? totalFeedbackSaveTimer.get(String(lessonId)) : null
    if (timer) {
      clearTimeout(timer)
      totalFeedbackSaveTimer.delete(String(lessonId))
    }
    const currentChain = lessonId ? totalFeedbackSaveChains.get(String(lessonId)) : null
    if (currentChain) return currentChain
    if (!totalFeedbackDraftHasUnsavedChanges(value)) return true
    return saveTotalFeedbackNow(workspace, lessonId, { keepalive })
  }

  const polishTotalFeedback = async () => {
    if (!String(totalFeedback.value?.content || '').trim()) {
      notify('请先填写总课评原文')
      return false
    }
    if (!(await flushTotalFeedback())) return false
    const originalContent = String(totalFeedback.value?.content || '')
    const result = await runRemote('正在润色总课评...', async () => {
      const submitted = await api.feedback.polishTotal(activeTask.value.id, {
        templateId: activeCommentTemplate.value?.id
      })
      if (!submitted?.jobId) throw new Error('总课评润色任务创建失败')
      totalFeedback.value.jobId = submitted.jobId
      try {
        const progress = await watchJobs([submitted.jobId], activeTask.value.id, {
          onStreamText: ({ text, status }) => {
            if (['RUNNING', 'SUCCEEDED', 'COMPLETED'].includes(status)) totalFeedback.value.content = text
          }
        })
        const failed = progress.find((job) => ['FAILED', 'CANCELED'].includes(job.status))
        if (failed) throw new Error(failed.message || '总课评润色失败，可重试')
        const completed = progress.find((job) => sameId(job.jobId || job.id, submitted.jobId))
        if (!completed || completed.status !== 'SUCCEEDED') {
          const waitingMessage = completed?.status === 'RUNNING' ? '正在处理中' : '仍在排队'
          throw new Error(`总课评润色任务${waitingMessage}，请稍后刷新后重试`)
        }
        await refreshRemoteLessonAfterJobs(activeTask.value.id, [submitted.jobId])
        totalFeedback.value.jobId = null
        return submitted
      } catch (error) {
        totalFeedback.value.content = originalContent
        totalFeedback.value.draftStatus = 'SAVED'
        totalFeedback.value.draftError = ''
        if (sameId(totalFeedback.value?.jobId, submitted.jobId)) totalFeedback.value.jobId = null
        totalFeedback.value.status = totalFeedback.value.confirmedVersionId ? 'CONFIRMED' : 'DRAFT'
        throw error
      }
    }, '')
    return Boolean(result)
  }

  const prepareTotalFeedbackForParentDelivery = async (lessonId = activeTask.value?.id) => {
    if (!(await flushTotalFeedback())) {
      return { ok: false, detail: totalFeedbackDraftErrorFor() || '总课评自动保存失败，请重试' }
    }
    try {
      await refreshRemoteLesson(lessonId, { force: true })
      if (totalFeedbackJobActive()) return { ok: false, detail: '总课评正在润色，请等待 AI 任务完成' }
      if (!totalFeedbackReady()) {
        return { ok: false, detail: '请先填写总课评并等待自动保存完成' }
      }
      return { ok: true, detail: '总课评已准备好' }
    } catch (error) {
      return { ok: false, detail: remoteErrorMessage(error, '总课评准备失败，请重试') }
    }
  }

  const studentDraftKeyFor = (rowOrId, lessonId = activeTask.value?.id) => {
    const studentId = rowOrId && typeof rowOrId === 'object' ? rowOrId.studentId : rowOrId
    if (lessonId === null || lessonId === undefined || studentId === null || studentId === undefined) return ''
    return `${lessonId}:${studentId}`
  }

  const ensureStudentDraftState = (row) => {
    const key = studentDraftKeyFor(row, row?.lessonId || activeTask.value?.id)
    if (!key) return null
    if (!studentDraftStates[key]) {
      studentDraftStates[key] = {
        lessonId: row.lessonId || activeTask.value?.id || null,
        studentId: row.studentId,
        status: 'SAVED',
        revision: 0,
        savedRevision: 0,
        error: ''
      }
    }
    studentDraftRows.set(key, row)
    return studentDraftStates[key]
  }

  const draftStateHasUnsavedChanges = (state) => Boolean(state && state.revision > state.savedRevision)

  const syncRemoteStudentDraft = (row) => {
    const key = studentDraftKeyFor(row, row.lessonId || activeTask.value?.id)
    const localRow = studentDraftRows.get(key)
    const state = ensureStudentDraftState(row)
    if (!state) return row
    if (draftStateHasUnsavedChanges(state) && localRow && localRow !== row) {
      row.record = localRow.record || ''
      row.comment = localRow.comment || ''
    } else if (!draftStateHasUnsavedChanges(state)) {
      // 自动确认失败时保留错误提示，直到当前课评真正确认成功或内容被清空。
      // 这样刷新工作区不会把“待确认”误显示成“已保存”。
      if (state.status !== 'ERROR' || row.confirmed || !String(row.comment || '').trim()) {
        state.status = 'SAVED'
        state.error = ''
      }
      state.savedRevision = state.revision
    }
    studentDraftRows.set(key, row)
    state.row = row
    return row
  }

  const studentDraftStatusFor = (row) => ensureStudentDraftState(row)?.status || 'SAVED'
  const studentDraftErrorFor = (row) => ensureStudentDraftState(row)?.error || ''

  const feedbackViewForRow = (row) => ({
    id: row?.feedbackId || null,
    currentVersionId: row?.feedbackVersionId || null,
    confirmedVersionId: row?.confirmed ? row.feedbackVersionId : null,
    status: row?.confirmed ? 'CONFIRMED' : 'PENDING_CONFIRMATION',
    classroomRecord: row?.record || '',
    content: row?.comment || '',
    version: Number(row?.feedbackVersion || 0)
  })

  const applyFeedbackToRow = (row, feedback, { syncContent = true } = {}) => {
    if (!row || !feedback) return row
    const responseContent = feedback.content === undefined || feedback.content === null
      ? null
      : String(feedback.content).trim()
    const currentContent = String(row.comment || '').trim()
    Object.assign(row, {
      feedbackId: feedback.id ?? row.feedbackId ?? null,
      feedbackVersion: feedback.version ?? row.feedbackVersion ?? 0,
      feedbackVersionId: feedback.currentVersionId
        ?? (feedbackIsConfirmed(feedback) ? feedback.confirmedVersionId : null),
      // 请求返回的版本可能落后于老师刚输入的草稿；此时不能把旧版本的
      // 确认结果带到新内容上。
      confirmed: (syncContent || responseContent === null || responseContent === currentContent)
        ? feedbackIsConfirmed(feedback)
        : false
    })
    if (syncContent && feedback.classroomRecord !== undefined) row.record = feedback.classroomRecord || ''
    if (syncContent && feedback.content !== undefined) row.comment = feedback.content || ''
    return row
  }

  const confirmFeedbackVersion = async (row, feedback = feedbackViewForRow(row), { maxConflictRetries = 1 } = {}) => {
    let targetRow = row
    let targetFeedback = feedback
    for (let attempt = 0; attempt <= maxConflictRetries; attempt += 1) {
      const content = feedbackContentFor(targetFeedback, targetRow?.comment)
      if (!content) {
        if (targetRow) targetRow.confirmed = false
        return { row: targetRow, feedback: targetFeedback, confirmed: false }
      }
      if (feedbackIsConfirmed(targetFeedback)) {
        applyFeedbackToRow(targetRow, targetFeedback)
        return { row: targetRow, feedback: targetFeedback, confirmed: true }
      }
      const payload = feedbackConfirmationPayloadFor(targetFeedback)
      if (!payload) throw new Error('课评保存后没有可确认版本')
      try {
        const confirmed = await api.feedback.confirm(payload.feedbackId, {
          versionId: payload.versionId,
          version: payload.version
        })
        if (!confirmed?.id) throw new Error('课评确认未返回课评记录')
        applyFeedbackToRow(targetRow, confirmed)
        return { row: targetRow, feedback: confirmed, confirmed: true }
      } catch (error) {
        if (error?.status === 409 && attempt < maxConflictRetries && targetRow?.lessonId) {
          try {
            await refreshRemoteLesson(targetRow.lessonId, { force: true })
            const latestRow = sessionStudentFor(targetRow.studentId)
            if (latestRow) {
              targetRow = latestRow
              targetFeedback = feedbackViewForRow(latestRow)
              continue
            }
          } catch {
            // 保留原始版本冲突信息，交由调用方显示并允许重试。
          }
        }
        const wrapped = new Error(`课评自动确认失败：${remoteErrorMessage(error, '请稍后重试')}`)
        wrapped.status = error?.status
        wrapped.code = error?.code
        wrapped.cause = error
        throw wrapped
      }
    }
    throw new Error('课评自动确认失败，请刷新后重试')
  }

  const markStudentDraftError = (row, error, fallback = '课评保存失败，请点击重试') => {
    const state = ensureStudentDraftState(row)
    if (!state) return
    state.status = 'ERROR'
    state.error = remoteErrorMessage(error, fallback)
  }

  const saveStudentDraftNow = (row) => {
    const state = ensureStudentDraftState(row)
    const key = studentDraftKeyFor(row, row?.lessonId || activeTask.value?.id)
    if (!state || !key) return Promise.resolve(false)
    const timer = studentDraftSaveTimers.get(key)
    if (timer) {
      clearTimeout(timer)
      studentDraftSaveTimers.delete(key)
    }
    const currentChain = studentDraftSaveChains.get(key)
    if (currentChain) return currentChain
    const lessonId = row.lessonId || activeTask.value?.id
    const previous = currentChain || Promise.resolve(true)
    const operation = previous.catch(() => false).then(async () => {
      if (!lessonId || !row?.studentId) return false
      let conflictRetried = false
      while (draftStateHasUnsavedChanges(state) || state.status === 'ERROR') {
        const currentRow = state.row || row
        const revision = state.revision
        const body = feedbackBodyFor(currentRow)
        state.status = 'SAVING'
        state.error = ''
        try {
          const result = await saveAndConfirmFeedback({
            body,
            save: (requestBody) => api.feedback.saveForStudent(lessonId, currentRow.studentId, requestBody),
            confirm: (feedbackId, requestBody) => api.feedback.confirm(feedbackId, requestBody),
            onSaved: (saved) => {
              // 输入可能在请求期间继续发生。此时只同步版本信息，保留老师刚输入的
              // 文本，下一轮循环会把最新内容继续保存，避免旧响应覆盖新草稿。
              applyFeedbackToRow(currentRow, saved, { syncContent: state.revision === revision })
              if (feedbackContentFor(saved, body.content) && !feedbackIsConfirmed(saved)) state.status = 'CONFIRMING'
            }
          })
          const saved = result.saved
          applyFeedbackToRow(currentRow, saved, { syncContent: state.revision === revision })
          if (result.confirmed) applyFeedbackToRow(currentRow, result.confirmed, { syncContent: state.revision === revision })
          state.savedRevision = revision
          state.status = state.revision === revision ? 'SAVED' : 'DIRTY'
          state.error = ''
        } catch (error) {
          if (error?.saved) applyFeedbackToRow(currentRow, error.saved, { syncContent: state.revision === revision })
          if (error?.status === 409 && lessonId && !conflictRetried) {
            conflictRetried = true
            try {
              await refreshRemoteLesson(lessonId, { force: true })
              const latestRow = sessionStudentFor(currentRow.studentId)
              if (latestRow) {
                state.row = latestRow
                studentDraftRows.set(key, latestRow)
                continue
              }
            } catch {
              // 保留保存失败状态，用户仍可点击重试。
            }
          }
          state.status = 'ERROR'
          state.error = remoteErrorMessage(error, '自动保存失败，请点击重试')
          return false
        }
      }
      state.status = 'SAVED'
      return true
    })
    studentDraftSaveChains.set(key, operation)
    operation.finally(() => {
      if (studentDraftSaveChains.get(key) === operation) studentDraftSaveChains.delete(key)
    }).catch(() => {})
    return operation
  }

  const markStudentDraftDirty = (row) => {
    const state = ensureStudentDraftState(row)
    const key = studentDraftKeyFor(row, row?.lessonId || activeTask.value?.id)
    if (!state || !key) return false
    state.revision += 1
    state.status = 'DIRTY'
    state.error = ''
    const previousTimer = studentDraftSaveTimers.get(key)
    if (previousTimer) clearTimeout(previousTimer)
    studentDraftSaveTimers.set(key, setTimeout(() => {
      studentDraftSaveTimers.delete(key)
      void saveStudentDraftNow(row)
    }, 800))
    return true
  }

  const markStudentDraftSaved = (row) => {
    const state = ensureStudentDraftState(row)
    if (!state) return false
    state.savedRevision = state.revision
    state.status = 'SAVED'
    state.error = ''
    return true
  }

  const flushStudentDraft = async (row) => {
    const state = ensureStudentDraftState(row)
    const key = studentDraftKeyFor(row, row?.lessonId || activeTask.value?.id)
    if (!state || !key) return true
    const timer = studentDraftSaveTimers.get(key)
    if (timer) {
      clearTimeout(timer)
      studentDraftSaveTimers.delete(key)
    }
    const currentChain = studentDraftSaveChains.get(key)
    if (currentChain) return currentChain
    if (!draftStateHasUnsavedChanges(state) && state.status !== 'ERROR') return true
    return saveStudentDraftNow(row)
  }

  const flushStudentDrafts = async (lessonId = activeTaskId.value) => {
    const keys = Object.keys(studentDraftStates).filter((key) => String(studentDraftStates[key]?.lessonId) === String(lessonId))
    if (!keys.length) return true
    const results = await Promise.all(keys.map((key) => {
      const row = studentDraftRows.get(key) || sessionStudents.value.find((item) => studentDraftKeyFor(item, lessonId) === key)
      return row ? flushStudentDraft(row) : true
    }))
    return results.every(Boolean)
  }

  const artworkStatusFor = (row) => {
    const status = artworkOperationStatus(row)
    if (status === 'MISSING') return row?.imageMatched ? '待准备' : '待上传'
    if (status === 'PROCESSING') return '处理中'
    if (status === 'FAILED') return '处理失败'
    return '已准备'
  }

  const recordStatusFor = (row) => {
    if (!String(row?.record || '').trim()) return '待补'
    const status = studentDraftStatusFor(row)
    if (status === 'SAVING' || status === 'DIRTY' || status === 'CONFIRMING') return '保存中'
    if (status === 'ERROR') return '保存失败'
    return '已保存'
  }

  const commentJobStatusFor = (row) => String(jobProgressFor?.(row, 'FEEDBACK')?.status || '').toUpperCase()

  const feedbackStudentNameFor = (row) => students.find((student) => sameId(student.id, row?.studentId))?.name
    || row?.studentName
    || '学生'

  const feedbackFailureDetailFor = (failures = [], fallback = '课评自动确认失败，请重试') => failures.length
    ? failures.map((failure) => `${failure.studentName || '学生'}：${failure.reason || fallback}`).join('；')
    : fallback

  const autoConfirmFeedbackRows = async (lessonId, sourceRows = attendingRows.value, { ignoreJobStatus = false } = {}) => {
    let rows = sourceRows
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const targets = []
      const failures = []
      rows = rows.map((row) => sessionStudentFor(row.studentId) || row)
      rows.forEach((row) => {
        const studentName = feedbackStudentNameFor(row)
        if (!ignoreJobStatus) {
          const jobStatus = commentJobStatusFor(row)
          if (['QUEUED', 'PENDING', 'RUNNING', 'GENERATING'].includes(jobStatus)) {
            failures.push({ studentName, reason: '课评正在生成' })
            return
          }
          if (['FAILED', 'CANCELED'].includes(jobStatus)) {
            failures.push({ studentName, reason: '课评生成失败' })
            return
          }
        }
        if (!String(row?.comment || '').trim() || row?.confirmed) return
        const feedback = feedbackViewForRow(row)
        const payload = feedbackConfirmationPayloadFor(feedback)
        if (!payload) {
          const reason = '课评没有可用版本'
          failures.push({ studentName, reason })
          markStudentDraftError(row, new Error(reason), reason)
          return
        }
        targets.push({ row, feedback, payload })
      })

      if (failures.length) return { ok: false, detail: feedbackFailureDetailFor(failures), failures }
      if (!targets.length) return { ok: true, detail: '课评已保存', failures: [], confirmedCount: 0 }

      try {
        const result = await api.feedback.confirmBatch(lessonId, targets.map(({ payload }) => payload))
        const confirmedItems = Array.isArray(result) ? result : result?.items || []
        const confirmedById = new Map(confirmedItems.filter((item) => item?.id).map((item) => [String(item.id), item]))
        const missing = targets.filter(({ payload }) => {
          const item = confirmedById.get(String(payload.feedbackId))
          return !item || !feedbackIsConfirmed(item)
        })
        if (missing.length) {
          const missingFailures = missing.map(({ row }) => ({ studentName: feedbackStudentNameFor(row), reason: '课评确认未完成' }))
          missing.forEach(({ row }) => markStudentDraftError(row, new Error('课评确认未完成'), '课评确认未完成'))
          return { ok: false, detail: feedbackFailureDetailFor(missingFailures), failures: missingFailures }
        }
        targets.forEach(({ row, payload }) => applyFeedbackToRow(row, confirmedById.get(String(payload.feedbackId))))
        return { ok: true, detail: `已准备 ${targets.length} 名学生的课评`, failures: [], confirmedCount: targets.length }
      } catch (error) {
        if (error?.status === 409 && attempt === 0) {
          try {
            await refreshRemoteLesson(lessonId, { force: true })
            rows = rows.map((row) => sessionStudentFor(row.studentId) || row)
            continue
          } catch {
            // 保留当前版本冲突信息，交由下方的具体错误展示。
          }
        }
        const reason = remoteErrorMessage(error, '课评自动确认失败，请重试')
        const confirmFailures = targets.map(({ row }) => ({ studentName: feedbackStudentNameFor(row), reason }))
        targets.forEach(({ row }) => markStudentDraftError(row, new Error(reason), reason))
        return { ok: false, detail: feedbackFailureDetailFor(confirmFailures), failures: confirmFailures }
      }
    }
    return { ok: false, detail: '课评自动确认失败，请刷新后重试', failures: [] }
  }

  const prepareFeedbackForParentDelivery = async (lessonId) => {
    if (!(await flushStudentDrafts(lessonId))) {
      const failures = attendingRows.value
        .filter((row) => studentDraftStatusFor(row) === 'ERROR')
        .map((row) => ({ studentName: feedbackStudentNameFor(row), reason: studentDraftErrorFor(row) || '课评保存失败' }))
      return {
        ok: false,
        detail: feedbackFailureDetailFor(failures, '仍有课评未保存，请重试'),
        failures
      }
    }
    try {
      const workspace = await refreshRemoteLesson(lessonId, { force: true })
      if (!workspace) return { ok: false, detail: '课评刷新失败，请重试', failures: [] }
      const result = await autoConfirmFeedbackRows(lessonId, attendingRows.value)
      if (result.ok && result.confirmedCount) await refreshRemoteLesson(lessonId, { force: true })
      return result
    } catch (error) {
      return { ok: false, detail: remoteErrorMessage(error, '课评准备失败，请重试'), failures: [] }
    }
  }

  const commentStatusFor = (row) => {
    const jobStatus = commentJobStatusFor(row)
    if (jobStatus && !['SUCCEEDED', 'COMPLETED'].includes(jobStatus)) {
      return ['FAILED', 'CANCELED'].includes(jobStatus) ? '生成失败' : '生成中'
    }
    if (!String(row?.comment || '').trim()) return '待生成'
    const status = studentDraftStatusFor(row)
    if (status === 'SAVING' || status === 'DIRTY' || status === 'CONFIRMING') return '保存中'
    if (status === 'ERROR') return '保存失败'
    return '已保存'
  }

  const studentDeliveryReadinessFor = (row) => studentDeliveryReadiness({
    artworkReady: artworkReadyForDelivery(row),
    artworkStatus: artworkOperationStatus(row),
    record: row?.record,
    recordStatus: studentDraftStatusFor(row),
    comment: row?.comment,
    commentStatus: studentDraftStatusFor(row),
    commentJobStatus: commentJobStatusFor(row)
  })

  const studentDeliveryStatusFor = (row) => studentDeliveryReadinessFor(row).ready ? '已完成' : '未完成'
  const studentDeliveryFailuresFor = (row) => studentDeliveryReadinessFor(row).failures

  const remoteGenerateOne = async (row) => {
    if (!row) return null
    if (!(await flushStudentDraft(row))) return null
    const originalComment = String(row.comment || '')
    const result = await runRemote('正在生成当前学生课评...', async () => {
      let streamedRow = row
      let generationStarted = false
      const restoreOriginalComment = () => {
        row.comment = originalComment
        if (streamedRow && streamedRow !== row) streamedRow.comment = originalComment
        markStudentDraftSaved(row)
        if (streamedRow && streamedRow !== row) markStudentDraftSaved(streamedRow)
      }
      try {
      // Persist the latest classroom record before every single-student generation.
      // Omit content so regeneration does not create an unnecessary manual version
      // from the currently displayed AI candidate.
      let savedFeedback
      try {
        const saved = await saveAndConfirmFeedback({
          body: {
            classroomRecord: row.record || '',
            clear: false,
            version: row.feedbackVersion || 0
          },
          save: (requestBody) => api.feedback.saveForStudent(activeTask.value.id, row.studentId, requestBody),
          confirm: (feedbackId, requestBody) => api.feedback.confirm(feedbackId, requestBody),
          onSaved: (value) => applyFeedbackToRow(row, value)
        })
        savedFeedback = saved.confirmed || saved.saved
      } catch (error) {
        markStudentDraftError(row, error, '课堂记录保存或课评确认失败，请点击重试')
        throw error
      }
      if (!savedFeedback?.id) throw new Error('课堂记录保存失败，无法生成课评')
      applyFeedbackToRow(row, savedFeedback)
      const generation = await api.feedback.regenerate(savedFeedback.id, {
        templateId: activeCommentTemplate.value?.id
      })
      if (generation?.status && generation.status !== 'QUEUED') {
        restoreOriginalComment()
        notify(generation.message || '课评任务提交失败，请稍后重试')
        return null
      }
      generationStarted = true
      const progress = await watchJobs([generation?.jobId], activeTask.value.id, {
        onStreamText: ({ text, status }) => {
          if (['RUNNING', 'SUCCEEDED', 'COMPLETED'].includes(status)) streamedRow.comment = text
        }
      })
      if (progress.some((job) => ['FAILED', 'CANCELED'].includes(job.status))) {
        restoreOriginalComment()
        notify(progress.find((job) => ['FAILED', 'CANCELED'].includes(job.status))?.message || '课评生成失败，可直接重试')
        return null
      }
      const completed = progress.find((job) => sameId(job.jobId || job.id, generation?.jobId))
      if (!completed || completed.status !== 'SUCCEEDED') {
        restoreOriginalComment()
        notify(completed?.status === 'RUNNING' ? '课评仍在处理中，请稍后重试' : '课评任务未完成，请稍后重试')
        return null
      }
      await refreshRemoteLessonAfterJobs(activeTask.value.id, [generation?.jobId])
      const latestRow = sessionStudentFor(row.studentId) || row
      streamedRow = latestRow
      if (!latestRow.comment?.trim()) throw new Error('课评生成完成但没有返回课评内容')
      let confirmation
      try {
        confirmation = await confirmFeedbackVersion(latestRow, feedbackViewForRow(latestRow))
      } catch (error) {
        markStudentDraftError(latestRow, error, '课评自动确认失败，请点击重试')
        throw error
      }
      if (!confirmation.confirmed) throw new Error('课评生成完成但没有可确认内容')
      markStudentDraftSaved(confirmation.row)
      return generation
      } catch (error) {
        if (generationStarted) restoreOriginalComment()
        throw error
      }
    })
    return result
  }

  const remoteGenerateAll = async () => {
    const rows = attendingRows.value
    if (!rows.length) {
      notify('当前课次没有到课学生')
      return false
    }
    if (!(await flushStudentDrafts(activeTask.value.id))) return false
    const result = await runRemote('正在保存课堂记录并生成全班 1v1 课评...', async () => {
      const savedFeedbacks = await api.feedback.saveBatch(activeTask.value.id,
        rows.map((row) => ({ studentId: String(row.studentId), ...feedbackBodyFor(row) })))
      const savedItems = Array.isArray(savedFeedbacks) ? savedFeedbacks : savedFeedbacks?.items || []
      const savedByStudent = new Map(savedItems.map((feedback) => [String(feedback.studentId), feedback]))
      const missingSavedRows = rows.filter((row) => !savedByStudent.get(String(row.studentId)))
      if (missingSavedRows.length) {
        missingSavedRows.forEach((row) => markStudentDraftError(row, new Error('课评保存失败，未返回当前版本'), '课评保存失败，未返回当前版本'))
        throw new Error(`有 ${missingSavedRows.length} 名学生的课评保存失败`)
      }
      savedItems.forEach((feedback) => {
        const row = rows.find((item) => sameId(item.studentId, feedback.studentId))
        if (!row || !feedback?.id) return
        applyFeedbackToRow(row, feedback)
      })
      const savedConfirmation = await autoConfirmFeedbackRows(activeTask.value.id, rows, { ignoreJobStatus: true })
      if (!savedConfirmation.ok) throw new Error(savedConfirmation.detail || '课评自动确认失败，请重试')
      rows.forEach((row) => markStudentDraftSaved(row))
      const generation = await api.feedback.generate(activeTask.value.id, {
        templateId: activeCommentTemplate.value?.id
      })
      const immediateFailures = (generation?.items || []).filter((item) => item?.status && item.status !== 'QUEUED')
      const progress = await watchJobs((generation?.items || []).map((item) => item.jobId), activeTask.value.id)
      const failed = progress.filter((job) => ['FAILED', 'CANCELED'].includes(job.status))
      if (immediateFailures.length || failed.length) {
        notify(`${immediateFailures.length + failed.length} 个学生课评生成失败，可在对应学生行重试`)
        return null
      }
      await refreshRemoteLessonAfterJobs(activeTask.value.id, (generation?.items || []).map((item) => item.jobId))
      const generatedConfirmation = await autoConfirmFeedbackRows(activeTask.value.id, attendingRows.value)
      if (!generatedConfirmation.ok) throw new Error(generatedConfirmation.detail || '课评自动确认失败，请重试')
      attendingRows.value.forEach((row) => markStudentDraftSaved(row))
      return generation
    }, '')
    return result
  }

  const remoteConfirmCurrentComment = async (studentId = activeStudentId.value) => {
    const targetStudentId = studentId ?? activeStudentId.value
    const row = sessionStudentFor(targetStudentId)
    if (!row?.comment?.trim()) {
      notify('当前学生还没有课评内容')
      return false
    }
    const result = await runRemote('正在保存课评...', async () => {
      if (!(await flushStudentDraft(row))) throw new Error(studentDraftErrorFor(row) || '课评保存失败，请重试')
      const latestRow = sessionStudentFor(targetStudentId) || row
      let confirmation
      try {
        confirmation = await confirmFeedbackVersion(latestRow, feedbackViewForRow(latestRow))
      } catch (error) {
        markStudentDraftError(latestRow, error, '课评自动确认失败，请点击重试')
        throw error
      }
      if (!confirmation.confirmed) throw new Error('当前课评没有可确认内容')
      markStudentDraftSaved(confirmation.row)
      return confirmation
    }, '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteConfirmAll = async () => {
    const rows = attendingRows.value.filter((row) => row.comment?.trim())
    if (!rows.length) {
      notify('没有可保存的课评')
      return false
    }
    const result = await runRemote('正在保存课评...', async () => {
      if (!(await flushStudentDrafts(activeTask.value.id))) throw new Error('仍有课评未保存，请重试')
      await refreshRemoteLesson(activeTask.value.id, { force: true })
      const confirmation = await autoConfirmFeedbackRows(activeTask.value.id, attendingRows.value)
      if (!confirmation.ok) throw new Error(confirmation.detail || '课评自动确认失败，请重试')
      return confirmation
    }, '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    attendingRows.value.filter((row) => row.comment?.trim()).forEach((row) => markStudentDraftSaved(row))
    return true
  }

  const remoteSaveRecord = async (row) => {
    if (!row) return false
    const state = ensureStudentDraftState(row)
    if (state && !draftStateHasUnsavedChanges(state)) {
      state.revision += 1
      state.status = 'DIRTY'
    }
    const result = await runRemote('正在保存课堂记录...', () => flushStudentDraft(row), '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteShareDraftPayload = () => ({
    version: ensureLessonWorkspace(activeTask.value).sharePage.version || 0,
    lessonId: String(activeTask.value.id),
    showMaterials: displayConfig.value.showMaterials !== false,
    showHomework: homeworkIsAssigned(homework.value) && displayConfig.value.showHomework !== false,
    showHighlight: displayConfig.value.showHighlight !== false,
    showLessonType: displayConfig.value.showLessonType !== false,
    expiresAt: new Date(Date.now() + Math.max(1, Number(displayConfig.value.expiresInDays) || 30) * 24 * 60 * 60 * 1000).toISOString(),
    lesson: (() => {
      const lesson = clone(activeTask.value)
      ;['id', 'classId', 'teacherId', 'courseCategoryId', 'courseId', 'sourceBatchId'].forEach((key) => {
        if (lesson[key] !== null && lesson[key] !== undefined) lesson[key] = String(lesson[key])
      })
      return lesson
    })(),
    class: (() => {
      const klass = clone(activeClass.value)
      ;['id', 'classTypeId', 'teacherId', 'courseCategoryId'].forEach((key) => {
        if (klass[key] !== null && klass[key] !== undefined) klass[key] = String(klass[key])
      })
      klass.studentIds = (klass.studentIds || []).map(String)
      return klass
    })(),
    course: (() => {
      const course = clone(activeCourse.value)
      if (course.id !== null && course.id !== undefined) course.id = String(course.id)
      return course
    })(),
    // 仅保存展示草稿字段；受保护文件的 Blob URL 只存在于当前浏览器会话，不能写入服务端快照。
    totalFeedback: {
      content: totalFeedback.value?.content || '',
      version: Number(totalFeedback.value?.version || 0)
    },
    studentDeliveries: sessionStudents.value.map((row) => ({
      studentId: String(row.studentId),
      attendance: row.attendance,
      record: row.record || '',
      comment: row.comment || '',
      confirmed: Boolean(row.confirmed),
      imageConfirmed: Boolean(row.imageConfirmed),
      highlight: Boolean(row.highlight),
      highlightNote: row.highlightNote || '',
      artworks: artworksForRow(row).map((artwork) => ({
        artworkId: String(artwork.artworkId),
        highlight: Boolean(artwork.highlight),
        highlightNote: artwork.highlightNote || ''
      }))
    })),
    students: students.map((student) => ({
      ...clone(student),
      id: String(student.id),
      classId: student.classId === null || student.classId === undefined ? null : String(student.classId),
      classIds: (student.classIds || []).map(String)
    })),
    materials: materials.value.map((asset) => ({
      id: asset.id,
      fileId: asset.fileId,
      type: asset.type,
      assetType: asset.assetType,
      title: asset.title,
      visible: asset.visible,
      sortOrder: asset.sortOrder
    })),
    homework: {
      ...clone(homework.value),
      taskMode: homeworkIsAssigned(homework.value) ? 'ASSIGNED' : 'NONE',
      visible: homeworkIsAssigned(homework.value) && displayConfig.value.showHomework !== false,
      externalLinkIds: (homework.value.externalLinkIds || []).map(String)
    },
    displayConfig: clone(displayConfig.value),
    school: clone(school),
    externalLinks: selectedExternalLinks.value.map((link) => ({
      ...clone(link),
      id: String(link.id),
      courseId: link.courseId === null || link.courseId === undefined ? null : String(link.courseId)
    }))
  })

  const shareDraftWorkspaceFor = (lessonId = activeTaskId.value) => {
    const key = String(lessonId || '')
    if (!key) return null
    if (lessonWorkspaces[key]) return lessonWorkspaces[key]
    return sameId(activeTask.value?.id, lessonId) ? activeWorkspace.value : null
  }

  const shareDraftStatusFor = (lessonId = activeTaskId.value) => {
    const workspace = shareDraftWorkspaceFor(lessonId)
    return String(workspace?.shareDraft?.status || 'SAVED').toUpperCase()
  }

  const shareDraftErrorFor = (lessonId = activeTaskId.value) => {
    const workspace = shareDraftWorkspaceFor(lessonId)
    return workspace?.shareDraft?.error || ''
  }

  const shareDraftFailureMessageFor = (workspace) =>
    workspace?.shareDraft?.error || '家长页面草稿自动保存失败，请重试'

  const markShareDraftDirty = (lessonId = activeTaskId.value) => {
    const workspace = shareDraftWorkspaceFor(lessonId)
    const state = workspace?.shareDraft
    const key = String(lessonId || workspace?.lessonId || '')
    if (!workspace || !state || !key) return false
    state.revision = Number(state.revision || 0) + 1
    state.status = 'DIRTY'
    state.error = ''
    const previousTimer = shareDraftSaveTimers.get(key)
    if (previousTimer) clearTimeout(previousTimer)
    shareDraftSaveTimers.set(key, setTimeout(() => {
      shareDraftSaveTimers.delete(key)
      void saveShareDraftNow(workspace, lessonId, {
        reason: '自动保存课后任务',
        silent: true,
        notifyOnError: false
      })
    }, 800))
    return true
  }

  const requestShareDraft = async (lessonId, payload, { silent = false, keepalive = false } = {}) => {
    const label = '正在保存家长页面草稿...'
    const processingToken = silent ? 0 : beginProcessing(label)
    try {
      return await api.parent.saveDraft(lessonId, payload, { keepalive })
    } finally {
      if (processingToken) endProcessing(processingToken)
    }
  }

  const saveShareDraftNow = (workspace, lessonId, {
    reason = '调整展示内容',
    force = false,
    silent = true,
    notifyOnError = false,
    keepalive = false
  } = {}) => {
    const state = workspace?.shareDraft
    const key = String(lessonId || workspace?.lessonId || '')
    if (!workspace || !state || !key) return Promise.resolve(false)
    const timer = shareDraftSaveTimers.get(key)
    if (timer) {
      clearTimeout(timer)
      shareDraftSaveTimers.delete(key)
    }
    const currentChain = shareDraftSaveChains.get(key)
    if (currentChain) return currentChain

    const operation = (async () => {
      let forceSave = force
      let conflictRetried = false
      while (forceSave || shareDraftHasUnsavedChanges(state)) {
        // 用户已经切换到另一课次时，不要把当前课次的草稿保存到错误的工作区。
        if (!sameId(activeTask.value?.id, lessonId)) return false
        const revision = Number(state.revision || 0)
        state.status = 'SAVING'
        state.error = ''
        try {
          const signature = shareDraftSignatureForWorkspace(workspace)
          const payload = remoteShareDraftPayload()
          const result = await requestShareDraft(lessonId, payload, { silent, keepalive })
          const pageValue = result?.page || result
          if (!pageValue || typeof pageValue !== 'object') {
            throw new Error('保存家长页面草稿后未收到服务器版本')
          }
          const page = mapSharePage(pageValue)
          workspace.sharePage = mergeSharePageForWorkspace(workspace, page)
          if (page.homework?.version !== undefined) {
            workspace.homework.version = Number(page.homework.version || 0)
          }
          workspace.sharePage.draftSnapshot = page.draftSnapshot || payload
          state.savedRevision = revision
          state.savedSignature = signature
          const currentSignature = shareDraftSignatureForWorkspace(workspace)
          const revisionIsCurrent = Number(state.revision || 0) === revision && currentSignature === signature
          state.status = revisionIsCurrent ? 'SAVED' : 'DIRTY'
          state.error = ''
          forceSave = false
          if (revisionIsCurrent) {
            if (!silent) {
              addStatusLog('家长页面', lessonId, '已发布', '草稿', reason)
            }
            return true
          }
        } catch (error) {
          if (error?.status === 409 && !conflictRetried) {
            conflictRetried = true
            try {
              const refreshed = await refreshRemoteLesson(lessonId, { force: true })
              if (refreshed) continue
            } catch {
              // 保留版本冲突信息，交由下方错误状态展示并允许重试。
            }
          }
          state.status = 'ERROR'
          state.error = remoteErrorMessage(error, '家长页面草稿自动保存失败，请重试')
          if (notifyOnError) notify(shareDraftFailureMessageFor(workspace))
          return false
        }
      }
      state.status = 'SAVED'
      state.error = ''
      return true
    })()
    shareDraftSaveChains.set(key, operation)
    operation.finally(() => {
      if (shareDraftSaveChains.get(key) === operation) shareDraftSaveChains.delete(key)
    }).catch(() => {})
    return operation
  }

  const flushShareDraft = async (lessonId = activeTaskId.value, {
    reason = '离开前自动保存课后任务',
    retryOnError = true,
    notifyOnError = false,
    silent = true,
    keepalive = false
  } = {}) => {
    const workspace = shareDraftWorkspaceFor(lessonId)
    const state = workspace?.shareDraft
    const key = String(lessonId || workspace?.lessonId || '')
    if (!workspace || !state || !key) return true
    const timer = shareDraftSaveTimers.get(key)
    if (timer) {
      clearTimeout(timer)
      shareDraftSaveTimers.delete(key)
    }
    const currentChain = shareDraftSaveChains.get(key)
    if (currentChain) {
      const result = await currentChain
      if (!result && notifyOnError) notify(`草稿保存失败：${shareDraftFailureMessageFor(workspace)}`)
      return result
    }
    if (!shareDraftHasUnsavedChanges(state)) return true
    if (!retryOnError && String(state.status || '').toUpperCase() === 'ERROR') {
      if (notifyOnError) notify(`草稿保存失败：${shareDraftFailureMessageFor(workspace)}`)
      return false
    }
    const result = await saveShareDraftNow(workspace, lessonId, { reason, silent, notifyOnError, keepalive })
    return result
  }

  const retryShareDraft = () => flushShareDraft(activeTaskId.value, {
    reason: '重试保存家长页面草稿',
    retryOnError: true,
    notifyOnError: true
  })

  const remoteSaveShareDraft = async (reason = '调整展示内容') => {
    const lessonId = activeTask.value?.id
    if (!lessonId) return false
    return saveShareDraftNow(activeWorkspace.value, lessonId, {
      reason,
      force: true,
      silent: false,
      notifyOnError: true
    })
  }

  const remoteToggleHighlight = async (target) => {
    const artwork = artworkForTarget(target)
    if (!artwork?.artworkId || !activeTask.value?.id) return false
    const nextHighlight = !Boolean(artwork.highlight)
    const nextNote = nextHighlight
      ? (artwork.highlightNote || '作品表现突出，可作为本节课高光展示。')
      : ''
    const saved = await runRemote('正在保存作品高光...', () => api.assets.updateArtwork(artwork.artworkId, {
      highlight: nextHighlight,
      highlightNote: nextNote,
      version: artwork.artworkVersion
    }), nextHighlight ? '已标记高光作品' : '已取消高光标记')
    if (!saved) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteSaveArtworkHighlight = async (target) => {
    const artwork = artworkForTarget(target)
    if (!artwork?.artworkId || !activeTask.value?.id) return false
    const saved = await runRemote('正在保存高光说明...', () => api.assets.updateArtwork(artwork.artworkId, {
      highlight: Boolean(artwork.highlight),
      highlightNote: artwork.highlight ? String(artwork.highlightNote || '').trim() : '',
      version: artwork.artworkVersion
    }), '')
    if (!saved) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteGenerateSharePages = async (options = {}) => {
    const totalFeedbackReadyResult = await prepareTotalFeedbackForParentDelivery(activeTask.value?.id)
    if (!totalFeedbackReadyResult.ok) {
      notify(`发布失败：${totalFeedbackReadyResult.detail || '总课评准备失败，请重试'}`)
      return false
    }
    if (!(await flushStudentDrafts(activeTask.value?.id))) {
      notify('发布失败：仍有学生内容未保存，请重试')
      return false
    }
    const missing = attendingRows.value.filter((row) => !isDeliveryConfirmed(row))
    if (missing.length) {
      notify(`发布失败：还有 ${missing.length} 名学生的作品未确认`)
      return false
    }
    const draftSaved = await remoteSaveShareDraft('发布前保存草稿')
    if (!draftSaved) return false
    const pageState = ensureLessonWorkspace(activeTask.value).sharePage
    const result = await runRemote(
      pageState.status === '已失效' ? '正在重新发布家长页面...' : '正在发布家长页面...',
      () => pageState.status === '已失效'
        ? api.parent.republish(pageState.id, { reason: '更新展示内容后重新发布', version: pageState.version }, createIdempotencyKey(`share-republish:${activeTask.value.id}`))
        : api.parent.publish(activeTask.value.id, { version: pageState.version || 0 }, createIdempotencyKey(`share-publish:${activeTask.value.id}`)),
      pageState.status === '已失效' ? '家长页面已重新发布' : '家长页面已发布'
    )
    if (!result) return false
    const workspace = ensureLessonWorkspace(activeTask.value)
    const page = mapSharePage(result.page || result)
    Object.assign(workspace.sharePage, mergeSharePageForWorkspace(workspace, page), { publishedSnapshot: page.publishedSnapshot || remoteShareDraftPayload() })
    workspace.studentDeliveries.forEach((row) => { row.shareReady = Boolean(page.accessLinks?.some((link) => sameId(link.studentId, row.studentId))) })
    await refreshRemoteLesson(activeTask.value.id)
    await remoteLoadParentSendChecklist()
    return true
  }

  const remoteRevokeSharePage = async (reason) => {
    const page = sharePage.value
    if (!page?.id) return false
    if (!reason?.trim()) {
      notify('请填写撤销原因')
      return false
    }
    const result = await runRemote('正在撤销家长页面...', () => api.parent.revoke(page.id, { reason: reason.trim(), version: page.version }), '已撤销，现有链接已失效')
    if (!result) return false
    Object.assign(sharePage.value, mapSharePage(result))
    return true
  }

  const remoteStudentShareUrlFor = (rowOrId) => {
    const studentId = rowOrId?.studentId || rowOrId
    const link = sharePage.value?.accessLinks?.find((item) => sameId(item.studentId, studentId))
    const token = link?.token || String(link?.url || '').match(/\/public\/share\/([^/?#]+)/)?.[1]
    if (token && typeof window !== 'undefined') return `${window.location.origin}/#/share/student/${activeTask.value.id}/${studentId}?token=${encodeURIComponent(token)}`
    const storedUrl = wecomTaskFor(activeTask.value?.id, studentId)?.shareUrl
    if (storedUrl) {
      if (typeof window === 'undefined') return storedUrl
      try {
        return new URL(storedUrl, window.location.origin).toString()
      } catch {
        return storedUrl
      }
    }
    return ''
  }

  const remoteFileNameFor = (row) => {
    const student = students.find((item) => sameId(item.id, row?.studentId))
    const studentName = student?.name || row?.studentName || '学生'
    return `${activeTask.value.date}-${activeClass.value.name}-${studentName}-${activeCourse.value.title}.jpg`
  }

  const remoteExportText = computed(() =>
    attendingRows.value
      .map((row, index) => {
        const student = students.find((item) => sameId(item.id, row.studentId))
        const link = remoteStudentShareUrlFor(row)
        return `${index + 1}. ${student?.name || row.studentName || '学生'}\n作品文件：${remoteFileNameFor(row)}\n家长页面：${link || '待发布'}\n总课评：${totalFeedback.value?.content || '待填写'}${row.comment ? `\n学生补充课评：${row.comment}` : ''}`
      })
      .join('\n\n')
  )

  const remoteCopyExport = async () => {
    if (!remoteExportText.value) {
      notify('当前课次没有可复制的内容')
      return false
    }
    const copiedOk = await copyTextToClipboard(remoteExportText.value)
    if (!copiedOk) {
      notify('复制失败，请手动选择内容复制')
      return false
    }
    copied.value = true
    notify('已复制')
    setTimeout(() => { copied.value = false }, 1600)
    return true
  }

  const remoteCopyStudentLink = async (row) => {
    const link = remoteStudentShareUrlFor(row)
    if (!link) {
      notify('当前学生还没有已发布的家长页面链接')
      return false
    }
    const copiedOk = await copyTextToClipboard(link)
    if (!copiedOk) {
      notify('复制失败，请手动复制家长页面链接')
      return false
    }
    markStudentLinkCopied(row.studentId)
    notify('已复制')
    return true
  }

  const applyParentSendChecklistFromServer = (checklist, lessonId, { rebasePending = true } = {}) => {
    const students = Array.isArray(checklist?.students)
      ? checklist.students.map((item) => ({ ...item }))
      : []
    const next = { ...checklist, lessonId, students }
    const draft = lessonWorkspaces[String(lessonId)]?.parentSendDraft
    if (draft && rebasePending && parentSendDraftHasUnsavedChanges(draft)) {
      Object.values(draft.changes).forEach((change) => {
        const key = String(change.studentId)
        const current = students.find((item) => sameId(item.studentId, change.studentId))
        if (!current) {
          delete draft.changes[key]
          delete draft.baselines[key]
          return
        }
        draft.baselines[key] = {
          checked: Boolean(current.checked),
          version: Number(current.version || 0)
        }
        change.version = Number(current.version || 0)
        current.checked = Boolean(change.checked)
      })
    }
    parentSendChecklist.value = next
    if (draft) {
      draft.status = parentSendDraftHasUnsavedChanges(draft) ? 'DIRTY' : 'SAVED'
      if (draft.status === 'SAVED') draft.error = ''
    }
    return parentSendChecklist.value
  }

  const remoteLoadParentSendChecklist = async () => {
    const lessonId = activeTask.value?.id
    if (!lessonId) return null
    const checklist = await api.parent.sendChecklist(lessonId)
    if (!sameId(activeTask.value?.id, lessonId)) return null
    return applyParentSendChecklistFromServer(checklist, lessonId)
  }

  const parentSendCheckFor = (row) => sameId(parentSendChecklist.value.lessonId, activeTask.value?.id)
    ? parentSendChecklist.value.students?.find((item) => sameId(item.studentId, row?.studentId)) || null
    : null

  const applyParentSendCheckLocally = (row, checked) => {
    const lessonId = activeTask.value?.id
    if (!lessonId || !row?.studentId || !sameId(parentSendChecklist.value.lessonId, lessonId)) return false
    const current = parentSendChecklist.value.students?.find((item) => sameId(item.studentId, row.studentId))
    if (!current) return false
    const workspace = ensureLessonWorkspace(activeTask.value)
    const draft = workspace.parentSendDraft || (workspace.parentSendDraft = createParentSendDraftState())
    const key = String(row.studentId)
    const baseline = draft.baselines[key] || {
      checked: Boolean(current.checked),
      version: Number(current.version || 0)
    }
    draft.baselines[key] = baseline
    current.checked = Boolean(checked)
    if (current.checked === Boolean(baseline.checked)) {
      delete draft.changes[key]
      delete draft.baselines[key]
    } else {
      draft.changes[key] = {
        studentId: row.studentId,
        checked: current.checked,
        version: Number(baseline.version || 0)
      }
    }
    draft.status = parentSendDraftHasUnsavedChanges(draft) ? 'DIRTY' : 'SAVED'
    draft.error = ''
    return true
  }

  const setAllParentSendChecks = async (checked) => {
    const lessonId = activeTask.value?.id
    if (!lessonId || !sameId(parentSendChecklist.value.lessonId, lessonId)) return false
    const rows = attendingRows.value
    rows.forEach((row) => applyParentSendCheckLocally(row, checked))
    return flushParentSendChecks(lessonId, { notifyOnError: true })
  }

  const flushParentSendChecks = async (lessonId = activeTaskId.value,
                                        { keepalive = false, notifyOnError = true } = {}) => {
    const key = String(lessonId || '')
    const workspace = lessonWorkspaces[key]
    const draft = workspace?.parentSendDraft
    if (!workspace || !draft || !parentSendDraftHasUnsavedChanges(draft)) return true
    const currentChain = parentSendSaveChains.get(key)
    if (currentChain) return currentChain
    if (!sameId(parentSendChecklist.value.lessonId, lessonId)) {
      try {
        if (!(await remoteLoadParentSendChecklist())) return false
      } catch (error) {
        draft.status = 'ERROR'
        draft.error = '发送清单加载失败'
        if (notifyOnError) notify(remoteErrorMessage(error, '发送清单加载失败，请重试'), 'error')
        return false
      }
    }
    const submittedChanges = Object.values(draft.changes).map((item) => ({ ...item }))
    if (!submittedChanges.length) {
      draft.status = 'SAVED'
      draft.error = ''
      return true
    }
    const operation = (async () => {
      draft.status = 'SAVING'
      draft.error = ''
      let result = null
      let conflict = false
      const processingToken = beginProcessing('正在保存发送确认...')
      try {
        result = await api.parent.setSendChecks(lessonId, {
          items: submittedChanges.map((item) => ({
            studentId: String(item.studentId),
            checked: Boolean(item.checked),
            version: Number(item.version || 0)
          }))
        }, createIdempotencyKey(`parent-send-checklist:${lessonId}`), { keepalive })
      } catch (error) {
        conflict = error?.status === 409 || error?.code === 'VERSION_CONFLICT'
        if (conflict) {
          await remoteLoadParentSendChecklist().catch(() => {})
          if (notifyOnError) notify('发送确认状态已变化，清单已刷新，请重试')
        } else if (notifyOnError) {
          notify(remoteErrorMessage(error, '发送确认保存失败，请重试'), 'error')
        }
      } finally {
        endProcessing(processingToken)
      }
      if (!result) {
        draft.status = parentSendDraftHasUnsavedChanges(draft) ? 'DIRTY' : 'ERROR'
        draft.error = conflict ? '发送确认状态已变化' : '发送确认保存失败'
        return false
      }

      applyParentSendChecklistFromServer(result, lessonId, { rebasePending: false })
      submittedChanges.forEach((submitted) => {
        const current = draft.changes[String(submitted.studentId)]
        if (current
          && Boolean(current.checked) === Boolean(submitted.checked)
          && Number(current.version || 0) === Number(submitted.version || 0)) {
          delete draft.changes[String(submitted.studentId)]
          delete draft.baselines[String(submitted.studentId)]
        }
      })
      if (parentSendDraftHasUnsavedChanges(draft)) {
        applyParentSendChecklistFromServer(parentSendChecklist.value, lessonId)
      } else {
        draft.status = 'SAVED'
        draft.error = ''
      }
      return true
    })()
    parentSendSaveChains.set(key, operation)
    operation.finally(() => {
      if (parentSendSaveChains.get(key) === operation) parentSendSaveChains.delete(key)
    }).catch(() => {})
    return operation
  }

  const remoteCopyParentRichContent = async (row) => {
    const lessonId = activeTask.value?.id
    if (!lessonId || !row?.studentId || !sameId(row.lessonId, lessonId)) return false
    if (!hasCurrentParentArtwork(row)) {
      notify('请先上传作品', 'warning')
      return false
    }
    try {
      const blocks = buildCurrentParentBlocks({ totalFeedback: totalFeedback.value, student: row,
        materials: materials.value })
      if (!blocks.length) throw new Error('当前学生没有可复制的图文')
      await copyParentRichContent(() => ({ blocks }), (fileId) => api.files.content(fileId))
      copiedStudentId.value = row.studentId
      notify('图文已复制，请到微信粘贴发送，发送后勾选“已发送”')
      return true
    } catch (error) {
      notify(remoteErrorMessage(error, '图文复制失败，请重试'), 'error')
      return false
    }
  }

  const remotePushParentTouch = async () => {
    const lessonId = activeTask.value?.id
    if (!lessonId) return false
    const lessonTasks = wecomSendTasks.filter((task) => sameId(task.lessonId, lessonId))
    const resendable = lessonTasks.filter(canResendWecomTask)
    const pendingCreates = lessonTasks.filter((task) => isWecomDispatchWorking(task))
    if (pendingCreates.length && !resendable.length) {
      notify(`有 ${pendingCreates.length} 条企业微信消息处理中，请稍后查看`)
      return false
    }
    const feedbackReady = await prepareTotalFeedbackForParentDelivery(lessonId)
    if (!feedbackReady.ok) {
      notify(`发布失败：${feedbackReady.detail || '总课评准备失败，请重试'}`)
      return false
    }
    if (sharePage.value?.statusCode !== 'PUBLISHED') {
      if (!(await remoteGenerateSharePages({ feedbackPrepared: true }))) return false
    }
    let configuration
    try {
      configuration = await ensureWecomConfiguration({ force: true })
    } catch (error) {
      notify(remoteErrorMessage(error, '企业微信配置读取失败，请联系管理员'), 'error')
      return false
    }
    if (!configuration?.id || configuration.status !== 'ENABLED') {
      notify('企业微信未启用，请先配置')
      return false
    }
    const pendingBindings = lessonTasks.filter((task) => touchBusinessStatus(task) === 'PENDING_GROUP_BINDING')
    if (pendingBindings.length) {
      let unresolved = 0
      for (const task of pendingBindings) {
        const retried = await runRemote('正在根据新的家长群绑定重新提交...', () => api.parent.retryTouch(task.id, { version: task.version }), '')
        if (!retried) return false
        if (retried.status === 'PENDING_GROUP_BINDING') unresolved += 1
      }
      await Promise.all([
        refreshRemoteLesson(activeTask.value.id),
        invalidateResource('touch-tasks'),
        invalidateResource('workbench.summary')
      ])
      if (unresolved) {
        notify(`仍有 ${unresolved} 个学生未绑定家长群，请先绑定`)
        return false
      }
      notify(`已重新提交 ${pendingBindings.length} 个通知任务`)
    }
    const initialFailures = lessonTasks.filter((task) => ['FAILED', 'CANCELED'].includes(touchBusinessStatus(task)))
    if (initialFailures.length) {
      for (const task of initialFailures) {
        const retried = await runRemote('正在重试发送...', () => api.parent.retryTouch(task.id, { version: task.version }), '')
        if (!retried) return false
      }
    }
    if (resendable.length) {
      if (!(await confirmAction({ title: '再次发送企业微信消息', message: '原消息不会撤回，将再次发送一条企业微信消息，是否继续？', confirmText: '继续发送' }))) return false
      const items = resendable.map((task) => ({
        taskId: String(task.id),
        version: task.version,
        shareUrl: remoteStudentShareUrlFor({ studentId: task.studentId }) || task.shareUrl || ''
      }))
      const result = await runRemote('正在重新发送企业微信消息...', () => api.parent.resendTouchBatch(lessonId, { items },
        createIdempotencyKey(`touch-resend:${lessonId}`)), '')
      if (!result) return false
      await Promise.all([
        refreshRemoteLesson(lessonId),
        invalidateResource('touch-tasks'),
        invalidateResource('workbench.summary')
      ])
      return true
    }
    if (pendingBindings.length || initialFailures.length) {
      await Promise.all([
        refreshRemoteLesson(lessonId),
        invalidateResource('touch-tasks'),
        invalidateResource('workbench.summary')
      ])
      return true
    }
    const result = await runRemote('正在创建发送任务...', () => api.parent.touchTasks(lessonId, {
      channel: 'WECOM',
      message: `${activeTask.value.date || ''} ${activeCourse.value.title || '本次课程'}课后展示已发布，请查看学生作品和课评`.trim(),
      sharePageVersion: sharePage.value.publishedVersion,
      studentIds: attendingRows.value.map((row) => String(row.studentId)),
      shareUrls: Object.fromEntries(attendingRows.value.map((row) => [String(row.studentId), remoteStudentShareUrlFor(row)]))
    }, createIdempotencyKey(`touch:${lessonId}:${sharePage.value.publishedVersion}`)), '')
    if (!result) return false
    await Promise.all([
      refreshRemoteLesson(lessonId),
      invalidateResource('touch-tasks'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const remoteManualCopyStudentLink = async (row) => {
    const lessonId = activeTask.value?.id
    const studentId = row?.studentId
    if (!lessonId || !studentId) {
      notify('当前学生信息不完整，无法复制家长链接')
      return false
    }
    const task = wecomTaskFor(lessonId, studentId)
    const link = remoteStudentShareUrlFor(row) || task?.shareUrl
    if (!link) {
      notify('当前学生还没有已发布的家长页面链接')
      return false
    }

    // 先复制再请求后端，确保 HTTP 页面下仍处于浏览器的用户操作上下文。
    const copiedOk = await copyTextToClipboard(link)
    if (!task) {
      if (copiedOk) {
        markStudentLinkCopied(studentId)
        notify('已复制；尚未创建通知任务，未记录人工发送')
      } else {
        notify('复制失败，请手动复制')
      }
      return copiedOk
    }

    const result = await runRemote('正在记录人工发送...', () => api.parent.fallbackManual(task.id, {
      reason: '复制链接人工发送',
      version: task.version,
      shareUrl: link
    }))
    if (!result) return false
    await Promise.all([
      refreshRemoteLesson(lessonId),
      invalidateResource('touch-tasks'),
      invalidateResource('workbench.summary')
    ])
    if (copiedOk) {
      markStudentLinkCopied(studentId)
      notify('已复制链接，并记录人工发送')
    } else {
      notify('已记录人工发送，复制失败，请手动复制链接')
    }
    return true
  }

  const remoteManualCopyWecomTask = async (task) => {
    if (!task?.id) return false
    const link = String(task.shareUrl || '').trim() || remoteStudentShareUrlFor({ studentId: task.studentId })
    if (!link) {
      notify('当前学生还没有已发布的家长页面链接')
      return false
    }
    const copiedOk = await copyTextToClipboard(link)
    const result = await runRemote('正在记录人工发送...', () => api.parent.fallbackManual(task.id, {
      reason: '复制链接人工发送',
      version: task.version,
      shareUrl: link
    }))
    if (!result) return false
    await Promise.all([
      refreshRemoteLesson(task.lessonId),
      invalidateResource('touch-tasks'),
      invalidateResource('workbench.summary')
    ])
    if (copiedOk) {
      markStudentLinkCopied(task.studentId)
      notify('已复制链接，并记录人工发送')
    } else {
      notify('已记录人工发送，复制失败，请手动复制链接')
    }
    return true
  }

  const remoteMarkWecomSendTask = async (task, status, reason = '') => {
    if (!task?.id) return false
    const manualConfirm = ['已发送', '人工确认已发送'].includes(status)
    const action = manualConfirm ? api.parent.markSent : status === '人工发送' ? api.parent.fallbackManual : status === '已取消' ? api.parent.cancelTouch : null
    if (!action) return false
    const body = manualConfirm ? { version: task.version } : { reason: reason.trim() || '人工操作', version: task.version }
    const result = await runRemote('正在更新发送状态...', () => action(task.id, body))
    if (!result) return false
    await Promise.all([
      refreshRemoteLesson(task.lessonId),
      invalidateResource('touch-tasks'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const remoteRetryWecomSendTask = async (task) => {
    if (!task?.id) return false
    if (canResendWecomTask(task)) {
      if (!(await confirmAction({ title: '再次发送企业微信消息', message: '原消息不会撤回，将再次发送一条企业微信消息，是否继续？', confirmText: '继续发送' }))) return false
      const result = await runRemote('正在重新发送企业微信消息...', () => api.parent.resendTouch(task.id, {
        version: task.version,
        shareUrl: remoteStudentShareUrlFor({ studentId: task.studentId }) || task.shareUrl || ''
      }, createIdempotencyKey(`touch-resend:${task.id}`)), '')
      if (!result) return false
      await Promise.all([
        refreshRemoteLesson(task.lessonId),
        invalidateResource('touch-tasks'),
        invalidateResource('workbench.summary')
      ])
      return true
    }
    const result = await runRemote('正在重试发送...', () => api.parent.retryTouch(task.id, { version: task.version }), '')
    if (!result) return false
    await Promise.all([
      refreshRemoteLesson(task.lessonId),
      invalidateResource('touch-tasks'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const remoteRetryCloudArchiveTodo = async (job) => {
    if (!job?.id) return false
    if (['SYNCED', 'SKIPPED'].includes(String(job.statusCode || '').toUpperCase())
      && String(job.syncAttemptStatus || '').toUpperCase() === 'FAILED') {
      if (!isBaiduProvider(providerForId(job.providerConfigId))) {
        notify('当前归档任务不是百度网盘，不能重新上传')
        return false
      }
      const result = await runRemote('正在重新上传到百度网盘...', () => api.m5.resyncCloud(job.id,
        { version: job.version }, createIdempotencyKey(`cloud-archive-resync:${job.id}`)), '')
      if (!result) return false
      await Promise.all([
        invalidateResource('cloud-archive-todos'),
        invalidateResource('workbench.summary'),
        job.lessonId ? invalidateResource('lesson.workspace', { lessonId: job.lessonId }) : Promise.resolve()
      ])
      return true
    }
    const result = await runRemote('正在重试网盘同步...', () => api.m5.retryCloud(
      job.id,
      { version: job.version },
      createIdempotencyKey(`cloud-archive-retry:${job.id}`)
    ), '')
    if (!result) return false
    await Promise.all([
      invalidateResource('cloud-archive-todos'),
      invalidateResource('workbench.summary'),
      job.lessonId ? invalidateResource('lesson.workspace', { lessonId: job.lessonId }) : Promise.resolve()
    ])
    return true
  }

  const remoteConfirmWheatTrace = async () => {
    if (!activeTask.value?.id) return false
    const current = activeWorkspace.value.archiveChecklist?.wheatTrace || {}
    if (current.status === '已确认') {
      notify('无需重复操作')
      return false
    }
    const result = await runRemote('正在确认小麦消课...', () => api.todo.confirmWheat(
      activeTask.value.id,
      { version: Number(current.version || 0) },
      createIdempotencyKey(`wheat-confirm:${activeTask.value.id}`)
    ), '')
    if (!result) return false
    await Promise.all([
      invalidateResource('lesson.workspace', { lessonId: activeTask.value.id }),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const remoteCompleteTodo = async (todo) => {
    if (!todo?.id) return false
    const result = await runRemote('正在完成待办...', () => api.todo.complete(todo.id, { version: todo.version }))
    if (!result) return false
    const mapped = mapTodo(result)
    const index = todos.findIndex((item) => sameId(item.id, todo.id))
    if (index >= 0) todos.splice(index, 1, mapped)
    else todos.push(mapped)
    await Promise.all([
      invalidateResource('todos'),
      invalidateResource('workbench.summary'),
      todo.lessonId ? invalidateResource('lesson.workspace', { lessonId: todo.lessonId }) : Promise.resolve()
    ])
    return true
  }

  const remoteCancelTodo = async (todo, reason = '') => {
    if (!todo?.id || !reason.trim()) {
      notify('取消待办必须填写原因')
      return false
    }
    const result = await runRemote('正在取消待办...', () => api.todo.cancel(todo.id, { reason: reason.trim(), version: todo.version }))
    if (!result) return false
    const mapped = mapTodo(result)
    const index = todos.findIndex((item) => sameId(item.id, todo.id))
    if (index >= 0) todos.splice(index, 1, mapped)
    else todos.push(mapped)
    await Promise.all([
      invalidateResource('todos'),
      invalidateResource('workbench.summary'),
      todo.lessonId ? invalidateResource('lesson.workspace', { lessonId: todo.lessonId }) : Promise.resolve()
    ])
    return true
  }

  const remotePushArchiveItem = async (key) => {
    if (key !== 'studentCloudArchive') return false
    let current = activeWorkspace.value.cloudBatch
    if (current?.batchId && isBaiduCloudBatch(current) && current.status === 'SUCCEEDED'
      && !current.rosterInvalidated && !cloudBatchIsWorking(current)) {
      const result = await runRemote(
        isCloudOverwriteFailed(current) ? '正在重新上传到百度网盘...' : '正在重新上传到百度网盘...',
        () => api.m5.resyncCloudBatch(current.batchId, { version: current.version },
          createIdempotencyKey(`cloud-archive-batch-resync:${current.batchId}`)),
        isCloudOverwriteFailed(current) ? '已重新提交上传' : '已提交重新上传'
      )
      if (!result) return false
      applyCloudBatchProgress(activeTask.value.id, result)
      current = activeWorkspace.value.cloudBatch
      let completed = result
      if (!cloudBatchIsFinished(result)) {
        const watcher = watchCloudArchiveBatch(result.id || result.batchId || current.batchId, activeTask.value.id)
        completed = await watcher.promise
      }
      if (isCloudOverwriteFailed(completed)) {
        notify('网盘同步失败，可重试')
      }
      await Promise.all([
        refreshRemoteLesson(activeTask.value.id),
        invalidateResource('workbench.summary')
      ])
      return true
    }
    if (current?.batchId && ['FAILED', 'PARTIAL_FAILED'].includes(String(current.status).toUpperCase())) {
      const retried = await runRemote('正在重试网盘归档...', () => api.m5.retryCloudBatch(current.batchId,
        createIdempotencyKey(`cloud-archive-batch-retry:${current.batchId}`)), '')
      if (!retried) return false
      applyCloudBatchProgress(activeTask.value.id, retried)
    }
    const result = await ensureCloudArchiveBatch(activeTask.value.id, { waitForCompletion: true })
    if (!result) return false
    selectCloudArchiveProvider(result.providerConfigId)
    if (['FAILED', 'PARTIAL_FAILED'].includes(String(result.status).toUpperCase())) return false
    if (isCloudOverwriteFailed(result)) {
      notify('网盘同步失败，可重试')
    }
    await Promise.all([
      refreshRemoteLesson(activeTask.value.id),
      invalidateResource('cloud-archive-todos'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const teacherEffectSourceIds = (effect) => (effect?.sources || [])
    .map((source) => source?.sourceAssetId)
    .filter((sourceId) => sourceId !== null && sourceId !== undefined && sourceId !== '')
    .map((sourceId) => String(sourceId))

  const recoverTeacherEffectGeneration = async (error, lessonId) => {
    if (error?.code !== 'INVALID_STATE_TRANSITION' || !String(error?.message || '').includes('课效图生成命令仍在处理中')) {
      return false
    }
    const workspace = await refreshRemoteLesson(lessonId, { force: true })
    const effect = workspace?.teacherEffect || activeWorkspace.value.teacherEffect
    if (effect?.status !== 'GENERATING' || !effect?.jobId) {
      if (effect?.status === 'PENDING' && !effect?.jobId) {
        return { handled: true, value: false, message: '没有找到正在运行的课效图任务，请重新点击“保存并生成”' }
      }
      return false
    }
    await waitForJobs([effect.jobId], lessonId)
    return { handled: true, value: true, message: '课效图生成已在处理中，页面状态已同步' }
  }

  const teacherEffectErrorMessage = (step, error) => {
    const code = String(error?.code || '').toUpperCase()
    const status = Number(error?.status || 0)
    const permission = String(error?.details?.permission || '')
    const requestId = String(error?.requestId || '').trim()
    const supportReference = requestId ? `（反馈编号 ${requestId}）` : ''
    const withReference = (message) => `${message}${supportReference}`
    const permissionMessages = {
      'lesson.read': '课次信息读取权限不足，管理员核对当前账号授权后可重试。',
      'teacher-effect.edit': '课效图配置保存权限不足，管理员核对当前账号授权后可重试。',
      'teacher-effect.generate': '课效长图生成权限不足，管理员核对当前账号授权后可重试。',
      'teacher-effect.confirm': '课效长图确认权限不足，管理员核对当前账号授权后可重试。',
      'file.upload': '课效长图上传权限不足，管理员核对当前账号授权后可重试。'
    }
    const stepMessages = {
      load: '课效图信息暂时无法载入，重新打开课次后可重试。',
      draft: '课效图设置未能保存，稍后可重试。',
      upload: '课效长图未能上传，稍后可重试。',
      commit: '课效长图未能保存，重新生成后可重试。',
      refresh: '课效长图已保存，但页面未能更新；重新打开课次可查看。',
      confirm: '课效长图已生成，但未能确认；重新打开课次后可再次确认。'
    }
    const baseMessage = stepMessages[step] || '课效长图操作暂未完成，稍后可重试。'

    if (permission) return withReference(permissionMessages[permission] || '课效长图操作权限不足，管理员核对当前账号授权后可重试。')
    if (code === 'CAMPUS_ACCESS_DENIED') {
      return withReference('当前校区无法处理这节课，切换至课次所属校区后可继续。')
    }
    if (code === 'PERMISSION_DENIED' || status === 403) {
      return withReference('课效长图操作未能通过校验，重新打开课次后可重试；再次出现时联系管理员。')
    }
    if (code === 'TOKEN_EXPIRED' || code === 'AUTHENTICATION_REQUIRED' || status === 401) {
      return withReference('登录状态已过期，重新登录后可继续。')
    }
    if (code === 'UPLOAD_INCOMPLETE') {
      return withReference('课效长图尚未上传完成，稍后可重试。')
    }
    if (code === 'INVALID_STATE_TRANSITION') {
      const message = /处理中/.test(String(error?.message || ''))
        ? '课效长图正在处理中，稍后刷新查看。'
        : '课次或课效图状态已变化，重新打开课次后可重试。'
      return withReference(message)
    }
    if (code === 'VERSION_CONFLICT' || status === 409) {
      return withReference('课效图内容已更新，重新打开课次后再生成。')
    }
    if (code === 'TRANSITION_PRECONDITION_FAILED') {
      const message = step === 'confirm'
        ? '课效长图尚未生成成功，重新生成后再确认。'
        : '还没有可用于课效长图的已确认图片，请先确认学生作品。'
      return withReference(message)
    }
    if (code === 'RESOURCE_NOT_FOUND' || code === 'LESSON_NOT_FOUND') {
      return withReference('课次信息已变化，返回列表后重新打开课次。')
    }
    if (code === 'FILE_NOT_FOUND' || code === 'FILE_NOT_READY') {
      return withReference('课效长图文件暂未就绪，重新生成后可重试。')
    }
    if (code === 'FILE_TOO_LARGE' || status === 413) {
      return withReference('课效长图尺寸过大，减少图片或调低宽度后可重试。')
    }
    if (code === 'INVALID_REQUEST') {
      return withReference('课效图参数或图片尺寸不符合要求，调整后可重试。')
    }
    if (code === 'NETWORK_ERROR' || status === 0) {
      return withReference(`网络连接中断，${baseMessage}`)
    }
    if (code === 'INTERNAL_ERROR' || status >= 500) {
      return withReference(`${baseMessage} 再次出现时联系管理员。`)
    }
    return withReference(baseMessage)
  }

  const remoteArchiveTeacherEffectImage = async (config = null, renderedImage = null) => {
    const lesson = activeTask.value
    if (!lesson?.id) return false
    if (!renderedImage?.file) {
      notify('预览未就绪，请稍后重试')
      return false
    }

    let effect = activeWorkspace.value.teacherEffect
    if (!effect?.id) {
      try {
        effect = await api.m5.teacherEffect(lesson.id)
      } catch (error) {
        if (error?.status !== 404 && error?.code !== 'RESOURCE_NOT_FOUND') {
          notify(teacherEffectErrorMessage('load', error) || remoteErrorMessage(error, '老师课效图加载失败'), 'error')
          return false
        }
      }
    }

    const configuredSourceIds = Array.isArray(config?.sourceAssetIds)
      ? [...new Set(config.sourceAssetIds.filter((sourceId) => sourceId !== null && sourceId !== undefined && sourceId !== '').map((sourceId) => String(sourceId)))]
      : teacherEffectSourceIds(effect)
    if (!configuredSourceIds.length) {
      notify('请先在课效图配置中选择至少一张已确认图片')
      return false
    }

    const hasDraftConfig = Boolean(config) || !effect?.id
    let draft = effect
    if (hasDraftConfig) {
      draft = await runRemote('正在保存课效图草稿...', () => api.m5.saveTeacherEffectDraft(lesson.id, {
        sourceAssetIds: configuredSourceIds,
        title: String(config?.title || (effect?.id ? effect.title : '') || defaultTeacherEffectTitle(lesson)).trim(),
        width: Number(config?.width || effect?.width || 1080),
        imageGap: Number(config?.imageGap ?? effect?.imageGap ?? 24),
        layoutConfig: {
          ...(config?.layoutConfig || effect?.layoutConfig || {}),
          renderMode: 'CLIENT_CANVAS',
          rendererVersion: renderedImage.rendererVersion || 'teacher-effect-canvas-v2'
        },
        version: effect?.id ? effect.version : 0
      }), '', null, (error) => teacherEffectErrorMessage('draft', error))
      if (!draft?.id) return false
    }

    const uploaded = await runRemote('正在上传老师课效长图...', () => uploadFile(
      renderedImage.file,
      `teacher-effect-${lesson.id}`,
      { idempotencyKey: createIdempotencyKey(`teacher-effect-file:${lesson.id}:${draft.version}`) }
    ), '', null, (error) => teacherEffectErrorMessage('upload', error))
    if (!uploaded?.id) return false
    const uploadedFileId = String(uploaded.id)

    const committed = await runRemote(
      '正在保存老师课效长图版本...',
      () => api.m5.commitClientRenderedTeacherEffect(lesson.id, {
        version: draft.version,
        fileId: uploadedFileId,
        outputWidth: renderedImage.width,
        outputHeight: renderedImage.height,
        outputSizeBytes: uploaded.sizeBytes || renderedImage.file.size,
        sha256: uploaded.sha256,
        rendererVersion: renderedImage.rendererVersion || 'teacher-effect-canvas-v2'
      }, createIdempotencyKey(`teacher-effect-render:${lesson.id}:${draft.version}`)),
      '',
      null,
      (error) => teacherEffectErrorMessage('commit', error)
    )
    if (!committed) return false
    try {
      await refreshRemoteLesson(lesson.id, { force: true })
    } catch (error) {
      notify(teacherEffectErrorMessage('refresh', error) || remoteErrorMessage(error, '课效长图已保存，但页面状态更新失败'), 'error')
      return false
    }
    return remoteConfirmTeacherEffect()
  }

  const remoteConfirmTeacherEffect = async () => {
    const effect = activeWorkspace.value.teacherEffect
    if (!effect?.id) {
      notify('请先生成老师课效图')
      return false
    }
    const result = await runRemote('正在确认老师课效图...', () => api.m5.confirmTeacherEffect(effect.id, { version: effect.version }), '', null,
      (error) => teacherEffectErrorMessage('confirm', error))
    if (!result) return false
    try {
      await refreshRemoteLesson(activeTask.value.id)
    } catch (error) {
      notify(teacherEffectErrorMessage('refresh', error) || remoteErrorMessage(error, '课效长图已确认，但页面状态更新失败'), 'error')
      return false
    }
    return true
  }

  const remoteRetryTeacherEffect = async () => {
    const effect = activeWorkspace.value.teacherEffect
    if (!effect?.id) {
      notify('请先配置课效图素材')
      return false
    }
    const result = await runRemote('正在重试老师课效图...', () => api.m5.retryTeacherEffect(effect.id, { version: effect.version }, createIdempotencyKey(`teacher-effect-retry:${effect.id}`)), '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const remoteSkipTeacherEffect = async (reason = '') => {
    const effect = activeWorkspace.value.teacherEffect
    if (!effect?.id || !reason.trim()) {
      notify('跳过老师课效图必须填写原因')
      return false
    }
    const result = await runRemote('正在跳过老师课效图...', () => api.m5.skipTeacherEffect(effect.id, { reason: reason.trim(), version: effect.version }), '')
    if (!result) return false
    await refreshRemoteLesson(activeTask.value.id)
    return true
  }

  const archiveRunDefinitions = [
    { key: 'lessonStatus', title: '课次状态' },
    { key: 'studentDelivery', title: '学生作品与课评' },
    { key: 'deliveryConfirm', title: '作品与总课评' },
    { key: 'parentTouch', title: '发给家长' },
    { key: 'wheatTrace', title: '小麦消课确认' },
    { key: 'archiveExtras', title: '网盘或老师课效归档' },
    { key: 'completionCheck', title: '检查是否可完成' },
    { key: 'archiveCommit', title: '完成归档' }
  ]

  const resetArchiveRun = () => {
    if (archiveRunCloseTimer) {
      clearTimeout(archiveRunCloseTimer)
      archiveRunCloseTimer = null
    }
    archiveRunState.open = true
    archiveRunState.phase = 'running'
    archiveRunState.currentKey = ''
    archiveRunState.errorMessage = ''
    archiveRunState.successMessage = ''
    archiveRunState.items = archiveRunDefinitions.map((item) => ({
      ...item,
      status: 'PENDING',
      detail: '',
      failures: []
    }))
  }

  const updateArchiveRunItem = (key, patch = {}) => {
    const item = archiveRunState.items.find((value) => value.key === key)
    if (!item) return null
    Object.assign(item, patch)
    return item
  }

  const stopArchiveRun = (phase, detail) => {
    const currentIndex = archiveRunDefinitions.findIndex((item) => item.key === archiveRunState.currentKey)
    archiveRunState.items.forEach((item, index) => {
      if (index > currentIndex && item.status === 'PENDING') {
        item.status = 'SKIPPED'
        item.detail = '上一项未完成，暂未处理'
      }
    })
    archiveRunState.phase = phase
    archiveRunState.errorMessage = detail || ''
  }

  const closeArchiveRun = () => {
    if (archiveRunState.phase === 'running') return false
    if (archiveRunCloseTimer) {
      clearTimeout(archiveRunCloseTimer)
      archiveRunCloseTimer = null
    }
    archiveRunState.open = false
    archiveRunState.phase = 'idle'
    archiveRunState.currentKey = ''
    archiveRunState.items = []
    archiveRunState.errorMessage = ''
    archiveRunState.successMessage = ''
    return true
  }

  const returnToStudentDeliveryFromArchiveRun = () => {
    currentStep.value = 2
    closeArchiveRun()
    return true
  }

  const runArchiveStep = async (key, action, fallbackDetail = '本项检查未通过') => {
    archiveRunState.currentKey = key
    updateArchiveRunItem(key, { status: 'WORKING', detail: '', failures: [] })
    try {
      const result = await action()
      if (result === false || result === null || result === undefined || result?.ok === false) {
        const detail = result?.detail || fallbackDetail
        updateArchiveRunItem(key, {
          status: 'FAILED',
          detail,
          failures: Array.isArray(result?.failures) ? result.failures : []
        })
        return { ok: false, detail, failures: result?.failures || [] }
      }
      const skipped = Boolean(result?.skipped)
      updateArchiveRunItem(key, {
        status: skipped ? 'SKIPPED' : 'PASSED',
        detail: result?.detail || '',
        failures: []
      })
      return { ok: true, value: result?.value ?? result, skipped }
    } catch (error) {
      const detail = remoteErrorMessage(error, fallbackDetail)
      updateArchiveRunItem(key, { status: 'FAILED', detail, failures: [] })
      return { ok: false, detail, failures: [] }
    }
  }

  const archiveRowName = (row) => students.find((student) => sameId(student.id, row?.studentId))?.name
    || row?.studentName
    || '学生'

  const confirmDeliveryBeforeArchive = async (lesson) => {
    const failures = []
    let artworkAttempted = false
    const rows = attendingRows.value

    const totalReady = await prepareTotalFeedbackForParentDelivery(lesson.id)
    if (!totalReady.ok) failures.push({ studentName: '本课次总课评', reason: totalReady.detail })

    for (const row of rows) {
      const studentName = archiveRowName(row)
      const targets = artworkTargetsForDelivery(row)
      for (const artwork of targets) {
        const candidate = artworkCandidateForDelivery(artwork)
        if (!candidate) {
          failures.push({ studentName, reason: '作品还没有可用的图片' })
          continue
        }
        if (artwork.selectedVersionId && sameId(artwork.selectedVersionId, candidate.versionId)) continue
        artworkAttempted = true
        try {
          await api.assets.confirmArtwork(artwork.artworkId, {
            versionId: String(candidate.versionId),
            version: artwork.artworkVersion
          })
        } catch (error) {
          failures.push({
            studentName,
            reason: `作品确认失败：${remoteErrorMessage(error, '请稍后重试')}`
          })
        }
      }
    }

    if (artworkAttempted) await refreshRemoteLesson(lesson.id, { force: true })
    return {
      ok: failures.length === 0,
      detail: failures.length ? `有 ${failures.length} 项内容未处理` : `已处理 ${rows.length} 位学生的作品和总课评`,
      failures
    }
  }

  /**
   * 远端提交“无人到课”终态收口：全员请假或旷课时直接归档，小麦免确认。
   */
  const remoteCloseNoAttendance = async (reason = '') => {
    const task = activeTask.value
    if (!task?.id) return false
    if (isLessonClosed(task.status)) {
      notify('当前课次已完成收口，无需重复操作')
      return false
    }
    if (!sessionStudents.value.length) {
      notify('当前班级没有可用学生名单，不能按无人到课归档', 'warning')
      return false
    }
    if (sessionStudents.value.some((row) => !isAttendanceMarked(row))) {
      notify('仍有学生未确认出勤，请先完成逐人点名', 'warning')
      return false
    }
    if (!allStudentsAbsent.value) {
      notify('当前仍有到课学生，请按常规课后交付流程归档', 'warning')
      return false
    }
    const latest = await fetchLatestLessonRecord(task.id)
    if (!latest) {
      notify('课次状态刷新失败，请重试', 'error')
      return false
    }
    if (isLessonClosed(latest.status)) {
      await refreshRemoteLesson(task.id, { force: true })
      return true
    }
    const normalizedReason = String(reason || '').trim()
    const result = await runRemote('正在按无人到课归档...', () => api.lessons.closeNoAttendance(
      task.id,
      { version: latest.version, reason: normalizedReason || undefined },
      createIdempotencyKey(`no-attendance-close:${task.id}`)
    ))
    if (!result) return false
    mergeLessonRecord(result)
    await Promise.all([
      refreshRemoteLesson(task.id, { force: true }),
      invalidateResource('lesson.workspace', { lessonId: task.id }),
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons'),
      invalidateResource('supervision'),
      invalidateResource('todos'),
      invalidateResource('workbench.summary')
    ])
    notify('本节课已按无人到课归档', 'success')
    return true
  }

  const remoteArchiveAll = async () => {
    if (archiveRunState.phase === 'running') return false
    const requestedTask = activeTask.value
    if (!requestedTask?.id) return false
    if (hasActiveFileUploads.value) {
      notify('文件仍在上传，请等待完成后再归档')
      return false
    }
    if (allStudentsAbsent.value && !isLessonClosed(requestedTask.status)) {
      return remoteCloseNoAttendance()
    }

    const preparation = await ensureLessonProcessingForArchive(requestedTask)
    if (preparation?.kind === 'ALREADY_COMPLETED') {
      closeArchiveRun()
      return true
    }

    resetArchiveRun()
    let task = null

    const lessonStatus = await runArchiveStep('lessonStatus', async () => {
      return preparation?.kind === 'READY'
        ? { ok: true, value: preparation.lesson, detail: '已确认课次处于处理中' }
        : { ok: false, detail: preparation?.detail || lastArchiveGuardMessage || '课次状态未进入处理中，请重试' }
    }, '课次状态未进入处理中，请重试')
    if (!lessonStatus.ok) {
      stopArchiveRun('blocked', lessonStatus.detail)
      return false
    }
    task = lessonStatus.value

    const studentDelivery = await runArchiveStep('studentDelivery', async () => {
      if (!(await flushStudentDrafts(task.id)) || !(await flushTotalFeedback())) {
        const failures = attendingRows.value
          .filter((row) => studentDraftStatusFor(row) === 'ERROR')
          .map((row) => ({ studentName: archiveRowName(row), reason: studentDraftErrorFor(row) || '自动保存失败' }))
        if (totalFeedbackDraftStatusFor() === 'ERROR') failures.push({ studentName: '本课次总课评', reason: totalFeedbackDraftErrorFor() || '总课评自动保存失败' })
        return { ok: false, detail: '仍有内容未保存', failures }
      }
      const workspace = await refreshRemoteLesson(task.id, { force: true })
      if (!workspace) return { ok: false, detail: '学生内容刷新失败，请重试' }
      const failures = attendingRows.value.flatMap((row) => studentDeliveryFailuresFor(row).map((reason) => ({
        studentName: archiveRowName(row),
        reason
      })))
      return failures.length
        ? { ok: false, detail: `有 ${failures.length} 位学生的内容未完成`, failures }
        : { ok: true, detail: `已检查 ${attendingRows.value.length} 位到课学生` }
    }, '学生内容未完成')
    if (!studentDelivery.ok) {
      stopArchiveRun('blocked', studentDelivery.detail)
      return false
    }

    const deliveryConfirm = await runArchiveStep('deliveryConfirm', () => confirmDeliveryBeforeArchive(task), '作品或总课评处理失败')
    if (!deliveryConfirm.ok) {
      stopArchiveRun('error', deliveryConfirm.detail)
      return false
    }

    const parentTouch = await runArchiveStep('parentTouch', async () => {
      if (!(await flushParentSendChecks(task.id, { notifyOnError: true }))) {
        return { ok: false, detail: '发送确认保存失败，请重试' }
      }
      const checklist = sameId(parentSendChecklist.value.lessonId, task.id)
        ? parentSendChecklist.value
        : await remoteLoadParentSendChecklist()
      if (!checklist) return { ok: false, detail: '微信发送清单读取失败' }
      const missing = attendingRows.value.filter((row) => !parentSendCheckFor(row)?.checked)
      if (missing.length) return { ok: false, detail: `还有 ${missing.length} 位学生未确认微信发送` }
      return { ok: true, detail: '所有到课学生均已确认微信发送' }
    }, '仍有到课学生未确认微信发送')
    if (!parentTouch.ok) {
      stopArchiveRun('error', parentTouch.detail)
      return false
    }

    const wheatStep = await runArchiveStep('wheatTrace', async () => {
      const wheat = activeWorkspace.value.archiveChecklist?.wheatTrace
      return wheat?.status === '已确认'
        ? { ok: true, detail: '已确认在小麦完成本节课消课' }
        : { ok: false, detail: '请先在小麦完成消课，再返回当前页面确认' }
    }, '请先在小麦完成消课，再返回当前页面确认')
    if (!wheatStep.ok) {
      stopArchiveRun('error', wheatStep.detail)
      return false
    }

    const archiveExtras = await runArchiveStep('archiveExtras', async () => {
      const effect = activeWorkspace.value.teacherEffect
      const cloudTarget = selectedArchiveTargets.value.find((id) => String(id).startsWith('cloud:'))
      const hasCloudBatch = Boolean(activeWorkspace.value.cloudBatch?.batchId)
      if (!cloudArchiveRule.required && !cloudTarget && !hasCloudBatch && !effect?.id) {
        return { ok: true, skipped: true, detail: '未配置网盘或老师课效图，已跳过' }
      }
      const effectStatus = String(effect?.status || '').toUpperCase()
      if (effect?.id && ['QUEUED', 'GENERATING', 'RUNNING'].includes(effectStatus)) return { ok: false, detail: '老师课效图正在生成，请完成后重试' }
      if (effect?.id && ['FAILED', 'CANCELED'].includes(effectStatus)) return { ok: false, detail: '老师课效图生成失败，请先重试或跳过' }
      if (effect?.id && ['PENDING', 'DRAFT'].includes(effectStatus) && !cloudTarget && !cloudArchiveRule.required && !hasCloudBatch) {
        return { ok: false, detail: '老师课效图尚未生成，请完成配置或跳过后重试' }
      }
      if (effect?.id && ['GENERATED', 'CONFIRMED', 'SKIPPED'].includes(effectStatus) && !cloudTarget && !cloudArchiveRule.required && !hasCloudBatch) {
        return { ok: true, detail: '老师课效图已准备' }
      }
      const providerConfigId = cloudTarget ? String(cloudTarget).replace(/^cloud:/, '') : null
      const cloudBatch = await ensureCloudArchiveBatch(task.id, { waitForCompletion: false, providerConfigId })
      if (!cloudBatch) return { ok: false, detail: '网盘归档未能开始' }
      selectCloudArchiveProvider(cloudBatch.providerConfigId)
      if (!cloudBatchTerminal(cloudBatch)) {
        const watcher = watchCloudArchiveBatch(cloudBatch.batchId || cloudBatch.id, task.id)
        const completed = await watcher.promise
        if (!completed || !['SUCCEEDED'].includes(String(completed.status).toUpperCase()) || cloudBatchIsWorking(completed)) {
          return { ok: false, detail: completed?.failureSummary || '网盘归档尚未完成' }
        }
      }
      return { ok: true, detail: '网盘归档已完成' }
    }, '网盘或老师课效归档未完成')
    if (!archiveExtras.ok) {
      stopArchiveRun('error', archiveExtras.detail)
      return false
    }

    const completionStep = await runArchiveStep('completionCheck', async () => {
      // 归档检查依赖 homework_tasks。即使定时自动保存尚未到点，也要在检查前把当前状态落库。
      const homeworkSaved = await saveShareDraftNow(activeWorkspace.value, task.id, {
        reason: '归档前自动保存课后任务',
        force: true,
        silent: true,
        notifyOnError: false
      })
      if (!homeworkSaved) {
        return { ok: false, detail: `课后任务自动保存失败：${shareDraftFailureMessageFor(activeWorkspace.value)}` }
      }
      const completion = await runRemote('正在检查...', () => api.lessons.completion(task.id))
      if (!completion) return { ok: false, detail: '检查失败，请重试' }
      if (!completion.passed) {
        const failures = (completion.items || [])
          .filter((item) => item.blocking && !item.passed)
          .map((item) => ({ studentName: '归档检查', reason: item.message }))
        return { ok: false, detail: failures.map((item) => item.reason).join('、') || '暂不能完成，请先处理未完成项', failures, completion }
      }
      return { ok: true, value: completion, detail: '检查通过' }
    }, '暂不能完成，请先处理未完成项')
    if (!completionStep.ok) {
      stopArchiveRun('blocked', completionStep.detail)
      return false
    }

    const commit = await runArchiveStep('archiveCommit', async () => {
      const completion = completionStep.value
      const result = await runRemote(
        '正在完成本节归档...',
        () => api.lessons.archiveCommit(task.id, { version: completion.lessonVersion ?? task.version }, createIdempotencyKey(`archive-commit:${task.id}`)),
        ''
      )
      return result ? { ok: true, detail: '本节课已完成归档' } : { ok: false, detail: '完成归档失败，请重试' }
    }, '完成归档失败，请重试')
    if (!commit.ok) {
      stopArchiveRun('error', commit.detail)
      return false
    }
    await Promise.all([
      invalidateResource('lesson.workspace', { lessonId: task.id }),
      invalidateResource('archive.records'),
      invalidateResource('lessons.today'),
      invalidateResource('inbox-lessons'),
      invalidateResource('pending-reviews'),
      invalidateResource('touch-tasks'),
      invalidateResource('cloud-archive-todos'),
      invalidateResource('workbench.summary')
    ])
    archiveRunState.currentKey = 'archiveCommit'
    archiveRunState.phase = 'success'
    archiveRunState.successMessage = '本节课已完成归档'
    archiveRunCloseTimer = setTimeout(() => {
      archiveRunCloseTimer = null
      closeArchiveRun()
    }, 1000)
    return true
  }

  const apiStudentStatus = (value) => ({
    在读: 'ENROLLED', ACTIVE: 'ENROLLED', ENROLLED: 'ENROLLED',
    停课: 'DISABLED', SUSPENDED: 'DISABLED', DISABLED: 'DISABLED',
    请假: 'ON_LEAVE', LEAVE: 'ON_LEAVE', ON_LEAVE: 'ON_LEAVE',
    退费: 'GRADUATED', REFUNDED: 'GRADUATED', GRADUATED: 'GRADUATED'
  }[value] || value || 'ENROLLED')
  const apiEnabledStatus = (value) => ({ 启用: 'ENABLED', 停用: 'DISABLED' }[value] || value || 'ENABLED')
  const apiClassStatus = (value) => ({ 筹备中: 'PREPARING', 开班中: 'ACTIVE', 停课: 'SUSPENDED', 结课: 'CLOSED' }[value] || value || 'PREPARING')
  const apiExtraTaskStatus = (value) => ({
    待发布: 'DRAFT',
    已发布: 'PUBLISHED',
    进行中: 'IN_PROGRESS',
    待归档: 'PENDING_ARCHIVE',
    已归档: 'ARCHIVED',
    已取消: 'CANCELED'
  }[value] || value || 'DRAFT')

  const remoteAddLesson = async (payload) => {
    const idempotencyKey = payload.idempotencyKey || createIdempotencyKey('lesson-create')
    const result = await runRemote('正在创建课次...', () => api.lessons.create({
      temporary: Boolean(payload.temporary),
      classId: payload.temporary ? undefined : (payload.classId ? String(payload.classId) : undefined),
      teacherId: payload.teacherId ? String(payload.teacherId) : undefined,
      courseCategoryId: payload.courseCategoryId ? String(payload.courseCategoryId) : undefined,
      courseId: payload.courseId ? String(payload.courseId) : undefined,
      dateValue: payload.dateValue,
      startTime: String(payload.startTime || '').slice(0, 5),
      endTime: String(payload.endTime || '').slice(0, 5),
      lessonType: toApiLessonType(payload.lessonType || '其他'),
      topic: payload.topic?.trim() || undefined,
      studentIds: payload.temporary ? (payload.studentIds || []).map((id) => String(id)) : undefined
    }, idempotencyKey), '')
    if (!result) return null
    await Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons'),
      invalidateResource('workbench.summary')
    ])
    if (result.classId) {
      try {
        const classValue = mapClass(await api.master.class(result.classId))
        const classIndex = classes.findIndex((item) => sameId(item.id, classValue.id))
        if (classIndex >= 0) classes.splice(classIndex, 1, classValue)
        else classes.unshift(classValue)
      } catch {
        // The lesson itself is already created; the next page refresh will
        // repopulate the generated temporary class.
      }
    }
    const lesson = mapLesson(result)
    // The cache invalidations above refresh today's lessons before this
    // response is merged. The newly created lesson may therefore already be
    // present in tasks; upsert it instead of blindly inserting a second row.
    const existingTaskIndex = tasks.findIndex((item) => sameId(item.id, lesson.id))
    const isTodayLesson = lesson.dateValue === localTodayValue()
    if (isTodayLesson) {
      if (existingTaskIndex >= 0) {
        tasks.splice(existingTaskIndex, 1, { ...tasks[existingTaskIndex], ...lesson })
      } else {
        tasks.unshift(lesson)
      }
      activeTaskId.value = lesson.id
      await loadLessonWorkspace(lesson.id)
    } else if (existingTaskIndex >= 0) {
      // 手动创建未来课次时，不能把它留在今日任务缓存中。
      tasks.splice(existingTaskIndex, 1)
    }
    return lesson
  }

  const remoteUpdateLesson = async (lessonId, payload = {}) => {
    const current = lessonForInboxId(lessonId)
    if (!current?.id) {
      notify('操作未完成')
      return null
    }
    // 显式区分"未传字段沿用原值"和"主动清空关联课程/课程资料"
    const hasCourseCategory = Object.prototype.hasOwnProperty.call(payload, 'courseCategoryId')
    const hasCourse = Object.prototype.hasOwnProperty.call(payload, 'courseId')
    const nextCourseCategoryId = hasCourseCategory
      ? (payload.courseCategoryId ? String(payload.courseCategoryId) : undefined)
      : (current.courseCategoryId ? String(current.courseCategoryId) : undefined)
    const nextCourseId = hasCourse
      ? (payload.courseId ? String(payload.courseId) : undefined)
      : (current.courseId ? String(current.courseId) : undefined)
    const result = await runRemote('正在保存课次...', () => api.lessons.update(current.id, {
      teacherId: payload.teacherId ? String(payload.teacherId) : (current.teacherId ? String(current.teacherId) : undefined),
      courseCategoryId: nextCourseCategoryId,
      clearCourseCategory: Boolean(payload.clearCourseCategory || (hasCourseCategory && !payload.courseCategoryId)),
      courseId: nextCourseId,
      clearCourse: Boolean(payload.clearCourse || (hasCourse && !payload.courseId)),
      dateValue: payload.dateValue || current.dateValue,
      startTime: String(payload.startTime || current.startTime || current.time || '').slice(0, 5),
      endTime: payload.endTime ? String(payload.endTime).slice(0, 5) : undefined,
      lessonType: toApiLessonType(payload.lessonType || current.lessonType || '其他'),
      topic: typeof payload.topic === 'string' ? payload.topic.trim() || undefined : current.topic || undefined,
      version: Number(payload.version ?? current.version ?? 0)
    }), '', () => Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons')
    ]))
    if (!result) return null
    const lesson = mergeLessonRecord(result)
    await Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons'),
      invalidateResource('workbench.summary')
    ])
    if (sameId(activeTaskId.value, lesson.id)) {
      await loadLessonWorkspace(lesson.id, { force: true })
    }
    return lesson
  }

  const remoteDeleteLesson = async (lessonId, version) => {
    const current = lessonForInboxId(lessonId)
    if (!current?.id) {
      notify('操作未完成')
      return false
    }
    const key = String(current.id)
    const deleted = await runRemoteVoid('正在删除课次...',
      () => api.lessons.remove(current.id, Number(version ?? current.version ?? 0)),
      '',
      () => Promise.all([
        invalidateResource('lessons.today'),
        invalidateResource('lessons.schedule'),
        invalidateResource('inbox-lessons')
      ]))
    if (!deleted) return false

    ;[tasks, inboxLessons, scheduleLessons].forEach((collection) => {
      for (let index = collection.length - 1; index >= 0; index -= 1) {
        if (sameId(collection[index]?.id, current.id)) collection.splice(index, 1)
      }
    })
    lessonWorkspaceControllers.get(key)?.abort()
    lessonWorkspaceControllers.delete(key)
    lessonWorkspacePromises.delete(key)
    lessonWorkspaceEpochs.delete(key)
    lessonWorkspaceLoaded.delete(key)
    lessonStartPromises.delete(key)
    const shareDraftTimer = shareDraftSaveTimers.get(key)
    if (shareDraftTimer) clearTimeout(shareDraftTimer)
    shareDraftSaveTimers.delete(key)
    shareDraftSaveChains.delete(key)
    delete lessonWorkspaces[key]
    if (sameId(activeTaskId.value, current.id)) {
      activeTaskId.value = null
      selectedTaskSnapshot.value = null
    }
    await Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons'),
      invalidateResource('todos'),
      invalidateResource('touch-tasks'),
      invalidateResource('cloud-archive-todos'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const syncStudentClassMembership = async (studentId, targetClassId) => {
    const affectedClasses = classes.filter((klass) =>
      klass.studentIds?.some((memberId) => sameId(memberId, studentId)) || sameId(klass.id, targetClassId)
    )
    for (const klass of affectedClasses) {
      const shouldContain = Boolean(targetClassId) && sameId(klass.id, targetClassId)
      const nextStudentIds = [...new Set([
        ...(klass.studentIds || []).filter((memberId) => shouldContain || !sameId(memberId, studentId)),
        ...(shouldContain ? [studentId] : [])
      ].map(String))]
      const previousStudentIds = (klass.studentIds || []).map(String)
      if (nextStudentIds.length === previousStudentIds.length && nextStudentIds.every((memberId) => previousStudentIds.includes(memberId))) continue
      const saved = await api.master.updateClass(klass.id, {
        classTypeId: klass.classTypeId ? String(klass.classTypeId) : undefined,
        teacherId: klass.teacherId ? String(klass.teacherId) : undefined,
        courseCategoryId: klass.courseCategoryId ? String(klass.courseCategoryId) : undefined,
        name: klass.name,
        status: apiClassStatus(klass.status),
        studentIds: nextStudentIds
      })
      const mapped = mapClass(saved)
      const index = classes.findIndex((item) => sameId(item.id, klass.id))
      if (index >= 0) classes.splice(index, 1, mapped)
    }
    return classes
  }

  const remoteAddStudent = async (payload) => {
    const result = await runRemote('正在创建学生...', async () => {
      const saved = await api.master.createStudent({
        externalId: payload.externalId || undefined, name: payload.name, nickname: payload.nickname || undefined, age: Number(payload.age) || undefined,
        parentName: payload.parent || payload.parentName || undefined, parentPhone: payload.phone || payload.parentPhone || undefined,
        status: apiStudentStatus(payload.status), note: payload.note || undefined
      })
      const student = mapStudent(saved)
      if (payload.classId !== undefined && payload.classId !== '') {
        await syncStudentClassMembership(student.id, payload.classId)
        const assigned = classes.filter((klass) => klass.studentIds?.some((memberId) => sameId(memberId, student.id))).map((klass) => klass.id)
        student.classIds = assigned
        student.classId = assigned[0] || null
      }
      return student
    }, '', () => Promise.all([invalidateResource('students'), invalidateResource('classes')]))
    if (!result) return null
    prependOrReplaceRecord(students, result)
    return result
  }

  const remoteUpdateStudent = async (studentId, payload) => {
    const current = masterRecordFor('students', studentId)
    if (!current) {
      notify('操作未完成')
      return null
    }
    const result = await runRemote('正在保存学生...', async () => {
      const saved = await api.master.updateStudent(studentId, {
        externalId: payload.externalId || undefined, name: payload.name, nickname: payload.nickname || undefined, age: Number(payload.age) || undefined,
        parentName: payload.parent || payload.parentName || undefined, parentPhone: payload.phone || payload.parentPhone || undefined,
        status: apiStudentStatus(payload.status), note: payload.note || undefined, version: current.version
      })
      const student = mapStudent(saved)
      if (Object.prototype.hasOwnProperty.call(payload, 'classId')) {
        await syncStudentClassMembership(studentId, payload.classId || null)
        const assigned = classes.filter((klass) => klass.studentIds?.some((memberId) => sameId(memberId, studentId))).map((klass) => klass.id)
        student.classIds = assigned
        student.classId = assigned[0] || null
      }
      return student
    }, '', () => Promise.all([invalidateResource('students'), invalidateResource('classes')]))
    if (!result) return null
    const index = students.findIndex((item) => sameId(item.id, studentId))
    if (index >= 0) students.splice(index, 1, result)
    const directoryIndex = directoryPages.students.items.findIndex((item) => sameId(item.id, studentId))
    if (directoryIndex >= 0) directoryPages.students.items.splice(directoryIndex, 1, result)
    return result
  }

  const remoteUpdateStudentAvatar = async (studentId, file = null) => {
    if (!studentId) return null
    const result = await runRemote(file ? '正在上传学生头像...' : '正在移除学生头像...', async () => {
      let saved
      if (file) {
        const uploaded = await uploadFileRequest(file, 'student-avatar', { validationProfile: 'STANDARD' })
        if (!uploaded?.id) throw new Error('头像上传未完成')
        saved = await api.master.updateStudentAvatar(studentId, { fileId: String(uploaded.id) })
      } else {
        saved = await api.master.removeStudentAvatar(studentId)
      }
      return mapStudent(saved)
    }, '')
    if (!result) return null
    mergeStudentCatalogEntry(result)
    const directoryIndex = directoryPages.students.items.findIndex((item) => sameId(item.id, studentId))
    if (directoryIndex >= 0) directoryPages.students.items.splice(directoryIndex, 1, { ...directoryPages.students.items[directoryIndex], ...result })
    return result
  }

  const studentProfileFor = (studentId) => {
    const entry = studentProfiles[String(studentId)]
    if (!entry) return null
    return {
      ...entry,
      valueMap: { ...(entry.valueMap || {}) }
    }
  }

  const studentProfileFieldFor = (fieldKey) => {
    const apiKey = profileApiKey(fieldKey)
    return studentProfileFields.find((field) => field.fieldKey === apiKey || field.fieldKey === fieldKey) || null
  }

  const remoteLoadStudentProfile = async (studentId) => {
    if (!studentId) return null
    try {
      const result = await api.m6.profile(studentId)
      const fields = (result?.fields || []).map(mapProfileField)
      const values = (result?.values || []).map(mapProfileValue)
      const mergedFields = [...studentProfileFields]
      fields.forEach((field) => {
        const index = mergedFields.findIndex((item) => sameId(item.id, field.id))
        if (index >= 0) mergedFields.splice(index, 1, field)
        else mergedFields.push(field)
      })
      mergedFields.sort((left, right) => Number(left.displayOrder || 0) - Number(right.displayOrder || 0))
      replaceReactive(studentProfileFields, mergedFields)
      studentProfiles[String(studentId)] = {
        studentId: studentId,
        fields,
        values,
        valueMap: Object.fromEntries(values.map((value) => [profileUiKey(value.fieldKey), value.value ?? '']))
      }
      return studentProfiles[String(studentId)]
    } catch (error) {
      notify(remoteErrorMessage(error, '学生 CRM 档案加载失败'), 'error')
      return null
    }
  }

  const remoteLoadStudentProfileAudits = async (studentId, params = {}) => {
    if (!studentId) return []
    try {
      const result = await api.m6.profileAudits(studentId, params)
      const rows = (result?.items || []).map(mapProfileAudit)
      studentProfileAudits[String(studentId)] = { ...result, items: rows }
      return rows
    } catch (error) {
      notify(remoteErrorMessage(error, '学生 CRM 档案审计加载失败'), 'error')
      return []
    }
  }

  const remoteSaveStudentProfile = async (studentId, payload = {}) => {
    if (!studentId) return false
    let entry = studentProfiles[String(studentId)]
    if (!entry) entry = await remoteLoadStudentProfile(studentId)
    const fields = (entry?.fields?.length ? entry.fields : studentProfileFields).filter((field) => field.id)
    if (!fields.length) {
      notify('当前账号暂无可保存的 CRM 档案字段')
      return true
    }
    const existingValues = new Map((entry?.values || []).map((value) => [String(value.fieldId), value]))
    const requests = fields.map((field) => {
      const uiKey = profileUiKey(field.fieldKey)
      const rawValue = Object.prototype.hasOwnProperty.call(payload, uiKey) ? payload[uiKey] : payload[field.fieldKey]
      const current = existingValues.get(String(field.id))
      return {
        fieldId: String(field.id),
        value: rawValue === undefined || rawValue === null || String(rawValue).trim() === '' ? null : String(rawValue).trim(),
        ...(current ? { version: String(current.version) } : {})
      }
    })
    const processingToken = beginProcessing('正在保存学生 CRM 档案...')
    try {
      await api.m6.saveProfileValues(studentId, requests)
      await remoteLoadStudentProfile(studentId)
      notify('已保存')
      return true
    } catch (error) {
      notify(remoteErrorMessage(error, '学生 CRM 档案保存失败'), 'error')
      return false
    } finally {
      endProcessing(processingToken)
    }
  }

  const remoteLoadCommunicationRecords = async (studentId) => {
    try {
      const result = await api.m6.communications(studentId)
      const rows = result?.items || result || []
      replaceReactive(communicationRecords, [...communicationRecords.filter((item) => !sameId(item.studentId, studentId)), ...rows.map((item) => ({
        ...item,
        id: fromApiId(item.id),
        studentId: fromApiId(item.studentId),
        recordedBy: fromApiId(item.recordedBy),
        createdBy: fromApiId(item.createdBy),
        updatedBy: fromApiId(item.updatedBy),
        recordedAt: displayDateTime(item.recordedAt),
        version: Number(item.version || 0)
      }))])
      return rows
    } catch (error) {
      notify(remoteErrorMessage(error, '沟通记录加载失败'), 'error')
      return []
    }
  }

  const remoteAddCommunicationRecord = async (payload) => {
    const result = await runRemote('正在新增沟通记录...', () => api.m6.createCommunication(payload.studentId, {
      contactPerson: payload.contactPerson || undefined, contactRole: payload.contactRole || undefined, contactMethod: payload.contactMethod,
      content: payload.content, followUpAction: payload.followUpAction || undefined, recordedAt: payload.recordedAt ? new Date(payload.recordedAt).toISOString() : undefined
    }), '', () => remoteLoadCommunicationRecords(payload.studentId))
    if (!result) return null
    await remoteLoadCommunicationRecords(payload.studentId)
    return result
  }

  const remoteUpdateCommunicationRecord = async (recordId, payload) => {
    const current = communicationRecords.find((item) => sameId(item.id, recordId))
    const result = await runRemote('正在保存沟通记录...', () => api.m6.updateCommunication(recordId, {
      contactPerson: payload.contactPerson || undefined, contactRole: payload.contactRole || undefined, contactMethod: payload.contactMethod,
      content: payload.content, followUpAction: payload.followUpAction || undefined, recordedAt: payload.recordedAt ? new Date(payload.recordedAt).toISOString() : undefined,
      version: current?.version || 0
    }), '', () => remoteLoadCommunicationRecords(payload.studentId || current?.studentId))
    if (!result) return null
    await remoteLoadCommunicationRecords(payload.studentId || current?.studentId)
    return result
  }

  const remoteDeleteCommunicationRecord = async (recordId) => {
    const current = communicationRecords.find((item) => sameId(item.id, recordId))
    if (!current) return null
    const success = await runRemoteVoid('正在删除沟通记录...', () => api.m6.deleteCommunication(recordId, current.version), '', () => remoteLoadCommunicationRecords(current.studentId))
    if (!success) return null
    await remoteLoadCommunicationRecords(current.studentId)
    return current
  }

  const remoteAddClass = async (payload) => {
    const result = await runRemote('正在创建班级...', () => api.master.createClass({
      classTypeId: payload.classTypeId ? String(payload.classTypeId) : undefined, teacherId: payload.teacherId ? String(payload.teacherId) : undefined,
      courseCategoryId: payload.courseCategoryId ? String(payload.courseCategoryId) : undefined, name: payload.name,
      status: apiClassStatus(payload.status), studentIds: (payload.studentIds || []).map(String),
      scheduleSlots: (payload.scheduleSlots || []).map((slot) => ({
        id: slot.id ? String(slot.id) : undefined, weekday: Number(slot.weekday), startTime: slot.startTime || undefined,
        endTime: slot.endTime || undefined
      }))
    }), '', () => invalidateResource('classes'))
    if (!result) return null
    const klass = mapClass(result)
    prependOrReplaceRecord(classes, klass)
    return klass
  }

  const remoteUpdateClass = async (classId, payload) => {
    const current = masterRecordFor('classes', classId)
    if (!current) {
      notify('操作未完成')
      return null
    }
    const currentScheduleSlots = Array.isArray(current.scheduleSlots) ? current.scheduleSlots : []
    const nextScheduleSlots = Array.isArray(payload.scheduleSlots) ? payload.scheduleSlots : []
    const scheduleSignature = (slots) => JSON.stringify((slots || []).map((slot) => ({
      id: slot.id ? String(slot.id) : '',
      weekday: Number(slot.weekday || 0),
      startTime: slot.startTime || '',
      endTime: slot.endTime || ''
    })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))))
    const nextScheduleText = payload.scheduleText !== undefined ? payload.scheduleText : current.scheduleText
    const scheduleChanged = scheduleSignature(currentScheduleSlots) !== scheduleSignature(nextScheduleSlots)
      || String(current.scheduleText || '') !== String(nextScheduleText || '')
    const body = {
      classTypeId: payload.classTypeId ? String(payload.classTypeId) : undefined, teacherId: payload.teacherId ? String(payload.teacherId) : undefined,
      courseCategoryId: payload.courseCategoryId ? String(payload.courseCategoryId) : undefined, name: payload.name,
      status: apiClassStatus(payload.status), studentIds: (payload.studentIds || []).map(String)
    }
    if (scheduleChanged) {
      body.scheduleText = String(nextScheduleText || '').trim() || undefined
      body.scheduleSlots = nextScheduleSlots.map((slot) => ({
        id: slot.id ? String(slot.id) : undefined, weekday: Number(slot.weekday), startTime: slot.startTime || undefined,
        endTime: slot.endTime || undefined
      }))
    }
    const result = await runRemote('正在保存班级...', () => api.master.updateClass(classId, body), '', () => invalidateResource('classes'))
    if (!result) return null
    const klass = mapClass(result)
    const index = classes.findIndex((item) => sameId(item.id, classId))
    if (index >= 0) classes.splice(index, 1, klass)
    const directoryIndex = directoryPages.classes.items.findIndex((item) => sameId(item.id, classId))
    if (directoryIndex >= 0) directoryPages.classes.items.splice(directoryIndex, 1, klass)
    return klass
  }

  const previewLessonGeneration = async (classId, payload) => runRemote('正在预览固定课次...',
    () => api.master.previewLessonGeneration(classId, {
      dateFrom: payload.dateFrom, dateTo: payload.dateTo, lessonType: payload.lessonType || 'PAID'
    }))

  const generateLessonGeneration = async (classId, payload) => {
    const result = await runRemote('正在生成固定课次...', () => api.master.generateLessonGeneration(classId, {
      dateFrom: payload.dateFrom, dateTo: payload.dateTo, lessonType: payload.lessonType || 'PAID'
    }, createIdempotencyKey(`class-lesson-generation:${classId}:${payload.dateFrom}:${payload.dateTo}:${payload.lessonType || 'PAID'}`)), '')
    if (!result) return null
    await Promise.all([
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons'),
      invalidateResource('workbench.summary'),
      invalidateResource('todos'),
      invalidateResource('classes')
    ])
    return result
  }

  // 新增班级关联课程类别（课包），后端默认追加到末尾，前端同步保持末尾顺序。
  const remoteAddCourseCategory = async (payload) => {
    const result = await runRemote('正在创建关联课程...', () => api.master.createCourseCategory({
      name: String(payload?.name || '').trim()
    }), '', () => invalidateResource('courseCategories'))
    if (!result) return null
    const category = mapCourseCategory(result)
    const existingIndex = courseCategories.findIndex((item) => sameId(item.id, category.id))
    if (existingIndex >= 0) courseCategories.splice(existingIndex, 1, category)
    else courseCategories.push(category)
    return category
  }

  // 调整当前校区关联课程展示顺序并同步全局缓存与列表。
  const remoteReorderCourseCategories = async (orderedIds = []) => {
    const ids = orderedIds.map((item) => String(item)).filter(Boolean)
    if (!ids.length) return null
    const result = await runRemote('正在保存排序...', () => api.master.reorderCourseCategories({ ids }), '', () => invalidateResource('courseCategories'))
    if (!Array.isArray(result)) return null
    const mapped = result.map(mapCourseCategory)
    replaceReactive(courseCategories, mapped)
    directoryPages.courseCategories.items = mapped.slice(0, directoryPages.courseCategories.pageSize || 20)
    directoryPages.courseCategories.total = mapped.length
    return mapped
  }

  // 编辑班级关联课程类别（课包）
  const remoteUpdateCourseCategory = async (categoryId, payload) => {
    const current = masterRecordFor('courseCategories', categoryId)
    if (!current) {
      notify('操作未完成')
      return null
    }
    const result = await runRemote('正在保存关联课程...', () => api.master.updateCourseCategory(categoryId, {
      name: String(payload?.name || '').trim(),
      status: apiEnabledStatus(payload.status),
      version: current?.version || 0
    }), '', () => invalidateResource('courseCategories'))
    if (!result) return null
    const category = mapCourseCategory(result)
    const index = courseCategories.findIndex((item) => sameId(item.id, categoryId))
    if (index >= 0) courseCategories.splice(index, 1, category)
    const directoryIndex = directoryPages.courseCategories.items.findIndex((item) => sameId(item.id, categoryId))
    if (directoryIndex >= 0) directoryPages.courseCategories.items.splice(directoryIndex, 1, category)
    return category
  }

  const remoteAddCourse = async (payload) => {
    const result = await runRemote('正在创建课程资料...', () => api.master.createCourse({ title: payload.title, ageRange: payload.age || payload.ageRange || '', teachingGoal: payload.goal || payload.teachingGoal || '', materials: payload.materials || '', referenceText: payload.reference || payload.referenceText || '' }), '', () => invalidateResource('courses'))
    if (!result) return null
    const course = mapCourse(result)
    prependOrReplaceRecord(courses, course)
    return course
  }

  const remoteUpdateCourse = async (courseId, payload) => {
    const current = masterRecordFor('courses', courseId)
    if (!current) {
      notify('操作未完成')
      return null
    }
    const result = await runRemote('正在保存课程资料...', () => api.master.updateCourse(courseId, {
      title: payload.title, ageRange: payload.age || payload.ageRange || '', teachingGoal: payload.goal || payload.teachingGoal || '', materials: payload.materials || '', referenceText: payload.reference || payload.referenceText || '', status: apiEnabledStatus(payload.status), version: current?.version || 0
    }), '', () => invalidateResource('courses'))
    if (!result) return null
    const course = mapCourse(result)
    const index = courses.findIndex((item) => sameId(item.id, courseId))
    if (index >= 0) courses.splice(index, 1, course)
    const directoryIndex = directoryPages.courses.items.findIndex((item) => sameId(item.id, courseId))
    if (directoryIndex >= 0) directoryPages.courses.items.splice(directoryIndex, 1, course)
    return course
  }

  const remoteAddExternalLink = async (payload) => {
    const courseId = payload.courseId !== undefined ? payload.courseId : payload.courseIds?.[0]
    const result = await runRemote('正在创建学习资源...', () => api.master.createExternalLink({ courseId: courseId ? String(courseId) : undefined, title: payload.title, url: payload.url, note: payload.note || undefined }), '', () => invalidateResource('externalLinks'))
    if (!result) return null
    const link = mapExternalLink(result)
    prependOrReplaceRecord(externalLinks, link)
    return link
  }

  const remoteUpdateExternalLink = async (linkId, payload) => {
    const current = externalLinks.find((item) => sameId(item.id, linkId))
      || directoryPages.externalLinks.items.find((item) => sameId(item.id, linkId))
    if (!current) {
      notify('操作未完成')
      return null
    }
    const courseId = payload.courseId !== undefined ? payload.courseId : payload.courseIds?.[0]
    const result = await runRemote('正在保存学习资源...', () => api.master.updateExternalLink(linkId, {
      courseId: courseId ? String(courseId) : undefined, title: payload.title, url: payload.url, note: payload.note || undefined, status: apiEnabledStatus(payload.status), version: current?.version || 0
    }), '', () => invalidateResource('externalLinks'))
    if (!result) return null
    const link = mapExternalLink(result)
    const index = externalLinks.findIndex((item) => sameId(item.id, linkId))
    if (index >= 0) externalLinks.splice(index, 1, link)
    const directoryIndex = directoryPages.externalLinks.items.findIndex((item) => sameId(item.id, linkId))
    if (directoryIndex >= 0) directoryPages.externalLinks.items.splice(directoryIndex, 1, link)
    return link
  }

  const remoteAddTeacher = async (payload) => {
    const result = await runRemote('正在创建老师资料...', () => api.master.createTeacher({ name: payload.name, phone: payload.phone || undefined, title: payload.role || '老师', note: payload.note || '由系统设置创建', status: payload.status === '停用' ? 'DISABLED' : 'ENABLED' }), '', () => invalidateResource('teachers'))
    if (!result) return null
    const teacher = mapTeacher(result)
    prependOrReplaceRecord(teachers, teacher)
    return teacher
  }

  const remoteUpdateTeacher = async (teacherId, payload) => {
    const current = masterRecordFor('teachers', teacherId)
    if (!current) {
      notify('操作未完成')
      return null
    }
    const result = await runRemote('正在保存老师资料...', () => api.master.updateTeacher(teacherId, { name: payload.name, phone: payload.phone || undefined, title: payload.role || payload.title || '老师', note: payload.note || '', status: payload.status === '停用' ? 'DISABLED' : 'ENABLED', version: current?.version || 0 }), '', () => invalidateResource('teachers'))
    if (!result) return null
    const teacher = mapTeacher(result)
    const index = teachers.findIndex((item) => sameId(item.id, teacherId))
    if (index >= 0) teachers.splice(index, 1, teacher)
    const directoryIndex = directoryPages.teachers.items.findIndex((item) => sameId(item.id, teacherId))
    if (directoryIndex >= 0) directoryPages.teachers.items.splice(directoryIndex, 1, teacher)
    return teacher
  }

  const remoteBindTeacherAccount = async (teacherId, userId, version) => {
    const current = masterRecordFor('teachers', teacherId)
    if (!current) {
      notify('操作未完成')
      return null
    }
    const result = await runRemote('正在保存老师账号关联...', () => api.master.bindTeacherAccount(teacherId, {
      userId: userId === null || userId === undefined || userId === '' ? null : String(userId),
      version: Number(version ?? current?.version ?? 0)
    }), '', () => loadMasterData('teachers', { archiveState: masterArchiveState.teachers, force: true }))
    if (!result) return null
    const teacher = mapTeacher(result)
    const index = teachers.findIndex((item) => sameId(item.id, teacherId))
    if (index >= 0) teachers.splice(index, 1, teacher)
    if (sameId(currentTeacherProfile.value?.id, teacherId)) currentTeacherProfile.value = teacher
    return teacher
  }

  const remoteSaveTeacherSourceMapping = async (payload = {}) => {
    const sourceName = String(payload.sourceName || '').trim()
    const current = teacherSourceMappings.find((mapping) =>
      String(mapping.sourceType || '') === String(payload.sourceType || '') &&
      String(mapping.sourceName || '').replace(/\s+/g, '').toLowerCase() === sourceName.replace(/\s+/g, '').toLowerCase()
    )
    const result = await runRemote('正在保存老师来源映射...', () => api.master.saveTeacherSourceMapping({
      sourceType: payload.sourceType || 'WHEAT_EXCEL',
      sourceName,
      teacherId: String(payload.teacherId),
      version: Number(payload.version ?? current?.version ?? 0)
    }), '')
    if (!result) return null
    await loadTeacherSourceMappings()
    return result
  }

  const masterArchiveApi = {
    teachers: { archive: api.master.archiveTeacher, restore: api.master.restoreTeacher },
    students: { archive: api.master.archiveStudent, restore: api.master.restoreStudent },
    classes: { archive: api.master.archiveClass, restore: api.master.restoreClass },
    courseCategories: { archive: api.master.archiveCourseCategory, restore: api.master.restoreCourseCategory },
    courses: { archive: api.master.archiveCourse, restore: api.master.restoreCourse }
  }

  const remoteArchiveMasterData = async (entity, recordId, reason = '') => {
    const record = masterRecordFor(entity, recordId)
    const endpoint = masterArchiveApi[entity]?.archive
    if (!record || !endpoint) {
      notify('操作未完成')
      return null
    }
    const entityLabel = entity === 'teachers' ? '老师' : entity === 'students' ? '学生' : entity === 'classes' ? '班级' : entity === 'courseCategories' ? '关联课程' : '课程资料'
    const result = await runRemote(`正在归档${entityLabel}...`,
      () => endpoint(recordId, { version: Number(record.version || 0), reason: String(reason || '').trim() || undefined }),
      '')
    if (!result) return null
    await loadMasterData(entity, { archiveState: masterArchiveState[entity], force: true })
    return result
  }

  const remoteRestoreMasterData = async (entity, recordId, version) => {
    const record = masterRecordFor(entity, recordId)
    const endpoint = masterArchiveApi[entity]?.restore
    if (!record || !endpoint) {
      notify('操作未完成')
      return null
    }
    const entityLabel = entity === 'teachers' ? '老师' : entity === 'students' ? '学生' : entity === 'classes' ? '班级' : entity === 'courseCategories' ? '关联课程' : '课程资料'
    const result = await runRemote(`正在恢复${entityLabel}...`,
      () => endpoint(recordId, { version: Number(version ?? record.version ?? 0) }),
      '')
    if (!result) return null
    await loadMasterData(entity, { archiveState: masterArchiveState[entity], force: true })
    return result
  }

  const baiduProviderConfigFor = (provider = {}) => {
    const rawFrontendBaseUrl = provider.frontendBaseUrl || provider.config?.frontendBaseUrl || ''
    const rawFrontendReturnPath = provider.frontendReturnPath || provider.config?.frontendReturnPath || ''
    const rawBackendBaseUrl = provider.backendBaseUrl || provider.config?.backendBaseUrl || ''
    const frontendBaseUrl = normalizeBaiduBaseUrl(rawFrontendBaseUrl, DEFAULT_BAIDU_FRONTEND_BASE_URL)
    const directoryRule = provider.directoryRule || provider.config?.directoryRule || DEFAULT_ARCHIVE_RULE
    const filenameTemplate = provider.filenameTemplate ?? provider.config?.filenameTemplate ?? ''
    return {
      ...(provider.config || {}),
      authType: 'OAuth2',
      directoryRule,
      filenameTemplate,
      appId: provider.appId || provider.config?.appId || '',
      appKey: provider.appKey || provider.config?.appKey || '',
      secretKey: provider.secretKey || '',
      backendBaseUrl: normalizeBaiduBaseUrl(rawBackendBaseUrl, DEFAULT_BAIDU_BACKEND_BASE_URL),
      frontendBaseUrl,
      frontendReturnPath: normalizeBaiduReturnPath(rawFrontendReturnPath),
      // API 读取配置时会隐藏 SecretKey；空值表示沿用服务端已有值。
      frontendReturnUrl: frontendBaseUrl ? '' : provider.config?.frontendReturnUrl || '',
      authorizeUrl: provider.authorizeUrl || provider.config?.authorizeUrl || '',
      tokenUrl: provider.tokenUrl || provider.config?.tokenUrl || '',
      scope: provider.scope || provider.config?.scope || '',
      callbackPath: provider.callbackPath || provider.config?.callbackPath || '',
      apiBaseUrl: provider.apiBaseUrl || provider.config?.apiBaseUrl || '',
      uploadBaseUrl: provider.uploadBaseUrl || provider.config?.uploadBaseUrl || '',
      stateTtl: provider.stateTtl || provider.config?.stateTtl || 'PT10M',
      chunkSizeBytes: provider.chunkSizeBytes || provider.config?.chunkSizeBytes || 4194304,
      tokenRefreshSkew: provider.tokenRefreshSkew || provider.config?.tokenRefreshSkew || 'PT5M'
    }
  }

  const baiduProviderBodyFor = (provider = {}) => ({
    name: provider.name || '百度网盘账号',
    capabilities: provider.capabilities || [],
    config: baiduProviderConfigFor(provider),
    secretRef: null,
    status: provider.enabled ? 'ENABLED' : 'DISABLED'
  })

  const refreshProviderSettingsState = async () => {
    const [providers, groups, wecom] = await Promise.all([
      api.m5.providers(), api.m5.providerGroups(), api.wecom.configuration().catch(() => null)
    ])
    mapProviderSetting(providers?.items || providers || [])
    if (groups) mapProviderGroups(groups)
    mapWecomConfiguration(wecom)
    return providerGroups
  }

  const mappedProviderById = (providerId) => allMappedProviders().find((provider) => sameId(provider.id, providerId)) || null

  const remoteCreateBaiduProvider = async (provider) => {
    const saved = await runRemote('正在创建百度网盘账号配置...', () => api.m5.createProvider({
      scopeType: 'ORGANIZATION',
      providerType: 'BAIDU_NETDISK',
      ...baiduProviderBodyFor(provider)
    }), '', () => refreshProviderSettingsState())
    if (!saved) return null
    await refreshProviderSettingsState()
    notify('已保存')
    return mappedProviderById(saved.id)
  }

  const remoteUpdateBaiduProvider = async (provider) => {
    if (!provider?.id || String(provider.id).startsWith('provider-')) return remoteCreateBaiduProvider(provider)
    const saved = await runRemote('正在保存百度网盘账号配置...', () => api.m5.updateProvider(provider.id,
      baiduProviderBodyFor(provider)), '', () => refreshProviderSettingsState())
    if (!saved) return null
    await refreshProviderSettingsState()
    notify('已保存')
    return mappedProviderById(saved.id)
  }

  const remoteDisableProvider = async (provider) => {
    if (!provider?.id || String(provider.id).startsWith('provider-')) return null
    const saved = await runRemote('正在停用百度网盘账号...', () => api.m5.deleteProvider(provider.id), '', () => refreshProviderSettingsState())
    if (!saved) return null
    await refreshProviderSettingsState()
    return mappedProviderById(saved.id)
  }

  const remoteRestoreProvider = async (provider) => {
    if (!provider?.id || String(provider.id).startsWith('provider-')) return null
    const saved = await runRemote('正在恢复百度网盘账号...', () => api.m5.restoreProvider(provider.id), '', () => refreshProviderSettingsState())
    if (!saved) return null
    await refreshProviderSettingsState()
    return mappedProviderById(saved.id)
  }

  const remoteUpdateArchiveRule = async (pathTemplate, filenameTemplate) => {
    const saved = await runRemote('正在保存归档规则...', () => api.m5.updateArchiveRule({
      pathTemplate,
      filenameTemplate: filenameTemplate || ''
    }), '已保存', () => invalidateResource('settings'))
    if (!saved) return null
    mapArchiveRule(saved)
    const group = providerGroups.find((item) => String(item.category || '').toLowerCase() === 'cloud')
    if (group?.value) {
      group.value.directoryRule = cloudArchiveRule.pathTemplate
      group.value.filenameTemplate = cloudArchiveRule.filenameTemplate
    }
    return saved
  }

  const remoteUpdateSetting = async (settingId, payload) => {
    if (String(payload?.category || '').toLowerCase() === 'wecom') {
      return remoteSaveWecomConfiguration(payload.value?.configuration || wecomConfiguration)
    }
    const providers = payload.value?.providers || []
    const isCloudSetting = String(payload.category || '').toLowerCase() === 'cloud'
    if (!providers.length && !isCloudSetting) {
      notify('请先添加配置通道')
      return null
    }
    for (const provider of providers) {
      const providerType = provider.providerType || provider.type
      if (!providerType) {
        notify('缺少服务端提供的通道类型，无法保存配置')
        return null
      }
      const isBaidu = String(providerType).toUpperCase() === 'BAIDU_NETDISK'
      const isAi = mapProviderCategory({ ...provider, providerType }) === 'AI'
      const isDingTalk = mapProviderCategory({ ...provider, providerType }) === 'DINGTALK'
      const rawFrontendBaseUrl = provider.frontendBaseUrl || provider.config?.frontendBaseUrl || ''
      const rawFrontendReturnPath = provider.frontendReturnPath || provider.config?.frontendReturnPath || ''
      const frontendBaseUrl = isBaidu
        ? normalizeBaiduBaseUrl(rawFrontendBaseUrl, DEFAULT_BAIDU_FRONTEND_BASE_URL)
        : rawFrontendBaseUrl
      const frontendReturnPath = isBaidu
        ? normalizeBaiduReturnPath(rawFrontendReturnPath)
        : rawFrontendReturnPath
      const rawBackendBaseUrl = provider.backendBaseUrl || provider.config?.backendBaseUrl || ''
      const backendBaseUrl = isBaidu
        ? normalizeBaiduBaseUrl(rawBackendBaseUrl, DEFAULT_BAIDU_BACKEND_BASE_URL)
        : rawBackendBaseUrl
      const config = isBaidu
        ? baiduProviderConfigFor(provider)
        : isAi
        ? {
            ...(provider.config || {}),
            protocol: provider.config?.protocol || provider.config?.textProtocol || 'OPENAI_COMPATIBLE',
            textProtocol: provider.config?.textProtocol || provider.config?.protocol || 'OPENAI_COMPATIBLE',
            textEndpoint: provider.config?.textEndpoint || provider.endpoint || '',
            textModel: provider.config?.textModel || '',
            imageProtocol: provider.config?.imageProtocol || 'WAN_NATIVE',
            imageEndpoint: provider.config?.imageEndpoint || '',
            imageModel: provider.config?.imageModel || '',
            imageSize: provider.config?.imageSize || '1K',
            watermark: provider.config?.watermark === true,
            thinkingMode: provider.config?.thinkingMode === true
          }
        : isDingTalk
        ? {
            ...(provider.config || {}),
            appKey: provider.config?.appKey || provider.appKey || '',
            robotCode: provider.config?.robotCode || provider.robotCode || '',
            openConversationId: provider.config?.openConversationId || provider.openConversationId || ''
          }
        : {
            ...(provider.config || {}),
            endpoint: provider.endpoint || provider.config?.endpoint || '',
            appKey: provider.appKey || provider.config?.appKey || '',
            authType: provider.authType || provider.config?.authType || ''
          }
      if (!provider.id || String(provider.id).startsWith('provider-')) {
        const sharedProvider = isBaidu || isAi || isDingTalk
        const saved = await runRemote('正在创建通道配置...', () => api.m5.createProvider({ scopeType: sharedProvider ? 'ORGANIZATION' : 'CAMPUS', providerType, name: provider.name, capabilities: provider.capabilities || [], config, secretRef: isBaidu ? null : provider.secretRef, status: provider.enabled ? 'ENABLED' : 'DISABLED' }), '', () => invalidateResource('settings'))
        if (!saved) return null
      } else {
        const saved = await runRemote('正在保存通道配置...', () => api.m5.updateProvider(provider.id, { name: provider.name, capabilities: provider.capabilities || [], config, secretRef: isBaidu ? null : provider.secretRef, status: provider.enabled ? 'ENABLED' : 'DISABLED' }), '', () => invalidateResource('settings'))
        if (!saved) return null
      }
    }
    const latest = await runRemote('正在刷新通道配置...', () => api.m5.providers(), '', () => invalidateResource('settings'))
    if (!latest) return null
    mapProviderSetting(latest)
    notify('已保存')
    return settings[0]
  }

  const remoteSaveWecomConfiguration = async (payload = {}) => {
    const body = {
      name: payload.name || '企业微信客户群',
      corpId: payload.corpId || '',
      corpSecret: payload.corpSecret || '',
      apiBaseUrl: payload.apiBaseUrl || 'https://qyapi.weixin.qq.com/cgi-bin',
      status: payload.status === 'ENABLED' || payload.enabled === true ? 'ENABLED' : 'DISABLED'
    }
    const saved = await runRemote('正在保存企业微信客户群配置...', () => api.wecom.saveConfiguration(body), '已保存', () => invalidateResource('settings'))
    if (!saved) return null
    mapWecomConfiguration(saved)
    return wecomConfiguration
  }

  const remoteTestWecomConfiguration = async () => {
    const result = await runRemote('正在测试企业微信客户群权限...', () => api.wecom.testConfiguration(), '', () => invalidateResource('settings'))
    if (!result) return null
    wecomConfiguration.lastTestSuccess = Boolean(result.success)
    wecomConfiguration.lastTestCode = result.code || ''
    wecomConfiguration.lastTestMessage = result.message || ''
    notify(result.message || (result.success ? '企业微信客户群查询正常' : '企业微信测试失败'))
    return result
  }

  const mapWecomGroup = (value = {}) => ({
    ...value,
    id: fromApiId(value.id),
    chatId: value.chatId || '',
    name: value.name || '未命名客户群',
    ownerUserid: value.ownerUserid || '',
    ownerName: value.ownerName || value.ownerUserid || '未识别',
    memberCount: Number(value.memberCount || 0),
    status: value.status || 'STALE',
    syncedAt: value.syncedAt || null,
    lastEventAt: value.lastEventAt || null,
    lastError: value.lastError || '',
    version: Number(value.version || 0)
  })

  const remoteSyncWecomGroups = async () => {
    const result = await runRemote('正在同步企业微信客户群...', () => api.wecom.syncCustomerGroups(), '', null)
    if (!result) return null
    replaceReactive(wecomGroups, (result.groups || []).map(mapWecomGroup))
    return wecomGroups
  }

  const remoteLoadWecomGroups = async (params = {}) => {
    const result = await runRemote('正在读取企业微信客户群...', () => api.wecom.customerGroups(params), '', null)
    if (!result) return []
    const mapped = (Array.isArray(result) ? result : result.items || []).map(mapWecomGroup)
    replaceReactive(wecomGroups, mapped)
    return mapped
  }

  const remoteLoadStudentWecomGroup = async (studentId) => {
    if (!studentId) return null
    try {
      const result = await api.wecom.studentGroup(studentId)
      const mapped = result ? {
        ...result,
        id: fromApiId(result.id),
        studentId: fromApiId(result.studentId),
        group: result.group ? mapWecomGroup(result.group) : null
      } : null
      const student = students.find((item) => sameId(item.id, studentId))
      if (student) student.wecomGroup = mapped?.group || null
      return mapped
    } catch (error) {
      notify(remoteErrorMessage(error, '学生家长群信息加载失败'), 'error')
      return null
    }
  }

  const remoteBindStudentWecomGroup = async (studentId, groupId) => {
    const result = await runRemote('正在绑定学生家长群...', () => api.wecom.bindStudentGroup(studentId, { groupId: String(groupId) }), '', () => remoteLoadStudentWecomGroup(studentId))
    if (!result) return null
    const mapped = { ...result, id: fromApiId(result.id), studentId: fromApiId(result.studentId), group: result.group ? mapWecomGroup(result.group) : null }
    const student = students.find((item) => sameId(item.id, studentId))
    if (student) student.wecomGroup = mapped.group
    return mapped
  }

  const remoteUnbindStudentWecomGroup = async (studentId) => {
    const ok = await runRemoteVoid('正在解除学生家长群绑定...', () => api.wecom.unbindStudentGroup(studentId), '', () => remoteLoadStudentWecomGroup(studentId))
    if (ok) {
      const student = students.find((item) => sameId(item.id, studentId))
      if (student) student.wecomGroup = null
    }
    return ok
  }

  const remoteTestProvider = async (provider) => {
    if (!provider?.id || String(provider.id).startsWith('provider-')) {
      notify('请先保存通道配置后再测试')
      return null
    }
    const isDingTalk = String(provider.providerType || provider.type).toUpperCase() === 'DINGTALK_APP_ROBOT'
    const result = await runRemote(isDingTalk ? '正在发送钉钉测试图片...' : '正在测试通道连接...', () => api.m5.testProvider(provider.id), '', () => invalidateResource('settings'))
    if (result) {
      provider.tokenStatus = result.success ? '连接正常' : (result.message || '连接失败')
      notify(result.message || (result.success ? '连接成功' : '连接失败'))
      if (String(provider.providerType || provider.type).toUpperCase() === 'BAIDU_NETDISK') {
        await refreshProviderSettingsState()
      }
    }
    return result
  }

  const remoteStartBaiduOAuth = async (provider) => {
    if (!provider?.id || String(provider.id).startsWith('provider-')) {
      notify('请先保存百度网盘通道配置')
      return null
    }
    const result = await runRemote('正在准备百度网盘授权...', () => api.m5.startBaiduOAuth(provider.id))
    if (result?.authorizeUrl && typeof window !== 'undefined') {
      window.location.assign(result.authorizeUrl)
    }
    return result
  }

  const remoteBaiduOAuthStatus = async (provider) => {
    if (!provider?.id || String(provider.id).startsWith('provider-')) return null
    return runRemote('', () => api.m5.baiduOAuthStatus(provider.id))
  }

  const apiTemplateStatus = (value) => String(value || '').toUpperCase() === 'DISABLED' || value === '停用' ? 'DISABLED' : 'ENABLED'

  const imageTemplateBodyFor = (payload = {}) => ({
    templateKey: payload.templateKey || `client-${Date.now()}`,
    name: payload.name?.trim() || '新图片模板',
    templateVersion: Number(payload.templateVersion || 1),
    config: payload.config || buildClientImageTemplateConfig(payload),
    status: apiTemplateStatus(payload.status)
  })

  const remoteAddTemplate = async (type, payload) => {
    const createByType = {
      comment: {
        label: '课评生成模板',
        body: feedbackTemplateBodyFor(payload),
        action: (body) => api.feedback.createFeedbackTemplate(body)
      },
      image: {
        label: '图片处理模板',
        body: imageTemplateBodyFor(payload),
        action: (body) => api.feedback.createImageTemplate(body)
      }
    }[type]
    if (!createByType) return null
    const result = await runRemote(`正在创建${createByType.label}...`, () => createByType.action(createByType.body), '', () => invalidateResource('templates'))
    if (!result) return null
    try {
      await loadTemplates({ force: true })
    } catch (error) {
      notify(pageErrors.templates || remoteErrorMessage(error, '模板列表刷新失败'))
      return type === 'comment' ? mapFeedbackTemplate(result) : mapImageTemplate(result)
    }
    const createdId = result.id
    return templates[type].find((item) => sameId(item.id, createdId)) || templates[type][0] || null
  }

  const remoteUpdateTemplate = async (type, index, payload) => {
    const current = templates[type]?.[index]
    if (!current?.id) return null
    const updateByType = {
      comment: {
        label: '课评生成模板',
        body: {
          ...feedbackTemplateUpdateBodyFor(payload, current),
          version: Number(current.version || 0)
        },
        action: (body) => api.feedback.updateFeedbackTemplate(current.id, body)
      },
      image: {
        label: '图片处理模板',
        body: {
          name: payload.name?.trim() || current.name,
          config: payload.config || buildClientImageTemplateConfig(payload),
          status: apiTemplateStatus(payload.status),
          version: Number(current.version || 0)
        },
        action: (body) => api.feedback.updateImageTemplate(current.id, body)
      }
    }[type]
    if (!updateByType) return null
    const result = await runRemote(`正在保存${updateByType.label}...`, () => updateByType.action(updateByType.body), '', () => invalidateResource('templates'))
    if (!result) return null
    try {
      await loadTemplates({ force: true })
    } catch (error) {
      notify(pageErrors.templates || remoteErrorMessage(error, '模板列表刷新失败'))
      return type === 'comment' ? mapFeedbackTemplate({ ...current, ...result }) : mapImageTemplate({ ...current, ...result })
    }
    const updatedId = result.id || current.id
    return templates[type].find((item) => sameId(item.id, updatedId)) || null
  }

  const pendingImportFile = ref(null)
  const pendingImportMeta = reactive({ batchId: null, version: 0, source: '', dataType: '', mapping: {} })

  const remoteStageImportFile = (file, source, dataType) => {
    pendingImportFile.value = file
    pendingImportMeta.batchId = null
    pendingImportMeta.version = 0
    pendingImportMeta.mapping = {}
    pendingImportMeta.source = source
    pendingImportMeta.dataType = ({ 综合课表: 'COMBINED', 学生名单: 'STUDENTS', 班级信息: 'CLASSES' }[dataType] || dataType)
    return true
  }

  const remotePreviewImport = async (mapping = {}) => {
    if (!pendingImportFile.value) {
      notify('请先选择 Excel 文件')
      return false
    }
    const file = pendingImportFile.value
    const result = await runRemote('正在上传并解析导入文件...', async () => {
      let batch
      if (pendingImportMeta.batchId) {
        batch = await api.imports.get(pendingImportMeta.batchId)
        pendingImportMeta.version = Number(batch.version || pendingImportMeta.version || 0)
      } else {
        const uploaded = await uploadFile(file, `import-${pendingImportMeta.dataType}`)
        batch = await api.imports.create({ fileId: String(uploaded.id), sourceType: pendingImportMeta.source === '小麦 Excel 导出' ? 'WHEAT_EXCEL' : pendingImportMeta.source === '小麦课表整理表' ? 'WHEAT_COPY' : 'MANUAL_TABLE', dataType: pendingImportMeta.dataType })
        pendingImportMeta.batchId = batch.id
        pendingImportMeta.version = Number(batch.version || 0)
      }
      pendingImportMeta.mapping = mapping
      const preview = await api.imports.preview(batch.id, { version: pendingImportMeta.version, columnMapping: mapping })
      const batchResult = preview.batch || preview
      const rows = await api.imports.allRows(batch.id)
      replaceReactive(importBatches, [mapImportBatch(batchResult), ...importBatches.filter((item) => !sameId(item.id, batch.id))])
      replaceReactive(importPreviewRows, rows.map(mapImportRow))
      pendingImportMeta.version = Number(batchResult.version || pendingImportMeta.version)
      return preview
    }, '', () => invalidateResource('imports'))
    return Boolean(result)
  }

  const remoteLoadImportBatchRows = async (batchId) => {
    try {
      return (await api.imports.allRows(batchId)).map(mapImportRow)
    } catch (error) {
      notify(remoteErrorMessage(error, '导入明细加载失败，请稍后重试'), 'error')
      return null
    }
  }

  const remoteApplyImportRows = async () => {
    if (!pendingImportMeta.batchId) {
      notify('请先完成文件识别和预览')
      return false
    }
    const skipRowIds = importPreviewRows
      .filter((row) => row.status !== '可导入'
        && !(row.type === 'lesson' && row.duplicateObjectType === 'LESSON' && row.topic))
      .map((row) => String(row.id))
    const result = await runRemote('正在确认导入...', () => api.imports.confirm(pendingImportMeta.batchId, { version: pendingImportMeta.version, skipRowIds }, createIdempotencyKey(`import-confirm:${pendingImportMeta.batchId}`)), '', () => Promise.all([invalidateResource('imports'), invalidateResource('lessons.today'), invalidateResource('lessons.schedule'), invalidateResource('inbox-lessons'), invalidateResource('workbench.summary')]))
    if (!result) return false
    replaceReactive(importBatches, [mapImportBatch(result), ...importBatches.filter((item) => !sameId(item.id, result.id))])
    pendingImportMeta.batchId = null
    pendingImportFile.value = null
    await Promise.all([
      invalidateResource('imports'),
      invalidateResource('lessons.today'),
      invalidateResource('lessons.schedule'),
      invalidateResource('inbox-lessons'),
      invalidateResource('workbench.summary')
    ])
    return true
  }

  const remoteSaveQualityReview = async (payload) => {
    if (!canQualityReview.value) {
      notify('无权限')
      return null
    }
    const score = Number(payload.score)
    if (!Number.isFinite(score) || score < 0 || score > 10) {
      notify('评分需要在 0-10 之间')
      return null
    }
    const dashboard = supervisionDashboard.find((item) => sameId(item.lessonId, payload.lessonId))
    const existing = qualityReviewForLesson(payload.lessonId) || dashboard?.review || (dashboard?.reviewId
      ? { id: dashboard.reviewId, version: dashboard.reviewVersion || 0 }
      : null)
    const result = await runRemote('正在保存质量评分...', () => existing?.id
      ? api.m6.updateQualityReview(existing.id, { score, comment: payload.comment?.trim() || '', reason: '更新课次评分', version: existing.version })
      : api.m6.createQualityReview({ lessonId: String(payload.lessonId), score, comment: payload.comment?.trim() || '', version: payload.version }), '', () => Promise.all([
      invalidateResource('supervision'),
      invalidateResource('pending-reviews')
    ]))
    if (!result) return null
    const mapped = mapQualityReview(result)
    const index = qualityReviews.findIndex((item) => sameId(item.id, mapped.id))
    if (index >= 0) qualityReviews.splice(index, 1, mapped)
    else qualityReviews.unshift(mapped)
    if (dashboard) {
      Object.assign(dashboard, {
        reviewId: mapped.id,
        reviewStatus: mapped.status,
        score: mapped.score,
        reviewedAt: mapped.reviewedAt,
        reviewVersion: mapped.version,
        review: mapped
      })
    }
    return mapped
  }

  const remoteUpdateArchiveRecord = async (recordId, payload) => {
    const current = archiveRecords.find((item) => sameId(item.id, recordId)) || directoryPages.archiveRecords.items.find((item) => sameId(item.id, recordId))
    if (!current || current.archiveStatus === 'CURRENT') {
      notify('进行中档案不能编辑正式档案元数据')
      return null
    }
    const result = await runRemote('正在保存作品档案...', () => api.archive.update(recordId, {
      title: payload.title?.trim() || undefined,
      description: payload.description?.trim() || undefined,
      tags: payload.tags || [],
      note: payload.note?.trim() || undefined,
      mountingStatus: payload.framed ? 'MOUNTED' : 'UNMOUNTED',
      mountedOn: payload.framedAt || undefined,
      mountingFeeMinor: Math.round(Number(payload.frameFee || 0) * 100),
      framerName: payload.framerName?.trim() || undefined,
      mountingNote: payload.frameNote?.trim() || undefined,
      version: current.version
    }), '', () => invalidateResource('archive.records'))
    if (!result) return null
    const mapped = mapArchiveRecord(result)
    if (!mapped.artwork && current.artwork) mapped.artwork = current.artwork
    const index = archiveRecords.findIndex((item) => sameId(item.id, recordId))
    if (index >= 0) archiveRecords.splice(index, 1, mapped)
    const directoryIndex = directoryPages.archiveRecords.items.findIndex((item) => sameId(item.id, recordId))
    if (directoryIndex >= 0) directoryPages.archiveRecords.items.splice(directoryIndex, 1, mapped)
    return mapped
  }

  const remoteCreateArchiveCollection = () => {
    notify('归档集合暂不可发布')
    return null
  }

  const remoteAddExtraTask = async (payload) => {
    const ownerId = payload.ownerId || teachers.find((teacher) => teacher.name === payload.owner)?.id
    const result = await runRemote('正在创建课外任务...', () => api.m6.createExtraTask({ relatedLessonId: payload.relatedLessonId ? String(payload.relatedLessonId) : undefined, title: payload.title, taskType: payload.taskType || '学生课外任务', content: payload.content || '', dueDate: payload.dueDate || undefined, status: apiExtraTaskStatus(payload.status), ownerId: ownerId ? String(ownerId) : undefined, note: payload.note || '' }), '', () => invalidateResource('extraTasks'))
    if (!result) return null
    const task = mapExtraTask(result)
    task.owner = result.owner || result.ownerName || teachers.find((teacher) => sameId(teacher.id, result.ownerId || ownerId))?.name || ''
    extraTaskArchives.unshift(task)
    return task
  }

  const remoteUpdateExtraTask = async (taskId, payload) => {
    const current = extraTaskArchives.find((item) => sameId(item.id, taskId)) || directoryPages.extraTasks.items.find((item) => sameId(item.id, taskId))
    if (!current) {
      notify('操作未完成')
      return null
    }
    const ownerId = payload.ownerId || teachers.find((teacher) => teacher.name === payload.owner)?.id
    const result = await runRemote('正在保存课外任务...', () => api.m6.updateExtraTask(taskId, { relatedLessonId: payload.relatedLessonId ? String(payload.relatedLessonId) : undefined, title: payload.title, taskType: payload.taskType, content: payload.content || '', dueDate: payload.dueDate || undefined, status: apiExtraTaskStatus(payload.status), ownerId: ownerId ? String(ownerId) : undefined, note: payload.note || '', version: current?.version || 0 }), '', () => invalidateResource('extraTasks'))
    if (!result) return null
    const task = mapExtraTask(result)
    task.owner = result.owner || result.ownerName || teachers.find((teacher) => sameId(teacher.id, result.ownerId || ownerId))?.name || ''
    const index = extraTaskArchives.findIndex((item) => sameId(item.id, taskId))
    if (index >= 0) extraTaskArchives.splice(index, 1, task)
    const directoryIndex = directoryPages.extraTasks.items.findIndex((item) => sameId(item.id, taskId))
    if (directoryIndex >= 0) directoryPages.extraTasks.items.splice(directoryIndex, 1, task)
    return task
  }

  const remoteDeleteExtraTask = async (taskId) => {
    const current = extraTaskArchives.find((item) => sameId(item.id, taskId))
      || directoryPages.extraTasks.items.find((item) => sameId(item.id, taskId))
    if (!current) {
      notify('操作未完成')
      return false
    }
    const success = await runRemoteVoid('正在取消课外任务...', () => api.m6.deleteExtraTask(taskId, current.version), '', () => invalidateResource('extraTasks'))
    if (!success) return false
    const index = extraTaskArchives.findIndex((item) => sameId(item.id, taskId))
    if (index >= 0) extraTaskArchives.splice(index, 1)
    const directoryIndex = directoryPages.extraTasks.items.findIndex((item) => sameId(item.id, taskId))
    if (directoryIndex >= 0) directoryPages.extraTasks.items.splice(directoryIndex, 1)
    return true
  }

  const remoteAddExtraTaskWork = async (extraTaskId, payload) => {
    const file = payload.file || payload.artworkFile
    const tags = Array.isArray(payload.tags) ? payload.tags : String(payload.tags || '').split(/[，,、]/).map((tag) => tag.trim()).filter(Boolean)
    const result = await runRemote('正在上传并保存课外作品...', async () => {
      let fileId = payload.fileId
      if (file && !fileId) fileId = (await uploadFile(file, `extra-task-${extraTaskId}-artwork`)).id
      if (!fileId) throw new Error('请先选择作品文件')
      return api.m6.createExtraArtwork(extraTaskId, { studentId: payload.studentId ? String(payload.studentId) : undefined, fileId: String(fileId), dateValue: payload.dateValue || undefined, title: payload.title || '课外作品', description: payload.description || '', tags: JSON.stringify(tags), highlight: Boolean(payload.highlight), highlightNote: payload.highlightNote || '' })
    }, '', () => invalidateResource('extraTasks'))
    if (result) {
      const work = mapExtraArtwork(result)
      work.artwork = file ? URL.createObjectURL(file) : ''
      extraTaskWorks.unshift(work)
    }
    return result
  }

  const remoteUpdateExtraTaskWork = async (recordId, payload) => {
    const current = extraTaskWorks.find((work) => sameId(work.id, recordId))
    if (!current) {
      notify('操作未完成')
      return null
    }
    const tags = Array.isArray(payload.tags) ? payload.tags : String(payload.tags || '').split(/[，,、]/).map((tag) => tag.trim()).filter(Boolean)
    const result = await runRemote('正在保存课外作品...', () => api.m6.updateExtraArtwork(recordId, { title: payload.title || '课外作品', description: payload.description || '', tags: JSON.stringify(tags), highlight: Boolean(payload.highlight), highlightNote: payload.highlightNote || '', version: payload.version ?? current?.version ?? 0 }), '', () => invalidateResource('extraTasks'))
    if (result) {
      const index = extraTaskWorks.findIndex((work) => sameId(work.id, recordId))
      if (index >= 0) extraTaskWorks.splice(index, 1, { ...extraTaskWorks[index], ...mapExtraArtwork(result) })
    }
    return result
  }

  const remoteDeleteExtraTaskWork = async (recordId) => {
    const record = extraTaskWorks.find((item) => sameId(item.id, recordId))
    const success = await runRemoteVoid('正在删除课外作品...', () => api.m6.deleteExtraArtwork(recordId, record?.version || 0), '', () => invalidateResource('extraTasks'))
    if (!success) return false
    const index = extraTaskWorks.findIndex((work) => sameId(work.id, recordId))
    if (index >= 0) extraTaskWorks.splice(index, 1)
    return true
  }

  const remoteExtraTaskWorksForTask = (taskId) => extraTaskWorks.filter((record) => sameId(record.extraTaskId, taskId))

  onSessionChanged((me) => {
    storedMe.value = me
    if (!me) isLoggedIn.value = false
  })

  if (isLoggedIn.value) {
    void loadShellData().catch(() => {})
  }

  const portfolioStudio = usePortfolioStudio({
    archiveRecords,
    students,
    classes,
    school,
    currentUser,
    isAdmin,
    canQualityReview,
    canQualityRead,
    canEditExtraTaskArtwork,
    authorizedClassIds,
    canEditArchiveRecord,
    createArchiveCollection,
    notify,
    nowText,
    onUploadStart: startUploadProgress,
    onUploadProgress: setUploadProgress,
    onUploadPhaseChange: setUploadPhase,
    onUploadEnd: finishUploadProgress
  })
  portfolioStudioRef = portfolioStudio
  const remoteParentShareUrl = computed(() => remoteStudentShareUrlFor(activeStudentId.value))

  return {
    ...portfolioStudio,
    school,
    campuses,
    availableCampuses,
    activeCampusId,
    pendingCampusSelection,
    campusSwitching,
    campusLoading,
    campusLoaded,
    campusError,
    teachers,
    students,
    classes,
    courseCategories,
    courses,
    scheduleLessons,
    scheduleMeta,
    scheduleLoading,
    scheduleError,
    templates,
    classTypes,
    tasks,
    inboxLessons,
    lessonWorkspaces,
    activeWorkspace,
    sharePage,
    statusChangeLogs,
    archiveEditLogs,
    lessonStatusLogs,
    communicationRecords,
    studentProfileFields,
    studentProfileAudits,
    sessionStudents,
    attendanceSaveStatus,
    archives,
    archiveRecords,
    aiCallLogs,
    extraTaskArchives,
    extraTaskWorks,
    qualityReviews,
    archiveFilter,
    filteredArchiveRecords,
    lessonArchiveRecords,
    teacherEffectArchiveRecords,
    supervisionLessonRecords,
    terms,
    teacherArchives,
    pendingQualityReviews,
    materials,
    demoMaterials,
    stepMaterials,
    referenceImageMaterials,
    classroomMediaMaterials,
    referenceMaterials,
    coursewareMaterials,
    coursewareFolders,
    coursewareFolderChildren,
    coursewareItems,
    coursewareCurrentFolderId,
    coursewareLoading,
    coursewareError,
    coursewarePreview,
    materialsConfirmedEmpty,
    homework,
    displayConfig,
    externalLinks,
    wheatTraces,
    todos,
    cloudArchiveTodos,
    pendingReviewQueue,
    importBatches,
    importPreviewRows,
    settings,
    providerGroups,
    wecomConfiguration,
    wecomGroups,
    providerTypeOptions,
    providerTypeCatalog,
    permissionCatalog,
    identityUsers,
    identityRoles,
    identityPermissions,
    currentTeacherProfile,
    masterArchiveState,
    teacherSourceMappings,
    identityUserPage,
    identityUserQuery,
    identityUserStatus,
    identityLoading,
    identityLoaded,
    identityErrors,
    cloudDriveSetting,
    enabledCloudProviders,
    cloudProviderPicker,
    resolveCloudProviderPicker,
    cancelCloudProviderPicker,
    activeTaskId,
    activeStudentId,
    currentStep,
    selectedImageTemplates,
    selectedImageTemplate,
    selectedCommentTemplate,
    copied,
    copiedStudentId,
    isLoggedIn,
    currentUserId,
    loginForm,
    showReport,
    processingAction,
    uploadProgress,
    hasActiveFileUploads,
    stepNavigationLocked,
    jobProgress,
    jobProgressFor,
    toast,
    toasts,
    dismissToast,
    previewPulse,
    commentPulse,
    reportPulse,
    bulkRecord,
    activeShareMode,
    activeTask,
    currentUser,
    uiTheme,
    isAdmin,
    canManageIdentityUsers,
    canManageIdentityRoles,
    canManageIdentityMemberships,
    canEditMasterData,
    canEditLessons,
    canReadCourseware,
    canManageCourseware,
    canQualityReview,
    canQualityRead,
    canEditExtraTaskArtwork,
    authorizedClassIds,
    visibleTasks,
    visibleInboxLessons,
    visibleNavItems,
    activeClass,
    activeCourse,
    activeSessionStudent,
    totalFeedback,
    activeArtworkId,
    activeArtwork,
    activeStudent,
    classStudents,
    attendingRows,
    activeImageTemplates,
    activeImageTemplate,
    activeCommentTemplate,
    isProcessing,
    selectedExternalLinks,
    permissionSummary,
    studentHistoryFor,
    communicationRecordsFor,
    archiveEditLogsForRecord,
    canEditArchiveRecord,
    updateArchiveRecord: remoteUpdateArchiveRecord,
    createArchiveCollection: remoteCreateArchiveCollection,
    importStats,
    latestLessonDate,
    qualityReviewForLesson,
    saveQualityReview: remoteSaveQualityReview,
    counts,
    allStudentsAbsent,
    steps,
    taskProgress,
    progressForTask,
    currentWarningItems,
    currentWarnings,
    archiveRunState,
    closeArchiveRun,
    returnToStudentDeliveryFromArchiveRun,
    studentDeliveryStatusFor,
    studentDeliveryFailuresFor,
    artworkStatusFor,
    recordStatusFor,
    commentStatusFor,
    studentRecordUploadStatusFor,
    studentRecordUploadSummary,
    studentDraftStatusFor,
    studentDraftErrorFor,
    markStudentDraftDirty,
    markStudentDraftSaved,
    flushStudentDraft,
    flushStudentDrafts,
    shareDraftStatusFor,
    shareDraftErrorFor,
    markShareDraftDirty,
    flushShareDraft,
    retryShareDraft,
    totalFeedbackStatusFor: () => {
      if (totalFeedbackJobActive()) return '润色中'
      if (totalFeedbackDraftStatusFor() === 'ERROR') return '保存失败'
      if (['DIRTY', 'SAVING'].includes(totalFeedbackDraftStatusFor())) return '保存中'
      if (!String(totalFeedback.value?.content || '').trim()) return '待填写'
      return totalFeedbackReady() ? '已保存' : '待自动保存'
    },
    totalFeedbackDraftStatusFor,
    totalFeedbackDraftErrorFor,
    markTotalFeedbackDirty,
    flushTotalFeedback,
    polishTotalFeedback,
    archiveTargets,
    selectedArchiveTargets,
    archiveChecklist,
    archiveChecklistItems,
    archiveChecklistProgress,
    archiveChecklistReady,
    archiveChecklistPending,
    isArchiveDone,
    isArchiveRecorded,
    isArchiveWorking,
    touchDispatchStatus,
    canResendWecomTask,
    isParentTouchResending,
    cloudBatchIsWorking,
    cloudBatchIsFinished,
    isBaiduCloudBatch,
    isCloudOverwriteFailed,
    wecomSendTasks,
    parentSendChecklist,
    parentSendCheckFor,
    parentSendDraftStatusFor,
    loadParentSendChecklist: remoteLoadParentSendChecklist,
    copyParentRichContent: remoteCopyParentRichContent,
    setParentSendCheck: applyParentSendCheckLocally,
    setAllParentSendChecks,
    flushParentSendChecks,
    wecomEnabled,
    wecomTaskFor,
    pushParentTouch: remotePushParentTouch,
    markWecomSendTask: remoteMarkWecomSendTask,
    retryWecomSendTask: remoteRetryWecomSendTask,
    retryCloudArchiveTodo: remoteRetryCloudArchiveTodo,
    startBaiduOAuth: remoteStartBaiduOAuth,
    baiduOAuthStatus: remoteBaiduOAuthStatus,
    manualCopyWecomTask: remoteManualCopyWecomTask,
    manualCopyStudentLink: remoteManualCopyStudentLink,
    parentShareUrl: remoteParentShareUrl,
    studentShareUrlFor: remoteStudentShareUrlFor,
    qrText,
    exportText: remoteExportText,
    fileNameFor: remoteFileNameFor,
    selectTask: remoteSelectTask,
    selectTaskById: remoteSelectTaskById,
    transitionLesson: remoteTransitionLesson,
    loginAs: () => {
      notify('请使用服务端账号登录')
      return false
    },
    loginWithForm: remoteLoginWithForm,
    confirmLoginCampus: remoteConfirmLoginCampus,
    switchCampus: remoteSwitchCampus,
    logout: remoteLogout,
    savePreferences: remoteSavePreferences,
    setAttendance: applyAttendanceLocally,
    applyAttendanceLocally,
    applyAttendanceToAll,
    flushAttendance,
    searchTemporaryStudentCandidates,
    addTemporaryStudent: remoteAddTemporaryStudent,
    removeTemporaryStudent: remoteRemoveTemporaryStudent,
    removeClassStudent: remoteRemoveClassStudent,
    autoRepublishSharePage: remoteAutoRepublishIfPending,
    toggleMaterialVisible: remoteToggleMaterialVisible,
    renameLessonMaterial: remoteRenameLessonMaterial,
    addMaterial: remoteUploadLessonMaterial,
    uploadLessonMaterial: remoteUploadLessonMaterial,
    uploadHomeworkImage: remoteUploadHomeworkImage,
    replaceLessonMaterial: remoteReplaceLessonMaterial,
    removeLessonMaterial: remoteRemoveLessonMaterial,
    loadCoursewareFolders,
    loadCoursewareItems,
    openCoursewareFolder,
    refreshCoursewareLocation,
    createCoursewareFolder: remoteCreateCoursewareFolder,
    updateCoursewareFolder: remoteUpdateCoursewareFolder,
    removeCoursewareFolder: remoteRemoveCoursewareFolder,
    uploadCourseware: remoteUploadCourseware,
    updateCourseware: remoteUpdateCourseware,
    removeCourseware: remoteRemoveCourseware,
    previewCourseware: remotePreviewCourseware,
    uploadStudentRecord: remoteUploadStudentRecord,
    uploadStudentRecordFiles: remoteUploadStudentRecordFiles,
    retryStudentRecordUpload: remoteRetryStudentRecordUpload,
    replaceStudentRecord: remoteReplaceStudentRecord,
    renameStudentRecord: remoteRenameStudentRecord,
    removeStudentRecord: remoteRemoveStudentRecord,
    confirmNoLessonMaterials: remoteConfirmNoLessonMaterials,
    reapplyLessonPreparation: remoteReapplyLessonPreparation,
    chooseImageTemplate,
    removeImageTemplate,
    chooseCommentTemplate,
    parseBulkRecord,
    simulateVoice: () => notify('语音转文字暂不可用，请手工录入课堂记录'),
    matchImages: () => notify('图片匹配暂不可用，请手工上传作品'),
    confirmImages,
    confirmCurrentImage: remoteConfirmCurrentImage,
    adoptCurrentImage: remoteAdoptCurrentImage,
    processImages: remoteProcessImages,
    renderCurrentImage: remoteRenderCurrentImage,
    processImageWithPrompt: remoteProcessCurrentImageWithPrompt,
    failCurrentImageProcess: () => notify('图片处理失败，请重试'),
    retryCurrentImageProcess: remoteRetryCurrentImageProcess,
    generateOne: remoteGenerateOne,
    generateAll: remoteGenerateAll,
    confirmAll: remoteConfirmAll,
    confirmCurrentComment: remoteConfirmCurrentComment,
    saveSessionRecord: remoteSaveRecord,
    toggleHighlight: remoteToggleHighlight,
    saveArtworkHighlight: remoteSaveArtworkHighlight,
    toggleHomeworkLink,
    setHomeworkMode,
    applyHomeworkExample,
    saveShareDraft: remoteSaveShareDraft,
    generateSharePages: remoteGenerateSharePages,
    revokeSharePage: remoteRevokeSharePage,
    getLessonWorkspace: (lessonId) => lessonWorkspaces[String(lessonId)] || null,
    isShareAccessible: () => false,
    pushArchiveItem: remotePushArchiveItem,
    archiveTeacherEffectImage: remoteArchiveTeacherEffectImage,
    generateTeacherEffect: remoteArchiveTeacherEffectImage,
    confirmTeacherEffect: remoteConfirmTeacherEffect,
    retryTeacherEffect: remoteRetryTeacherEffect,
    skipTeacherEffect: remoteSkipTeacherEffect,
    confirmWheatTrace: remoteConfirmWheatTrace,
    closeNoAttendance: remoteCloseNoAttendance,
    archiveAll: remoteArchiveAll,
    copyExport: remoteCopyExport,
    copyStudentLink: remoteCopyStudentLink,
    updateImage: remoteUpdateImage,
    replaceStudentImage: remoteReplaceStudentImage,
    retryArtworkUploads: remoteRetryArtworkUploads,
    renameArtwork: remoteRenameArtwork,
    removeArtwork: remoteRemoveStudentImage,
    removeArtworkVersion: remoteRemoveArtworkVersion,
    removeStudentImage: remoteRemoveStudentImage,
    completeTodo: remoteCompleteTodo,
    cancelTodo: remoteCancelTodo,
    addLesson: remoteAddLesson,
    updateLesson: remoteUpdateLesson,
    deleteLesson: remoteDeleteLesson,
    addStudent: remoteAddStudent,
    updateStudent: remoteUpdateStudent,
    updateStudentAvatar: remoteUpdateStudentAvatar,
    addCommunicationRecord: remoteAddCommunicationRecord,
    updateCommunicationRecord: remoteUpdateCommunicationRecord,
    deleteCommunicationRecord: remoteDeleteCommunicationRecord,
    loadStudentProfile: remoteLoadStudentProfile,
    studentProfileFor,
    studentProfileFieldFor,
    profileUiKey,
    saveStudentProfile: remoteSaveStudentProfile,
    loadStudentProfileAudits: remoteLoadStudentProfileAudits,
    addClass: remoteAddClass,
    updateClass: remoteUpdateClass,
    previewLessonGeneration,
    generateLessonGeneration,
    addCourseCategory: remoteAddCourseCategory,
    updateCourseCategory: remoteUpdateCourseCategory,
    reorderCourseCategories: remoteReorderCourseCategories,
    addCourse: remoteAddCourse,
    updateCourse: remoteUpdateCourse,
    addExternalLink: remoteAddExternalLink,
    updateExternalLink: remoteUpdateExternalLink,
    addTeacher: remoteAddTeacher,
    updateTeacher: remoteUpdateTeacher,
    bindTeacherAccount: remoteBindTeacherAccount,
    archiveMasterData: remoteArchiveMasterData,
    restoreMasterData: remoteRestoreMasterData,
    loadMasterData,
    loadCurrentTeacherProfile,
    loadTeacherSourceMappings,
    saveTeacherSourceMapping: remoteSaveTeacherSourceMapping,
    loadIdentityUsers,
    loadIdentityRoles,
    loadIdentityPermissions,
    loadIdentityMemberships,
    loadCampuses,
    createCampus: remoteCreateCampus,
    updateCampus: remoteUpdateCampus,
    createIdentityUser: remoteCreateIdentityUser,
    updateIdentityUser: remoteUpdateIdentityUser,
    resetIdentityPassword: remoteResetIdentityPassword,
    replaceIdentityUserRoles: remoteReplaceIdentityUserRoles,
    replaceIdentityUserMemberships: remoteReplaceIdentityUserMemberships,
    createIdentityRole: remoteCreateIdentityRole,
    updateIdentityRole: remoteUpdateIdentityRole,
    replaceIdentityRolePermissions: remoteReplaceIdentityRolePermissions,
    stageImportFile: remoteStageImportFile,
    previewImport: remotePreviewImport,
    applyImportRows: remoteApplyImportRows,
    loadImportBatchRows: remoteLoadImportBatchRows,
    loadCommunicationRecords: remoteLoadCommunicationRecords,
    updateSetting: remoteUpdateSetting,
    saveWecomConfiguration: remoteSaveWecomConfiguration,
    testWecomConfiguration: remoteTestWecomConfiguration,
    ensureWecomConfiguration,
    syncWecomGroups: remoteSyncWecomGroups,
    loadWecomGroups: remoteLoadWecomGroups,
    loadStudentWecomGroup: remoteLoadStudentWecomGroup,
    bindStudentWecomGroup: remoteBindStudentWecomGroup,
    unbindStudentWecomGroup: remoteUnbindStudentWecomGroup,
    createBaiduProvider: remoteCreateBaiduProvider,
    updateBaiduProvider: remoteUpdateBaiduProvider,
    disableProvider: remoteDisableProvider,
    restoreProvider: remoteRestoreProvider,
    updateArchiveRule: remoteUpdateArchiveRule,
    testProvider: remoteTestProvider,
    toggleArchiveTarget,
    addTemplate: remoteAddTemplate,
    updateTemplate: remoteUpdateTemplate,
    addExtraTask: remoteAddExtraTask,
    updateExtraTask: remoteUpdateExtraTask,
    extraTaskWorksForTask: remoteExtraTaskWorksForTask,
    addExtraTaskWork: remoteAddExtraTaskWork,
    updateExtraTaskWork: remoteUpdateExtraTaskWork,
    deleteExtraTaskWork: remoteDeleteExtraTaskWork,
    goToStep,
    nextStep,
    prevStep,
    nowText,
    notify,
    pulseComment,
    remoteLoading,
    remoteReady,
    ensurePageData: loadPageData,
    loadShellData,
    loadScheduleLessons,
    loadSupervisionData,
    supervisionLoading,
    supervisionLoadedRange,
    loadLessonWorkspace,
    loadTemplates,
    pageLoading,
    pageLoaded,
    pageErrors,
    pageMeta,
    directoryPages,
    directoryLoading,
    directoryErrors,
    loadDirectoryPage,
    loadResourceExternalLinks,
    loadDirectoryDetail,
    loadDirectoryExtraTaskWorks,
    loadClassTypes,
    shellSummary,
    shellPages,
    invalidateResource
  }
}
