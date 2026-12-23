<script setup>
import { confirmAction } from '../../services/confirmDialog'
import RequiredMark from '../common/RequiredMark.vue'
import SaveStatus from '../common/SaveStatus.vue'
import LoadingSpinner from '../common/LoadingSpinner.vue'
import DrawerHead from '../common/DrawerHead.vue'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import AppIcon from '../common/AppIcon.vue'
import AdaptiveSelect from '../common/AdaptiveSelect.vue'
import AppDatePicker from '../common/AppDatePicker.vue'
import AppStatusTag from '../common/AppStatusTag.vue'
import TaskReport from './TaskReport.vue'
import DeliveryPreview from './DeliveryPreview.vue'
import StudentDeliveryBoard from './StudentDeliveryBoard.vue'
import TeacherEffectPreview from './TeacherEffectPreview.vue'
import ProtectedMedia from '../common/ProtectedMedia.vue'
import StudentAvatar from '../common/StudentAvatar.vue'
import MarkdownEditor from '../common/MarkdownEditor.vue'
import FileDropPasteZone from '../common/FileDropPasteZone.vue'
import { displayDateTime, sameId } from '../../services/mappers'
import { useBackLayer } from '../../composables/useBackLayer'
import { markdownToPlainText } from '../../services/markdown.js'
import { isReferenceMaterialType, MATERIAL_CATEGORIES } from '../../services/materialTypes'
import {
  finishArchiveAndExit as runArchiveAndExit,
  resolveSingleLessonCourseName,
  resolveTeacherEffectDefaultTitle
} from '../../services/lessonWorkflow.js'

