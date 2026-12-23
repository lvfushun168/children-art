<script setup>
import EmptyState from '../components/common/EmptyState.vue'
import { confirmAction } from '../services/confirmDialog'
import LoadingSpinner from '../components/common/LoadingSpinner.vue'
import HighlightMark from '../components/common/HighlightMark.vue'
import { computed, reactive, ref, watch } from 'vue'
import { useBackLayer } from '../composables/useBackLayer'
import { useAutoFilter } from '../composables/useAutoFilter'
import AppIcon from '../components/common/AppIcon.vue'
import AppStatusTag from '../components/common/AppStatusTag.vue'
import PageHead from '../components/layout/PageHead.vue'
import AppDatePicker from '../components/common/AppDatePicker.vue'
import AppDateRangePicker from '../components/common/AppDateRangePicker.vue'
import FilterBar from '../components/common/FilterBar.vue'
import FilterField from '../components/common/FilterField.vue'
import ArchiveImagePreview from '../components/common/ArchiveImagePreview.vue'
import ProtectedMedia from '../components/common/ProtectedMedia.vue'
import PaginationBar from '../components/common/PaginationBar.vue'
import { downloadProtectedFile } from '../services/fileService'
import { buildDateRangeFilterTag, buildSelectFilterTag } from '../utils/filterSummary'
import { sameId } from '../services/mappers'