const props = defineProps({
  state: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['navigate', 'back'])

const showResourceDrawer = ref(false)
const showContentSettings = ref(false)
const showSharePreview = ref(false)
const showTeacherEffectDrawer = ref(false)
const teacherEffectPreviewRef = ref(null)
const teacherEffectPreviewState = ref({ status: 'idle', error: '', width: 0, height: 0 })
const teacherEffectSubmitting = ref(false)
const studentDeliveryDrawerOpen = ref(false)
const studentDeliveryMobileDetailOpen = ref(false)
const resourceSearch = ref('')
const resourceFilter = ref('全部')
const resourceLoading = ref(false)
const homeworkEditorOpen = ref(false)
// 课内单节课程名称与课程资料选择、快速新建弹窗状态
const lessonTopicDraft = ref('')
const lessonTopicSaving = ref(false)
let lessonTopicSavePromise = null
const teacherEffectTitleCustomized = ref(false)
const lessonCourseSaving = ref(false)
const showQuickCourseModal = ref(false)
const quickCourseSaving = ref(false)
const quickCourseDraft = reactive({
  title: '',
  age: '',
  materials: '',
  goal: '',
  reference: ''
})
// 第二步点名阶段临时加入学生弹窗状态与可操作权限判断
const showTemporaryStudentModal = ref(false)
const temporaryStudentKeyword = ref('')
const temporaryStudentLoading = ref(false)
const temporaryStudentSubmitting = ref(false)
const temporaryStudentCandidates = ref([])
const temporaryStudentError = ref('')
let temporaryStudentSearchTimer = null
const temporaryStudentCount = computed(() => (props.state.sessionStudents || []).filter((item) => item.isTemporary).length)
const boundCourseTitle = computed(() => {
  const task = props.state.activeTask || {}
  const matched = (props.state.courses || []).find((item) => sameId(item.id, task.courseId))
  return String(matched?.title || (props.state.activeCourse?.id ? props.state.activeCourse.title : '') || task.courseTitle || '').trim()
})
const effectiveSingleLessonName = computed(() => resolveSingleLessonCourseName({
  lesson: { ...(props.state.activeTask || {}), topic: lessonTopicDraft.value },
  courseTitle: boundCourseTitle.value
}))
const hasSingleLessonName = computed(() => Boolean(effectiveSingleLessonName.value))
const saveLessonTopic = async () => {
  if (lessonTopicSavePromise) return lessonTopicSavePromise
  const task = props.state.activeTask
  if (!task?.id || lessonDone.value || !props.state.canEditLessons) return true
  const nextTopic = lessonTopicDraft.value.trim()
  const currentTopic = String(task.topic || '').trim()
  if (nextTopic === currentTopic) {
    lessonTopicDraft.value = currentTopic
    return true
  }
  lessonTopicSaving.value = true
  lessonTopicSavePromise = (async () => {
    try {
      const updated = await props.state.updateLesson?.(task.id, {
        topic: nextTopic,
        version: task.version
      })
      if (!updated) {
        lessonTopicDraft.value = currentTopic
        return false
      }
      lessonTopicDraft.value = String(updated.topic ?? nextTopic).trim()
      return true
    } finally {
      lessonTopicSaving.value = false
      lessonTopicSavePromise = null
    }
  })()
  return lessonTopicSavePromise
}
const lessonCourseOptions = computed(() => {
  const task = props.state.activeTask || {}
  const activeCourses = (props.state.courses || []).filter((item) => !item.archived)
  const options = [
    { label: '暂不关联课程资料', value: '' },
    ...activeCourses.map((course) => ({ label: course.title, value: String(course.id) }))
  ]
  // 若当前课次绑定了已归档的课程资料，保留选项以免选择器显示为空白。
  if (task.courseId && !options.some((opt) => sameId(opt.value, task.courseId))) {
    options.push({
      label: `${task.courseTitle || '当前课程资料'}（已归档）`,
      value: String(task.courseId)
    })
  }
  return options
})
const handleLessonCourseChange = async (nextValue) => {
  const task = props.state.activeTask
  if (!task?.id || lessonCourseSaving.value) return
  const currentValue = task.courseId ? String(task.courseId) : ''
  const normalizedNext = nextValue ? String(nextValue) : ''
  if (normalizedNext === currentValue) return
  lessonCourseSaving.value = true
  try {
    await props.state.updateLesson?.(task.id, {
      courseId: normalizedNext || null,
      version: task.version
    })
  } finally {
    lessonCourseSaving.value = false
  }
}
const openQuickCourseModal = () => {
  if (!props.state.canEditMasterData) return
  Object.assign(quickCourseDraft, {
    title: String(props.state.activeTask?.topic || '').trim(),
    age: '',
    materials: '',
    goal: '',
    reference: ''
  })
  showQuickCourseModal.value = true
}
const closeQuickCourseModal = () => {
  if (quickCourseSaving.value) return
  showQuickCourseModal.value = false
}
const saveQuickCourse = async () => {
  if (!props.state.canEditMasterData || quickCourseSaving.value) return
  const title = quickCourseDraft.title.trim()
  if (!title) {
    props.state.notify?.('请填写课程资料名称')
    return
  }
  quickCourseSaving.value = true
  try {
    const created = await props.state.addCourse?.({
      title,
      age: quickCourseDraft.age.trim(),
      materials: quickCourseDraft.materials.trim(),
      goal: quickCourseDraft.goal.trim(),
      reference: quickCourseDraft.reference.trim()
    })
    if (!created?.id) return
    const task = props.state.activeTask
    if (task?.id) {
      await props.state.updateLesson?.(task.id, {
        courseId: created.id,
        version: task.version
      })
    }
    showQuickCourseModal.value = false
  } finally {
    quickCourseSaving.value = false
  }
}
/** 无人到课归档的备注说明与管理员重开说明 */
const noAttendanceReason = ref('')
const noAttendanceReopenReason = ref('')
const homeworkEditorField = ref('content')
const homeworkEditorDraft = ref('')
const homeworkEditorTextarea = ref(null)
const homeworkEditorRef = ref(null)
const teacherEffectDraft = reactive({
  title: '',
  width: 1080,
  imageGap: 24,
  sourceAssetIds: []
})
const homeworkOptionalFieldEnabled = reactive({ requirement: false, dueDate: false })
const homeworkOptionalFieldLabels = {
  requirement: '完成方式',
  dueDate: '回收日期'
}
const archiveRunStatusLabel = (status) => ({
  PENDING: '待检查',
  WORKING: '检查中',
  PASSED: '已完成',
  FAILED: '失败',
  SKIPPED: '未执行'
}[String(status || '').toUpperCase()] || '待检查')
const archiveRunMark = (status) => ({
  PENDING: '·',
  WORKING: '…',
  PASSED: '✓',
  FAILED: '×',
  SKIPPED: '—'
}[String(status || '').toUpperCase()] || '·')
const archiveRunFailureText = (failure) => {
  if (typeof failure === 'string') return failure
  if (!failure) return ''
  return [failure.studentName, failure.reason].filter(Boolean).join('：')
}
const archiveRunProgress = computed(() => {
  const items = props.state.archiveRunState?.items || []
  const finished = items.filter((item) => ['PASSED', 'FAILED', 'SKIPPED'].includes(item.status)).length
  return { finished, total: items.length, percent: items.length ? Math.round((finished / items.length) * 100) : 0 }
})
const attendanceOptions = ['到课', '请假', '旷课']
const homeworkExamples = [
  {
    label: '观察记录',
    content: '回家观察一种暖色系物品，说一说它的颜色和形状。',
    requirement: '可拍 1 张观察照片，下节课前发给老师。'
  },
  {
    label: '亲子延伸',
    content: '和家长一起完成一幅小练习，尝试使用本节课学到的构图方法。',
    requirement: '完成后拍照上传或带到下节课。'
  },
  {
    label: '材料准备',
    content: '准备下节课需要的彩纸、勾线笔和油画棒，放入自己的材料袋。',
    requirement: '下节课上课前检查材料是否齐全。'
  }
]
const applyHomeworkExample = (example) => {
  props.state.applyHomeworkExample(example)
  homeworkOptionalFieldEnabled.requirement = Boolean(String(example?.requirement || '').trim())
}
const shareDraftStatus = () => String(props.state.shareDraftStatusFor?.() || 'SAVED').toUpperCase()
const shareDraftStatusText = () => {
  const status = shareDraftStatus()
  if (status === 'ERROR') return '保存失败，可重试'
  if (['DIRTY', 'SAVING'].includes(status)) return '正在自动保存…'
  return status === 'SAVED' ? '草稿已自动保存' : ''
}
const retryShareDraft = () => props.state.retryShareDraft?.()
const goToStep = (index) => props.state.goToStep?.(index) ?? (props.state.currentStep = index)
// 头部进度：还没排出勤时进度没有意义，不显示；已结束或全员请假/旷课时展示对应进度。
const lessonDone = computed(() => ['已完成', '无人到课'].includes(props.state.activeTask?.status))
const lessonNoAttendance = computed(() => props.state.activeTask?.status === '无人到课')
// 严格仅允许处于“处理中”状态的课次在点名阶段调整名单
const canManageRosterChanges = computed(() => props.state.activeTask?.status === '处理中' && Boolean(props.state.canEditLessons) && !lessonDone.value && !lessonNoAttendance.value)
const showLessonProgress = computed(() => lessonDone.value || Boolean(props.state.allStudentsAbsent) || (props.state.attendingRows?.length || 0) > 0)
const lessonProgress = computed(() => lessonDone.value ? 100 : Math.max(0, Math.min(100, Number(props.state.taskProgress) || 0)))
const noAttendanceBreakdown = computed(() => {
  const rows = props.state.sessionStudents || []
  const leave = rows.filter((row) => row.attendance === '请假').length
  const absent = rows.filter((row) => row.attendance === '旷课').length
  return { total: rows.length, leave, absent }
})
const parentSendRows = computed(() => props.state.attendingRows || [])
const parentSendCheckedCount = computed(() => parentSendRows.value.filter((row) => Boolean(props.state.parentSendCheckFor?.(row)?.checked)).length)
const parentSendAllChecked = computed(() => parentSendRows.value.length > 0 && parentSendCheckedCount.value === parentSendRows.value.length)
const parentSendIndeterminate = computed(() => parentSendCheckedCount.value > 0 && !parentSendAllChecked.value)
const parentSendSelectDisabled = computed(() => !parentSendRows.value.length
  || props.state.isProcessing
  || !sameId(props.state.parentSendChecklist?.lessonId, props.state.activeTask?.id))
const toggleAllParentSendChecks = (event) => props.state.setAllParentSendChecks?.(Boolean(event?.target?.checked))
const wheatChecklistStatus = computed(() => props.state.archiveChecklist?.wheatTrace?.status || '免确认')
const archiveWarningItems = computed(() => {
  if (Array.isArray(props.state.currentWarningItems)) return props.state.currentWarningItems
  return (props.state.currentWarnings || []).map((label, index) => ({
    key: `warning-${index}`,
    stepIndex: null,
    studentId: null,
    label
  }))
})
// 点击归档页的未完成项标签时，直接选中对应学生并跳回目标步骤。
const jumpToWarning = (item) => {
  if (item?.studentId != null) {
    props.state.activeStudentId = item.studentId
  }
  if (typeof item?.stepIndex === 'number') {
    goToStep(item.stepIndex)
  }
}
const archiveFinishDisabledTitle = computed(() => {
  if (props.state.archiveChecklistReady) return undefined
  const blockers = [
    ...(props.state.currentWarnings || []),
    ...(props.state.archiveChecklistPending || [])
  ]
  return blockers.length ? blockers.slice(0, 3).join('、') : undefined
})

watch(() => props.state.activeTask?.id, () => {
  noAttendanceReason.value = ''
  noAttendanceReopenReason.value = ''
})
const homeworkEditorTitle = computed(() => homeworkEditorField.value === 'content' ? '编辑任务内容' : '编辑完成方式 / 家长配合')
const homeworkEditorPlaceholder = computed(() => homeworkEditorField.value === 'content'
  ? '例如：回家观察一种暖色系物品，说一说它的颜色和形状。'
  : '例如：拍 1 张照片，下节课前发给老师。')
const homeworkContentPreview = computed(() => {
  const content = String(props.state.homework?.content || '')
  const plainText = markdownToPlainText(content)
  return plainText || (content.trim() ? '已填写任务内容' : '点击填写任务内容')
})
const openHomeworkEditor = (field) => {
  homeworkEditorField.value = field
  homeworkEditorDraft.value = String(props.state.homework?.[field] || '')
  homeworkEditorOpen.value = true
}
const closeHomeworkEditor = () => {
  homeworkEditorOpen.value = false
}
const saveHomeworkEditor = () => {
  const field = homeworkEditorField.value
  const value = field === 'content' ? String(homeworkEditorDraft.value || '') : homeworkEditorDraft.value.trim()
  const previousValue = String(props.state.homework?.[field] || '')
  props.state.homework[field] = value
  if (field === 'requirement' && !value) homeworkOptionalFieldEnabled.requirement = false
  if (previousValue !== value) props.state.markShareDraftDirty?.()
  closeHomeworkEditor()
}
const handleHomeworkImageUpload = async (file, insert) => {
  if (!file || !String(file.type || '').startsWith('image/')) {
    props.state.notify?.('任务图片只支持图片文件')
    return
  }
  const uploaded = await props.state.uploadHomeworkImage?.(file)
  if (!uploaded?.id) return
  const alt = String(file.name || '任务图片').replace(/[\[\]]/g, '')
  insert?.(`![${alt}](homework-file://${uploaded.id})`)
}
const toggleHomeworkOptionalField = async (field, enabled, event) => {
  if (enabled) {
    homeworkOptionalFieldEnabled[field] = true
    return
  }

  const currentValue = String(props.state.homework?.[field] || '').trim()
  if (currentValue) {
    // 复选框在点击瞬间已被浏览器取消勾选，先还原，等确认后再由状态驱动。
    if (event?.target) event.target.checked = true
    const confirmed = await confirmAction({
      title: `关闭${homeworkOptionalFieldLabels[field]}`,
      message: `关闭“${homeworkOptionalFieldLabels[field]}”后将清空当前内容，是否继续？`,
      confirmText: '关闭并清空',
      tone: 'danger'
    })
    if (!confirmed) return
  }

  const previousValue = String(props.state.homework?.[field] || '')
  homeworkOptionalFieldEnabled[field] = false
  props.state.homework[field] = ''
  if (previousValue !== '') props.state.markShareDraftDirty?.()
}
const resolveStateValue = (value) => value?.value ?? value
const materialSections = computed(() => {
  const materials = resolveStateValue(props.state.materials) || []
  return [
    {
      key: 'reference',
      title: '范画',
      category: MATERIAL_CATEGORIES.REFERENCE,
      uploadLabel: '上传范画',
      dropHint: '拖拽图片到这里，或按 Ctrl+V 粘贴',
      accept: 'image/*',
      empty: '尚未上传范画',
      kind: 'image',
      materials: materials.filter((item) => isReferenceMaterialType(item.type) || isReferenceMaterialType(item.assetType))
    },
    {
      key: 'classroom',
      title: '教学风采',
      category: MATERIAL_CATEGORIES.CLASSROOM,
      uploadLabel: '添加照片和视频',
      dropHint: '拖拽照片或视频到这里，或按 Ctrl+V 粘贴图片',
      accept: 'image/*,video/*',
      empty: '尚未添加课堂记录',
      kind: 'media',
      materials: materials.filter((item) => ['课堂照片', '课堂视频'].includes(item.type))
    }
  ]
})
const activeMaterialSectionKey = ref('reference')
const activeMaterialSection = computed(() => materialSections.value.find((section) => section.key === activeMaterialSectionKey.value) || materialSections.value[0] || null)
const classroomMaterialSection = computed(() => materialSections.value.find((section) => section.key === 'classroom'))
const classroomMaterialCount = computed(() => classroomMaterialSection.value?.materials.length || 0)
const editingMaterialId = ref(null)
const materialNameDraft = ref('')
const materialNameSaving = ref(false)
const materialNameInput = ref(null)

const setMaterialNameInput = (element) => {
  materialNameInput.value = element
}

const startMaterialNameEdit = (material) => {
  if (!material?.id || materialNameSaving.value) return
  editingMaterialId.value = material.id
  materialNameDraft.value = String(material.title || material.file?.originalFilename || '')
  nextTick(() => {
    materialNameInput.value?.focus()
    materialNameInput.value?.select()
  })
}

const cancelMaterialNameEdit = () => {
  editingMaterialId.value = null
  materialNameDraft.value = ''
}

const saveMaterialName = async (material) => {
  if (!material || !sameId(editingMaterialId.value, material.id) || materialNameSaving.value) return false
  const nextTitle = materialNameDraft.value.trim()
  if (!nextTitle) {
    props.state.notify('名称不能为空')
    materialNameDraft.value = String(material.title || material.file?.originalFilename || '')
    return false
  }
  if (nextTitle.length > 255) {
    return false
  }
  if (nextTitle === String(material.title || '').trim()) {
    cancelMaterialNameEdit()
    return true
  }
  if (typeof props.state.renameLessonMaterial !== 'function') {
    props.state.notify('保存暂不可用，请稍后重试')
    materialNameDraft.value = String(material.title || material.file?.originalFilename || '')
    editingMaterialId.value = null
    return false
  }
  materialNameSaving.value = true
  try {
    const saved = await props.state.renameLessonMaterial(material, nextTitle)
    if (saved !== false) {
      cancelMaterialNameEdit()
      return true
    }
    materialNameDraft.value = String(material.title || material.file?.originalFilename || '')
    editingMaterialId.value = null
    return false
  } finally {
    materialNameSaving.value = false
  }
}

const materialTabStatusKey = (section) => {
  if (section.materials.length) return 'ready'
  if (section.key === 'classroom') return resolveStateValue(props.state.materialsConfirmedEmpty) ? 'confirmed' : 'pending'
  return 'empty'
}
const materialTabStatusLabel = (section) => {
  const status = materialTabStatusKey(section)
  if (status === 'ready') return '已添加'
  if (status === 'confirmed') return '已确认'
  return section.key === 'classroom' ? '待确认' : '待添加'
}
const selectMaterialSection = (key) => {
  activeMaterialSectionKey.value = key
}
const handleMaterialTabKeydown = (event, currentKey) => {
  const keys = materialSections.value.map((section) => section.key)
  const currentIndex = keys.indexOf(currentKey)
  if (currentIndex < 0) return
  let nextIndex = currentIndex
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % keys.length
  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + keys.length) % keys.length
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = keys.length - 1
  else return
  event.preventDefault()
  const nextKey = keys[nextIndex]
  activeMaterialSectionKey.value = nextKey
  if (typeof document !== 'undefined') document.getElementById(`material-tab-${nextKey}`)?.focus()
}
const resourceFilterOptions = computed(() => [
  '全部',
  '同主题',
  '最近使用',
  ...Array.from(new Set(props.state.externalLinks.map((link) => link.platform))).filter(Boolean)
])
const studentFor = (studentId) => {
  const activeStudent = props.state.students.find((item) => sameId(item.id, studentId))
  if (activeStudent) return activeStudent
  const sessionStudent = props.state.sessionStudents?.find((item) => sameId(item.studentId, studentId))
  return sessionStudent
    ? { name: sessionStudent.studentName || '学生', parent: sessionStudent.parent || '', avatarFileId: sessionStudent.avatarFileId || null }
    : { name: '学生', parent: '', avatarFileId: null }
}
const teacherEffect = computed(() => props.state.activeWorkspace?.teacherEffect || {})
const teacherEffectStatus = computed(() => teacherEffect.value.status || 'PENDING')
const teacherEffectDefaultTitle = computed(() => {
  const task = props.state.activeTask || {}
  return resolveTeacherEffectDefaultTitle({
    lesson: { ...task, topic: lessonTopicDraft.value },
    className: props.state.activeClass?.name || '',
    courseTitle: boundCourseTitle.value
  })
})
const teacherEffectSourceOptions = computed(() => {
  const sourceOptions = []
  const lessonMaterials = resolveStateValue(props.state.materials) || []
  lessonMaterials
    .filter((material) => material?.id && material.fileId && material.type !== '课堂视频'
      && (material.visible !== false || isReferenceMaterialType(material.type) || isReferenceMaterialType(material.assetType)))
    .forEach((material) => sourceOptions.push({
      sourceAssetId: String(material.id),
      sourceType: 'LESSON_ASSET',
      fileId: material.fileId,
      image: material.image || '',
      title: material.title || material.file?.originalFilename || '课堂图片',
      meta: `${material.type || '课堂素材'} · 课堂资料`
    }))
  ;(props.state.sessionStudents || []).forEach((row) => {
    const artworks = Array.isArray(row.artworks) && row.artworks.length ? row.artworks : row.artworkId ? [row] : []
    artworks
      .filter((artwork) => artwork?.artworkId && artwork.imageConfirmed && (artwork.displayFileId || artwork.fileId || artwork.processedFileId || artwork.originalFileId))
      .forEach((artwork, index) => sourceOptions.push({
        sourceAssetId: String(artwork.artworkId),
        sourceType: 'ARTWORK',
        fileId: artwork.displayFileId || artwork.fileId || artwork.processedFileId || artwork.originalFileId,
        image: artwork.image || artwork.originalImage || artwork.processedImage || '',
        title: `${studentFor(row.studentId).name}的作品${artworks.length > 1 ? ` · ${index + 1}` : ''}${artwork.artworkTitle ? ` · ${artwork.artworkTitle}` : ''}`,
        meta: '学生作品 · 已确认'
      }))
  })
  ;(props.state.activeWorkspace?.teacherEffect?.sources || []).forEach((source) => {
    if (!source?.sourceAssetId || sourceOptions.some((item) => sameId(item.sourceAssetId, source.sourceAssetId))) return
    sourceOptions.push({
      sourceAssetId: String(source.sourceAssetId),
      sourceType: source.sourceType || 'LESSON_ASSET',
      fileId: source.fileId,
      image: source.downloadUrl || '',
      title: `已选素材 ${source.sourceAssetId}`,
      meta: source.sourceType === 'ARTWORK' ? '学生作品' : '课堂资料'
    })
  })
  return [...new Map(sourceOptions.map((source) => [source.sourceAssetId, source])).values()]
})
const selectedTeacherEffectSources = computed(() => teacherEffectDraft.sourceAssetIds
  .map((sourceId) => teacherEffectSourceOptions.value.find((source) => sameId(source.sourceAssetId, sourceId)))
  .filter(Boolean))
const availableTeacherEffectSources = computed(() => teacherEffectSourceOptions.value
  .filter((source) => !teacherEffectDraft.sourceAssetIds.some((sourceId) => sameId(sourceId, source.sourceAssetId))))
const teacherEffectDraftValid = computed(() => {
  const width = Number(teacherEffectDraft.width)
  const imageGap = Number(teacherEffectDraft.imageGap)
  return hasSingleLessonName.value && Boolean(teacherEffectDraft.title.trim()) && teacherEffectDraft.sourceAssetIds.length > 0 && teacherEffectDraft.sourceAssetIds.length <= 40 && Number.isInteger(width) && width >= 320 && width <= 1600 && Number.isInteger(imageGap) && imageGap >= 0 && imageGap <= 80
})
const teacherEffectValidationMessage = computed(() => {
  const width = Number(teacherEffectDraft.width)
  const imageGap = Number(teacherEffectDraft.imageGap)
  if (!hasSingleLessonName.value) return '请先填写单节课程名称'
  if (!teacherEffectDraft.title.trim()) return '请填写长图标题'
  if (!teacherEffectDraft.sourceAssetIds.length) return '请至少选择一张图片'
  if (teacherEffectDraft.sourceAssetIds.length > 40) return '最多选择 40 张图片'
  if (!Number.isInteger(width) || width < 320 || width > 1600) return '宽度需为 320–1600 之间的整数'
  if (!Number.isInteger(imageGap) || imageGap < 0 || imageGap > 80) return '图片间距需为 0–80 之间的整数'
  return ''
})
const teacherEffectSourceSelected = (sourceId) => teacherEffectDraft.sourceAssetIds.some((item) => sameId(item, sourceId))
const handleDrawerSingleLessonNameInput = () => {
  // 在课效长图抽屉内修改单节课程名称时，实时刷新长图标题与预览图。
  teacherEffectTitleCustomized.value = false
  teacherEffectDraft.title = teacherEffectDefaultTitle.value
}
const handleTeacherEffectTitleInput = () => {
  teacherEffectTitleCustomized.value = teacherEffectDraft.title.trim() !== teacherEffectDefaultTitle.value.trim()
}
const initializeTeacherEffectDraft = () => {
  const effect = teacherEffect.value || {}
  const existingSourceIds = (effect.sources || [])
    .map((source) => source?.sourceAssetId)
    .filter((sourceId) => sourceId !== null && sourceId !== undefined && sourceId !== '')
    .map((sourceId) => String(sourceId))
  const defaultSourceIds = existingSourceIds.length
    ? existingSourceIds
    : teacherEffectSourceOptions.value.map((source) => source.sourceAssetId)
  const hasSavedEffect = Boolean(effect.id)
  const initialTitle = hasSavedEffect && effect.title ? effect.title : teacherEffectDefaultTitle.value
  teacherEffectTitleCustomized.value = hasSavedEffect && Boolean(effect.title) && effect.title.trim() !== teacherEffectDefaultTitle.value.trim()
  Object.assign(teacherEffectDraft, {
    title: initialTitle,
    width: Number(effect.width || 1080),
    imageGap: Number(effect.imageGap ?? 24),
    sourceAssetIds: [...new Set(defaultSourceIds)]
  })
}
const openTeacherEffectDrawer = () => {
  initializeTeacherEffectDraft()
  teacherEffectPreviewState.value = { status: 'idle', error: '', width: 0, height: 0 }
  showTeacherEffectDrawer.value = true
}
const closeTeacherEffectDrawer = () => {
  showTeacherEffectDrawer.value = false
  void saveLessonTopic()
}
const toggleTeacherEffectSource = (sourceId) => {
  const value = String(sourceId)
  const index = teacherEffectDraft.sourceAssetIds.findIndex((item) => sameId(item, value))
  if (index >= 0) teacherEffectDraft.sourceAssetIds.splice(index, 1)
  else teacherEffectDraft.sourceAssetIds.push(value)
}
const moveTeacherEffectSource = (index, offset) => {
  const targetIndex = index + offset
  if (targetIndex < 0 || targetIndex >= teacherEffectDraft.sourceAssetIds.length) return
  const [sourceId] = teacherEffectDraft.sourceAssetIds.splice(index, 1)
  teacherEffectDraft.sourceAssetIds.splice(targetIndex, 0, sourceId)
}
const saveTeacherEffectAndGenerate = async () => {
  if (teacherEffectSubmitting.value || !teacherEffectDraftValid.value) return
  teacherEffectSubmitting.value = true
  try {
    // 生成前先落库单节课程名称，满足后端硬约束并保证档案中心立即可按单节课程名称检索。
    const topicSaved = await saveLessonTopic()
    if (!topicSaved) return
    let renderedImage
    try {
      renderedImage = await teacherEffectPreviewRef.value?.renderBlob()
    } catch (error) {
      props.state.notify(error?.message || '预览未就绪，请稍后重试')
      return
    }
    if (!renderedImage) {
      props.state.notify('预览未就绪，请稍后重试')
      return
    }
    const result = await props.state.generateTeacherEffect({
      sourceAssetIds: [...teacherEffectDraft.sourceAssetIds],
      title: teacherEffectDraft.title.trim() || teacherEffectDefaultTitle.value,
      width: Number(teacherEffectDraft.width),
      imageGap: Number(teacherEffectDraft.imageGap),
      layoutConfig: { renderMode: 'CLIENT_CANVAS', rendererVersion: renderedImage.rendererVersion }
    }, renderedImage)
    if (result) closeTeacherEffectDrawer()
  } finally {
    teacherEffectSubmitting.value = false
  }
}
const filteredExternalResources = computed(() => {
  const keyword = resourceSearch.value.trim().toLowerCase()
  return props.state.externalLinks.filter((link, index) => {
    const filterMatched =
      resourceFilter.value === '全部' ||
      (resourceFilter.value === '同主题' && link.courseIds.some((courseId) => sameId(courseId, props.state.activeTask?.courseId))) ||
      (resourceFilter.value === '最近使用' && index < 3) ||
      link.platform === resourceFilter.value
    const keywordMatched = !keyword || `${link.title} ${link.note} ${link.platform}`.toLowerCase().includes(keyword)
    return filterMatched && keywordMatched
  })
})
const openResourceDrawer = async () => {
  showResourceDrawer.value = true
  resourceLoading.value = true
  try {
    await props.state.loadResourceExternalLinks?.()
  } catch (error) {
    props.state.notify?.(error?.message || '学习资源加载失败')
  } finally {
    resourceLoading.value = false
  }
}
const handleMaterialReplace = async (files, material, category) => {
  const file = files?.[0]
  if (!file || !material) return
  await props.state.replaceLessonMaterial(material, file, category)
}
const loadTemporaryStudentCandidates = async (keyword = temporaryStudentKeyword.value) => {
  temporaryStudentLoading.value = true
  temporaryStudentError.value = ''
  try {
    if (typeof props.state.searchTemporaryStudentCandidates === 'function') {
      temporaryStudentCandidates.value = await props.state.searchTemporaryStudentCandidates(keyword)
    } else {
      const normalized = String(keyword || '').trim().toLowerCase()
      temporaryStudentCandidates.value = (props.state.students || [])
        .filter((student) => !student.archived && ['在读', '请假'].includes(student.status))
        .filter((student) => !normalized || `${student.name} ${student.parent || ''} ${student.phone || ''}`.toLowerCase().includes(normalized))
    }
  } catch (error) {
    temporaryStudentError.value = error?.message || '学生列表加载失败，请重试'
  } finally {
    temporaryStudentLoading.value = false
  }
}
const openTemporaryStudentModal = () => {
  if (!canManageRosterChanges.value) return
  temporaryStudentKeyword.value = ''
  temporaryStudentError.value = ''
  showTemporaryStudentModal.value = true
  void loadTemporaryStudentCandidates('')
}
const closeTemporaryStudentModal = () => {
  if (temporaryStudentSearchTimer) {
    clearTimeout(temporaryStudentSearchTimer)
    temporaryStudentSearchTimer = null
  }
  showTemporaryStudentModal.value = false
}
const handleTemporaryStudentSearch = () => {
  if (temporaryStudentSearchTimer) clearTimeout(temporaryStudentSearchTimer)
  temporaryStudentSearchTimer = setTimeout(() => {
    void loadTemporaryStudentCandidates(temporaryStudentKeyword.value)
  }, 200)
}
const isStudentAlreadyInRoster = (studentId) => (props.state.sessionStudents || []).some((row) => sameId(row.studentId, studentId))
const handleAddTemporaryStudent = async (student) => {
  if (temporaryStudentSubmitting.value || !student?.id || isStudentAlreadyInRoster(student.id)) return
  temporaryStudentSubmitting.value = true
  try {
    const ok = await props.state.addTemporaryStudent?.(student)
    if (ok) closeTemporaryStudentModal()
  } finally {
    temporaryStudentSubmitting.value = false
  }
}
const handleRemoveTemporaryStudent = async (row) => {
  if (!row?.isTemporary || !canManageRosterChanges.value) return
  const studentName = studentFor(row.studentId).name
  const hasUploadedContent = Boolean(
    Number(row.artworkCount || row.artworks?.length || 0) > 0
    || (row.studentRecords || []).length > 0
    || String(row.record || '').trim()
    || String(row.comment || '').trim()
  )
  const confirmed = await confirmAction(hasUploadedContent ? {
    title: `确认移除临时学生【${studentName}】`,
    message: '该生在本节课次已上传作品或填写了课堂记录/评语。移除后仅从本节课次撤回（不影响学生档案），但会连带删除其本节课次关联作品与记录，并重置全班微信发送与网盘同步状态。',
    confirmText: '确认移除并清理',
    cancelText: '取消',
    tone: 'danger'
  } : {
    title: `确认移除临时学生【${studentName}】？`,
    message: '若已完成发送确认或网盘同步，也将重置为待重新处理。',
    confirmText: '确认移除',
    cancelText: '取消',
    tone: 'danger'
  })
  if (!confirmed) return
  await props.state.removeTemporaryStudent?.(row)
}
const handleRemoveClassStudent = async (row) => {
  if (!row?.studentId || row.isTemporary || !canManageRosterChanges.value) return
  const studentName = studentFor(row.studentId).name
  const hasUploadedContent = Boolean(
    Number(row.artworkCount || row.artworks?.length || 0) > 0
    || (row.studentRecords || []).length > 0
    || String(row.record || '').trim()
    || String(row.comment || '').trim()
  )
  const confirmed = await confirmAction(hasUploadedContent ? {
    title: `永久移出班级【${studentName}】`,
    confirmText: '确认移出并清理',
    cancelText: '取消',
    tone: 'danger'
  } : {
    title: `永久移出班级【${studentName}】？`,
    message: '移出后不再出现在本班后续课次。',
    confirmText: '确认移出',
    cancelText: '取消',
    tone: 'danger'
  })
  if (!confirmed) return
  await props.state.removeClassStudent?.(row)
}
// 系统返回手势：先关闭抽屉，再逐步回到上一步，最后才离开课次。
useBackLayer(() => props.state.currentStep > 0 && !props.state.showReport, () => goToStep(props.state.currentStep - 1), { escapable: false })
useBackLayer(showResourceDrawer, () => { showResourceDrawer.value = false })
useBackLayer(showSharePreview, () => { showSharePreview.value = false })
useBackLayer(homeworkEditorOpen, closeHomeworkEditor)
useBackLayer(showTeacherEffectDrawer, closeTeacherEffectDrawer)
useBackLayer(showQuickCourseModal, closeQuickCourseModal)
useBackLayer(showTemporaryStudentModal, closeTemporaryStudentModal)
useBackLayer(() => Boolean(props.state.cloudProviderPicker?.open), () => props.state.cancelCloudProviderPicker?.())