const props = defineProps({
  state: {
    type: Object,
    required: true
  },
  groupLabel: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['backToGroup', 'createPortfolio'])

const archiveTabs = [
  { id: 'studentWorks', label: '学生作品档案' },
  { id: 'lessons', label: '课堂资料档案' },
  { id: 'teacherEffects', label: '老师课效档案' }
]

const activeTab = ref('studentWorks')
const selectedId = ref(null)
const detailRecord = ref(null)
const selectedRecordIds = ref([])
const selectedLessonId = ref(null)
const selectedEffectId = ref(null)
const lessonDetail = ref(null)
const effectDetail = ref(null)
const showWorkDrawer = ref(false)
const showLessonDrawer = ref(false)
const showEffectDrawer = ref(false)
const workDrawerElement = ref(null)
const lessonDrawerElement = ref(null)
const effectDrawerElement = ref(null)
const imagePreview = reactive({ open: false, fileId: null, src: '', alt: '', title: '', caption: '' })
const downloadingFileId = ref('')
const fileDownloadError = ref('')
const isEditingWork = ref(false)
const workEditError = ref('')
const initialWorkDraft = ref('')
const lessonFilter = reactive({ classId: 'all', teacher: 'all', dateStart: '', dateEnd: '' })
const effectFilter = reactive({ teacher: 'all', classId: 'all', classTypeId: 'all', status: 'all', courseKeyword: '', dateStart: '', dateEnd: '' })
const workDraft = reactive({
  title: '',
  description: '',
  tagsText: '',
  note: '',
  highlight: false,
  highlightNote: '',
  framed: false,
  framedAt: '',
  frameFee: 0,
  framerKey: '',
  externalFramerName: '',
  frameNote: ''
})
const workPage = computed(() => props.state.directoryPages?.archiveRecords || { items: [], page: 1, pageSize: 20, total: 0 })
const lessonPage = computed(() => props.state.directoryPages?.classroomArchives || { items: [], page: 1, pageSize: 20, total: 0 })
const effectPage = computed(() => props.state.directoryPages?.teacherArchives || { items: [], page: 1, pageSize: 20, total: 0 })
const workRecords = computed(() => workPage.value.items || [])
const lessonRecords = computed(() => lessonPage.value.items || [])
const effectRecords = computed(() => effectPage.value.items || [])
const selected = computed(() => detailRecord.value || workRecords.value.find((record) => sameId(record.id, selectedId.value)) || null)
const selectableWorkRecords = computed(() => workRecords.value.filter((record) => record.archiveStatus !== 'CURRENT'))
const selectedRecords = computed(() => selectedRecordIds.value
  .map((id) => workRecords.value.find((record) => sameId(record.id, id)))
  .filter((record) => record && record.archiveStatus !== 'CURRENT'))
const selectedWorkLogs = computed(() => (selected.value ? props.state.archiveEditLogsForRecord(selected.value.id) : []))
const canEditSelectedWork = computed(() => {
  if (!selected.value) return false
  if (selected.value.sourceType === 'extraTask') {
    return Boolean(props.state.canEditExtraTaskArtwork?.value ?? props.state.canEditExtraTaskArtwork)
  }
  return props.state.canEditArchiveRecord(selected.value)
})
const hasUnsavedWorkChanges = computed(() => isEditingWork.value && JSON.stringify(workDraft) !== initialWorkDraft.value)
const visibleSelectedCount = computed(() => selectableWorkRecords.value.filter((record) => selectedRecordIds.value.some((id) => sameId(id, record.id))).length)
const allVisibleSelected = computed(() => selectableWorkRecords.value.length > 0 && visibleSelectedCount.value === selectableWorkRecords.value.length)
const singleStudentSelection = computed(() => {
  const ids = [...new Set(selectedRecords.value.map((record) => record.studentId))]
  return ids.length === 1 ? props.state.students.find((student) => sameId(student.id, ids[0])) : null
})
const isWithinDateRange = (value, start, end) =>
  Boolean(value && (!start || value >= start) && (!end || value <= end))

const filteredLessonArchives = computed(() => lessonRecords.value)
const selectedLesson = computed(() => lessonDetail.value || filteredLessonArchives.value.find((lesson) => sameId(lesson.id, selectedLessonId.value)) || null)
const selectedLessonAssets = computed(() => selectedLesson.value?.materials || [])
const workFileId = (work) => work?.fileId || work?.processedFileId || work?.originalFileId || work?.imageFileIds?.[0] || null
const workImage = (work) => work?.fileUrl || work?.artwork || work?.image || work?.file?.downloadUrl || ''
const artworkItemsForWork = (work) => {
  const nested = Array.isArray(work?.artworks) ? work.artworks : []
  const source = nested.length ? nested : (workFileId(work) || workImage(work) ? [work] : [])
  return source
    .map((artwork, index) => ({
      ...artwork,
      artworkId: artwork.artworkId || artwork.id || work?.artworkId || work?.id || `${work?.studentId || 'student'}-${index}`,
      fileId: workFileId(artwork),
      image: workImage(artwork),
      title: artwork.title || work?.title || '学生作品',
      sortOrder: Number(artwork.sortOrder ?? index),
      highlight: artwork.highlight !== undefined ? Boolean(artwork.highlight) : Boolean(work?.highlight),
      highlightNote: artwork.highlightNote || (artwork.highlight === undefined ? work?.highlightNote || '' : '')
    }))
    .sort((left, right) => left.sortOrder - right.sortOrder || String(left.artworkId).localeCompare(String(right.artworkId), undefined, { numeric: true }))
}
const normalizeStudentWork = (work = {}) => {
  const artworks = artworkItemsForWork(work)
  const first = artworks[0] || {}
  return {
    ...work,
    artworks,
    artworkCount: artworks.length,
    fileId: workFileId(first) || workFileId(work),
    artwork: workImage(first) || workImage(work),
    imageMatched: artworks.length > 0,
    imageConfirmed: artworks.length > 0 && artworks.every((artwork) => Boolean(artwork.fileId || artwork.image)),
    highlight: artworks.some((artwork) => artwork.highlight),
    highlightNote: artworks.find((artwork) => artwork.highlight)?.highlightNote || work.highlightNote || ''
  }
}
const selectedLessonWorks = computed(() => (selectedLesson.value?.studentWorks || []).map(normalizeStudentWork))
const selectedWorkArtworks = computed(() => artworkItemsForWork(selected.value))
const selectedStudentRecords = computed(() => Array.isArray(selected.value?.studentRecords) ? selected.value.studentRecords : [])

const filteredTeacherEffects = computed(() => effectRecords.value)
const selectedEffect = computed(() => effectDetail.value || filteredTeacherEffects.value.find((effect) => sameId(effect.id, selectedEffectId.value)) || null)

const archiveStats = computed(() => ({
  works: workPage.value.total,
  lessons: lessonPage.value.total,
  effects: effectPage.value.total
}))
const activeArchive = computed(() => archiveTabs.find((tab) => tab.id === activeTab.value))
const archiveReferencesLoaded = ref(false)
const teacherFilterOptions = computed(() => [
  { label: '全部老师', value: 'all' },
  ...props.state.teachers.filter((item) => item.role === '老师' || item.name).map((teacher) => ({ label: teacher.name, value: teacher.id }))
])
const classFilterOptions = computed(() => [
  { label: '全部班级', value: 'all' },
  ...props.state.classes.map((klass) => ({ label: klass.name, value: klass.id }))
])
const studentFilterOptions = computed(() => [
  { label: '全部学生', value: 'all' },
  ...props.state.students.map((student) => ({ label: student.name, value: student.id }))
])
const frameStatusOptions = [
  { label: '全部状态', value: 'all' },
  { label: '已装裱', value: 'framed' },
  { label: '未装裱', value: 'unframed' }
]
const sourceTypeOptions = [
  { label: '全部来源', value: 'all' },
  { label: '课堂作品', value: 'lesson' },
  { label: '课外作品', value: 'extraTask' }
]
const effectStatusOptions = [
  { label: '全部状态', value: 'all' },
  { label: '已生成', value: 'GENERATED' }, { label: '已确认', value: 'CONFIRMED' },
  { label: '已跳过', value: 'SKIPPED' }, { label: '失败', value: 'FAILED' }
]
const classTypeOptions = computed(() => [
  { label: '全部班型', value: 'all' },
  ...(props.state.classTypes || []).map((item) => ({ label: item.name, value: item.id }))
])
const framerOptions = computed(() => [
  { label: '请选择', value: '' },
  ...props.state.teachers
    .filter((item) => item.status === '启用')
    .map((staff) => ({ label: `${staff.name} · ${staff.role}`, value: `staff:${staff.id}` })),
  { label: '其他人员或外部机构', value: 'external' }
])

const sourceParam = (value) => ({ all: 'ALL', lesson: 'LESSON', extraTask: 'EXTRA_TASK' }[value] || 'ALL')
const mountingParam = (value) => ({ all: undefined, framed: 'MOUNTED', unframed: 'UNMOUNTED' }[value])
const loadStudentWorks = async (page = 1, pageSize = workPage.value.pageSize || 20) => {
  selectedId.value = null
  detailRecord.value = null
  selectedRecordIds.value = []
  await props.state.loadDirectoryPage?.('archiveRecords', {
    page,
    pageSize,
    sourceType: sourceParam(props.state.archiveFilter.sourceType),
    studentId: props.state.archiveFilter.studentId === 'all' ? undefined : props.state.archiveFilter.studentId,
    classId: props.state.archiveFilter.classId === 'all' ? undefined : props.state.archiveFilter.classId,
    teacherId: props.state.archiveFilter.teacher === 'all' ? undefined : props.state.archiveFilter.teacher,
    dateFrom: props.state.archiveFilter.dateStart || undefined,
    dateTo: props.state.archiveFilter.dateEnd || undefined,
    highlight: props.state.archiveFilter.highlightOnly ? true : undefined,
    mountingStatus: mountingParam(props.state.archiveFilter.frameStatus),
    includeCurrent: true
  })
}
const loadLessonArchives = async (page = 1, pageSize = lessonPage.value.pageSize || 20) => {
  selectedLessonId.value = null
  lessonDetail.value = null
  await props.state.loadDirectoryPage?.('classroomArchives', {
    page,
    pageSize,
    archiveVisible: true,
    classId: lessonFilter.classId === 'all' ? undefined : lessonFilter.classId,
    teacherId: lessonFilter.teacher === 'all' ? undefined : lessonFilter.teacher,
    dateFrom: lessonFilter.dateStart || undefined,
    dateTo: lessonFilter.dateEnd || undefined
  })
}
const loadTeacherEffects = async (page = 1, pageSize = effectPage.value.pageSize || 20) => {
  selectedEffectId.value = null
  effectDetail.value = null
  await props.state.loadDirectoryPage?.('teacherArchives', {
    page,
    pageSize,
    teacherId: effectFilter.teacher === 'all' ? undefined : effectFilter.teacher,
    classId: effectFilter.classId === 'all' ? undefined : effectFilter.classId,
    classTypeId: effectFilter.classTypeId === 'all' ? undefined : effectFilter.classTypeId,
    status: effectFilter.status === 'all' ? undefined : effectFilter.status,
    courseKeyword: effectFilter.courseKeyword.trim() || undefined,
    dateFrom: effectFilter.dateStart || undefined,
    dateTo: effectFilter.dateEnd || undefined
  })
}
const { flush: applyEffectFiltersNow } = useAutoFilter(() => loadTeacherEffects(1), {
  debounced: [() => effectFilter.courseKeyword]
})
const selectFirstIfMissing = () => loadStudentWorks(1)
const resetWorkFilters = () => {
  Object.assign(props.state.archiveFilter, { studentId: 'all', classId: 'all', teacher: 'all', dateStart: '', dateEnd: '', sourceType: 'all', highlightOnly: false, frameStatus: 'all' })
  return loadStudentWorks(1)
}
const resetLessonFilters = () => {
  Object.assign(lessonFilter, { classId: 'all', teacher: 'all', dateStart: '', dateEnd: '' })
  return loadLessonArchives(1)
}
const resetEffectFilters = () => {
  Object.assign(effectFilter, { teacher: 'all', classId: 'all', classTypeId: 'all', status: 'all', courseKeyword: '', dateStart: '', dateEnd: '' })
  return applyEffectFiltersNow()
}

const workFilterTags = computed(() => {
  const filter = props.state.archiveFilter
  return [
    buildSelectFilterTag({
      key: 'student',
      prefix: '学生',
      value: filter.studentId,
      options: studentFilterOptions.value,
      onRemove: () => {
        filter.studentId = 'all'
        void selectFirstIfMissing()
      }
    }),
    buildSelectFilterTag({
      key: 'class',
      prefix: '班级',
      value: filter.classId,
      options: classFilterOptions.value,
      onRemove: () => {
        filter.classId = 'all'
        void selectFirstIfMissing()
      }
    }),
    buildSelectFilterTag({
      key: 'teacher',
      prefix: '老师',
      value: filter.teacher,
      options: teacherFilterOptions.value,
      onRemove: () => {
        filter.teacher = 'all'
        void selectFirstIfMissing()
      }
    }),
    buildSelectFilterTag({
      key: 'source',
      prefix: '来源',
      value: filter.sourceType,
      options: sourceTypeOptions,
      onRemove: () => {
        filter.sourceType = 'all'
        void selectFirstIfMissing()
      }
    }),
    buildSelectFilterTag({
      key: 'frame',
      prefix: '装裱',
      value: filter.frameStatus,
      options: frameStatusOptions,
      onRemove: () => {
        filter.frameStatus = 'all'
        void selectFirstIfMissing()
      }
    }),
    buildDateRangeFilterTag({
      key: 'date',
      prefix: '日期',
      start: filter.dateStart,
      end: filter.dateEnd,
      onRemove: () => {
        filter.dateStart = ''
        filter.dateEnd = ''
        void selectFirstIfMissing()
      }
    }),
    filter.highlightOnly
      ? {
          key: 'highlight',
          label: '只看高光作品',
          onRemove: () => {
            filter.highlightOnly = false
            void selectFirstIfMissing()
          }
        }
      : null
  ].filter(Boolean)
})

const lessonFilterTags = computed(() => [
  buildSelectFilterTag({
    key: 'class',
    prefix: '班级',
    value: lessonFilter.classId,
    options: classFilterOptions.value,
    onRemove: () => {
      lessonFilter.classId = 'all'
      void loadLessonArchives(1)
    }
  }),
  buildSelectFilterTag({
    key: 'teacher',
    prefix: '老师',
    value: lessonFilter.teacher,
    options: teacherFilterOptions.value,
    onRemove: () => {
      lessonFilter.teacher = 'all'
      void loadLessonArchives(1)
    }
  }),
  buildDateRangeFilterTag({
    key: 'date',
    prefix: '日期',
    start: lessonFilter.dateStart,
    end: lessonFilter.dateEnd,
    onRemove: () => {
      lessonFilter.dateStart = ''
      lessonFilter.dateEnd = ''
      void loadLessonArchives(1)
    }
  })
].filter(Boolean))

const effectFilterTags = computed(() => [
  effectFilter.courseKeyword.trim()
    ? {
        key: 'courseKeyword',
        label: `课程名称：${effectFilter.courseKeyword.trim()}`,
        onRemove: () => {
          effectFilter.courseKeyword = ''
          void applyEffectFiltersNow()
        }
      }
    : null,
  buildSelectFilterTag({
    key: 'teacher',
    prefix: '老师',
    value: effectFilter.teacher,
    options: teacherFilterOptions.value,
    onRemove: () => {
      effectFilter.teacher = 'all'
      void loadTeacherEffects(1)
    }
  }),
  buildSelectFilterTag({
    key: 'class',
    prefix: '班级',
    value: effectFilter.classId,
    options: classFilterOptions.value,
    onRemove: () => {
      effectFilter.classId = 'all'
      void loadTeacherEffects(1)
    }
  }),
  buildSelectFilterTag({
    key: 'classType',
    prefix: '班型',
    value: effectFilter.classTypeId,
    options: classTypeOptions.value,
    onRemove: () => {
      effectFilter.classTypeId = 'all'
      void loadTeacherEffects(1)
    }
  }),
  buildSelectFilterTag({
    key: 'status',
    prefix: '状态',
    value: effectFilter.status,
    options: effectStatusOptions,
    onRemove: () => {
      effectFilter.status = 'all'
      void loadTeacherEffects(1)
    }
  }),
  buildDateRangeFilterTag({
    key: 'date',
    prefix: '日期',
    start: effectFilter.dateStart,
    end: effectFilter.dateEnd,
    onRemove: () => {
      effectFilter.dateStart = ''
      effectFilter.dateEnd = ''
      void loadTeacherEffects(1)
    }
  })
].filter(Boolean))

const summarizeTags = (tags, fallback) =>
  tags.length ? tags.map((tag) => tag.label).join(' · ') : fallback

const workFilterSummary = computed(() => summarizeTags(workFilterTags.value, '全部作品档案'))
const lessonFilterSummary = computed(() => summarizeTags(lessonFilterTags.value, '全部课堂档案'))
const effectFilterSummary = computed(() => summarizeTags(effectFilterTags.value, '全部课效档案'))

const toggleRecord = (record) => {
  if (record.archiveStatus === 'CURRENT') return
  selectedId.value = record.id
  selectedRecordIds.value = selectedRecordIds.value.some((id) => sameId(id, record.id))
    ? selectedRecordIds.value.filter((id) => !sameId(id, record.id))
    : [...selectedRecordIds.value, record.id]
}

const toggleAllVisible = () => {
  const visibleIds = selectableWorkRecords.value.map((record) => record.id)
  if (allVisibleSelected.value) {
    selectedRecordIds.value = selectedRecordIds.value.filter((id) => !visibleIds.some((visibleId) => sameId(visibleId, id)))
    return
  }
  selectedRecordIds.value = [...new Set([...selectedRecordIds.value, ...visibleIds])]
}

const openWorkDrawer = async (record) => {
  closeImagePreview()
  selectedId.value = record.id
  detailRecord.value = null
  isEditingWork.value = false
  workEditError.value = ''
  showWorkDrawer.value = true
  try {
    const detail = await props.state.loadDirectoryDetail?.('archiveRecords', record)
    if (sameId(selectedId.value, record.id)) detailRecord.value = { ...record, ...(detail || {}) }
  } catch (error) {
    props.state.notify?.(props.state.directoryErrors?.archiveRecords || error?.message || '作品档案详情加载失败，请重试')
    detailRecord.value = record
  }
}

const loadWorkDraft = () => {
  if (!selected.value) return
  const record = selected.value
  Object.assign(workDraft, {
    title: record.title || `${record.studentName}的${record.course}`,
    description: record.description || '',
    tagsText: (record.tags || []).join('、'),
    note: record.note || '',
    highlight: Boolean(record.highlight),
    highlightNote: record.highlightNote || '',
    framed: Boolean(record.framed),
    framedAt: record.framedAt || '',
    frameFee: record.frameFee ?? 0,
    framerKey: record.framerId ? `staff:${record.framerId}` : record.framerName ? 'external' : '',
    externalFramerName: record.framerId ? '' : record.framerName || '',
    frameNote: record.frameNote || '',
  })
  initialWorkDraft.value = JSON.stringify(workDraft)
  workEditError.value = ''
}

const startWorkEdit = () => {
  if (!canEditSelectedWork.value) return
  loadWorkDraft()
  isEditingWork.value = true
}

const confirmDiscard = (title, message) => confirmAction({ title, message, confirmText: '放弃修改', cancelText: '继续编辑', tone: 'danger' })

const cancelWorkEdit = async () => {
  if (hasUnsavedWorkChanges.value && !(await confirmDiscard('放弃修改', '尚有未保存的修改，确定放弃吗？'))) return
  isEditingWork.value = false
  workEditError.value = ''
}

const closeWorkDrawer = async () => {
  if (hasUnsavedWorkChanges.value && !(await confirmDiscard('关闭编辑', '尚有未保存的修改，确定关闭吗？'))) return
  closeImagePreview()
  isEditingWork.value = false
  workEditError.value = ''
  showWorkDrawer.value = false
}

const saveWorkEdit = async () => {
  workEditError.value = ''
  if (!workDraft.title.trim()) {
    workEditError.value = '请填写作品标题。'
    return
  }
  if (workDraft.framed) {
    if (!workDraft.framedAt) {
      workEditError.value = '请填写装裱日期。'
      return
    }
    if (workDraft.frameFee === '' || Number(workDraft.frameFee) < 0) {
      workEditError.value = '请填写有效的装裱费用，费用可以为 0。'
      return
    }
    if (!workDraft.framerKey) {
      workEditError.value = '请选择装裱人。'
      return
    }
    if (workDraft.framerKey === 'external' && !workDraft.externalFramerName.trim()) {
      workEditError.value = '请填写外部装裱人或机构名称。'
      return
    }
  }
  const staffId = workDraft.framerKey.startsWith('staff:') ? workDraft.framerKey.slice('staff:'.length) : null
  const staff = props.state.teachers.find((item) => sameId(item.id, staffId))
  let saved = null
  try {
    if (selected.value.sourceType === 'extraTask') {
      await props.state.loadDirectoryExtraTaskWorks?.(selected.value.extraTaskId)
      saved = await props.state.updateExtraTaskWork?.(selected.value.id, {
        title: workDraft.title,
        description: workDraft.description,
        tags: workDraft.tagsText.split(/[，,、]/),
        highlight: workDraft.highlight,
        highlightNote: workDraft.highlightNote,
        version: selected.value.version
      })
    } else {
      saved = await props.state.updateArchiveRecord(selected.value.id, {
        title: workDraft.title,
        description: workDraft.description,
        tags: workDraft.tagsText.split(/[，,、]/),
        note: workDraft.note,
        framed: workDraft.framed,
        framedAt: workDraft.framedAt,
        frameFee: workDraft.frameFee,
        framerId: staffId,
        framerName: staff?.name || workDraft.externalFramerName,
        frameNote: workDraft.frameNote
      })
    }
  } catch (error) {
    workEditError.value = error?.message || '作品档案保存失败，请稍后重试'
    props.state.notify?.(workEditError.value)
    return
  }
  if (!saved) return
  isEditingWork.value = false
  initialWorkDraft.value = ''
  await loadStudentWorks(workPage.value.page)
  selectedId.value = saved.id
  detailRecord.value = { ...selected.value, ...saved }
}

const openLessonDrawer = async (lesson) => {
  closeImagePreview()
  selectedLessonId.value = lesson.id
  lessonDetail.value = null
  showLessonDrawer.value = true
  try {
    const detail = await props.state.loadDirectoryDetail?.('classroomArchives', lesson)
    if (sameId(selectedLessonId.value, lesson.id)) {
      const studentWorks = (detail?.studentDeliveries || []).map(normalizeStudentWork)
      lessonDetail.value = {
        ...lesson,
        ...(detail || {}),
        materials: detail?.materials || [],
        studentWorks,
        worksCount: studentWorks.reduce((total, item) => total + Number(item.artworkCount || 0), 0),
        highlights: studentWorks.reduce((total, item) => total + item.artworks.filter((artwork) => artwork.highlight).length, 0)
      }
    }
  } catch (error) {
    props.state.notify?.(props.state.directoryErrors?.classroomArchives || error?.message || '课堂档案详情加载失败，请重试')
    lessonDetail.value = lesson
  }
}

const openEffectDrawer = async (effect) => {
  closeImagePreview()
  selectedEffectId.value = effect.id
  effectDetail.value = null
  showEffectDrawer.value = true
  try {
    const detail = await props.state.loadDirectoryDetail?.('teacherArchives', effect)
    if (sameId(selectedEffectId.value, effect.id)) effectDetail.value = { ...effect, ...(detail || {}) }
  } catch (error) {
    props.state.notify?.(props.state.directoryErrors?.teacherArchives || error?.message || '老师课效详情加载失败，请重试')
    effectDetail.value = effect
  }
}

const openImagePreview = ({ fileId = null, src = '', alt = '', title = '', caption = '' } = {}) => {
  if (!fileId && !src) return
  Object.assign(imagePreview, { open: true, fileId, src, alt, title, caption })
}

const closeImagePreview = () => {
  imagePreview.open = false
}

const previewSelectedArtwork = (artwork, index = 0) => openImagePreview({
  fileId: artwork?.fileId,
  src: artwork?.image,
  alt: selected.value?.studentName,
  title: artwork?.title || `${selected.value?.studentName || '学生'} · 作品${index + 1}`,
  caption: artwork?.highlight ? `高光作品${artwork.highlightNote ? ` · ${artwork.highlightNote}` : ''}` : '归档作品 · 只读'
})

const previewStudentRecord = (record, index = 0) => openImagePreview({
  fileId: record?.fileId,
  src: record?.image,
  alt: record?.title || selected.value?.studentName,
  title: record?.title || `${selected.value?.studentName || '学生'} · 学生记录${index + 1}`,
  caption: '学生记录'
})

const previewLessonAsset = (asset) => openImagePreview({
  fileId: asset.fileId,
  src: asset.image,
  alt: asset.title,
  title: asset.title || asset.type,
  caption: assetMeta(asset)
})

const assetDownloadName = (asset) => {
  const file = asset?.file || {}
  const name = file.originalFilename || asset?.fileName || asset?.title
  if (name) return String(name).replace(/[\\/:*?"<>|]/g, '_')
  const extension = extensionOf(asset)
  return extension ? `download.${extension}` : `download-${asset?.fileId || 'file'}`
}

const downloadLessonAsset = async (asset) => {
  const fileId = asset?.fileId
  if (!fileId || downloadingFileId.value) return
  const filename = assetDownloadName(asset)
  downloadingFileId.value = String(fileId)
  fileDownloadError.value = ''
  try {
    await downloadProtectedFile(fileId, filename)
  } catch {
    fileDownloadError.value = '文件下载失败，请稍后重试。'
  } finally {
    downloadingFileId.value = ''
  }
}

const artworkDownloadName = (artwork, fallbackTitle = '学生作品', index = 0) => {
  const file = artwork?.file || {}
  const name = file.originalFilename || artwork?.fileName || artwork?.title || `${fallbackTitle}${index + 1}`
  return String(name).replace(/[\\/:*?"<>|]/g, '_')
}

const downloadArtwork = async (artwork, fallbackTitle, index = 0) => {
  const fileId = artwork?.fileId
  if (!fileId || downloadingFileId.value) return
  downloadingFileId.value = String(fileId)
  fileDownloadError.value = ''
  try {
    await downloadProtectedFile(fileId, artworkDownloadName(artwork, fallbackTitle, index))
  } catch {
    fileDownloadError.value = '文件下载失败，请稍后重试。'
  } finally {
    downloadingFileId.value = ''
  }
}

const previewLessonWork = (work, artwork, index = 0) => openImagePreview({
  fileId: artwork?.fileId,
  src: artwork?.image,
  alt: work.studentName,
  title: artwork?.title || `${work.studentName || '学生'} · 作品${index + 1}`,
  caption: artwork?.highlight ? `高光作品${artwork.highlightNote ? ` · ${artwork.highlightNote}` : ''}` : (work.course || selectedLesson.value?.course || '课堂作品')
})

const downloadLessonWork = (work, artwork, index = 0) => downloadArtwork(artwork, `${work.studentName || '学生'}作品`, index)

const previewTeacherEffect = () => openImagePreview({
  fileId: selectedEffect.value?.outputFileId || selectedEffect.value?.fileId,
  src: selectedEffect.value?.cover,
  alt: selectedEffect.value?.title,
  title: selectedEffect.value?.title || '老师课效长图'
})

const sendSelectionToProduction = () => {
  if (!selectedRecords.value.length) return
  emit('createPortfolio', {
    recordIds: [...selectedRecordIds.value],
    studentId: singleStudentSelection.value?.id || null
  })
}

const switchTab = (tab) => {
  activeTab.value = tab
  if (tab === 'studentWorks') void loadStudentWorks(1)
  if (tab === 'lessons') void loadLessonArchives(1)
  if (tab === 'teacherEffects') void loadTeacherEffects(1)
}

const loadArchiveReferences = async () => {
  if (archiveReferencesLoaded.value) return
  archiveReferencesLoaded.value = true
  try {
    await Promise.all([
      props.state.loadMasterData?.('teachers', { archiveState: 'ACTIVE', force: false }),
      props.state.loadMasterData?.('students', { archiveState: 'ACTIVE', force: false }),
      props.state.loadMasterData?.('classes', { archiveState: 'ACTIVE', force: false }),
      props.state.loadClassTypes?.()
    ])
  } catch {
    // 页面筛选项失败时由对应列表状态负责展示。
    archiveReferencesLoaded.value = false
  }
}

watch(activeTab, (tab) => {
  void loadArchiveReferences()
  if (tab === 'studentWorks' && !workPage.value.total && !props.state.directoryLoading?.archiveRecords) void loadStudentWorks(1)
  if (tab === 'lessons' && !lessonPage.value.total && !props.state.directoryLoading?.classroomArchives) void loadLessonArchives(1)
  if (tab === 'teacherEffects' && !effectPage.value.total && !props.state.directoryLoading?.teacherArchives) void loadTeacherEffects(1)
}, { immediate: true })

const assetMeta = (asset) => {
  if (asset.fileName) return `${asset.fileName}${asset.fileExt ? ` · ${asset.fileExt.toUpperCase()}` : ''}`
  return asset.visible ? '已展示' : '已隐藏'
}

const mediaTypeOf = (asset) => String(asset?.file?.mediaType || asset?.mediaType || '').toLowerCase()
const extensionOf = (asset) => String(
  asset?.file?.extension || asset?.file?.originalFilename?.split('.').pop() || asset?.title?.split('.').pop() || ''
).replace(/^\./, '').toLowerCase()
const imageExtensions = new Set(['avif', 'bmp', 'gif', 'jpeg', 'jpg', 'png', 'svg', 'webp'])
const videoExtensions = new Set(['avi', 'm4v', 'mov', 'mp4', 'mpeg', 'mpg', 'webm'])
const isImageAsset = (asset) => Boolean(asset?.image) || mediaTypeOf(asset).startsWith('image/') || imageExtensions.has(extensionOf(asset))
const isVideoAsset = (asset) => mediaTypeOf(asset).startsWith('video/') || videoExtensions.has(extensionOf(asset))
const assetFileLabel = (asset) => (extensionOf(asset) || (isVideoAsset(asset) ? 'VIDEO' : 'FILE')).toUpperCase()

const formatFrameFee = (value) => `¥${Number(value || 0).toFixed(2)}`

useBackLayer(showWorkDrawer, closeWorkDrawer)
useBackLayer(() => showLessonDrawer.value && Boolean(selectedLesson.value), () => { showLessonDrawer.value = false })
useBackLayer(() => showEffectDrawer.value && Boolean(selectedEffect.value), () => { showEffectDrawer.value = false })
</script>

<template>
  <button v-if="groupLabel" class="module-back-link" type="button" @click="$emit('backToGroup')"><AppIcon name="back" :size="16" />返回{{ groupLabel }}</button>

  <PageHead title="档案中心" />

  <section class="archive-tabs panel">
    <button v-for="tab in archiveTabs" :key="tab.id" type="button" :class="{ active: activeTab === tab.id }" @click="switchTab(tab.id)">
      <strong>{{ tab.label }}</strong>
      <small v-if="tab.id === 'studentWorks'">{{ archiveStats.works }} 条</small>
      <small v-if="tab.id === 'lessons'">{{ archiveStats.lessons }} 节</small>
      <small v-if="tab.id === 'teacherEffects'">{{ archiveStats.effects }} 条</small>
    </button>
  </section>

  <section v-if="activeTab === 'studentWorks'" class="archive-workspace-layout">
    <FilterBar
      class="archive-filter-bar"
      sheet-title="筛选学生作品"
      :mobile-summary="workFilterSummary"
      :active-filters="workFilterTags"
      :result-count="workPage.total"
      @reset="resetWorkFilters"
    >
      <FilterField label="学生">
        <AdaptiveSelect v-model="state.archiveFilter.studentId" :options="studentFilterOptions" @change="selectFirstIfMissing" />
      </FilterField>
      <FilterField label="班级">
        <AdaptiveSelect v-model="state.archiveFilter.classId" :options="classFilterOptions" @change="selectFirstIfMissing" />
      </FilterField>
      <FilterField label="老师">
        <AdaptiveSelect v-model="state.archiveFilter.teacher" :options="teacherFilterOptions" @change="selectFirstIfMissing" />
      </FilterField>
      <FilterField label="来源">
        <AdaptiveSelect v-model="state.archiveFilter.sourceType" :options="sourceTypeOptions" @change="selectFirstIfMissing" />
      </FilterField>
      <FilterField label="装裱状态">
        <AdaptiveSelect v-model="state.archiveFilter.frameStatus" :options="frameStatusOptions" @change="selectFirstIfMissing" />
      </FilterField>
      <FilterField label="日期范围" kind="range">
        <AppDateRangePicker v-model:start="state.archiveFilter.dateStart" v-model:end="state.archiveFilter.dateEnd" aria-label="作品日期范围" @change="selectFirstIfMissing" />
      </FilterField>
      <label class="filter-check">
        <input v-model="state.archiveFilter.highlightOnly" type="checkbox" @change="selectFirstIfMissing" />
        <span>只看高光作品</span>
      </label>
    </FilterBar>

    <section class="archive-results panel">
      <div class="section-head">
        <div>
          <strong>{{ workPage.total }} 条</strong>
        </div>
        <button class="ghost" :disabled="!workRecords.length" @click="toggleAllVisible"><AppIcon name="check" :size="15" />
          {{ allVisibleSelected ? '取消全选' : '全选当前结果' }}
        </button>
      </div>
      <div v-if="selectedRecordIds.length" class="archive-selection-bar">
        <span>
          <strong>已选 {{ selectedRecordIds.length }} 件作品</strong>
        </span>
        <div class="archive-selection-actions">
          <button class="primary" @click="sendSelectionToProduction"><AppIcon name="send" :size="16" />
            {{ singleStudentSelection ? `去制作中心为${singleStudentSelection.name}成册` : '去制作中心成册' }}
          </button>
        </div>
      </div>
      <article
        v-for="record in workRecords"
        :key="record.id"
        class="archive-row"
        :class="{ active: sameId(selected?.id, record.id), picked: selectedRecordIds.some((id) => sameId(id, record.id)) }"
        @click="openWorkDrawer(record)"
      >
        <label class="archive-pick" @click.stop>
          <input type="checkbox" :disabled="record.archiveStatus === 'CURRENT'" :checked="selectedRecordIds.some((id) => sameId(id, record.id))" @change="toggleRecord(record)" />
        </label>
        <ProtectedMedia :file-id="record.fileId" :src="record.artwork" :alt="record.studentName" />
        <span>
          <strong>{{ record.title || `${record.studentName} · ${record.course}` }}</strong>
          <small>{{ record.date }} {{ record.time }} · {{ record.className }} · {{ record.teacher }}</small>
          <small>{{ record.artworkCount || 0 }} 张作品<span v-if="record.highlight"> · <HighlightMark :size="12" /> {{ record.artworks?.filter((artwork) => artwork.highlight).length || 1 }}</span><span v-if="record.studentRecordCount"> · {{ record.studentRecordCount }} 个学生记录</span></small>
          <em v-if="record.sourceType === 'extraTask'">课外作品</em>
          <AppStatusTag v-if="record.archiveStatus === 'CURRENT'" :size="12" tone="pending" :status="'进行中'" />
          <AppStatusTag v-else :size="12" tone="success" :status="'正式档案'" />
          <HighlightMark v-if="record.highlight" :size="14" />
          <AppStatusTag v-if="record.framed" :size="12" tone="success" :status="'已装裱'" />
          <AppStatusTag v-if="record.collectionIds?.length" :size="12" tone="success" :status="'已入选作品集'" />
        </span>
      </article>
      <div v-if="state.directoryErrors?.archiveRecords" class="notice-box error-box"><small>{{ state.directoryErrors.archiveRecords }}</small><button class="ghost" type="button" @click="loadStudentWorks(workPage.page)"><AppIcon name="retry" :size="15" />重试</button></div>
      <div v-else-if="!workRecords.length && !state.directoryLoading?.archiveRecords"><EmptyState icon="image" title="还没有作品档案" description="课次归档完成后，学生作品会汇集到这里。" /></div>
      <PaginationBar :page="workPage.page" :page-size="workPage.pageSize" :total="workPage.total" :loading="state.directoryLoading?.archiveRecords" @change="loadStudentWorks" @size-change="(size) => loadStudentWorks(1, size)" />
    </section>

  </section>

  <section v-if="activeTab === 'lessons'" class="archive-workspace-layout lesson-archive-layout">
    <FilterBar
      class="archive-filter-bar"
      sheet-title="筛选课堂资料"
      :mobile-summary="lessonFilterSummary"
      :active-filters="lessonFilterTags"
      :result-count="lessonPage.total"
      @reset="resetLessonFilters"
    >
      <FilterField label="班级">
        <AdaptiveSelect v-model="lessonFilter.classId" :options="classFilterOptions" @change="loadLessonArchives(1)" />
      </FilterField>
      <FilterField label="老师">
        <AdaptiveSelect v-model="lessonFilter.teacher" :options="teacherFilterOptions" @change="loadLessonArchives(1)" />
      </FilterField>
      <FilterField label="日期范围" kind="range">
        <AppDateRangePicker v-model:start="lessonFilter.dateStart" v-model:end="lessonFilter.dateEnd" aria-label="课堂日期范围" @change="loadLessonArchives(1)" />
      </FilterField>
    </FilterBar>

    <section class="archive-results panel">
      <button
        v-for="lesson in filteredLessonArchives"
        :key="lesson.id"
        class="lesson-archive-row"
        :class="{ active: sameId(selectedLesson?.id, lesson.id) }"
        @click="openLessonDrawer(lesson)"
      >
        <span>
          <strong>{{ lesson.date }} {{ lesson.time }} · {{ lesson.course }}</strong>
          <small>
            {{ lesson.className }}<template v-if="lesson.classType">（{{ lesson.classType }}）</template>
            <em v-if="lesson.classArchived" class="archived-reference" title="班级已归档" aria-label="班级已归档"><AppIcon name="archive" :size="13" /></em>
            · {{ lesson.teacher }}
            <em v-if="lesson.teacherArchived" class="archived-reference" title="老师已归档" aria-label="老师已归档"><AppIcon name="archive" :size="13" /></em>
            · {{ lesson.lessonType }}
            <AppStatusTag
              :size="12"
              :tone="lesson.archiveStatus === 'CURRENT' ? 'pending' : 'success'"
              :status="lesson.archiveStatus === 'CURRENT' ? '进行中' : '正式档案'"
            />
          </small>
        </span>
        <div>
          <em>{{ lesson.materialCount ?? lesson.materials?.length ?? 0 }} 份资料</em>
          <small>{{ lesson.worksCount }} 件作品<template v-if="lesson.highlights"> · <HighlightMark :size="12" /> {{ lesson.highlights }}</template></small>
        </div>
      </button>
      <div v-if="!filteredLessonArchives.length"><EmptyState icon="archive" title="还没有课堂档案" description="课次完成归档后会出现在这里。" /></div>
      <div v-if="state.directoryErrors?.classroomArchives" class="notice-box error-box"><small>{{ state.directoryErrors.classroomArchives }}</small><button class="ghost" type="button" @click="loadLessonArchives(lessonPage.page)"><AppIcon name="retry" :size="15" />重试</button></div>
      <PaginationBar :page="lessonPage.page" :page-size="lessonPage.pageSize" :total="lessonPage.total" :loading="state.directoryLoading?.classroomArchives" @change="loadLessonArchives" @size-change="(size) => loadLessonArchives(1, size)" />
    </section>

  </section>

  <section v-if="activeTab === 'teacherEffects'" class="archive-workspace-layout teacher-effect-layout">
    <FilterBar
      class="archive-filter-bar"
      sheet-title="筛选老师课效"
      :mobile-summary="effectFilterSummary"
      :active-filters="effectFilterTags"
      :result-count="effectPage.total"
      @submit="applyEffectFiltersNow"
      @reset="resetEffectFilters"
    >
      <FilterField label="课程名称" kind="search">
        <input v-model="effectFilter.courseKeyword" placeholder="输入单节课程名称" />
      </FilterField>
      <FilterField label="老师">
        <AdaptiveSelect v-model="effectFilter.teacher" :options="teacherFilterOptions" @change="loadTeacherEffects(1)" />
      </FilterField>
      <FilterField label="班级">
        <AdaptiveSelect v-model="effectFilter.classId" :options="classFilterOptions" @change="loadTeacherEffects(1)" />
      </FilterField>
      <FilterField label="班型">
        <AdaptiveSelect v-model="effectFilter.classTypeId" :options="classTypeOptions" @change="loadTeacherEffects(1)" />
      </FilterField>
      <FilterField label="状态">
        <AdaptiveSelect v-model="effectFilter.status" :options="effectStatusOptions" @change="loadTeacherEffects(1)" />
      </FilterField>
      <FilterField label="日期范围" kind="range">
        <AppDateRangePicker v-model:start="effectFilter.dateStart" v-model:end="effectFilter.dateEnd" aria-label="课效日期范围" @change="loadTeacherEffects(1)" />
      </FilterField>
    </FilterBar>

    <section class="archive-results panel">
      <button
        v-for="effect in filteredTeacherEffects"
        :key="effect.id"
        class="lesson-archive-row"
        :class="{ active: sameId(selectedEffect?.id, effect.id) }"
        @click="openEffectDrawer(effect)"
      >
        <span>
          <strong>{{ effect.title }}</strong>
          <small>{{ effect.teacher }} · {{ effect.className }}<template v-if="effect.classType">（{{ effect.classType }}）</template></small>
        </span>
        <div>
          <AppStatusTag :status="effect.status" />
          <small>{{ effect.imageCount ?? 0 }} 张图片</small>
        </div>
      </button>
      <div v-if="!filteredTeacherEffects.length"><EmptyState icon="archive" title="还没有课效档案" description="生成并确认课效长图后会出现在这里。" /></div>
      <div v-if="state.directoryErrors?.teacherArchives" class="notice-box error-box"><small>{{ state.directoryErrors.teacherArchives }}</small><button class="ghost" type="button" @click="loadTeacherEffects(effectPage.page)"><AppIcon name="retry" :size="15" />重试</button></div>
      <PaginationBar :page="effectPage.page" :page-size="effectPage.pageSize" :total="effectPage.total" :loading="state.directoryLoading?.teacherArchives" @change="loadTeacherEffects" @size-change="(size) => loadTeacherEffects(1, size)" />
    </section>

  </section>

  <div v-if="showWorkDrawer && selected" class="archive-drawer-backdrop" @click.self="closeWorkDrawer">
    <aside ref="workDrawerElement" class="archive-drawer" role="dialog" aria-modal="true" aria-label="作品归档详情">
      <header class="archive-drawer-head">
        <div>
          <strong>{{ selected.title || `${selected.studentName} · ${selected.course}` }}</strong>
        </div>
        <div class="archive-drawer-actions">
          <button v-if="!isEditingWork && canEditSelectedWork" class="primary" @click="startWorkEdit"><AppIcon name="edit" :size="15" />编辑</button>
          <button v-if="!isEditingWork" class="ghost icon-only" @click="closeWorkDrawer" aria-label="关闭" title="关闭"><AppIcon name="close" :size="16" /></button>
        </div>
      </header>
      <section class="archive-image-readonly">
        <div v-if="selectedWorkArtworks.length" class="archive-work-gallery archive-work-gallery--detail">
          <figure v-for="(artwork, index) in selectedWorkArtworks" :key="`${artwork.artworkId}-${index}`" class="archive-work-artwork">
            <button
              v-if="artwork.fileId || artwork.image"
              class="archive-image-trigger"
              type="button"
              :aria-label="`查看${artwork.title || selected.studentName + '作品' + (index + 1)}`"
              @click="previewSelectedArtwork(artwork, index)"
            >
              <ProtectedMedia class="archive-main-image" :file-id="artwork.fileId" :src="artwork.image" :alt="artwork.title || selected.studentName" :observer-root="workDrawerElement" root-margin="80px" />
              <span class="archive-image-hint" aria-hidden="true"><AppIcon name="zoom-in" :size="18" /></span>
            </button>
            <div v-else class="file-tile archive-main-image-empty">暂无原图</div>
            <figcaption>
              <strong>{{ artwork.title || `作品${index + 1}` }}</strong>
              <span v-if="artwork.highlight" class="archive-highlight-label" title="高光作品" aria-label="高光作品"><AppIcon name="highlight" :size="12" /></span>
              <button v-if="artwork.fileId" class="archive-download-link" type="button" :disabled="Boolean(downloadingFileId)" @click.stop="downloadArtwork(artwork, `${selected.studentName || '学生'}作品`, index)">
                {{ downloadingFileId === String(artwork.fileId) ? '下载中…' : '下载' }}
              </button>
            </figcaption>
            <small v-if="artwork.highlight && artwork.highlightNote" class="archive-highlight-note">{{ artwork.highlightNote }}</small>
          </figure>
        </div>
        <div v-else class="file-tile archive-main-image-empty">暂无原图</div>
        <small class="archive-image-readonly-caption">{{ selected.archiveStatus === 'CURRENT' ? '当前课次作品 · 实时数据' : '正式归档作品 · 只读' }} · 共 {{ selectedWorkArtworks.length }} 张</small>
      </section>
      <section class="archive-detail-group archive-student-record-section">
        <span>学生记录</span>
        <div v-if="selectedStudentRecords.length" class="archive-work-gallery archive-work-gallery--detail student-record-archive-grid">
          <figure v-for="(record, index) in selectedStudentRecords" :key="`${record.assetId || record.fileId}-${index}`" class="archive-work-artwork student-record-archive-card">
            <button
              v-if="!isVideoAsset(record) && (record.fileId || record.image)"
              class="archive-image-trigger archive-image-trigger--card"
              type="button"
              :aria-label="`查看${record.title || '学生记录'}原图`"
              @click="previewStudentRecord(record, index)"
            >
              <ProtectedMedia class="archive-main-image" :file-id="record.fileId" :src="record.image" :alt="record.title || selected.studentName" :observer-root="workDrawerElement" root-margin="80px" />
              <span class="archive-image-hint" aria-hidden="true"><AppIcon name="zoom-in" :size="18" /></span>
            </button>
            <ProtectedMedia
              v-else-if="isVideoAsset(record) && record.fileId"
              class="archive-media-video student-record-archive-video"
              tag="video"
              :file-id="record.fileId"
              :src="record.image"
              :observer-root="workDrawerElement"
              root-margin="80px"
              controls
              preload="metadata"
              muted
              :aria-label="record.title || '学生记录视频'"
            />
            <div v-else class="file-tile archive-main-image-empty">文件不可用</div>
            <figcaption>
              <strong>{{ record.title || `学生记录${index + 1}` }}</strong>
              <span>{{ isVideoAsset(record) ? '视频' : '图片' }}</span>
              <button v-if="record.fileId" class="archive-download-link" type="button" :disabled="Boolean(downloadingFileId)" @click.stop="downloadArtwork(record, `${selected.studentName || '学生'}学生记录`, index)">
                {{ downloadingFileId === String(record.fileId) ? '下载中…' : '下载' }}
              </button>
            </figcaption>
          </figure>
        </div>
        <div v-else><EmptyState icon="student" title="没有学生记录" compact /></div>
        <small class="archive-image-readonly-caption">仅老师可见 · 不计入作品数量 · {{ selected.archiveStatus === 'CURRENT' ? '当前课次实时数据' : '正式归档快照' }}</small>
      </section>
      <section class="archive-detail-group">
        <span>课次信息</span>
        <div class="archive-meta">
          <span><small>学生</small><strong>{{ selected.studentName }}</strong></span>
          <span><small>课程</small><strong>{{ selected.course }}</strong></span>
          <span><small>上课时间</small><strong>{{ selected.date }} {{ selected.time }}</strong></span>
          <span><small>班级</small><strong>{{ selected.className }}</strong></span>
          <span><small>任课老师</small><strong>{{ selected.teacher }}</strong></span>
          <span><small>课次类型</small><strong>{{ selected.lessonType }}</strong></span>
          <span><small>档案来源</small><strong>{{ selected.sourceType === 'extraTask' ? '课外任务作品' : '课堂作品' }}</strong></span>
          <span v-if="selected.sourceType === 'extraTask'"><small>关联任务</small><strong>{{ selected.extraTaskTitle }}</strong></span>
        </div>
      </section>
      <template v-if="isEditingWork">
        <section class="archive-detail-group archive-edit-section">
          <span>作品档案信息</span>
          <div class="form-grid archive-edit-grid">
            <label class="wide">作品标题<input v-model="workDraft.title" /></label>
            <label class="wide">作品说明<textarea v-model="workDraft.description" rows="3" /></label>
            <label class="wide">标签<input v-model="workDraft.tagsText" placeholder="使用逗号或顿号分隔" /></label>
            <label class="wide">档案备注<textarea v-model="workDraft.note" rows="3" /></label>
          </div>
        </section>
        <section class="archive-detail-group archive-edit-section">
          <span>高光信息（归档快照）</span>
          <article class="archive-block highlight">
            <strong>{{ workDraft.highlight ? '高光作品' : '非高光作品' }}</strong>
            <p v-if="workDraft.highlightNote">{{ workDraft.highlightNote }}</p>
          </article>
        </section>
        <section v-if="selected.sourceType !== 'extraTask'" class="archive-detail-group archive-edit-section">
          <span>装裱信息</span>
          <label class="archive-toggle-row">
            <input v-model="workDraft.framed" type="checkbox" />
            <span>作品已装裱</span>
          </label>
          <div v-if="workDraft.framed" class="form-grid archive-edit-grid">
            <label>装裱日期<AppDatePicker v-model="workDraft.framedAt" aria-label="装裱日期" placeholder="选择装裱日期" /></label>
            <label>装裱费用（元）<input v-model="workDraft.frameFee" type="number" min="0" step="0.01" /></label>
            <label class="wide">
              装裱人
              <AdaptiveSelect v-model="workDraft.framerKey" :options="framerOptions" />
            </label>
            <label v-if="workDraft.framerKey === 'external'" class="wide">
              外部装裱人或机构
              <input v-model="workDraft.externalFramerName" />
            </label>
            <label class="wide">装裱备注<textarea v-model="workDraft.frameNote" rows="3" /></label>
          </div>
        </section>
      </template>
      <template v-else>
        <section class="archive-detail-group">
          <span>作品档案信息</span>
          <article class="archive-block">
            <strong>{{ selected.title || `${selected.studentName}的${selected.course}` }}</strong>
            <p v-if="selected.description">{{ selected.description }}</p>
            <div v-if="selected.tags?.length" class="archive-tag-list">
              <em v-for="tag in selected.tags" :key="tag">{{ tag }}</em>
            </div>
            <small v-if="selected.note">备注：{{ selected.note }}</small>
          </article>
        </section>
        <section v-if="selected.sourceType !== 'extraTask'" class="archive-detail-group">
          <span>装裱信息</span>
          <article v-if="selected.framed" class="archive-block framed">
            <strong>已装裱</strong>
            <div class="archive-frame-summary">
              <span><small>装裱日期</small><strong>{{ selected.framedAt }}</strong></span>
              <span><small>装裱费用</small><strong>{{ formatFrameFee(selected.frameFee) }}</strong></span>
              <span><small>装裱人</small><strong>{{ selected.framerName }}</strong></span>
            </div>
            <p v-if="selected.frameNote">{{ selected.frameNote }}</p>
          </article>
          <article v-else class="archive-block">
            <strong>未装裱</strong>
          </article>
        </section>
      </template>
      <section class="archive-detail-group">
        <span>本节课内容 · 只读</span>
        <article v-if="selected.totalFeedback || selected.feedback" class="archive-block">
          <strong>{{ selected.totalFeedback ? '总课评' : '课评' }}</strong>
          <p>{{ selected.totalFeedback || selected.feedback }}</p>
        </article>
        <article v-if="selected.totalFeedback && selected.personalFeedback" class="archive-block">
          <strong>学生补充课评</strong>
          <p>{{ selected.personalFeedback }}</p>
        </article>
        <article class="archive-block">
          <strong>课后任务</strong>
          <p>{{ selected.homework }}</p>
        </article>
        <article class="archive-block">
          <strong>家长页面</strong>
          <p>{{ selected.shareUrl }}</p>
        </article>
      </section>
      <section v-if="!isEditingWork" class="archive-detail-group">
        <span>高光与复用</span>
        <div v-if="selectedWorkArtworks.some((artwork) => artwork.highlight)" class="archive-highlight-list">
          <article v-for="(artwork, index) in selectedWorkArtworks.filter((item) => item.highlight)" :key="`${artwork.artworkId}-${index}`" class="archive-block highlight">
            <strong>{{ artwork.title || `作品${index + 1}` }}</strong>
            <p>{{ artwork.highlightNote || '已标记为高光作品。' }}</p>
          </article>
        </div>
        <article v-else-if="selected.highlight" class="archive-block highlight">
          <strong>高光说明</strong>
          <p>{{ selected.highlightNote || '已标记为高光作品。' }}</p>
        </article>
        <article v-else class="archive-block">
          <strong>高光状态</strong>
          <p>当前作品未标记为高光。</p>
        </article>
      </section>
      <section v-if="!isEditingWork && (selected.updatedAt || selectedWorkLogs.length)" class="archive-detail-group">
        <span>变更记录</span>
        <article v-if="selected.updatedAt" class="archive-update-summary">
          <strong>最近更新</strong>
          <small>{{ selected.updatedBy }} · {{ selected.updatedAt }}</small>
        </article>
        <details v-if="selectedWorkLogs.length" class="archive-history">
          <summary>查看全部 {{ selectedWorkLogs.length }} 次修改</summary>
          <article v-for="log in selectedWorkLogs" :key="log.id">
            <header>
              <strong>{{ log.operator }}</strong>
              <small>{{ log.time }} · {{ log.reason }}</small>
            </header>
            <p v-for="change in log.changes" :key="change.field">
              {{ change.label }}：{{ change.before }} → {{ change.after }}
            </p>
          </article>
        </details>
      </section>
      <footer v-if="isEditingWork" class="archive-edit-actions">
        <p v-if="workEditError">{{ workEditError }}</p>
        <div>
          <button class="ghost icon-only" @click="cancelWorkEdit" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
          <button class="primary" @click="saveWorkEdit"><AppIcon name="save" :size="16" />保存修改</button>
        </div>
      </footer>
    </aside>
  </div>

  <div v-if="showLessonDrawer && selectedLesson" class="archive-drawer-backdrop" @click.self="showLessonDrawer = false">
    <aside ref="lessonDrawerElement" class="archive-drawer lesson-archive-detail" role="dialog" aria-modal="true" aria-label="课堂完整档案">
      <header class="archive-drawer-head">
        <div>
          <strong>{{ selectedLesson.className }} · {{ selectedLesson.course }} · {{ selectedLesson.archiveStatus === 'CURRENT' ? '进行中' : '正式档案' }}</strong>
        </div>
        <button class="ghost icon-only" @click="showLessonDrawer = false" aria-label="关闭" title="关闭"><AppIcon name="close" :size="16" /></button>
      </header>

      <section class="archive-overview-grid">
        <article><span>学生作品 / 学生数</span><strong>{{ selectedLesson.worksCount }} / {{ selectedLesson.studentWorks.length }}</strong></article>
        <article><span>资料文件</span><strong>{{ selectedLessonAssets.length }}</strong></article>
        <article><span>高光作品</span><strong>{{ selectedLesson.highlights }}</strong></article>
        <article><span>班级类型</span><strong>{{ selectedLesson.classType }}</strong></article>
      </section>

      <section class="archive-detail-group">
        <span>课次信息</span>
        <div class="archive-meta">
          <span>{{ selectedLesson.date }} {{ selectedLesson.time || '未记录时间' }}</span>
          <span>{{ selectedLesson.teacher }}<em v-if="selectedLesson.teacherArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em></span>
          <span>{{ selectedLesson.className }}<template v-if="selectedLesson.classType">（{{ selectedLesson.classType }}）</template><em v-if="selectedLesson.classArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em></span>
          <span>{{ selectedLesson.lessonType }}</span>
        </div>
      </section>

      <section v-if="selectedLesson.archiveVersions?.length" class="archive-detail-group">
        <span>归档版本</span>
        <div class="archive-meta">
          <span v-for="version in selectedLesson.archiveVersions" :key="version.id">V{{ version.versionNo }} · {{ version.createdAt }}</span>
        </div>
      </section>

      <section class="archive-detail-group">
        <span>备课与课堂资料</span>
        <div v-if="selectedLessonAssets.length" class="lesson-asset-grid">
          <article v-for="asset in selectedLessonAssets" :key="asset.id">
            <button
              v-if="isImageAsset(asset) && (asset.image || asset.fileId)"
              class="archive-image-trigger archive-image-trigger--card"
              type="button"
              :aria-label="`查看${asset.title || asset.type}原图`"
              @click="previewLessonAsset(asset)"
            >
              <ProtectedMedia :file-id="asset.fileId" :src="asset.image" :alt="asset.title" :observer-root="lessonDrawerElement" root-margin="80px" />
              <span class="archive-image-hint" aria-hidden="true"><AppIcon name="zoom-in" :size="18" /></span>
            </button>
            <ProtectedMedia
              v-else-if="isVideoAsset(asset) && asset.fileId"
              class="archive-media-video"
              tag="video"
              :file-id="asset.fileId"
              :observer-root="lessonDrawerElement"
              root-margin="80px"
              controls
              preload="metadata"
              :aria-label="asset.title || asset.type"
            />
            <button
              v-else-if="asset.fileId"
              class="file-tile archive-file-tile archive-file-download"
              type="button"
              :disabled="downloadingFileId === String(asset.fileId)"
              :aria-label="`下载${asset.title || asset.type || '文件'}`"
              @click="downloadLessonAsset(asset)"
            >
              <strong>{{ assetFileLabel(asset) }}</strong>
              <small><LoadingSpinner v-if="downloadingFileId === String(asset.fileId)" :size="14" /><AppIcon v-else name="download" :size="14" /></small>
            </button>
            <div v-else class="file-tile archive-file-tile">
              <strong>{{ assetFileLabel(asset) }}</strong>
              <small>{{ isImageAsset(asset) ? '图片文件不可用' : '非图片文件' }}</small>
            </div>
            <span>{{ asset.type }} · {{ asset.archiveRole }}</span>
            <strong>{{ asset.title }}</strong>
            <small>{{ assetMeta(asset) }}</small>
          </article>
        </div>
        <div v-else><EmptyState icon="file" title="没有课堂资料" compact /></div>
        <div v-if="fileDownloadError" class="notice-box archive-download-error">
          <small>{{ fileDownloadError }}</small>
        </div>
      </section>

      <section class="archive-detail-group">
        <span>学生作品概览</span>
        <div class="lesson-work-grid">
          <article v-for="work in selectedLessonWorks" :key="work.id || work.studentId" :class="{ missing: !work.imageMatched }">
            <div v-if="work.artworks.length" class="archive-work-gallery">
              <figure v-for="(artwork, index) in work.artworks" :key="`${artwork.artworkId}-${index}`" class="archive-work-artwork">
                <button
                  v-if="artwork.fileId || artwork.image"
                  class="archive-image-trigger archive-image-trigger--card"
                  type="button"
                  :aria-label="`查看${work.studentName || '学生'}第${index + 1}张作品`"
                  @click="previewLessonWork(work, artwork, index)"
                >
                  <ProtectedMedia :file-id="artwork.fileId" :src="artwork.image" :alt="artwork.title || work.studentName" :observer-root="lessonDrawerElement" root-margin="80px" />
                  <span class="archive-image-hint" aria-hidden="true"><AppIcon name="zoom-in" :size="18" /></span>
                </button>
                <div v-else class="file-tile">缺图</div>
                <figcaption>
                  <span>{{ artwork.title || `作品${index + 1}` }}</span>
                  <HighlightMark v-if="artwork.highlight" :size="13" />
                  <button v-if="artwork.fileId" class="archive-download-link" type="button" :disabled="Boolean(downloadingFileId)" @click.stop="downloadLessonWork(work, artwork, index)">
                    {{ downloadingFileId === String(artwork.fileId) ? '下载中…' : '下载' }}
                  </button>
                </figcaption>
              </figure>
            </div>
            <div v-else class="file-tile">缺图</div>
            <strong>{{ work.studentName }}</strong>
            <small>{{ work.course || selectedLesson.course }}</small>
            <em v-if="work.highlight">{{ work.artworkCount }} 张作品 · <HighlightMark :size="12" /> {{ work.artworks.filter((artwork) => artwork.highlight).length }}</em>
          </article>
        </div>
      </section>
    </aside>
  </div>

  <div v-if="showEffectDrawer && selectedEffect" class="archive-drawer-backdrop" @click.self="showEffectDrawer = false">
    <aside ref="effectDrawerElement" class="archive-drawer" role="dialog" aria-modal="true" aria-label="课效长图详情">
      <header class="archive-drawer-head">
        <div>
          <strong>{{ [selectedEffect.teacher, selectedEffect.course].filter(Boolean).join(' · ') }}</strong>
        </div>
        <button class="ghost icon-only" @click="showEffectDrawer = false" aria-label="关闭" title="关闭"><AppIcon name="close" :size="16" /></button>
      </header>
      <section class="teacher-effect-preview">
        <div>
          <strong>{{ selectedEffect.title }}</strong>
        </div>
        <button
          v-if="selectedEffect.outputFileId || selectedEffect.fileId"
          class="archive-image-trigger"
          type="button"
          aria-label="查看课效长图原图"
          @click="previewTeacherEffect"
        >
          <ProtectedMedia
            class="teacher-effect-preview-image"
            :file-id="selectedEffect.outputFileId || selectedEffect.fileId"
            :alt="selectedEffect.title"
            variant="preview"
            :observer-root="effectDrawerElement"
            root-margin="80px"
          />
          <span class="archive-image-hint" aria-hidden="true"><AppIcon name="zoom-in" :size="18" /></span>
        </button>
        <div v-else class="file-tile">
          <strong>{{ selectedEffect.status || '待生成' }}</strong>
          <small>长图尚未生成，请返回课后工作台完成生成。</small>
        </div>
      </section>
      <section class="archive-detail-group">
        <span>归档信息</span>
        <div class="archive-meta">
          <span>{{ selectedEffect.date }} {{ selectedEffect.time || '' }}</span>
          <span>{{ selectedEffect.className }}<template v-if="selectedEffect.classType">（{{ selectedEffect.classType }}）</template></span>
          <span>{{ selectedEffect.teacher }}</span>
          <span>{{ selectedEffect.status }}</span>
        </div>
      </section>
      <section v-if="selectedEffect.cloudPath" class="archive-detail-group">
        <span>云盘路径</span>
        <article class="archive-block">
          <p>{{ selectedEffect.cloudPath }}</p>
        </article>
      </section>
    </aside>
  </div>

  <ArchiveImagePreview
    :open="imagePreview.open"
    :file-id="imagePreview.fileId"
    :src="imagePreview.src"
    :alt="imagePreview.alt"
    :title="imagePreview.title"
    :caption="imagePreview.caption"
    @close="closeImagePreview"
  />

</template>