watch(
  () => [props.state.activeTask?.id, props.state.activeTask?.topic],
  ([, topic]) => {
    if (lessonTopicSaving.value) return
    lessonTopicDraft.value = String(topic || '').trim()
  },
  { immediate: true }
)

watch(teacherEffectDefaultTitle, (nextTitle) => {
  if (!showTeacherEffectDrawer.value || teacherEffectTitleCustomized.value) return
  teacherEffectDraft.title = nextTitle
})

watch(() => props.state.activeTask.id, () => {
  props.state.cancelCloudProviderPicker?.()
  closeTemporaryStudentModal()
  showResourceDrawer.value = false
  showContentSettings.value = false
  showTeacherEffectDrawer.value = false
  showQuickCourseModal.value = false
  activeMaterialSectionKey.value = 'reference'
  showSharePreview.value = false
  resourceSearch.value = ''
  resourceFilter.value = '全部'
  resourceLoading.value = false
  studentDeliveryDrawerOpen.value = false
  studentDeliveryMobileDetailOpen.value = false
  homeworkEditorOpen.value = false
  homeworkOptionalFieldEnabled.requirement = Boolean(String(props.state.homework?.requirement || '').trim())
  homeworkOptionalFieldEnabled.dueDate = Boolean(String(props.state.homework?.dueDate || '').trim())
})

watch(
  () => [props.state.homework?.requirement, props.state.homework?.dueDate],
  ([requirement, dueDate], previousValues) => {
    const [previousRequirement, previousDueDate] = previousValues || []
    if (String(requirement || '').trim()) homeworkOptionalFieldEnabled.requirement = true
    if (String(dueDate || '').trim()) homeworkOptionalFieldEnabled.dueDate = true
    if (!String(requirement || '').trim() && String(previousRequirement || '').trim()) homeworkOptionalFieldEnabled.requirement = false
    if (!String(dueDate || '').trim() && String(previousDueDate || '').trim()) homeworkOptionalFieldEnabled.dueDate = false
  },
  { immediate: true }
)

watch(() => [props.state.currentStep, props.state.activeTask?.id], ([step]) => {
  if (step !== 1) showTemporaryStudentModal.value = false
  if (step !== 2) {
    studentDeliveryDrawerOpen.value = false
    studentDeliveryMobileDetailOpen.value = false
  }
  if (step !== 4) showTeacherEffectDrawer.value = false
  if (step !== 3) homeworkEditorOpen.value = false
  if ((step === 3 || step === 4) && props.state.sharePage?.pendingAutoRepublish && typeof props.state.autoRepublishSharePage === 'function') {
    void props.state.autoRepublishSharePage()
  }
  if (step === 4 && typeof props.state.loadParentSendChecklist === 'function') {
    void props.state.loadParentSendChecklist().catch((error) => {
      props.state.notify?.(error?.message || '微信发送清单加载失败，请稍后重试')
    })
  }
}, { immediate: true })

const cloudArchiveActionLabel = (item) => {
  const batch = props.state.activeWorkspace?.cloudBatch
  if (batch?.rosterInvalidated) return '重新同步网盘'
  const attempt = String(batch?.syncAttemptStatus || '').toUpperCase()
  const isBaidu = typeof props.state.isBaiduCloudBatch === 'function' && props.state.isBaiduCloudBatch(batch)
  if (isBaidu && batch?.status === 'SUCCEEDED') {
    if (['QUEUED', 'RUNNING'].includes(attempt)) return '重新上传中'
    if (attempt === 'FAILED') return '重新上传'
    return '重新上传'
  }
  if (batch?.status === 'SUCCEEDED') return '已同步'
  if (batch?.status === 'FAILED' || batch?.status === 'PARTIAL_FAILED') return '重试同步'
  if (item?.item?.status === '上传中') return '上传中…'
  return item?.action || '上传到网盘'
}

const cloudArchiveActionDisabled = (item) => {
  const batch = props.state.activeWorkspace?.cloudBatch
  const isBaidu = typeof props.state.isBaiduCloudBatch === 'function' && props.state.isBaiduCloudBatch(batch)
  return Boolean(props.state.isProcessing
    || item?.item?.status === '已跳过'
    || (typeof props.state.cloudBatchIsWorking === 'function' && props.state.cloudBatchIsWorking(batch))
    || (batch?.status === 'SUCCEEDED' && !isBaidu && !batch?.rosterInvalidated))
}

const finishArchiveAndExit = () => runArchiveAndExit({
  archive: () => props.state.archiveAll(),
  close: () => props.state.closeArchiveRun?.(),
  exit: () => emit('back')
})

/** 提交“无人到课”归档并在成功后返回任务列表 */
const finishNoAttendanceArchiveAndExit = () => runArchiveAndExit({
  archive: () => props.state.closeNoAttendance?.(noAttendanceReason.value),
  close: () => props.state.closeArchiveRun?.(),
  exit: () => emit('back')
})

/** 管理员重开无人到课课次以便补录到课学生或重走课后流程 */
const reopenNoAttendanceLesson = async () => {
  if (!props.state.isAdmin) return
  const reason = noAttendanceReopenReason.value.trim() || '恢复处理以调整出勤或补交课堂交付'
  const ok = await props.state.transitionLesson?.('reopen', reason)
  if (ok) noAttendanceReopenReason.value = ''
}

watch(homeworkEditorOpen, async (open) => {
  if (!open) return
  await nextTick()
  homeworkEditorRef.value?.focus?.()
  homeworkEditorTextarea.value?.focus()
})
</script>

<template>
  <section class="wizard panel">
    <header class="lesson-head">
      <div class="lesson-head-main">
        <div class="lesson-head-meta">
          <span v-if="state.activeTask.date" class="lesson-chip"><AppIcon name="calendar" :size="14" />{{ state.activeTask.date }}</span>
          <span v-if="state.activeTask.time" class="lesson-chip"><AppIcon name="pending" :size="14" />{{ state.activeTask.time }}</span>
          <span v-if="state.activeTask.lessonType" class="lesson-type-tag">{{ state.activeTask.lessonType }}</span>
          <span v-if="state.activeTask.courseCategoryName" class="lesson-chip">{{ state.activeTask.courseCategoryName }}</span>
        </div>
        <div class="lesson-course-bar lesson-topic-bar">
          <span class="lesson-course-label">单节课程名称</span>
          <div class="lesson-course-controls">
            <input
              v-model="lessonTopicDraft"
              class="lesson-topic-input"
              type="text"
              maxlength="255"
              :placeholder="boundCourseTitle || '填写单节课程名称'"
              :disabled="lessonDone || state.isProcessing || !state.canEditLessons || lessonTopicSaving"
              @blur="saveLessonTopic"
              @keydown.enter.prevent="saveLessonTopic"
            />
            <SaveStatus v-if="lessonTopicSaving" status="saving" saving-label="保存中" />
          </div>
        </div>
        <div class="lesson-course-bar">
          <span class="lesson-course-label">课程资料</span>
          <div class="lesson-course-controls">
            <AdaptiveSelect
              :model-value="state.activeTask.courseId ? String(state.activeTask.courseId) : ''"
              :options="lessonCourseOptions"
              :disabled="lessonDone || state.isProcessing || !state.canEditLessons || lessonCourseSaving"
              @update:model-value="handleLessonCourseChange"
            />
            <button
              v-if="state.canEditMasterData && !lessonDone"
              class="ghost"
              type="button"
              :disabled="state.isProcessing || lessonCourseSaving"
              @click="openQuickCourseModal"
            >
              <AppIcon name="add" :size="14" />新建课程资料
            </button>
          </div>
        </div>
        <div class="lesson-head-sub">
          <span><AppIcon name="class" :size="15" />{{ state.activeClass.name }}</span>
          <span v-if="state.attendingRows?.length"></span>
          <span v-else-if="lessonNoAttendance || state.allStudentsAbsent"><AppIcon name="student" :size="15" />全员请假/旷课</span>
        </div>
      </div>
      <div class="lesson-head-aside">
        <AppStatusTag v-if="state.activeTask.status" :status="state.activeTask.status" />
        <div v-if="showLessonProgress" class="lesson-progress">
          <div class="lesson-progress-label"><span>整体进度</span><strong>{{ lessonProgress }}%</strong></div>
          <div class="lesson-progress-track" role="progressbar" aria-label="整体进度" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="lessonProgress">
            <span class="lesson-progress-fill" :style="{ width: `${lessonProgress}%` }"></span>
          </div>
        </div>
      </div>
    </header>


    <TaskReport
      v-if="state.showReport"
      :counts="state.counts"
      :report-pulse="state.reportPulse"
      :active-task="state.activeTask"
      @show-archives="$emit('navigate', 'archives')"
      @show-students="$emit('navigate', 'students')"
    />

    <template v-else>
      <nav class="stepper">
        <button
          v-for="(step, index) in state.steps"
          :key="step.title"
          :class="{ active: state.currentStep === index, finished: step.done === step.total && step.total > 0, muted: step.skipped }"
          :disabled="state.stepNavigationLocked"
          :title="state.stepNavigationLocked ? '当前内容处理中，完成后可切换步骤' : undefined"
          @click="goToStep(index)"
        >
          <b>{{ index + 1 }}</b>
          <span>
            <strong>{{ step.title }}</strong>
            <small>{{ step.skipped ? '免处理' : step.done === step.total && step.total > 0 ? '已完成' : `${step.done}/${step.total}` }}</small>
          </span>
        </button>
      </nav>

      <section v-if="state.currentStep === 1" class="step-panel">
        <div class="section-head">
        </div>
        <div v-if="state.activeTask.status === '异常'" class="lesson-warning">
          <strong>这节课的信息需要确认</strong>
          <span>{{ state.activeTask.exceptionReason || state.activeTask.exceptionType || '请联系管理员确认' }}</span>
        </div>
        <div v-if="lessonNoAttendance" class="no-attendance-closed-card">
          <div class="no-attendance-copy">
            <strong>已按无人到课归档</strong>
            <small>
              请假 {{ noAttendanceBreakdown.leave }} 人 · 旷课 {{ noAttendanceBreakdown.absent }} 人 · 小麦{{ wheatChecklistStatus }}
              <template v-if="state.activeTask.cancelReason && state.activeTask.cancelReason !== '全员请假/旷课，无人到课归档'"> · {{ state.activeTask.cancelReason }}</template>
              <template v-if="state.activeTask.canceledAt"> · {{ displayDateTime(state.activeTask.canceledAt) }}</template>
            </small>
          </div>
          <div v-if="state.isAdmin" class="no-attendance-actions">
            <input v-model="noAttendanceReopenReason" type="text" placeholder="重开原因" :disabled="state.isProcessing" />
            <button class="secondary" type="button" :disabled="state.isProcessing" @click="reopenNoAttendanceLesson"><AppIcon name="retry" :size="15" />管理员重开</button>
          </div>
        </div>
        <div v-else-if="!lessonDone && state.allStudentsAbsent" class="no-attendance-banner">
          <div class="no-attendance-copy">
            <strong>本节课全员请假/旷课（0 人到课），可直接按【无人到课】归档</strong>
          </div>
          <div class="no-attendance-actions">
            <input v-model="noAttendanceReason" type="text" maxlength="300" placeholder="备注原因" :disabled="state.isProcessing" />
            <button class="primary" type="button" :disabled="state.isProcessing" @click="finishNoAttendanceArchiveAndExit"><AppIcon name="check" :size="15" />归档并结束工作</button>
            <button class="ghost" type="button" :disabled="state.isProcessing" @click="goToStep(4)">查看第 5 步清单</button>
          </div>
        </div>
        <div class="attendance-summary">
          <div>
            <span>本班 {{ state.sessionStudents.length }} 名学生<template v-if="temporaryStudentCount">（含临时 {{ temporaryStudentCount }} 人）</template></span>
            <strong>{{ state.counts.attend }} 人到课</strong>
            <small v-if="state.attendanceSaveStatus !== '已保存'" class="attendance-save-status">{{ state.attendanceSaveStatus }}</small>
          </div>
          <div class="attendance-summary-actions">
            <div class="attendance-batch-actions" role="group" aria-label="全员点名">
              <button
                v-for="option in attendanceOptions"
                :key="`all-${option}`"
                type="button"
                class="ghost attendance-batch-button"
                :disabled="lessonDone || state.isProcessing || !state.sessionStudents.length"
                @click="state.applyAttendanceToAll(option)"
              >
                全员{{ option }}
              </button>
            </div>
            <button
              v-if="canManageRosterChanges"
              type="button"
              class="secondary"
              :disabled="state.isProcessing"
              @click="openTemporaryStudentModal"
            >
              <AppIcon name="add" :size="15" />临时加入学生
            </button>
          </div>
        </div>
        <div class="roster-table">
          <div
            v-for="row in state.sessionStudents"
            :key="`${row.lessonId}-${row.studentId}`"
            class="roster-row"
            :class="{ active: sameId(row.studentId, state.activeStudentId) }"
            @click="state.activeStudentId = row.studentId"
          >
            <div class="roster-student">
              <StudentAvatar :student="studentFor(row.studentId)" size="40" />
              <div class="roster-student-copy">
                <strong>{{ studentFor(row.studentId).name }}<em v-if="row.isTemporary" class="temp-student-tag">临时</em><em v-if="row.studentArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em></strong>
                <span>{{ studentFor(row.studentId).parent }}</span>
              </div>
            </div>
            <div class="roster-trailing">
              <div class="attendance-radio-group" role="radiogroup" :aria-label="`${studentFor(row.studentId).name}出勤状态`">
                <label
                  v-for="option in attendanceOptions"
                  :key="option"
                  class="attendance-radio"
                  :class="{ selected: row.attendance === option }"
                >
                  <input
                    class="attendance-radio-input"
                    type="radio"
                    :name="`attendance-${row.lessonId}-${row.studentId}`"
                    :value="option"
                    :checked="row.attendance === option"
                    :disabled="lessonDone || state.isProcessing"
                    @change="state.activeStudentId = row.studentId; state.applyAttendanceLocally(row, option)"
                  />
                  <span>{{ option }}</span>
                </label>
              </div>
              <button
                v-if="row.isTemporary && canManageRosterChanges"
                type="button"
                class="ghost roster-remove-btn"
                :disabled="state.isProcessing"
                :aria-label="`移除临时学生${studentFor(row.studentId).name}`"
                title="移除该临时学生"
                @click.stop="handleRemoveTemporaryStudent(row)"
              >
                <AppIcon name="close" :size="14" />移除
              </button>
              <button
                v-if="!row.isTemporary && canManageRosterChanges"
                type="button"
                class="ghost roster-remove-btn"
                :disabled="state.isProcessing"
                :aria-label="`永久移出班级${studentFor(row.studentId).name}`"
                title="永久移出班级"
                @click.stop="handleRemoveClassStudent(row)"
              >
                <AppIcon name="close" :size="14" />移出班级
              </button>
            </div>
          </div>
        </div>
      </section>

      <section v-if="state.currentStep === 0" class="step-panel">
        <div class="section-head">
          <button v-if="state.canReadCourseware" class="ghost" type="button" @click="$emit('navigate', 'courseware')"><AppIcon name="courseware" :size="15" />打开课件库</button>
        </div>

        <section class="classroom-materials-board">
          <nav class="material-tabs" role="tablist" aria-label="课堂素材分类">
            <button
              v-for="section in materialSections"
              :id="`material-tab-${section.key}`"
              :key="section.key"
              class="material-tab"
              :class="{ active: activeMaterialSectionKey === section.key }"
              type="button"
              role="tab"
              :aria-selected="activeMaterialSectionKey === section.key"
              :aria-controls="`material-panel-${section.key}`"
              :tabindex="activeMaterialSectionKey === section.key ? 0 : -1"
              @click="selectMaterialSection(section.key)"
              @keydown="handleMaterialTabKeydown($event, section.key)"
            >
              <span class="material-tab-label">{{ section.title }}</span>
              <span class="material-tab-meta">
                <strong>{{ section.materials.length }}</strong>
                <small :class="`is-${materialTabStatusKey(section)}`"><AppIcon :name="['ready', 'confirmed'].includes(materialTabStatusKey(section)) ? 'check' : 'pending'" :size="12" />{{ materialTabStatusLabel(section) }}</small>
              </span>
            </button>
          </nav>

          <article
            v-if="activeMaterialSection"
            :id="`material-panel-${activeMaterialSection.key}`"
            class="material-lane material-section-card material-active-section"
            role="tabpanel"
            :aria-labelledby="`material-tab-${activeMaterialSection.key}`"
          >
            <header class="material-section-head">
              <div class="material-section-title">
                <div class="material-section-title-row">
                  <div class="material-section-heading">
                    <strong>{{ activeMaterialSection.title }}</strong>
                  </div>
                  <div class="material-section-actions">
                    <FileDropPasteZone
                      class="file-button material-upload-button"
                      :accept="activeMaterialSection.accept || undefined"
                      multiple
                      :title="`支持点击选择、拖拽文件；复制图片后可粘贴到${activeMaterialSection.title}`"
                      @files="(files) => state.uploadLessonMaterial(files, activeMaterialSection.category)"
                    >
                      <AppIcon name="upload" :size="15" />{{ activeMaterialSection.uploadLabel }}
                    </FileDropPasteZone>
                  </div>
                </div>
                <small>{{ activeMaterialSection.materials.length }} 个文件 · {{ activeMaterialSection.description }}</small>
              </div>
            </header>

            <div class="material-card-grid">
              <FileDropPasteZone
                class="material-add-tile material-upload-tile"
                :accept="activeMaterialSection.accept || undefined"
                multiple
                :title="`支持点击选择、拖拽文件；复制图片后可粘贴到${activeMaterialSection.title}`"
                @files="(files) => state.uploadLessonMaterial(files, activeMaterialSection.category)"
              >
                <span class="material-add-icon" aria-hidden="true">＋</span>
                <strong>{{ activeMaterialSection.uploadLabel }}</strong>
                <small>{{ activeMaterialSection.dropHint }}</small>
              </FileDropPasteZone>
              <article v-for="material in activeMaterialSection.materials" :key="material.id" class="material-media-card" :class="{ 'material-card-hidden': !material.visible }">
                <FileDropPasteZone
                  tag="div"
                  class="material-visual"
                  focusable
                  role="group"
                  :aria-label="`替换${material.title || activeMaterialSection.title}`"
                  :accept="activeMaterialSection.accept || undefined"
                  :input-id="`material-replace-${material.id}`"
                  :title="`支持拖拽文件；复制图片后可粘贴以替换${material.title || activeMaterialSection.title}`"
                  @files="(files) => handleMaterialReplace(files, material, activeMaterialSection.category)"
                >
                  <template #default="{ open }">
                    <button v-if="material.type !== '课堂视频'" class="material-replace-trigger" type="button" @click.stop="open">
                      <ProtectedMedia :file-id="material.fileId" :src="material.image" :alt="material.title" />
                      <span aria-hidden="true"><AppIcon name="upload" :size="16" /></span>
                    </button>
                    <div v-else class="material-video-frame">
                      <ProtectedMedia tag="video" :file-id="material.fileId" :src="material.image" controls preload="metadata" :aria-label="material.title" />
                      <button class="material-video-replace" type="button" @click.stop="open"><AppIcon name="upload" :size="14" />替换</button>
                    </div>
                    <button class="material-remove-icon" type="button" :aria-label="`删除${material.title || activeMaterialSection.title}`" @click.stop="state.removeLessonMaterial(material)"><AppIcon name="delete" :size="15" /></button>
                  </template>
                </FileDropPasteZone>
                <div class="material-card-copy">
                  <div class="material-card-title">
                    <span>{{ isReferenceMaterialType(material.type || material.assetType) ? '范画' : material.type }}</span>
                    <input
                      v-if="sameId(editingMaterialId, material.id)"
                      :ref="setMaterialNameInput"
                      v-model="materialNameDraft"
                      class="material-name-input"
                      maxlength="255"
                      :disabled="materialNameSaving"
                      @click.stop
                      @keydown.enter.prevent="saveMaterialName(material)"
                      @keydown.esc.prevent.stop="cancelMaterialNameEdit"
                      @blur="saveMaterialName(material)"
                    />
                    <button
                      v-else
                      type="button"
                      class="material-name-trigger"
                      :title="material.title || '未命名素材'"
                      @click.stop="startMaterialNameEdit(material)"
                    >{{ material.title || '未命名素材' }}</button>
                  </div>
                  <SaveStatus v-if="sameId(editingMaterialId, material.id) && materialNameSaving" status="saving" saving-label="正在保存名称" />
                  <label v-if="!isReferenceMaterialType(material.type || material.assetType) || material.visible" class="material-visibility-switch">
                    <input type="checkbox" :checked="material.visible" @change="state.toggleMaterialVisible(material)" />
                    <span class="switch-track" aria-hidden="true"><span></span></span>
                    <span>家长可见</span>
                  </label>
                  
                </div>
              </article>
            </div>

            <div v-if="activeMaterialSection.key === 'classroom' && !classroomMaterialCount" class="no-material-confirm">
              <button class="ghost" :class="{ selected: state.materialsConfirmedEmpty }" @click="state.confirmNoLessonMaterials">
                <AppIcon name="check" :size="15" />
                {{ state.materialsConfirmedEmpty ? '已确认本节无资料' : '本节无资料' }}
              </button>
            </div>
          </article>
        </section>

      </section>

      <section v-if="state.currentStep === 2" class="step-panel">
        <StudentDeliveryBoard
          :state="state"
          @drawer-state="studentDeliveryDrawerOpen = $event"
          @mobile-detail-state="studentDeliveryMobileDetailOpen = $event"
        />
      </section>

      <section v-if="state.currentStep === 3" class="step-panel">
        <div class="section-head">
          <div class="section-actions">
            <SaveStatus v-if="shareDraftStatusText()" :status="shareDraftStatus() === 'ERROR' ? 'error' : ['DIRTY', 'SAVING'].includes(shareDraftStatus()) ? 'saving' : 'saved'" saved-label="已自动保存" saving-label="自动保存中" :error-label="state.shareDraftErrorFor?.() || '保存失败，点击重试'" @retry="retryShareDraft()" />
            <button class="secondary" type="button" @click="showSharePreview = true"><AppIcon name="view" :size="15" />家长页面预览</button>
          </div>
        </div>
        <section class="parent-delivery-panel guided-homework-panel">
          <article class="guided-card homework-status-card">
            <div class="homework-status-control">
              <strong>课后任务</strong>
              <label class="homework-status-switch" aria-label="切换课后任务状态">
                <input
                  type="checkbox"
                  :checked="state.homework.taskMode === 'ASSIGNED'"
                  @change="state.setHomeworkMode($event.target.checked ? 'ASSIGNED' : 'NONE')"
                />
                <span class="switch-track" aria-hidden="true"><span></span></span>
              </label>
              <span class="homework-status-value" :class="{ active: state.homework.taskMode === 'ASSIGNED' }">
                {{ state.homework.taskMode === 'ASSIGNED' ? '已布置' : '未布置' }}
              </span>
            </div>
          </article>

          <article v-if="state.homework.taskMode === 'ASSIGNED'" class="guided-card">
            <strong>课后任务信息</strong>
            <div class="homework-field-list">
              <div class="homework-field-row">
                <div class="homework-field-label">
                  <span>任务内容<RequiredMark /></span>
                </div>
                <button
                  class="homework-field-preview"
                  :class="{ empty: !markdownToPlainText(state.homework.content) }"
                  type="button"
                  :title="state.homework.content || '点击填写任务内容'"
                  @click="openHomeworkEditor('content')"
                >
                  <AppIcon :name="state.homework.content ? 'edit' : 'add'" :size="15" />
                  <span>{{ homeworkContentPreview }}</span>
                  <strong>{{ state.homework.content ? '编辑' : '填写' }}</strong>
                </button>
              </div>
              <div class="homework-field-row">
                <div class="homework-field-label">
                  <span>完成方式</span>
                  <label class="homework-field-switch">
                    <input
                      type="checkbox"
                      :checked="homeworkOptionalFieldEnabled.requirement"
                      aria-label="设置完成方式或家长配合"
                      @change="toggleHomeworkOptionalField('requirement', $event.target.checked, $event)"
                    />
                    <span class="switch-track" aria-hidden="true"><span></span></span>
                    <small>{{ !homeworkOptionalFieldEnabled.requirement ? '未设置' : (state.homework.requirement ? '已设置' : '待填写') }}</small>
                  </label>
                </div>
                <button
                  class="homework-field-preview"
                  :class="{ empty: !state.homework.requirement.trim(), disabled: !homeworkOptionalFieldEnabled.requirement }"
                  type="button"
                  :disabled="!homeworkOptionalFieldEnabled.requirement"
                  :title="state.homework.requirement || '点击填写完成方式或家长配合说明'"
                  @click="openHomeworkEditor('requirement')"
                >
                  <AppIcon :name="homeworkOptionalFieldEnabled.requirement && state.homework.requirement ? 'edit' : 'add'" :size="15" />
                  <span>{{ homeworkOptionalFieldEnabled.requirement && state.homework.requirement ? state.homework.requirement : '未设置完成方式或家长配合' }}</span>
                  <strong>{{ homeworkOptionalFieldEnabled.requirement ? (state.homework.requirement ? '编辑' : '填写') : '未设置' }}</strong>
                </button>
              </div>
              <div class="homework-field-row">
                <div class="homework-field-label">
                  <span>回收日期</span>
                  <label class="homework-field-switch">
                    <input
                      type="checkbox"
                      :checked="homeworkOptionalFieldEnabled.dueDate"
                      aria-label="设置预计回收或检查日期"
                      @change="toggleHomeworkOptionalField('dueDate', $event.target.checked, $event)"
                    />
                    <span class="switch-track" aria-hidden="true"><span></span></span>
                    <small>{{ !homeworkOptionalFieldEnabled.dueDate ? '未设置' : (state.homework.dueDate ? '已设置' : '待填写') }}</small>
                  </label>
                </div>
                <div class="homework-date-field" :class="{ disabled: !homeworkOptionalFieldEnabled.dueDate }">
                  <AppDatePicker
                    :model-value="state.homework.dueDate || ''"
                    :min="state.activeTask.dateValue || ''"
                    :disabled="!homeworkOptionalFieldEnabled.dueDate"
                    :presets="false"
                    aria-label="预计回收或检查日期"
                    placeholder="选择预计回收或检查日期"
                    @update:model-value="state.homework.dueDate = $event; state.markShareDraftDirty?.()"
                  />
                </div>
              </div>
            </div>
            <div class="homework-example-row">
              <span>任务模板</span>
              <button v-for="example in homeworkExamples" :key="example.label" type="button" class="ghost" @click="applyHomeworkExample(example)">
                {{ example.label }}
              </button>
            </div>
          </article>

          <article v-if="state.homework.taskMode === 'ASSIGNED'" class="extension-resource-panel">
            <div class="mini-head">
              <div>
                <span>配套学习资源</span>
                <strong>{{ state.selectedExternalLinks.length ? `已选 ${state.selectedExternalLinks.length} 个资源` : '未关联学习资源' }}</strong>
              </div>
              <button class="ghost" type="button" @click="openResourceDrawer"><AppIcon name="materials" :size="15" />选择资源</button>
            </div>
            <div class="selected-resource-chips">
              <button v-for="link in state.selectedExternalLinks" :key="link.id" type="button" class="resource-chip selected" @click="state.toggleHomeworkLink(link.id)">
                <strong>{{ link.title }}</strong>
                <span>×</span>
              </button>
            </div>
          </article>

        </section>

        <div v-if="showResourceDrawer" class="drawer-backdrop" @click.self="showResourceDrawer = false">
          <aside class="library-drawer resource-drawer">
            <DrawerHead title="选择学习资源" @close="showResourceDrawer = false" />
            <section class="resource-picker-tools">
              <input v-model="resourceSearch" placeholder="搜索资源名称、平台或备注" />
              <div class="resource-filter-tags">
                <button v-for="filter in resourceFilterOptions" :key="filter" :class="{ selected: resourceFilter === filter }" @click="resourceFilter = filter">{{ filter }}</button>
              </div>
            </section>
            <section class="resource-drawer-list">
              <small v-if="resourceLoading" class="empty-note"><LoadingSpinner /></small>
              <template v-else>
                <label v-for="link in filteredExternalResources" :key="link.id" class="resource-choice" :class="{ selected: state.homework.externalLinkIds.some((id) => sameId(id, link.id)) }">
                  <input
                    type="checkbox"
                    :checked="state.homework.externalLinkIds.some((id) => sameId(id, link.id))"
                    @change="state.toggleHomeworkLink(link.id)"
                  />
                  <span>
                    <strong>{{ link.title }}</strong>
                    <small>{{ link.platform }} · {{ link.note }}</small>
                  </span>
                </label>
                <small v-if="!filteredExternalResources.length" class="empty-note">暂无资源</small>
              </template>
            </section>
            <footer class="drawer-actions">
              <span>已选 {{ state.selectedExternalLinks.length }} 个</span>
              <button class="primary" @click="showResourceDrawer = false"><AppIcon name="check" :size="16" />确认选择</button>
            </footer>
          </aside>
        </div>

        <div v-if="showSharePreview" class="drawer-backdrop" @click.self="showSharePreview = false">
          <aside class="library-drawer share-preview-drawer">
            <DrawerHead title="家长页面预览" @close="showSharePreview = false" />
            <div class="student-tabs review-student-tabs">
              <button v-for="row in state.attendingRows" :key="`${row.lessonId}-${row.studentId}`" :class="{ selected: sameId(row.studentId, state.activeStudentId) }" @click="state.activeStudentId = row.studentId">
                {{ studentFor(row.studentId).name }}<em v-if="row.studentArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em>
              </button>
            </div>
            <DeliveryPreview
              :active-student="state.activeStudent"
              :active-session-student="state.activeSessionStudent"
              :total-feedback="state.totalFeedback"
              :active-course="state.activeCourse"
              :active-task="state.activeTask"
              :active-image-template="state.activeImageTemplate"
              :materials="state.materials"
              :homework="state.homework"
              :display-config="state.displayConfig"
              :selected-external-links="state.selectedExternalLinks"
              :school="state.school"
              :export-text="state.exportText"
              :copied="state.copied"
              :preview-pulse="state.previewPulse"
              :comment-pulse="state.commentPulse"
              :parent-share-url="state.parentShareUrl"
              :qr-text="state.qrText"
              :file-name-for="state.fileNameFor"
              review-only
            />
          </aside>
        </div>

        <div v-if="homeworkEditorOpen" class="drawer-backdrop homework-editor-backdrop" @click.self="closeHomeworkEditor">
          <section class="homework-editor-modal" role="dialog" aria-modal="true" :aria-label="homeworkEditorTitle" @keydown.esc="closeHomeworkEditor">
            <DrawerHead :title="homeworkEditorTitle" @close="closeHomeworkEditor" />
            <MarkdownEditor
              v-if="homeworkEditorField === 'content'"
              ref="homeworkEditorRef"
              v-model="homeworkEditorDraft"
              :placeholder="homeworkEditorPlaceholder"
              :image-uploading="state.isProcessing"
              @upload-image="handleHomeworkImageUpload"
            />
            <textarea
              v-else
              ref="homeworkEditorTextarea"
              v-model="homeworkEditorDraft"
              rows="8"
              :placeholder="homeworkEditorPlaceholder"
            />
            <footer class="drawer-actions">
              <span>输入完成后保存</span>
              <div>
                <button class="ghost icon-only" type="button" @click="closeHomeworkEditor" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
                <button class="primary" type="button" @click="saveHomeworkEditor"><AppIcon name="save" :size="16" />保存</button>
              </div>
            </footer>
          </section>
        </div>
      </section>

      <section v-if="state.currentStep === 4" class="step-panel">
        <div class="section-head">
        </div>
        <section class="archive-checklist-panel">
          <article v-if="lessonNoAttendance" class="archive-summary-card no-attendance-closed-card">
            <div class="no-attendance-copy">
              <strong>已按无人到课归档</strong>
              <small>
                请假 {{ noAttendanceBreakdown.leave }} 人 · 旷课 {{ noAttendanceBreakdown.absent }} 人 · 小麦{{ wheatChecklistStatus }}
                <template v-if="state.activeTask.cancelReason && state.activeTask.cancelReason !== '全员请假/旷课，无人到课归档'"> · {{ state.activeTask.cancelReason }}</template>
                <template v-if="state.activeTask.canceledAt"> · {{ displayDateTime(state.activeTask.canceledAt) }}</template>
              </small>
            </div>
            <div v-if="state.isAdmin" class="no-attendance-actions">
              <input v-model="noAttendanceReopenReason" type="text" placeholder="重开原因" :disabled="state.isProcessing" />
              <button class="secondary" type="button" :disabled="state.isProcessing" @click="reopenNoAttendanceLesson"><AppIcon name="retry" :size="15" />管理员重开</button>
            </div>
          </article>
          <article v-else-if="state.allStudentsAbsent" class="archive-summary-card no-attendance-banner">
            <div class="no-attendance-copy">
              <strong>全员请假/旷课，无需后续工作</strong>
            </div>
          </article>
          <article v-else class="archive-summary-card">
            <div>
              <span>归档进度</span>
              <strong>{{ state.archiveChecklistProgress.done }}/{{ state.archiveChecklistProgress.total }} 已完成</strong>
            </div>
            <div class="progress-track slim">
              <i :style="{ width: `${state.archiveChecklistProgress.percent}%` }"></i>
            </div>
            <div v-if="archiveWarningItems.length" class="archive-blocker">
              <strong>还有 {{ archiveWarningItems.length }} 项未完成</strong>
              <div class="archive-blocker-list">
                <button
                  v-for="item in archiveWarningItems"
                  :key="item.key"
                  type="button"
                  class="archive-blocker-item"
                  :disabled="typeof item.stepIndex !== 'number'"
                  @click="jumpToWarning(item)"
                >
                  <span>{{ item.label }}</span>
                  <AppIcon v-if="typeof item.stepIndex === 'number'" name="next" :size="13" />
                </button>
              </div>
            </div>
            <div v-else-if="!state.archiveChecklistReady" class="archive-result-status">
              <strong>待完成项</strong>
              <small>{{ state.archiveChecklistPending.join('、') }}</small>
            </div>
            <div v-else class="archive-result-status">
              <strong>可以完成归档了</strong>
            </div>
          </article>

          <article v-if="!state.allStudentsAbsent && !lessonNoAttendance" class="archive-lesson-name-bar">
            <label class="archive-lesson-name-field">
              <span>单节课程名称<RequiredMark /></span>
              <input
                v-model="lessonTopicDraft"
                type="text"
                maxlength="255"
                :placeholder="boundCourseTitle || '填写单节课程名称'"
                :disabled="lessonDone || state.isProcessing || !state.canEditLessons || lessonTopicSaving"
                @blur="saveLessonTopic"
                @keydown.enter.prevent="saveLessonTopic"
              />
            </label>
            <SaveStatus v-if="lessonTopicSaving" status="saving" saving-label="保存中" />
          </article>

          <section class="archive-checklist">
            <article
              v-for="item in state.archiveChecklistItems"
              :key="item.key"
              class="archive-check-row"
              :class="{ done: state.isArchiveRecorded(item.item), working: state.isArchiveWorking(item.item) }"
            >
              <div class="archive-check-mark">{{ state.isArchiveRecorded(item.item) ? '✓' : '·' }}</div>
              <div class="archive-check-copy">
                <span>{{ item.title }}</span>
                <strong>{{ item.item.status }}</strong>
                <small v-if="item.meta">{{ item.meta }}</small>
                <em v-if="item.item.detail">{{ item.item.detail }}</em>
                <template v-if="item.key === 'studentCloudArchive' && state.activeWorkspace?.cloudBatch">
                  <small>
                    {{ state.activeWorkspace.cloudBatch.rosterInvalidated ? '上次百度网盘：' : '百度网盘：' }}{{ state.activeWorkspace.cloudBatch.completedFiles || 0 }}/{{ state.activeWorkspace.cloudBatch.totalFiles || 0 }} 个文件
                    · {{ state.activeWorkspace.cloudBatch.percent || 0 }}%
                    <span v-if="state.activeWorkspace.cloudBatch.currentFilename"> · {{ state.activeWorkspace.cloudBatch.currentFilename }}</span>
                  </small>
                  <div v-if="typeof state.cloudBatchIsWorking === 'function' ? state.cloudBatchIsWorking(state.activeWorkspace.cloudBatch) : ['QUEUED', 'RUNNING'].includes(state.activeWorkspace.cloudBatch.status)" class="progress-track slim">
                    <i :style="{ width: `${state.activeWorkspace.cloudBatch.percent || 0}%` }"></i>
                  </div>
                </template>
                <div v-if="item.key === 'parentTouch' && state.activeTask?.status !== '已完成' && !state.allStudentsAbsent && !lessonNoAttendance" class="touch-fallback">
                  <div class="touch-fallback-head">
                    <span>{{ parentSendCheckedCount }}/{{ parentSendRows.length }} 已发送</span>
                    <label
                      class="send-check-control send-check-select-all"
                      :class="{ 'is-checked': parentSendAllChecked, 'is-indeterminate': parentSendIndeterminate }"
                    >
                      <input
                        type="checkbox"
                        :checked="parentSendAllChecked"
                        :indeterminate.prop="parentSendIndeterminate"
                        :disabled="parentSendSelectDisabled"
                        aria-label="全选已发送"
                        @change="toggleAllParentSendChecks"
                      />
                      <span class="send-check-mark" aria-hidden="true">{{ parentSendIndeterminate ? '−' : '✓' }}</span>
                      <span>全选已发送</span>
                    </label>
                  </div>
                  <div v-for="row in state.attendingRows" :key="`touch-${row.lessonId}-${row.studentId}`" class="touch-fallback-row">
                    <div>
                      <strong>{{ studentFor(row.studentId).name }}<em v-if="row.isTemporary" class="temp-student-tag">临时</em><em v-if="row.studentArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em></strong>
                      <small>{{ studentFor(row.studentId).parent }}</small>
                    </div>
                    <button class="secondary" type="button" :disabled="state.isProcessing" @click="state.copyParentRichContent(row)"><AppIcon name="copy" :size="15" />复制图文</button>
                    <label class="send-check-control" :class="{ 'is-checked': Boolean(state.parentSendCheckFor(row)?.checked) }">
                      <input type="checkbox" :checked="Boolean(state.parentSendCheckFor(row)?.checked)" :disabled="!sameId(state.parentSendChecklist?.lessonId, state.activeTask?.id) || state.isProcessing" @change="state.setParentSendCheck(row, $event.target.checked)" />
                      <span class="send-check-mark" aria-hidden="true">✓</span>
                      <span>{{ state.parentSendCheckFor(row)?.checked ? '已发送' : '标记已发送' }}</span>
                    </label>
                  </div>
                </div>
                <small v-if="item.key === 'parentTouch' && state.activeTask?.status === '已完成'">历史已完成课次保留原发送记录。</small>
              </div>
              <div class="archive-check-actions">
                <template v-if="!state.allStudentsAbsent && !lessonNoAttendance">
                  <button v-if="item.key === 'studentCloudArchive'" class="secondary" :disabled="cloudArchiveActionDisabled(item)" @click="state.pushArchiveItem(item.key)"><AppIcon name="archive" :size="15" />{{ cloudArchiveActionLabel(item) }}</button>
                  <template v-if="item.key === 'teacherEffectArchive'">
                    <button v-if="['PENDING', 'FAILED', 'SKIPPED'].includes(teacherEffectStatus) || !teacherEffect.id" class="secondary" :disabled="state.isProcessing" @click="openTeacherEffectDrawer"><AppIcon name="settings" :size="15" />{{ teacherEffectStatus === 'FAILED' ? '重新配置并生成' : '配置并生成课效图' }}</button>
                    <button v-else-if="teacherEffectStatus === 'GENERATING'" class="secondary" disabled><AppIcon name="pending" :size="15" />生成中…</button>
                    <button v-else-if="['GENERATED', 'CONFIRMED'].includes(teacherEffectStatus)" class="secondary" :disabled="state.isProcessing" @click="openTeacherEffectDrawer"><AppIcon name="retry" :size="15" />重新生成</button>
                    <button v-if="teacherEffectStatus === 'FAILED' && teacherEffect.id" class="ghost" :disabled="state.isProcessing" @click="state.retryTeacherEffect"><AppIcon name="retry" :size="15" />重试任务</button>
                    <AppStatusTag v-if="['CONFIRMED', 'SKIPPED'].includes(teacherEffectStatus)" class="status-pill" :status="item.item.status" />
                  </template>
                  <div v-if="item.key === 'wheatTrace'" class="wheat-confirm-actions">
                    <label class="send-check-control" :class="{ 'is-checked': item.item.status === '已确认' }">
                      <input
                        type="checkbox"
                        :checked="item.item.status === '已确认'"
                        :disabled="state.isProcessing || item.item.status === '已确认'"
                        @change="state.confirmWheatTrace"
                      />
                      <span class="send-check-mark" aria-hidden="true">✓</span>
                      <span>我已在小麦完成本节课消课</span>
                    </label>
                  </div>
                </template>
              </div>
            </article>
          </section>

        </section>
      </section>

      <div v-if="showTeacherEffectDrawer" class="drawer-backdrop" @click.self="closeTeacherEffectDrawer">
        <aside class="library-drawer teacher-effect-drawer" role="dialog" aria-modal="true" aria-label="配置老师课效长图">
          <DrawerHead :title="teacherEffectStatus === 'GENERATED' || teacherEffectStatus === 'CONFIRMED' ? '重新生成课效长图' : '生成课效长图'" @close="closeTeacherEffectDrawer" />

          <section class="teacher-effect-drawer-body">
            <div class="teacher-effect-form">
              <label>
                <span>单节课程名称<RequiredMark /></span>
                <input
                  v-model="lessonTopicDraft"
                  type="text"
                  maxlength="255"
                  :placeholder="boundCourseTitle || '填写单节课程名称'"
                  :disabled="lessonDone || state.isProcessing || !state.canEditLessons || lessonTopicSaving"
                  @input="handleDrawerSingleLessonNameInput"
                />
              </label>
              <label>
                <span>长图标题</span>
                <input
                  v-model="teacherEffectDraft.title"
                  type="text"
                  placeholder="请输入课效长图标题"
                  @input="handleTeacherEffectTitleInput"
                />
              </label>
              <div class="teacher-effect-layout-fields">
                <label>
                  <span>宽度（px）</span>
                  <input v-model.number="teacherEffectDraft.width" type="number" min="320" max="1600" step="1" />
                </label>
                <label>
                  <span>图片间距（px）</span>
                  <input v-model.number="teacherEffectDraft.imageGap" type="number" min="0" max="80" step="1" />
                </label>
              </div>
            </div>

            <TeacherEffectPreview
              ref="teacherEffectPreviewRef"
              :title="teacherEffectDraft.title"
              :width="teacherEffectDraft.width"
              :image-gap="teacherEffectDraft.imageGap"
              :sources="selectedTeacherEffectSources"
              @state="teacherEffectPreviewState = $event"
            />

            <section class="teacher-effect-source-section">
              <header>
                <div>
                  <span>已选图片（{{ selectedTeacherEffectSources.length }}）</span>
                  <small>图片顺序即长图中的展示顺序</small>
                </div>
              </header>
              <div v-if="selectedTeacherEffectSources.length" class="teacher-effect-source-list">
                <article v-for="(source, index) in selectedTeacherEffectSources" :key="`selected-${source.sourceAssetId}`" class="teacher-effect-source-row selected">
                  <ProtectedMedia :file-id="source.fileId" :src="source.image" :alt="source.title" />
                  <div>
                    <strong>{{ source.title }}</strong>
                    <small>{{ source.meta }}</small>
                  </div>
                  <div class="teacher-effect-source-actions">
                    <button class="icon-button" type="button" :disabled="index === 0" :aria-label="`将${source.title}上移`" @click="moveTeacherEffectSource(index, -1)"><AppIcon name="move-up" :size="15" /></button>
                    <button class="icon-button" type="button" :disabled="index === selectedTeacherEffectSources.length - 1" :aria-label="`将${source.title}下移`" @click="moveTeacherEffectSource(index, 1)"><AppIcon name="move-down" :size="15" /></button>
                    <button class="ghost" type="button" @click="toggleTeacherEffectSource(source.sourceAssetId)"><AppIcon name="delete" :size="15" />移除</button>
                  </div>
                </article>
              </div>
              <small v-else class="empty-note">暂无可选图片</small>
            </section>

            <section class="teacher-effect-source-section">
              <header>
                <div>
                  <span>可选素材</span>
                  <small>只展示已就绪的课堂图片和已确认学生作品</small>
                </div>
              </header>
              <div v-if="availableTeacherEffectSources.length" class="teacher-effect-source-list">
                <article v-for="source in availableTeacherEffectSources" :key="`available-${source.sourceAssetId}`" class="teacher-effect-source-row">
                  <ProtectedMedia :file-id="source.fileId" :src="source.image" :alt="source.title" />
                  <div>
                    <strong>{{ source.title }}</strong>
                    <small>{{ source.meta }}</small>
                  </div>
                  <button class="secondary" type="button" :class="{ selected: teacherEffectSourceSelected(source.sourceAssetId) }" @click="toggleTeacherEffectSource(source.sourceAssetId)"><AppIcon :name="teacherEffectSourceSelected(source.sourceAssetId) ? 'check' : 'add'" :size="15" />加入</button>
                </article>
              </div>
              <small v-else class="empty-note">暂无可选素材</small>
            </section>
          </section>

          <footer class="drawer-actions teacher-effect-drawer-actions">
            <span v-if="teacherEffectValidationMessage" class="teacher-effect-validation-error">{{ teacherEffectValidationMessage }}</span>
            <span v-else-if="teacherEffectPreviewState.status === 'loading'">{{ selectedTeacherEffectSources.length }} 张图片 · 正在更新预览</span>
            <span v-else>{{ selectedTeacherEffectSources.length }} 张图片 · 预览内容即保存的长图</span>
            <div>
              <button class="ghost icon-only" type="button" @click="closeTeacherEffectDrawer" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
              <button class="primary" type="button" :disabled="state.isProcessing || teacherEffectSubmitting || lessonTopicSaving || !teacherEffectDraftValid || teacherEffectPreviewState.status !== 'ready'" @click="saveTeacherEffectAndGenerate"><AppIcon name="save" :size="16" />保存并生成</button>
            </div>
          </footer>
        </aside>
      </div>

      <div v-if="showTemporaryStudentModal" class="drawer-backdrop quick-course-backdrop" @click.self="closeTemporaryStudentModal">
        <section class="temporary-student-modal" role="dialog" aria-modal="true" aria-labelledby="temporary-student-modal-title" @keydown.esc="closeTemporaryStudentModal">
          <DrawerHead title="临时加入学生" title-id="temporary-student-modal-title" @close="closeTemporaryStudentModal" />
          <div class="temporary-student-search">
            <AppIcon name="search" :size="15" />
            <input
              v-model="temporaryStudentKeyword"
              type="search"
              placeholder="输入学生姓名或家长电话搜索..."
              :disabled="temporaryStudentSubmitting"
              @input="handleTemporaryStudentSearch"
            />
          </div>
          <div v-if="temporaryStudentError" class="temporary-student-error">{{ temporaryStudentError }}</div>
          <div v-else-if="temporaryStudentLoading" class="temporary-student-empty">
            <LoadingSpinner />
            <span>正在加载学生名单...</span>
          </div>
          <div v-else-if="!temporaryStudentCandidates.length" class="temporary-student-empty">没有找到可加入的在读或请假学生</div>
          <div v-else class="temporary-student-list">
            <div v-for="student in temporaryStudentCandidates" :key="student.id" class="temporary-student-item">
              <div class="temporary-student-info">
                <StudentAvatar :student="student" size="38" />
                <div>
                  <strong>{{ student.name }}</strong>
                  <small>{{ student.status }}<template v-if="student.parent"> · {{ student.parent }}</template></small>
                </div>
              </div>
              <span v-if="isStudentAlreadyInRoster(student.id)" class="temporary-student-joined">已在名单</span>
              <button
                v-else
                type="button"
                class="secondary"
                :disabled="temporaryStudentSubmitting || state.isProcessing"
                @click="handleAddTemporaryStudent(student)"
              >
                <AppIcon name="add" :size="14" />加入本节
              </button>
            </div>
          </div>
        </section>
      </div>

      <div v-if="showQuickCourseModal" class="drawer-backdrop quick-course-backdrop" @click.self="closeQuickCourseModal">
        <section class="quick-course-modal" role="dialog" aria-modal="true" aria-labelledby="quick-course-modal-title" @keydown.esc="closeQuickCourseModal">
          <DrawerHead title="新建课程资料" title-id="quick-course-modal-title" @close="closeQuickCourseModal" />
          <div class="form-grid">
            <label>
              <span>课程资料名称<RequiredMark /></span>
              <input v-model="quickCourseDraft.title" placeholder="例如：《微光小筑》/ 向日葵观察" :disabled="quickCourseSaving" />
            </label>
            <label>
              <span>适用年龄段</span>
              <input v-model="quickCourseDraft.age" placeholder="例如：6-8岁" :disabled="quickCourseSaving" />
            </label>
            <label class="wide">
              <span>材料准备</span>
              <input v-model="quickCourseDraft.materials" placeholder="例如：水彩纸、勾线笔、丙烯颜料" :disabled="quickCourseSaving" />
            </label>
            <label class="wide">
              <span>教学目标</span>
              <textarea v-model="quickCourseDraft.goal" rows="3" placeholder="本节单次课程的造型/色彩/表达目标" :disabled="quickCourseSaving" />
            </label>
            <label class="wide">
              <span>AI 参考材料和特殊话术</span>
              <textarea v-model="quickCourseDraft.reference" rows="4" placeholder="供课评生成参考的技法说明或关键词" :disabled="quickCourseSaving" />
            </label>
          </div>
          <footer class="drawer-actions">
            <span> </span>
            <div>
              <button class="ghost icon-only" type="button" :disabled="quickCourseSaving" @click="closeQuickCourseModal" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
              <button class="primary" type="button" :disabled="quickCourseSaving" @click="saveQuickCourse"><AppIcon name="save" :size="16" />保存并关联</button>
            </div>
          </footer>
        </section>
      </div>

      <div
        v-if="state.cloudProviderPicker?.open"
        class="drawer-backdrop cloud-provider-picker-backdrop"
        @click.self="state.cancelCloudProviderPicker"
      >
        <section
          class="cloud-provider-picker-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cloud-provider-picker-title"
          @keydown.esc="state.cancelCloudProviderPicker"
        >
          <DrawerHead title="选择同步账号" title-id="cloud-provider-picker-title" @close="state.cancelCloudProviderPicker" />
          <div class="cloud-provider-picker-list">
            <label
              v-for="provider in state.cloudProviderPicker.providers"
              :key="provider.id"
              class="cloud-provider-picker-option"
              :class="{ selected: sameId(state.cloudProviderPicker.selectedProviderId, provider.id) }"
            >
              <input v-model="state.cloudProviderPicker.selectedProviderId" type="radio" :value="provider.id" />
              <span class="cloud-provider-picker-copy">
                <strong>{{ provider.name || '百度网盘账号' }}</strong>
                <small>{{ provider.baiduDisplayName || '百度账号已授权' }}<template v-if="provider.baiduUid"> · UID {{ provider.baiduUid }}</template></small>
              </span>
              <AppStatusTag class="status-pill success" status="已启用 · 已授权" />
            </label>
          </div>
          <footer class="drawer-actions">
            <div>
              <button class="ghost icon-only" type="button" @click="state.cancelCloudProviderPicker" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
              <button class="primary" type="button" :disabled="!state.cloudProviderPicker.selectedProviderId" @click="state.resolveCloudProviderPicker(state.cloudProviderPicker.selectedProviderId)"><AppIcon name="send" :size="16" />确定同步</button>
            </div>
          </footer>
        </section>
      </div>

      <div v-if="state.archiveRunState?.open" class="modal-backdrop archive-run-backdrop">
        <section class="archive-run-dialog" role="dialog" aria-modal="true" aria-labelledby="archive-run-title">
          <header class="archive-run-head">
            <div>
              <span>本节课归档</span>
              <strong id="archive-run-title">
                {{ state.archiveRunState.phase === 'success' ? '本节课已完成归档' : state.archiveRunState.phase === 'running' ? '正在检查归档条件' : '归档未完成' }}
              </strong>
              <small v-if="!['running', 'success'].includes(state.archiveRunState.phase)">{{ state.archiveRunState.errorMessage || '请根据失败项处理后再次检查。' }}</small>
            </div>
            <button v-if="state.archiveRunState.phase !== 'running'" type="button" class="ghost icon-only" @click="state.closeArchiveRun" aria-label="关闭" title="关闭"><AppIcon name="close" :size="16" /></button>
          </header>

          <div class="archive-run-progress-summary" aria-live="polite">
            <span>{{ archiveRunProgress.finished }}/{{ archiveRunProgress.total }} 项已处理</span>
            <div class="progress-track slim"><i :style="{ width: `${archiveRunProgress.percent}%` }"></i></div>
          </div>

          <ol class="archive-run-list" aria-live="polite">
            <li v-for="item in state.archiveRunState.items" :key="item.key" class="archive-run-item" :class="`archive-run-item-${String(item.status || '').toLowerCase()}`">
              <span class="archive-run-mark" :aria-label="archiveRunStatusLabel(item.status)">{{ archiveRunMark(item.status) }}</span>
              <div class="archive-run-item-copy">
                <div>
                  <strong>{{ item.title }}</strong>
                  <span>{{ archiveRunStatusLabel(item.status) }}</span>
                </div>
                <small v-if="item.detail">{{ item.detail }}</small>
                <ul v-if="item.failures?.length" class="archive-run-failures">
                  <li v-for="(failure, index) in item.failures" :key="`${item.key}-failure-${index}`">{{ archiveRunFailureText(failure) }}</li>
                </ul>
              </div>
            </li>
          </ol>

          <footer v-if="state.archiveRunState.phase !== 'running'" class="archive-run-actions">
            <button v-if="['blocked', 'error'].includes(state.archiveRunState.phase)" type="button" class="secondary" @click="state.returnToStudentDeliveryFromArchiveRun"><AppIcon name="back" :size="15" />返回第三步处理</button>
            <button type="button" class="ghost icon-only" @click="state.closeArchiveRun" aria-label="关闭" title="关闭"><AppIcon name="close" :size="16" /></button>
          </footer>
        </section>
      </div>

      <footer v-if="state.currentStep !== 2 || (!studentDeliveryDrawerOpen && !studentDeliveryMobileDetailOpen)" class="wizard-actions">
        <button class="ghost" :disabled="state.currentStep === 0 || state.stepNavigationLocked" @click="state.prevStep"><AppIcon name="back" :size="15" />上一步</button>
        <button v-if="state.currentStep < state.steps.length - 1" class="primary" :disabled="state.stepNavigationLocked" @click="state.nextStep"><AppIcon name="next" :size="15" />下一步</button>
        <button v-else-if="lessonNoAttendance" class="secondary" type="button" @click="emit('back')"><AppIcon name="check" :size="16" />返回列表</button>
        <button v-else-if="state.allStudentsAbsent" class="primary" type="button" :disabled="state.isProcessing" @click="finishNoAttendanceArchiveAndExit"><AppIcon name="check" :size="16" />按无人到课归档</button>
        <button v-else class="primary" :disabled="state.isProcessing || state.archiveRunState?.phase === 'running' || !state.archiveChecklistReady" :title="archiveFinishDisabledTitle" @click="finishArchiveAndExit"><AppIcon name="check" :size="16" />完成归档</button>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.attendance-summary-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.attendance-batch-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.attendance-batch-button {
  min-height: 32px;
  padding: 4px 9px;
  border: 1px solid var(--color-border-soft);
  border-radius: 999px;
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 700;
}

.attendance-save-status {
  color: var(--color-status-warning-text);
  font-size: 12px;
  font-weight: 700;
}

.archive-blocker-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}

.archive-blocker-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 4px 10px;
  border: 1px solid color-mix(in srgb, var(--color-status-warning-text) 28%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-surface) 82%, transparent);
  color: var(--color-status-warning-text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.archive-blocker-item:hover:not(:disabled) {
  border-color: var(--color-status-warning-text);
  background: var(--color-surface);
}

.archive-blocker-item:disabled {
  cursor: default;
}
</style>
