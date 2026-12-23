<script setup>
import SkeletonList from '../components/common/SkeletonList.vue'
import EmptyState from '../components/common/EmptyState.vue'
import { confirmAction, promptAction } from '../services/confirmDialog'
import HintTip from '../components/common/HintTip.vue'
import LoadingSpinner from '../components/common/LoadingSpinner.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useBackLayer } from '../composables/useBackLayer'
import { useMobileMedia } from '../composables/useMobileMedia'
import AppIcon from '../components/common/AppIcon.vue'
import AppStatusTag from '../components/common/AppStatusTag.vue'
import PageHead from '../components/layout/PageHead.vue'
import PaginationBar from '../components/common/PaginationBar.vue'
import DirectoryDrawer from '../components/common/DirectoryDrawer.vue'
import RequiredMark from '../components/common/RequiredMark.vue'
import FilterBar from '../components/common/FilterBar.vue'
import FilterField from '../components/common/FilterField.vue'
import { useAutoFilter } from '../composables/useAutoFilter'
import { buildSelectFilterTag } from '../utils/filterSummary'
import ScheduleSlotEditor from '../components/masterdata/ScheduleSlotEditor.vue'
import ClassLessonGenerationDialog from '../components/masterdata/ClassLessonGenerationDialog.vue'
import StudentAvatar from '../components/common/StudentAvatar.vue'
import { sameId } from '../services/mappers'

const props = defineProps({
  state: {
    type: Object,
    required: true
  },
  entity: {
    type: String,
    required: true
  },
  groupLabel: {
    type: String,
    default: ''
  }
})
const emit = defineEmits(['open-import', 'backToGroup'])

const selectedId = ref(null)
const mode = ref('detail')
const isMobileFlow = ref(false)
const mobileShowingDetail = ref(false)
const studentDetailTab = ref('profile')
const communicationView = ref('list')
const communicationEditingId = ref(null)
const communicationMethodFilter = ref('全部方式')
const communicationFollowFilter = ref('全部记录')
const archiveState = ref('ACTIVE')
const queryInput = ref('')
const statusInput = ref('all')
const teacherInput = ref('all')
const courseCategoryInput = ref('all')
const courseInput = ref('all')
const classTypeInput = ref('all')
const classInput = ref('all')
const detailRecord = ref(null)
const detailLoading = ref(false)
const detailError = ref('')
const saving = ref(false)
const detailRequestId = ref(0)
const draftBaseline = ref('')
const studentWecomGroup = ref(null)
const wecomGroupDialogOpen = ref(false)
const wecomGroupLoading = ref(false)
const wecomGroupQuery = ref('')
const selectedWecomGroupId = ref(null)
const generationClass = ref(null)
const showGenerationDialog = ref(false)
const classStudentSearch = ref('')
const classStudentOnlyUnassigned = ref(false)
const classStudentFilterTab = ref('all')
const classStudentPickerOpen = ref(false)
const studentAvatarInput = ref(null)
const studentAvatarFile = ref(null)
const studentAvatarPreview = ref('')
const studentAvatarRemoved = ref(false)

const releaseStudentAvatarPreview = () => {
  if (!studentAvatarPreview.value) return
  URL.revokeObjectURL(studentAvatarPreview.value)
  studentAvatarPreview.value = ''
}

const resetStudentAvatarPending = () => {
  releaseStudentAvatarPreview()
  studentAvatarFile.value = null
  studentAvatarRemoved.value = false
  if (studentAvatarInput.value) studentAvatarInput.value.value = ''
}

const studentAvatarDirty = computed(() => Boolean(studentAvatarFile.value) || studentAvatarRemoved.value)
const chooseStudentAvatar = () => {
  if (formReadonly.value || props.entity !== 'students') return
  studentAvatarInput.value?.click()
}

const handleStudentAvatarChange = (event) => {
  const file = event.target.files?.[0]
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    props.state.notify?.('头像仅支持 JPG、PNG、WebP 或 GIF 图片')
    event.target.value = ''
    return
  }
  releaseStudentAvatarPreview()
  studentAvatarFile.value = file
  studentAvatarRemoved.value = false
  studentAvatarPreview.value = URL.createObjectURL(file)
}

const removeStudentAvatar = () => {
  const hadAvatar = Boolean(draft.value?.avatarFileId)
  releaseStudentAvatarPreview()
  studentAvatarFile.value = null
  studentAvatarRemoved.value = hadAvatar
  if (studentAvatarInput.value) studentAvatarInput.value.value = ''
}

onBeforeUnmount(releaseStudentAvatarPreview)

const studentProfileSections = [
  {
    title: '家庭画像',
    fields: [
      { key: 'residentialCommunity', label: '现住小区', hint: '教育消费力 & 距离' },
      { key: 'schoolName', label: '就读学校', hint: '教育消费力' },
      { key: 'trainingBrandInterest', label: '培训班品牌-兴趣', hint: '教育消费力 & 时间' }
    ]
  },
  {
    title: '母亲信息',
    fields: [
      { key: 'motherOccupation', label: '母职业职务', hint: '教育消费力 & 决策影响' },
      { key: 'motherSocialCircleEducation', label: '朋友圈-类别-学历', hint: '决策影响' },
      { key: 'motherCompanionTime', label: '陪伴时间 & 情况', hint: '决策影响' }
    ]
  },
  {
    title: '父亲信息',
    fields: [
      { key: 'fatherOccupation', label: '父职业职务', hint: '教育消费力 & 决策影响' },
      { key: 'fatherSocialCircleEducation', label: '朋友圈-类别-学历', hint: '决策影响' },
      { key: 'fatherCompanionTime', label: '陪伴时间 & 情况', hint: '决策影响' }
    ]
  },
  {
    title: '带养与决策',
    fields: [
      { key: 'caregivingMode', label: '代养模式', hint: '决策人和带养人关系' },
      { key: 'siblingRank', label: '家里孩子数量-排行', hint: '决策影响-家庭结构' },
      { key: 'primaryCaregiver', label: '带养人', hint: '直接或间接获取决策人信息' },
      { key: 'householdMembers', label: '现居一起的家庭成员', hint: '长辈、保姆、兄弟姐妹、父母全职自带' },
      { key: 'purchaseDecisionPower', label: '购买决策权', hint: '谁主要决策？谁能阻碍决策？' },
      { key: 'decisionInterviewTime', label: '决策人可面谈时间', hint: '判断面咨或签单时间，是否属于A类' }
    ]
  }
]

const studentProfileBlank = () =>
  Object.fromEntries(studentProfileSections.flatMap((section) => section.fields.map((field) => [field.key, ''])))

const config = computed(() => {
  const map = {
    teachers: { title: '老师管理', action: '新增老师', empty: '还没有老师', emptyIcon: 'teacher' },
    students: { title: '学生管理', action: '新增学生', empty: '还没有学生', emptyIcon: 'student' },
    classes: { title: '班级管理', action: '新增班级', empty: '还没有班级', emptyIcon: 'class' },
    courseCategories: { title: '关联课程', action: '新增关联课程', empty: '还没有关联课程', emptyIcon: 'course' },
    courses: { title: '课程资料', action: '新增课程资料', empty: '还没有课程资料', emptyIcon: 'course' },
    externalLinks: { title: '学习资源', action: '新增学习资源', empty: '还没有学习资源', emptyIcon: 'link' }
  }
  return map[props.entity]
})

const records = computed(() => {
  return props.state.directoryPages?.[props.entity]?.items || []
})

const activeItems = (items = []) => items.filter((item) => !item.archived)
const enabledCourseCategories = computed(() =>
  activeItems(props.state.courseCategories || []).filter((item) => item.status === '启用')
)
const defaultCourseCategoryId = computed(() => {
  // 在关联课程完整列表视图中直接按当前顺序计算默认项，拖拽或移动时可即时同步徽标。
  if (
    props.entity === 'courseCategories'
    && archiveState.value === 'ACTIVE'
    && statusInput.value === 'all'
    && !queryInput.value.trim()
    && directoryState.value.page === 1
  ) {
    return records.value.find((item) => !item.archived && item.status === '启用')?.id ?? null
  }
  return enabledCourseCategories.value[0]?.id ?? null
})
const reorderingCourseCategories = ref(false)
const draggingCategoryId = ref(null)
const dragOverCategoryId = ref(null)

const selected = computed(() => detailRecord.value || records.value.find((item) => sameId(item.id, selectedId.value)) || null)
const directoryState = computed(() => props.state.directoryPages?.[props.entity] || { page: 1, pageSize: 20, total: 0, items: [] })
const drawerOpen = computed(() => mode.value === 'new' || Boolean(selected.value && (!isMobileFlow.value || mobileShowingDetail.value)))
const canEditMasterData = computed(() => {
  if (typeof props.state.canEditMasterData === 'boolean') return props.state.canEditMasterData
  const permissions = props.state.currentUser?.permissions || []
  return permissions.includes('masterdata.edit')
})
const canGenerateLessons = computed(() => canEditMasterData.value && (props.state.canEditLessons?.value ?? props.state.canEditLessons) !== false)
const canReorderCourseCategories = computed(() => (
  props.entity === 'courseCategories'
  && canEditMasterData.value
  && archiveState.value === 'ACTIVE'
  && statusInput.value === 'all'
  && !queryInput.value.trim()
  && records.value.length > 1
  && directoryState.value.page === 1
  && directoryState.value.total <= records.value.length
))
const closeGenerationDialog = (result) => {
  showGenerationDialog.value = false
  props.state.notify?.(`新生成 ${result?.createdCount || 0} 节，已有 ${result?.existingCount || 0} 节，跳过 ${result?.skippedCount || 0} 节`)
}
const entityLabel = computed(() => ({ teachers: '老师', students: '学生', classes: '班级', courseCategories: '关联课程', courses: '课程资料', externalLinks: '学习资源' }[props.entity] || '记录'))
const isArchivableEntity = computed(() => props.entity !== 'externalLinks')
const showArchiveFilter = computed(() => isArchivableEntity.value && props.entity !== 'students')
const draftSnapshot = (value) => JSON.stringify(value || {})
const isDirty = computed(() => mode.value !== 'detail' && (draftBaseline.value !== draftSnapshot(draft.value) || studentAvatarDirty.value))
const studentAvatarOnlyDirty = computed(() => props.entity === 'students'
  && mode.value === 'edit'
  && studentAvatarDirty.value
  && draftBaseline.value === draftSnapshot(draft.value))
const formReadonly = computed(() => mode.value === 'detail' || detailLoading.value || saving.value || !canEditMasterData.value)
const showMasterActions = computed(() => mode.value !== 'detail' && (props.entity !== 'students' || studentDetailTab.value === 'profile'))
const showCloseAction = computed(() => mode.value === 'detail' || (props.entity === 'students' && studentDetailTab.value === 'communication'))
const statusOptions = computed(() => {
  if (props.entity === 'teachers' || props.entity === 'courseCategories' || props.entity === 'courses' || props.entity === 'externalLinks') return [{ label: '全部状态', value: 'all' }, { label: '启用', value: 'ENABLED' }, { label: '停用', value: 'DISABLED' }]
  if (props.entity === 'students') return [{ label: '全部状态', value: 'all' }, { label: '在读', value: 'ENROLLED' }, { label: '请假', value: 'ON_LEAVE' }, { label: '退费', value: 'GRADUATED' }, { label: '停课', value: 'DISABLED' }]
  return [{ label: '全部状态', value: 'all' }, { label: '筹备中', value: 'PREPARING' }, { label: '开班中', value: 'ACTIVE' }, { label: '停课', value: 'SUSPENDED' }, { label: '结课', value: 'CLOSED' }]
})
const teacherFilterOptions = computed(() => [
  { label: '全部老师', value: 'all' },
  ...(props.state.teachers || []).map((item) => ({ label: item.name, value: item.id }))
])
const courseCategoryFilterOptions = computed(() => [
  { label: '全部关联课程', value: 'all' },
  ...(props.state.courseCategories || []).map((item) => ({ label: item.name, value: item.id }))
])
const courseFilterOptions = computed(() => [
  { label: '全部课程资料', value: 'all' },
  ...(props.state.courses || []).map((item) => ({ label: item.title, value: item.id }))
])
const classTypeFilterOptions = computed(() => [
  { label: '全部班型', value: 'all' },
  ...(props.state.classTypes || []).map((item) => ({ label: item.name, value: item.id }))
])

const availableStudentProfileSections = computed(() => {
  if (props.entity !== 'students') return []
  const configuredFields = props.state.studentProfileFields || []
  const resolveField = (field) => {
    const remote = props.state.studentProfileFieldFor?.(field.key)
    return remote ? { ...field, label: remote.label || field.label, fieldType: remote.fieldType, fieldId: remote.id } : null
  }
  const sections = studentProfileSections
    .map((section) => ({ ...section, fields: section.fields.map(resolveField).filter(Boolean) }))
    .filter((section) => section.fields.length)
  const knownKeys = new Set(sections.flatMap((section) => section.fields.map((field) => field.key)))
  const extraFields = configuredFields
    .filter((field) => field.id && !knownKeys.has(props.state.profileUiKey?.(field.fieldKey) || field.fieldKey))
    .map((field) => ({
      key: props.state.profileUiKey?.(field.fieldKey) || field.fieldKey,
      label: field.label || field.fieldKey,
      hint: field.fieldType || 'CRM 字段',
      fieldType: field.fieldType,
      fieldId: field.id
    }))
  if (extraFields.length) sections.push({ title: '其他 CRM 档案字段', fields: extraFields })
  return sections
})

const blankDraft = () => {
  if (props.entity === 'teachers') {
    return {
      name: '',
      phone: '',
      role: '老师',
      title: '老师',
      status: '启用',
      note: '',
      userId: null
    }
  }
  if (props.entity === 'students') {
    return {
      name: '',
      nickname: '',
      age: 6,
      parent: '',
      phone: '',
      classId: activeItems(props.state.classes)[0]?.id,
      status: '在读',
      note: '',
      ...studentProfileBlank()
    }
  }
  if (props.entity === 'classes') {
    return {
      name: '',
      scheduleSlots: [],
      teacherId: activeItems(props.state.teachers)[0]?.id,
      courseCategoryId: defaultCourseCategoryId.value,
      status: '筹备中',
      studentIds: []
    }
  }
  if (props.entity === 'courseCategories') {
    return {
      name: '',
      status: '启用'
    }
  }
  if (props.entity === 'externalLinks') {
    return {
      title: '',
      url: '',
      platform: '通用链接',
      note: '',
      courseId: null,
      courseIds: [],
      status: '启用'
    }
  }
  return {
    title: '',
    age: '5-7岁',
    goal: '',
    materials: '',
    reference: '',
    defaultFocus: '色彩',
    commentTemplate: props.state.templates.comment[0]?.name,
    imageTemplate: props.state.templates.image[0]?.name,
    onlineLinks: []
  }
}

const cloneRecord = (record) => JSON.parse(JSON.stringify(record || blankDraft()))
const draft = ref(blankDraft())
const studentAvatarStudent = computed(() => ({
  ...(draft.value || {}),
  avatarFileId: studentAvatarRemoved.value ? null : draft.value?.avatarFileId
}))
const setDraft = (value, { clean = true } = {}) => {
  resetStudentAvatarPending()
  draft.value = cloneRecord(value)
  if (clean) draftBaseline.value = draftSnapshot(draft.value)
}
const markDraftClean = () => {
  draftBaseline.value = draftSnapshot(draft.value)
}
const isTemporaryClassDraft = () => {
  if (props.entity !== 'classes') return false
  const classTypeName = draft.value.classTypeName
    || props.state.classTypes?.find((item) => sameId(item.id, draft.value.classTypeId))?.name
  return classTypeName === '临时班'
}
const classRosterRequired = computed(() => props.entity === 'classes'
  && draft.value.status === '开班中'
  && !isTemporaryClassDraft())
const classRosterMissing = computed(() => classRosterRequired.value && !(draft.value.studentIds || []).length)
const activeClassStudents = computed(() => activeItems(props.state.students || []))
const selectedClassStudents = computed(() => {
  const selectedIds = draft.value.studentIds || []
  return activeClassStudents.value.filter((student) => selectedIds.some((id) => sameId(id, student.id)))
})
const selectedClassStudentCount = computed(() => (draft.value.studentIds || []).length)
const classStudentCount = computed(() => activeClassStudents.value.length)
const unassignedClassStudentCount = computed(() => activeClassStudents.value.filter((student) => !student.classId).length)
const visibleClassStudents = computed(() => {
  const keyword = classStudentSearch.value.trim().toLocaleLowerCase()
  const selectedIds = draft.value.studentIds || []
  const isSelected = (student) => selectedIds.some((id) => sameId(id, student.id))
  const filtered = activeClassStudents.value.filter((student) => {
    if (classStudentFilterTab.value === 'selected' && !isSelected(student)) return false
    if (classStudentOnlyUnassigned.value && student.classId) return false
    if (!keyword) return true
    return [student.name, student.nickname, student.phone, student.parent, student.studentNo, student.studentNumber]
      .filter(Boolean)
      .some((value) => String(value).toLocaleLowerCase().includes(keyword))
  })
  // 手机端全屏选人时不实时重排，避免勾选后列表跳动；桌面端保留已选置顶。
  if (isMobileFlow.value) return filtered
  return [...filtered].sort((left, right) => Number(isSelected(right)) - Number(isSelected(left)))
})
const blankCommunicationDraft = () => ({
  studentId: selected.value?.id || null,
  contactPerson: selected.value?.parent || '',
  contactRole: '家长',
  contactMethod: '微信',
  content: '',
  followUpAction: '',
  recordedBy: props.state.currentUser?.name || '',
  recordedAt: props.state.nowText()
})
const communicationDraft = ref(blankCommunicationDraft())

const selectedCommunicationRecords = computed(() => {
  if (props.entity !== 'students' || !selected.value) return []
  return props.state.communicationRecordsFor(selected.value.id)
})
const communicationMethodOptions = computed(() => [
  '全部方式',
  ...new Set(selectedCommunicationRecords.value.map((record) => record.contactMethod).filter(Boolean))
])
const visibleCommunicationRecords = computed(() =>
  selectedCommunicationRecords.value
    .filter((record) => communicationMethodFilter.value === '全部方式' || record.contactMethod === communicationMethodFilter.value)
    .filter((record) => {
      if (communicationFollowFilter.value === '待跟进') return Boolean(record.followUpAction)
      if (communicationFollowFilter.value === '无跟进') return !record.followUpAction
      return true
    })
)
const communicationSummary = computed(() => ({
  total: selectedCommunicationRecords.value.length,
  pending: selectedCommunicationRecords.value.filter((record) => record.followUpAction).length
}))

const currentStudentWecomGroup = computed(() => studentWecomGroup.value?.group || selected.value?.wecomGroup || null)
const availableWecomGroups = computed(() => {
  const query = wecomGroupQuery.value.trim().toLowerCase()
  return (props.state.wecomGroups || []).filter((group) => group.status === 'ACTIVE' && group.ownerUserid).filter((group) => {
    if (!query) return true
    return [group.name, group.ownerName, group.ownerUserid, group.chatId].some((value) => String(value || '').toLowerCase().includes(query))
  })
})
const wecomGroupStatusLabel = (group) => {
  if (!group) return '未绑定'
  if (group.status === 'DISMISSED') return '群已解散'
  if (group.status === 'STALE') return '群信息过期'
  if (!group.ownerUserid) return '群主不可用'
  return `已绑定：${group.name || '未命名客户群'}`
}
const wecomGroupSummary = (group) => {
  if (!group) return '未绑定'
  const name = group.name || '未命名客户群'
  const status = wecomGroupStatusLabel(group)
  return status === `已绑定：${name}` ? status : `${status} · ${name}`
}

const resetDraft = () => {
  const base = mode.value === 'new' ? blankDraft() : cloneRecord(selected.value)
  const profile = props.entity === 'students' && mode.value !== 'new' ? props.state.studentProfileFor?.(selected.value?.id) : null
  draft.value = { ...base, ...(profile?.valueMap || {}) }
  markDraftClean()
}

const resetCommunicationDraft = () => {
  communicationEditingId.value = null
  communicationView.value = 'list'
  communicationDraft.value = blankCommunicationDraft()
}

const archiveStateLabel = computed(() => ({ ACTIVE: '当前数据', ARCHIVED: '已归档', ALL: '全部' }[archiveState.value] || '当前数据'))
const archiveStateOptions = [
  { label: '当前数据', value: 'ACTIVE' },
  { label: '已归档', value: 'ARCHIVED' },
  { label: '全部', value: 'ALL' }
]
const availableIdentityUsers = computed(() => (props.state.identityUsers || [])
  .filter((user) => user.status === '启用' || user.status === 'ENABLED' || user.status === 'ACTIVE')
  .map((user) => ({ label: `${user.displayName || user.username || user.phone || '未命名账号'}${user.phone ? ` · ${user.phone}` : ''}`, value: user.id })))
const selectedReferenceCount = computed(() => {
  if (!selected.value) return 0
  if (props.entity === 'teachers') return (props.state.classes || []).filter((item) => sameId(item.teacherId, selected.value.id)).length
  if (props.entity === 'students') return (props.state.classes || []).filter((item) => (item.studentIds || []).some((id) => sameId(id, selected.value.id))).length
  if (props.entity === 'classes') return (props.state.tasks || []).filter((item) => sameId(item.classId, selected.value.id)).length
  if (props.entity === 'courseCategories') {
    return (props.state.classes || []).filter((item) => sameId(item.courseCategoryId, selected.value.id)).length
      || Number(selected.value.activeClassCount || 0)
  }
  return Number(selected.value.lessonCount || 0) + Number(selected.value.externalLinkCount || 0)
})

const confirmDiscardChanges = async (action = '离开当前编辑') => {
  if (!isDirty.value) return true
  return confirmAction({ title: '放弃未保存修改', message: `当前${entityLabel.value}有未保存修改，确定${action}吗？`, confirmText: '放弃修改', cancelText: '继续编辑', tone: 'danger' })
}

const backToGroup = async () => {
  if (!(await confirmDiscardChanges('放弃当前编辑并返回上一级'))) return
  emit('backToGroup')
}

const buildDirectoryFilters = () => {
  const filters = {
    pageSize: directoryState.value.pageSize || 20,
    query: queryInput.value.trim() || undefined,
    status: statusInput.value === 'all' ? undefined : statusInput.value,
  }
  if (props.entity === 'students') {
    if (teacherInput.value !== 'all') filters.teacherId = teacherInput.value
    if (classInput.value !== 'all') filters.classId = classInput.value
  }
  if (props.entity === 'classes') {
    if (teacherInput.value !== 'all') filters.teacherId = teacherInput.value
    if (courseCategoryInput.value !== 'all') filters.courseCategoryId = courseCategoryInput.value
    if (classTypeInput.value !== 'all') filters.classTypeId = classTypeInput.value
  }
  if (props.entity === 'externalLinks' && courseInput.value !== 'all') filters.courseId = courseInput.value
  if (props.entity !== 'externalLinks') {
    filters.archiveState = archiveState.value
  }
  return filters
}

const clearSelection = () => {
  detailRequestId.value += 1
  detailLoading.value = false
  detailError.value = ''
  detailRecord.value = null
  selectedId.value = null
  mode.value = 'detail'
  setDraft(blankDraft())
  mobileShowingDetail.value = false
  resetCommunicationDraft()
  studentWecomGroup.value = null
  wecomGroupDialogOpen.value = false
  classStudentSearch.value = ''
}

const ensureDetailLookups = async () => {
  const entities = props.entity === 'students'
    ? ['classes']
    : props.entity === 'classes'
      ? ['teachers', 'students', 'courseCategories']
      : props.entity === 'externalLinks'
        ? ['courses']
        : []
  await Promise.all(entities.map((entity) => props.state.loadMasterData?.(entity, {
    archiveState: 'ACTIVE',
    force: false,
    allPages: props.entity === 'classes' && entity === 'students'
  })))
}

const hydrateStudentProfile = async (record) => {
  if (props.entity !== 'students' || !record?.id || mode.value === 'new') return
  const wasDirty = isDirty.value
  await Promise.all([
    props.state.loadStudentProfile?.(record.id),
    (props.state.permissionCatalog || []).includes('crm.audit.read')
      ? props.state.loadStudentProfileAudits?.(record.id)
      : Promise.resolve([])
  ])
  if (!sameId(selectedId.value, record.id) || mode.value === 'new') return
  const profile = props.state.studentProfileFor?.(record.id)
  if (profile?.valueMap && !wasDirty) {
    draft.value = { ...draft.value, ...profile.valueMap }
    markDraftClean()
  }
}

const loadRecordDetail = async (record, { skipGuard = false, preferredMode = null } = {}) => {
  if (!record?.id) return false
  if (!skipGuard && !(await confirmDiscardChanges('切换记录'))) return false

  const requestId = ++detailRequestId.value
  selectedId.value = record.id
  detailRecord.value = null
  detailError.value = ''
  mode.value = preferredMode || (canEditMasterData.value && !record.archived ? 'edit' : 'detail')
  classStudentSearch.value = ''
  studentDetailTab.value = 'profile'
  detailLoading.value = true
  setDraft(record)
  studentWecomGroup.value = record.wecomGroup ? { studentId: record.id, status: 'ACTIVE', group: record.wecomGroup } : null
  resetCommunicationDraft()
  if (props.entity === 'students') void props.state.loadCommunicationRecords(record.id)
  if (isMobileFlow.value) mobileShowingDetail.value = true

  try {
    await ensureDetailLookups()
    const detail = await props.state.loadDirectoryDetail?.(props.entity, record)
    if (requestId !== detailRequestId.value || !sameId(selectedId.value, record.id)) return false
    const resolved = detail || record
    detailRecord.value = resolved
    mode.value = preferredMode === 'detail'
      ? 'detail'
      : (canEditMasterData.value && !resolved.archived ? 'edit' : 'detail')
    setDraft(resolved)
    if (props.entity === 'students') {
      studentWecomGroup.value = await props.state.loadStudentWecomGroup?.(resolved.id)
      if (!studentWecomGroup.value) detailRecord.value = { ...detailRecord.value, wecomGroup: null }
    }
    await hydrateStudentProfile(resolved)
    return true
  } catch {
    if (requestId !== detailRequestId.value || !sameId(selectedId.value, record.id)) return false
    detailError.value = props.state.directoryErrors?.[props.entity]
      || props.state.pageErrors?.[props.entity]
      || '加载失败'
    detailRecord.value = record
    mode.value = preferredMode === 'detail'
      ? 'detail'
      : (canEditMasterData.value && !record.archived ? 'edit' : 'detail')
    setDraft(record)
    return false
  } finally {
    if (requestId === detailRequestId.value) detailLoading.value = false
  }
}

const loadDirectory = async (page = 1, { skipGuard = false, preserveSelection = false, selectionId = selectedId.value, pageSize } = {}) => {
  if (!skipGuard && !(await confirmDiscardChanges('离开当前编辑并刷新列表'))) return false
  const filters = buildDirectoryFilters()
  if (pageSize) filters.pageSize = pageSize
  const preservedId = preserveSelection ? selectionId : null
  const preservedMode = preserveSelection ? mode.value : 'detail'
  let requestId = detailRequestId.value
  if (!preserveSelection) {
    clearSelection()
  } else {
    requestId = ++detailRequestId.value
    detailRecord.value = null
    detailLoading.value = Boolean(preservedId)
  }
  try {
    const result = await props.state.loadDirectoryPage?.(props.entity, { ...filters, page })
    if (preservedId && requestId === detailRequestId.value) {
      const refreshed = records.value.find((item) => sameId(item.id, preservedId))
      if (refreshed) {
        await loadRecordDetail(refreshed, { skipGuard: true, preferredMode: preservedMode })
      } else {
        clearSelection()
      }
    }
    return result
  } catch {
    // 列表区域负责展示失败状态。
    return null
  } finally {
    if (preservedId && requestId === detailRequestId.value) detailLoading.value = false
  }
}

const applyFilters = () => loadDirectory(1)
const changePageSize = (pageSize) => loadDirectory(1, { pageSize })
const { flush: applyFiltersNow } = useAutoFilter(applyFilters, {
  immediate: [statusInput, teacherInput, courseCategoryInput, courseInput, classTypeInput, classInput],
  debounced: [queryInput]
})
const studentClassFilterOptions = computed(() => [
  { label: '全部班级', value: 'all' },
  ...(props.state.classes || []).map((item) => ({ label: item.name, value: item.id }))
])
const activeFilterTags = computed(() => {
  const tags = [
    buildSelectFilterTag({
      key: 'status',
      prefix: '状态',
      value: statusInput.value,
      options: statusOptions.value,
      onRemove: () => { statusInput.value = 'all' }
    }),
    showArchiveFilter.value
      ? buildSelectFilterTag({
          key: 'archive',
          prefix: '归档',
          value: archiveState.value,
          options: archiveStateOptions,
          defaultValue: 'ACTIVE',
          onRemove: () => { void reloadArchiveState('ACTIVE') }
        })
      : null
  ]
  if (props.entity === 'students') {
    tags.push(
      buildSelectFilterTag({
        key: 'teacher',
        prefix: '任课老师',
        value: teacherInput.value,
        options: teacherFilterOptions.value,
        onRemove: () => { teacherInput.value = 'all' }
      }),
      buildSelectFilterTag({
        key: 'class',
        prefix: '班级',
        value: classInput.value,
        options: studentClassFilterOptions.value,
        onRemove: () => { classInput.value = 'all' }
      })
    )
  }
  if (props.entity === 'classes') {
    tags.push(
      buildSelectFilterTag({
        key: 'teacher',
        prefix: '老师',
        value: teacherInput.value,
        options: teacherFilterOptions.value,
        onRemove: () => { teacherInput.value = 'all' }
      }),
      buildSelectFilterTag({
        key: 'courseCategory',
        prefix: '关联课程',
        value: courseCategoryInput.value,
        options: courseCategoryFilterOptions.value,
        onRemove: () => { courseCategoryInput.value = 'all' }
      }),
      buildSelectFilterTag({
        key: 'classType',
        prefix: '班型',
        value: classTypeInput.value,
        options: classTypeFilterOptions.value,
        onRemove: () => { classTypeInput.value = 'all' }
      })
    )
  }
  if (props.entity === 'externalLinks') {
    tags.push(buildSelectFilterTag({
      key: 'course',
      prefix: '课程资料',
      value: courseInput.value,
      options: courseFilterOptions.value,
      onRemove: () => { courseInput.value = 'all' }
    }))
  }
  return tags.filter(Boolean)
})
const resetFilters = async () => {
  queryInput.value = ''
  statusInput.value = 'all'
  teacherInput.value = 'all'
  courseCategoryInput.value = 'all'
  courseInput.value = 'all'
  classTypeInput.value = 'all'
  classInput.value = 'all'
  if (showArchiveFilter.value && archiveState.value !== 'ACTIVE') {
    const switched = await reloadArchiveState('ACTIVE')
    if (switched) return true
  }
  return applyFiltersNow()
}

const reloadArchiveState = async (value = archiveState.value) => {
  if (!(await confirmDiscardChanges('切换归档筛选并刷新列表'))) return false
  archiveState.value = value
  return loadDirectory(1, { skipGuard: true })
}

watch(
  () => props.entity,
  () => {
    archiveState.value = 'ACTIVE'
    clearSelection()
    studentDetailTab.value = 'profile'
    if (props.entity === 'students') {
      void props.state.loadMasterData?.('teachers', { archiveState: 'ACTIVE', force: false })
    }
    if (props.entity === 'teachers') void props.state.loadIdentityUsers?.({ page: 1, pageSize: 100, status: 'ENABLED' })
    if (props.entity === 'classes') {
      void props.state.loadClassTypes?.()
      void props.state.loadMasterData?.('teachers', { archiveState: 'ACTIVE', force: false })
      void props.state.loadMasterData?.('courseCategories', { archiveState: 'ACTIVE', force: false })
    }
    if (props.entity === 'externalLinks') {
      void props.state.loadMasterData?.('courses', { archiveState: 'ACTIVE', force: false })
    }
    void loadDirectory(1, { skipGuard: true })
  },
  { immediate: true }
)

const selectRecord = async (record) => {
  if (!(await confirmDiscardChanges('切换记录'))) return false
  return loadRecordDetail(record, { skipGuard: true })
}

const startNew = async () => {
  if (!(await confirmDiscardChanges('放弃当前编辑并新建记录'))) return false
  detailRequestId.value += 1
  mode.value = 'new'
  selectedId.value = null
  detailRecord.value = null
  detailError.value = ''
  studentWecomGroup.value = null
  classStudentSearch.value = ''
  studentDetailTab.value = 'profile'
  detailLoading.value = true
  setDraft(blankDraft())
  resetCommunicationDraft()
  if (isMobileFlow.value) mobileShowingDetail.value = true
  try {
    await ensureDetailLookups()
    setDraft(blankDraft())
    return true
  } catch (error) {
    props.state.notify?.(error?.message || '关联数据加载失败，请稍后重试')
    return false
  } finally {
    detailLoading.value = false
  }
}

const startEdit = () => {
  if (!selected.value || selected.value.archived || !canEditMasterData.value) return
  mode.value = 'edit'
  resetDraft()
}

const save = async () => {
  if (mode.value === 'detail' || !canEditMasterData.value || detailLoading.value || saving.value) return
  if (mode.value === 'edit' && !isDirty.value) {
    props.state.notify?.('当前没有需要保存的修改')
    return
  }
  if (classRosterMissing.value) {
    props.state.notify?.('开班中的普通班级至少需要选择一名学生')
    return
  }
  const wasNew = mode.value === 'new'
  const page = directoryState.value.page
  let saved = null
  saving.value = true
  try {
    if (props.entity === 'teachers') {
      saved = mode.value === 'new' ? await props.state.addTeacher(draft.value) : await props.state.updateTeacher(selected.value.id, draft.value)
      if (!saved) return
      if (String(draft.value.userId || '') !== String(saved.userId || '')) {
        saved = await props.state.bindTeacherAccount(saved.id, draft.value.userId || null, saved.version)
        if (!saved) return
      }
      selectedId.value = saved.id
    }
    if (props.entity === 'students') {
      if (mode.value === 'new' || !studentAvatarOnlyDirty.value) {
        saved = mode.value === 'new' ? await props.state.addStudent(draft.value) : await props.state.updateStudent(selected.value.id, draft.value)
      } else {
        saved = selected.value
      }
      if (!saved) return
      let studentAvatarSaveFailed = false
      if (studentAvatarFile.value || studentAvatarRemoved.value) {
        const avatarSaved = await props.state.updateStudentAvatar?.(saved.id, studentAvatarFile.value)
        if (avatarSaved) saved = avatarSaved
        else studentAvatarSaveFailed = true
      }
      if (!(await props.state.saveStudentProfile?.(saved.id, draft.value))) return
      selectedId.value = saved.id
      if (wasNew && studentAvatarSaveFailed) {
        mode.value = 'edit'
        detailRecord.value = saved
        setDraft(saved)
        markDraftClean()
      } else if (wasNew) {
        draft.value = { ...draft.value, avatarFileId: saved.avatarFileId || null }
        resetStudentAvatarPending()
        markDraftClean()
      }
    }
    if (props.entity === 'classes') {
      saved = mode.value === 'new' ? await props.state.addClass(draft.value) : await props.state.updateClass(selected.value.id, draft.value)
      if (!saved) return
      selectedId.value = saved.id
    }
    if (props.entity === 'courseCategories') {
      if (!String(draft.value.name || '').trim()) {
        props.state.notify('请填写关联课程名称')
        return
      }
      saved = mode.value === 'new' ? await props.state.addCourseCategory(draft.value) : await props.state.updateCourseCategory(selected.value.id, draft.value)
      if (!saved) return
      selectedId.value = saved.id
    }
    if (props.entity === 'courses') {
      saved = mode.value === 'new' ? await props.state.addCourse(draft.value) : await props.state.updateCourse(selected.value.id, draft.value)
      if (!saved) return
      selectedId.value = saved.id
    }
    if (props.entity === 'externalLinks') {
      saved = mode.value === 'new' ? await props.state.addExternalLink(draft.value) : await props.state.updateExternalLink(selected.value.id, draft.value)
      if (!saved) return
      selectedId.value = saved.id
    }
    if (wasNew) {
      await loadDirectory(1, { skipGuard: true })
      if (props.entity === 'classes' && saved.status === '开班中' && saved.scheduleSlots?.length) {
        generationClass.value = saved
        showGenerationDialog.value = true
      }
      return
    }
    mode.value = canEditMasterData.value && !saved.archived ? 'edit' : 'detail'
    if (isMobileFlow.value) mobileShowingDetail.value = true
    detailRecord.value = saved
    setDraft(saved)
    if (props.entity === 'students') {
      const profile = props.state.studentProfileFor?.(saved.id)
      if (profile?.valueMap) draft.value = { ...draft.value, ...profile.valueMap }
    }
    markDraftClean()
    if (props.entity === 'classes' && saved.status === '开班中' && saved.scheduleSlots?.length) {
      generationClass.value = saved
      showGenerationDialog.value = true
    }
    await loadDirectory(page, { skipGuard: true, preserveSelection: true, selectionId: saved.id })
  } finally {
    saving.value = false
  }
}

const archiveSelected = async () => {
  if (!selected.value || selected.value.archived || !canEditMasterData.value || detailLoading.value || saving.value) return
  const reason = await promptAction({
    title: '归档记录',
    message: `归档“${selected.value.name || selected.value.title}”`,
    label: '归档原因（可选）',
    value: selected.value.archiveReason || '',
    confirmText: '继续归档'
  })
  if (reason === null) return
  if (selectedReferenceCount.value > 0 && !(await confirmAction({ title: '数据仍被引用', message: `该数据当前被 ${selectedReferenceCount.value} 条业务关系引用，归档不会删除引用，是否继续？`, confirmText: '继续归档', tone: 'danger' }))) return
  if (!(await confirmDiscardChanges('放弃未保存修改并归档当前记录'))) return
  resetDraft()
  const saved = await props.state.archiveMasterData?.(props.entity, selected.value.id, reason)
  if (saved) {
    await loadDirectory(directoryState.value.page, { skipGuard: true })
  }
}

const restoreSelected = async () => {
  if (!selected.value || !selected.value.archived || !canEditMasterData.value || saving.value) return
  const saved = await props.state.restoreMasterData?.(props.entity, selected.value.id, selected.value.version)
  if (saved) {
    await loadDirectory(directoryState.value.page, { skipGuard: true })
  }
}

const saveCommunicationRecord = async () => {
  if (!selected.value) return
  if (!communicationDraft.value.content.trim()) {
    props.state.notify('请填写沟通内容摘要')
    return
  }
  const payload = {
    ...communicationDraft.value,
    studentId: selected.value.id,
    recordedBy: communicationDraft.value.recordedBy || props.state.currentUser?.name || '当前用户'
  }
  if (communicationEditingId.value) await props.state.updateCommunicationRecord(communicationEditingId.value, payload)
  else await props.state.addCommunicationRecord(payload)
  resetCommunicationDraft()
}

const startNewCommunicationRecord = () => {
  communicationEditingId.value = null
  communicationDraft.value = blankCommunicationDraft()
  communicationView.value = 'form'
}

const editCommunicationRecord = (record) => {
  communicationEditingId.value = record.id
  communicationDraft.value = cloneRecord(record)
  communicationView.value = 'form'
}

const returnToCommunicationList = () => {
  communicationEditingId.value = null
  communicationDraft.value = blankCommunicationDraft()
  communicationView.value = 'list'
}

const openStudentWecomGroupDialog = async () => {
  if (props.entity !== 'students' || mode.value === 'new' || !selected.value?.id || !canEditMasterData.value) return
  wecomGroupDialogOpen.value = true
  wecomGroupLoading.value = true
  wecomGroupQuery.value = ''
  selectedWecomGroupId.value = currentStudentWecomGroup.value?.id || null
  try {
    const synced = await props.state.syncWecomGroups?.()
    if (!synced) await props.state.loadWecomGroups?.()
  } finally {
    wecomGroupLoading.value = false
  }
}

const closeStudentWecomGroupDialog = () => {
  if (wecomGroupLoading.value) return
  wecomGroupDialogOpen.value = false
}

const bindSelectedWecomGroup = async () => {
  if (!selected.value?.id || !selectedWecomGroupId.value) return
  const saved = await props.state.bindStudentWecomGroup?.(selected.value.id, selectedWecomGroupId.value)
  if (!saved) return
  studentWecomGroup.value = saved
  detailRecord.value = { ...detailRecord.value, wecomGroup: saved.group }
  const index = records.value.findIndex((item) => sameId(item.id, selected.value.id))
  if (index >= 0) records.value[index].wecomGroup = saved.group
  wecomGroupDialogOpen.value = false
}

const unbindStudentWecomGroup = async () => {
  if (!selected.value?.id || !currentStudentWecomGroup.value) return
  const ok = await props.state.unbindStudentWecomGroup?.(selected.value.id)
  if (!ok) return
  studentWecomGroup.value = null
  detailRecord.value = { ...detailRecord.value, wecomGroup: null }
  const index = records.value.findIndex((item) => sameId(item.id, selected.value.id))
  if (index >= 0) records.value[index].wecomGroup = null
}

const deleteCommunicationRecord = async (record) => {
  const deleted = await props.state.deleteCommunicationRecord?.(record.id)
  if (deleted && sameId(communicationEditingId.value, record.id)) resetCommunicationDraft()
}

const selectStudentTab = async (tab) => {
  if (tab === studentDetailTab.value) return
  if (tab === 'communication' && studentDetailTab.value === 'profile' && isDirty.value) {
    if (!(await confirmDiscardChanges('放弃未保存修改并查看沟通记录'))) return
    resetDraft()
  }
  studentDetailTab.value = tab
  communicationView.value = 'list'
}

const returnToList = async () => {
  if (!(await confirmDiscardChanges('放弃当前编辑并返回列表'))) return
  clearSelection()
}

const cancelEdit = () => {
  clearSelection()
}

const openClassStudentPicker = () => {
  if (formReadonly.value) return
  classStudentSearch.value = ''
  classStudentFilterTab.value = 'all'
  classStudentPickerOpen.value = true
}

const closeClassStudentPicker = () => {
  classStudentPickerOpen.value = false
}

const clearAllClassStudents = () => {
  if (formReadonly.value) return
  draft.value.studentIds = []
}

const toggleStudentInClass = (studentId) => {
  const ids = draft.value.studentIds || []
  draft.value.studentIds = ids.some((id) => sameId(id, studentId)) ? ids.filter((id) => !sameId(id, studentId)) : [...ids, studentId]
}

const className = (classId) => props.state.classes.find((item) => sameId(item.id, classId))?.name || '未分班'
const classCourseCategoryOptions = computed(() => {
  const options = enabledCourseCategories.value.map((item) => ({ label: item.name, value: item.id }))
  // 历史班级若已绑定停用或已归档的关联课程，保留当前选项避免回显丢失。
  if (draft.value.courseCategoryId && !options.some((item) => sameId(item.value, draft.value.courseCategoryId))) {
    const current = (props.state.courseCategories || []).find((item) => sameId(item.id, draft.value.courseCategoryId))
    options.push({
      label: current?.name || draft.value.courseCategoryName || '当前关联课程',
      value: draft.value.courseCategoryId
    })
  }
  return [{ label: '暂不关联课程', value: null }, ...options]
})

// 提交关联课程的新顺序：先乐观更新本地列表，失败时自动回滚。
const commitCourseCategoryOrder = async (nextIds) => {
  if (reorderingCourseCategories.value || !canReorderCourseCategories.value) return
  const currentIds = records.value.map((item) => String(item.id))
  const normalizedNext = nextIds.map((item) => String(item))
  if (currentIds.length !== normalizedNext.length || currentIds.every((id, index) => id === normalizedNext[index])) return
  const previousItems = [...records.value]
  const byId = new Map(previousItems.map((item) => [String(item.id), item]))
  const optimistic = normalizedNext.map((id) => byId.get(id)).filter(Boolean)
  if (props.state.directoryPages?.courseCategories) {
    props.state.directoryPages.courseCategories.items = optimistic
  }
  reorderingCourseCategories.value = true
  try {
    const updated = await props.state.reorderCourseCategories?.(normalizedNext)
    if (!updated) {
      if (props.state.directoryPages?.courseCategories) {
        props.state.directoryPages.courseCategories.items = previousItems
      }
      return
    }
    if (selected.value) {
      const fresh = updated.find((item) => sameId(item.id, selected.value.id))
      if (fresh) {
        detailRecord.value = fresh
        if (mode.value !== 'new') setDraft(fresh)
      }
    }
  } finally {
    reorderingCourseCategories.value = false
  }
}

const moveCourseCategory = (index, delta) => {
  const targetIndex = index + delta
  if (targetIndex < 0 || targetIndex >= records.value.length) return
  const nextIds = records.value.map((item) => String(item.id))
  const [moved] = nextIds.splice(index, 1)
  nextIds.splice(targetIndex, 0, moved)
  void commitCourseCategoryOrder(nextIds)
}

const onCategoryDragStart = (record, event) => {
  if (!canReorderCourseCategories.value || reorderingCourseCategories.value) return
  draggingCategoryId.value = record.id
  if (event?.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(record.id))
  }
}

const onCategoryDragOver = (record, event) => {
  if (!canReorderCourseCategories.value || draggingCategoryId.value === null) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dragOverCategoryId.value = record.id
}

const onCategoryDrop = (record, event) => {
  if (!canReorderCourseCategories.value || draggingCategoryId.value === null) return
  event.preventDefault()
  const sourceId = draggingCategoryId.value
  draggingCategoryId.value = null
  dragOverCategoryId.value = null
  if (sameId(sourceId, record.id)) return
  const nextIds = records.value.map((item) => String(item.id))
  const fromIndex = nextIds.findIndex((id) => sameId(id, sourceId))
  const toIndex = nextIds.findIndex((id) => sameId(id, record.id))
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return
  const [moved] = nextIds.splice(fromIndex, 1)
  nextIds.splice(toIndex, 0, moved)
  void commitCourseCategoryOrder(nextIds)
}

const onCategoryDragEnd = () => {
  draggingCategoryId.value = null
  dragOverCategoryId.value = null
}

const courseCategoryName = (categoryId) => (props.state.courseCategories || []).find((item) => sameId(item.id, categoryId))?.name || '待关联'
const courseTitle = (courseId) => props.state.courses.find((item) => sameId(item.id, courseId))?.title || '待配置'
const teacherName = (teacherId) => props.state.teachers.find((item) => sameId(item.id, teacherId))?.name || '待配置'

useMobileMedia(isMobileFlow, (matches) => {
  if (matches) mobileShowingDetail.value = false
  else classStudentPickerOpen.value = false
})

watch(drawerOpen, (open) => {
  if (!open) classStudentPickerOpen.value = false
})

useBackLayer(drawerOpen, returnToList)
useBackLayer(classStudentPickerOpen, closeClassStudentPicker)
useBackLayer(wecomGroupDialogOpen, closeStudentWecomGroupDialog)
</script>

<template>
  <button
    v-if="groupLabel && (!isMobileFlow || !mobileShowingDetail)"
    class="module-back-link"
    type="button"
    @click="backToGroup"
  >
    <AppIcon name="back" :size="16" />返回{{ groupLabel }}
  </button>

  <button
    v-if="isMobileFlow && mobileShowingDetail"
    class="module-back-link"
    type="button"
    @click="returnToList"
  >
    <AppIcon name="back" :size="16" />返回列表
  </button>

  <PageHead :title="config.title">
    <div class="button-pair">
      <button v-if="entity === 'classes' && selected?.id && selected?.status === '开班中' && selected?.scheduleSlots?.length" class="secondary" type="button" :disabled="!canGenerateLessons" @click="generationClass = selected; showGenerationDialog = true"><AppIcon name="calendar" :size="15" />生成固定课次</button>
      <button v-if="canEditMasterData" class="primary" :disabled="archiveState !== 'ACTIVE'" @click="startNew"><AppIcon name="add" :size="15" />{{ config.action }}</button>
    </div>
  </PageHead>

  <section class="directory-page" :class="{ 'mobile-detail-open': isMobileFlow && mobileShowingDetail }">
    <FilterBar
      :sheet-title="`筛选${config.title}`"
      :active-filters="activeFilterTags"
      :result-count="directoryState.total"
      @submit="applyFiltersNow"
      @reset="resetFilters"
    >
      <FilterField label="关键词" kind="search">
        <input v-model="queryInput" :placeholder="entity === 'teachers' ? '姓名、手机号' : entity === 'students' ? '姓名、家长电话' : entity === 'classes' ? '班级名称' : entity === 'courseCategories' ? '关联课程名称' : entity === 'externalLinks' ? '标题、URL' : '课程资料、年龄段'" />
      </FilterField>
      <FilterField label="状态">
        <AdaptiveSelect v-model="statusInput" :options="statusOptions" />
      </FilterField>
      <FilterField v-if="showArchiveFilter" label="归档状态">
        <AdaptiveSelect :model-value="archiveState" :options="archiveStateOptions" @update:model-value="reloadArchiveState" />
      </FilterField>
      <FilterField v-if="entity === 'students'" label="任课老师">
        <AdaptiveSelect v-model="teacherInput" :options="teacherFilterOptions" />
      </FilterField>
      <FilterField v-if="entity === 'students'" label="班级">
        <AdaptiveSelect v-model="classInput" :options="studentClassFilterOptions" />
      </FilterField>
      <template v-if="entity === 'classes'">
        <FilterField label="老师"><AdaptiveSelect v-model="teacherInput" :options="teacherFilterOptions" /></FilterField>
        <FilterField label="关联课程"><AdaptiveSelect v-model="courseCategoryInput" :options="courseCategoryFilterOptions" /></FilterField>
        <FilterField label="班型"><AdaptiveSelect v-model="classTypeInput" :options="classTypeFilterOptions" /></FilterField>
      </template>
      <FilterField v-if="entity === 'externalLinks'" label="课程资料">
        <AdaptiveSelect v-model="courseInput" :options="courseFilterOptions" />
      </FilterField>
    </FilterBar>

    <section v-show="!isMobileFlow || !mobileShowingDetail" class="master-list panel directory-list-panel">
      <div class="section-head">
        <div>
          <span>{{ config.title }}</span>
          <strong>{{ directoryState.total }} 条记录</strong>
        </div>
        <small v-if="state.directoryLoading?.[entity]"><LoadingSpinner /></small>
      </div>
      <div v-if="state.directoryErrors?.[entity]" class="notice-box error-box">
        <small>{{ state.directoryErrors[entity] }}</small>
        <button class="ghost" type="button" @click="loadDirectory(directoryState.page)"><AppIcon name="retry" :size="15" />重试</button>
      </div>
      <SkeletonList v-else-if="!records.length && state.directoryLoading?.[entity]" variant="table" :rows="6" />
      <div v-else-if="!records.length">
        <EmptyState :icon="config.emptyIcon" :title="config.empty" description="可以调整筛选条件，或新建一条记录。" />
      </div>
      <div v-else class="directory-table-wrap">
        <table class="directory-table">
          <thead>
            <tr>
              <th v-if="canReorderCourseCategories" class="category-sort-col" aria-label="排序"></th>
              <th>{{ entity === 'teachers' ? '老师' : entity === 'students' ? '学生' : entity === 'classes' ? '班级' : entity === 'courseCategories' ? '关联课程' : entity === 'externalLinks' ? '学习资源' : '课程资料' }}</th>
              <th v-if="entity === 'teachers'">职称</th>
              <th v-if="entity === 'students'">家长电话</th>
              <th v-if="entity === 'classes'">班型 / 老师</th>
              <th v-if="entity === 'courses'">适用年龄</th>
              <th v-if="entity === 'externalLinks'">适用课程资料</th>
              <th v-if="entity === 'externalLinks'">URL</th>
              <th v-if="entity !== 'externalLinks'">{{ entity === 'teachers' ? '账号绑定' : entity === 'students' ? '班级 / 作品' : entity === 'classes' ? '关联课程 / 学生' : entity === 'courseCategories' ? '使用班级' : '关联课次 / 外链' }}</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="record in records"
              :key="record.id"
              class="directory-table-row"
              :class="{
                active: sameId(selected?.id, record.id),
                'category-row-dragging': canReorderCourseCategories && sameId(draggingCategoryId, record.id),
                'category-row-drag-over': canReorderCourseCategories && sameId(dragOverCategoryId, record.id) && !sameId(draggingCategoryId, record.id)
              }"
              :draggable="canReorderCourseCategories && !reorderingCourseCategories"
              @click="selectRecord(record)"
              @dragstart="onCategoryDragStart(record, $event)"
              @dragover="onCategoryDragOver(record, $event)"
              @drop="onCategoryDrop(record, $event)"
              @dragend="onCategoryDragEnd"
            >
              <td v-if="canReorderCourseCategories" class="category-sort-cell" @click.stop>
                <span class="category-drag-handle" aria-hidden="true"><AppIcon name="drag" :size="15" /></span>
              </td>
              <td>
                <span class="directory-name-cell">
                  <StudentAvatar v-if="entity === 'students'" :student="record" size="38" />
                  <strong>{{ record.name || record.title }}</strong>
                  <span v-if="entity === 'courseCategories' && sameId(record.id, defaultCourseCategoryId)" class="category-default-badge">默认</span>
                </span>
              </td>
              <td v-if="entity === 'teachers'">{{ record.role || record.title || '老师' }}</td>
              <td v-if="entity === 'students'">{{ record.phone || '—' }}</td>
              <td v-if="entity === 'classes'">{{ record.classTypeName || '—' }} · {{ record.teacherName || teacherName(record.teacherId) }}</td>
              <td v-if="entity === 'courses'">{{ record.age || '—' }}</td>
              <td v-if="entity === 'externalLinks'">{{ record.courseTitle || courseTitle(record.courseId) }}</td>
              <td v-if="entity === 'externalLinks'" class="directory-url">{{ record.url }}</td>
              <td v-if="entity === 'teachers'">{{ record.userId ? '已绑定' : '未绑定' }} · {{ record.classCount || 0 }} 个班</td>
              <td v-if="entity === 'students'">
                {{ record.classCount || 0 }} 个班 · {{ record.archiveWorkCount || 0 }} 件作品
                <small class="directory-subline">家长群：{{ wecomGroupSummary(record.wecomGroup) }}</small>
              </td>
              <td v-if="entity === 'classes'">{{ record.courseCategoryName || courseCategoryName(record.courseCategoryId) }} · {{ record.studentCount || record.studentIds?.length || 0 }} 人</td>
              <td v-if="entity === 'courseCategories'">{{ record.activeClassCount || 0 }} 个在读班级</td>
              <td v-if="entity === 'courses'">{{ record.lessonCount || 0 }} 节关联课次 · {{ record.externalLinkCount || 0 }} 条学习资源</td>
              <td><AppStatusTag :status="record.archived ? '已归档' : record.status" /></td>
              <td><button class="ghost icon-only" type="button" :title="canEditMasterData && !record.archived ? '编辑' : '查看详情'" :aria-label="canEditMasterData && !record.archived ? '编辑' : '查看详情'" @click.stop="selectRecord(record)"><AppIcon :name="canEditMasterData && !record.archived ? 'edit' : 'view'" :size="15" /></button></td>
            </tr>
          </tbody>
        </table>
        <div class="directory-mobile-cards">
          <div v-for="(record, index) in records" :key="record.id" class="directory-card-row">
            <button type="button" class="directory-card" :class="{ active: sameId(selected?.id, record.id) }" @click="selectRecord(record)">
              <span class="directory-name-cell">
                <StudentAvatar v-if="entity === 'students'" :student="record" size="42" />
                <strong>{{ record.name || record.title }}</strong>
                <span v-if="entity === 'courseCategories' && sameId(record.id, defaultCourseCategoryId)" class="category-default-badge">默认</span>
              </span>
              <span v-if="entity === 'teachers'">{{ record.role || '老师' }} · {{ record.userId ? '已绑定账号' : '未绑定账号' }} · {{ record.classCount || 0 }} 个班</span>
              <span v-if="entity === 'students'">{{ record.phone || '无家长电话' }} · {{ record.classCount || 0 }} 个班 · {{ record.archiveWorkCount || 0 }} 件作品 · 家长群：{{ wecomGroupSummary(record.wecomGroup) }}</span>
              <span v-if="entity === 'classes'">{{ record.teacherName || teacherName(record.teacherId) }} · {{ record.courseCategoryName || courseCategoryName(record.courseCategoryId) }} · {{ record.studentCount || 0 }} 人</span>
              <span v-if="entity === 'courseCategories'">{{ record.activeClassCount || 0 }} 个在读班级</span>
              <span v-if="entity === 'courses'">{{ record.age || '未设置年龄段' }} · {{ record.lessonCount || 0 }} 节关联课次 · {{ record.externalLinkCount || 0 }} 条学习资源</span>
              <span v-if="entity === 'externalLinks'">{{ record.courseTitle || courseTitle(record.courseId) }} · {{ record.url }}</span>
              <AppStatusTag :status="record.archived ? '已归档' : record.status" />
            </button>
            <div v-if="canReorderCourseCategories" class="category-mobile-sort">
              <button
                class="ghost icon-only"
                type="button"
                aria-label="上移"
                :disabled="index === 0 || reorderingCourseCategories"
                @click="moveCourseCategory(index, -1)"
              >
                <AppIcon name="move-up" :size="15" />
              </button>
              <button
                class="ghost icon-only"
                type="button"
                aria-label="下移"
                :disabled="index === records.length - 1 || reorderingCourseCategories"
                @click="moveCourseCategory(index, 1)"
              >
                <AppIcon name="move-down" :size="15" />
              </button>
            </div>
          </div>
        </div>
        <PaginationBar :page="directoryState.page" :page-size="directoryState.pageSize" :total="directoryState.total" :loading="state.directoryLoading?.[entity]" @change="loadDirectory" @size-change="changePageSize" />
      </div>
    </section>

    <DirectoryDrawer
      :open="drawerOpen"
      :title="mode === 'new' ? config.action : selected?.name || selected?.title || ''"
      :close-disabled="saving"
      :show-close="showCloseAction"
      drawer-class="master-detail"
      @close="returnToList"
    >
      <template v-if="isArchivableEntity && selected && canEditMasterData" #secondary-actions>
        <button v-if="mode === 'detail' && selected?.archived" class="secondary" type="button" :disabled="detailLoading" @click="restoreSelected"><AppIcon name="retry" :size="15" />恢复</button>
        <button v-if="!selected.archived" class="danger-text" type="button" :disabled="detailLoading || saving" @click="archiveSelected"><AppIcon name="archive" :size="15" />归档</button>
      </template>

      <template #primary-actions>
        <button v-if="mode === 'detail' && !selected?.archived && canEditMasterData" class="secondary" type="button" @click="startEdit"><AppIcon name="edit" :size="15" />编辑</button>
        <template v-if="showMasterActions">
          <button class="ghost directory-drawer-cancel" type="button" :disabled="saving" @click="cancelEdit" aria-label="取消" title="取消">
            <AppIcon name="close" :size="15" />
            <span class="directory-drawer-cancel-label">取消</span>
          </button>
          <button class="primary" type="button" :disabled="saving || detailLoading || (mode === 'edit' && !isDirty)" @click="save">
            <AppIcon name="save" :size="15" />{{ mode === 'new' ? '保存' : '保存修改' }}
          </button>
        </template>
      </template>

      <section v-if="detailLoading" class="notice-box">
        <small><LoadingSpinner /></small>
      </section>
      <section v-if="detailError" class="notice-box error-box" role="alert">
        <small>{{ detailError }}</small>
        <button v-if="selected" class="ghost" type="button" @click="loadRecordDetail(selected, { skipGuard: true })"><AppIcon name="retry" :size="15" />重试</button>
      </section>

      <section v-if="selected?.archived && mode === 'detail'" class="notice-box archive-notice">
        <strong>该{{ entity === 'teachers' ? '老师' : entity === 'students' ? '学生' : entity === 'classes' ? '班级' : entity === 'courseCategories' ? '关联课程' : '课程资料' }}已归档</strong>
        <small>历史引用不会被修改；{{ selected.archiveReason ? `归档原因：${selected.archiveReason}` : '恢复后才可用于新建或编辑业务。' }}</small>
      </section>

      <template v-if="entity === 'teachers'">
        <section class="master-form-section">
          <strong>基础信息</strong>
          <div class="form-grid">
            <label><span>姓名<RequiredMark /></span><input v-model="draft.name" placeholder="例如：泡泡老师" :disabled="formReadonly" /></label>
            <label><span>手机号</span><input v-model="draft.phone" placeholder="例如：13800000000" :disabled="formReadonly" /></label>
            <label><span>职称</span><input v-model="draft.role" placeholder="例如：老师" :disabled="formReadonly" /></label>
            <div class="form-select-field">
              <span class="form-select-label">状态</span>
              <AdaptiveSelect v-model="draft.status" :options="['启用', '停用']" :disabled="formReadonly" />
            </div>
            <div class="form-select-field wide">
              <span class="form-select-label">绑定已有账号</span>
              <AdaptiveSelect v-model="draft.userId" :options="[{ label: '未绑定账号', value: null }, ...availableIdentityUsers]" :disabled="formReadonly" />
              <small>账号创建和停用仍在“账号管理”中完成。</small>
            </div>
            <label class="wide"><span>备注</span><textarea v-model="draft.note" rows="4" :disabled="formReadonly" /></label>
          </div>
        </section>
        <div v-if="mode === 'detail'" class="master-form-section">
          <strong>账号关联</strong>
          <p v-if="selected?.userId">已关联账号：{{ state.identityUsers.find((user) => sameId(user.id, selected.userId))?.displayName || selected.userId }}</p>
          <p v-else>未绑定账号。绑定后，课后工作台会通过当前账号对应的老师档案识别身份。</p>
        </div>
      </template>

      <template v-if="entity === 'students'">
        <div v-if="mode !== 'new'" class="student-detail-tabs">
          <button :class="{ active: studentDetailTab === 'profile' }" type="button" @click="selectStudentTab('profile')">档案信息</button>
          <button :class="{ active: studentDetailTab === 'communication' }" type="button" @click="selectStudentTab('communication')">
            沟通记录
            <small>{{ communicationSummary.total }}</small>
          </button>
        </div>

        <template v-if="studentDetailTab === 'profile' || mode === 'new'">
          <section class="master-form-section student-avatar-editor-section">
            <strong>头像</strong>
            <div class="student-avatar-editor">
              <StudentAvatar :student="studentAvatarStudent" :src="studentAvatarPreview" size="88" />
              <div class="student-avatar-editor-actions">
                <input
                  ref="studentAvatarInput"
                  class="visually-hidden"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  :disabled="formReadonly"
                  @change="handleStudentAvatarChange"
                />
                <div v-if="!formReadonly" class="button-pair">
                  <button class="secondary" type="button" @click="chooseStudentAvatar"><AppIcon name="upload" :size="15" />{{ studentAvatarStudent.avatarFileId ? '替换头像' : '上传头像' }}</button>
                  <button v-if="studentAvatarStudent.avatarFileId || studentAvatarFile" class="ghost" type="button" @click="removeStudentAvatar"><AppIcon name="delete" :size="15" />移除</button>
                </div>
                <small>JPG、PNG、WebP 或 GIF</small>
              </div>
            </div>
          </section>
          <section class="master-form-section">
            <strong>基础信息</strong>
            <div class="form-grid">
              <label><span>姓名<RequiredMark /></span><input v-model="draft.name" placeholder="学生姓名" :disabled="formReadonly" /></label>
              <label><span>小名</span><input v-model="draft.nickname" placeholder="可选" :disabled="formReadonly" /></label>
              <label><span>年龄</span><input v-model="draft.age" type="number" :disabled="formReadonly" /></label>
              <div class="form-select-field">
                <span class="form-select-label">所属班级</span>
                <AdaptiveSelect v-model="draft.classId" :options="activeItems(state.classes).map((klass) => ({ label: klass.name, value: klass.id }))" :disabled="formReadonly" />
              </div>
              <label><span>家长称呼</span><input v-model="draft.parent" placeholder="例如：妈妈" :disabled="formReadonly" /></label>
              <label><span>家长电话</span><input v-model="draft.phone" placeholder="手机号" :disabled="formReadonly" /></label>
              <div class="form-select-field">
                <span class="form-select-label">状态</span>
                <AdaptiveSelect v-model="draft.status" :options="['在读', '停课', '请假', '退费']" :disabled="formReadonly" />
              </div>
              <label class="wide"><span>备注</span><textarea v-model="draft.note" rows="4" :disabled="formReadonly" /></label>
            </div>
          </section>

          <section v-if="mode !== 'new'" class="master-form-section student-wecom-group-section">
            <div class="section-head">
              <div>
                <strong>{{ wecomGroupStatusLabel(currentStudentWecomGroup) }}</strong>
              </div>
              <div class="button-pair">
                <button v-if="currentStudentWecomGroup && canEditMasterData" class="ghost" type="button" @click="unbindStudentWecomGroup"><AppIcon name="close" :size="15" />解绑</button>
                <button v-if="canEditMasterData" class="secondary" type="button" :disabled="detailLoading" @click="openStudentWecomGroupDialog"><AppIcon name="settings" :size="15" />配置家长群</button>
              </div>
            </div>
            <p v-if="currentStudentWecomGroup" class="settings-hint">
              {{ currentStudentWecomGroup.name || '未命名客户群' }} · 群主 {{ currentStudentWecomGroup.ownerName || currentStudentWecomGroup.ownerUserid || '不可用' }} · {{ currentStudentWecomGroup.memberCount || 0 }} 人
            </p>
            <p v-else class="settings-hint">未绑定</p>
          </section>

          <template v-if="availableStudentProfileSections.length">
            <section v-for="section in availableStudentProfileSections" :key="section.title" class="master-form-section">
              <strong>{{ section.title }}</strong>
                <div class="form-grid">
                  <label v-for="field in section.fields" :key="field.key">
                    {{ field.label }}
                  <input v-model="draft[field.key]" :placeholder="field.hint" :disabled="formReadonly" />
                  </label>
                </div>
            </section>
          </template>
          <section v-if="mode !== 'new' && state.studentProfileAudits?.[selected?.id]?.items?.length" class="master-form-section profile-audit-section">
            <strong>CRM 档案变更记录</strong>
            <article v-for="audit in state.studentProfileAudits[selected.id].items.slice(0, 8)" :key="audit.id" class="audit-row">
              <div><span>{{ audit.fieldLabel || audit.fieldKey || '档案字段' }}</span><small>{{ audit.createdAt }} · {{ audit.changedByName || audit.changedBy || '系统' }}</small></div>
              <em>{{ audit.summary || audit.changeSummary || '已更新' }}</em>
            </article>
          </section>
        </template>

        <section v-else class="student-communication-panel">
          <template v-if="communicationView === 'list'">
            <div class="communication-list-head">
              <div class="communication-summary">
                <article>
                  <span>累计沟通</span>
                  <strong>{{ communicationSummary.total }}</strong>
                </article>
                <article>
                  <span>待跟进</span>
                  <strong>{{ communicationSummary.pending }}</strong>
                </article>
              </div>
              <button class="primary" type="button" @click="startNewCommunicationRecord"><AppIcon name="add" :size="15" />新增记录</button>
            </div>

            <div class="communication-toolbar">
              <div class="form-select-field">
                <span class="form-select-label">沟通方式</span>
                <AdaptiveSelect v-model="communicationMethodFilter" :options="communicationMethodOptions" />
              </div>
              <div class="form-select-field">
                <span class="form-select-label">跟进状态</span>
                <AdaptiveSelect v-model="communicationFollowFilter" :options="['全部记录', '待跟进', '无跟进']" />
              </div>
            </div>

            <div class="communication-timeline">
              <article v-for="record in visibleCommunicationRecords" :key="record.id" class="communication-record">
                <div class="communication-record-mark" />
                <div class="communication-record-body">
                  <header>
                    <div>
                      <strong>{{ record.contactPerson }}</strong>
                      <span>{{ record.contactRole }} · {{ record.contactMethod }} · {{ record.recordedAt }}</span>
                    </div>
                    <div class="button-pair">
                      <button class="ghost" type="button" @click="editCommunicationRecord(record)"><AppIcon name="edit" :size="15" />编辑</button>
                      <button class="danger-text" type="button" @click="deleteCommunicationRecord(record)"><AppIcon name="delete" :size="15" />删除</button>
                    </div>
                  </header>
                  <p>{{ record.content }}</p>
                  <em v-if="record.followUpAction">跟进：{{ record.followUpAction }}</em>
                  <small>记录人：{{ record.recordedBy }}{{ record.updatedAt ? ` · 更新于 ${record.updatedAt}` : '' }}</small>
                </div>
              </article>
              <div v-if="!visibleCommunicationRecords.length" class="notice-box">
                <small>暂无符合条件的沟通记录</small>
              </div>
            </div>
          </template>

          <section v-else class="communication-form-page">
            <div class="communication-form-head">
              <button class="module-back-link" type="button" @click="returnToCommunicationList"><AppIcon name="back" :size="16" />返回沟通记录</button>
              <div>
                <strong>{{ selected?.name }} · 沟通记录</strong>
              </div>
            </div>

            <div class="master-form-section communication-editor">
              <div class="form-grid">
                <label>沟通时间<input v-model="communicationDraft.recordedAt" /></label>
                <label>记录人<input v-model="communicationDraft.recordedBy" /></label>
                <label>沟通对象<input v-model="communicationDraft.contactPerson" /></label>
                <label>对象角色<input v-model="communicationDraft.contactRole" /></label>
                <div class="form-select-field">
                  <span class="form-select-label">沟通方式</span>
                  <AdaptiveSelect v-model="communicationDraft.contactMethod" :options="['微信', '电话', '到店沟通', '企业微信', '家长会', '其他']" />
                </div>
                <label class="wide">内容摘要<textarea v-model="communicationDraft.content" rows="5" placeholder="记录家长反馈、孩子状态、续课关注点或特殊情况" /></label>
                <label class="wide">跟进事项<textarea v-model="communicationDraft.followUpAction" rows="4" placeholder="没有待跟进事项可留空" /></label>
              </div>
              <div class="button-pair">
                <button class="ghost icon-only" type="button" @click="returnToCommunicationList" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
                <button class="primary" type="button" @click="saveCommunicationRecord"><AppIcon name="save" :size="15" />{{ communicationEditingId ? '保存记录' : '新增记录' }}</button>
              </div>
            </div>
          </section>
        </section>
      </template>

      <template v-if="entity === 'classes'">
        <section class="master-form-section">
          <strong>基础信息</strong>
          <div class="form-grid">
            <label>
              <span>班级名<RequiredMark /></span>
              <input v-model="draft.name" placeholder="格式：老师名称+周几+班型+具体时间" :disabled="formReadonly" />
            </label>
            <div class="form-select-field">
              <span class="form-select-label">任课老师</span>
              <AdaptiveSelect v-model="draft.teacherId" :options="activeItems(state.teachers).map((teacher) => ({ label: teacher.name, value: teacher.id }))" :disabled="formReadonly" />
            </div>
            <div class="form-select-field">
              <span class="form-select-label">关联课程</span>
              <AdaptiveSelect
                v-model="draft.courseCategoryId"
                :options="classCourseCategoryOptions"
                :disabled="formReadonly"
              />
            </div>
            <div class="form-select-field">
              <span class="form-select-label">状态</span>
              <AdaptiveSelect v-model="draft.status" :options="['筹备中', '开班中', '停课', '结课']" :disabled="formReadonly" />
            </div>
          </div>
        </section>
        <ScheduleSlotEditor v-model="draft.scheduleSlots" :disabled="formReadonly" />
        <div v-if="draft.legacySchedulePending" class="notice-box error-box">
          <small>历史“上课时间”暂时无法识别，请重新配置固定时段后再生成课次。</small>
        </div>

        <!-- 手机端采用“摘要卡片 + 独立全屏选人抽屉”，避免表单内部嵌套滚动框 -->
        <section v-if="isMobileFlow" class="master-form-section member-summary-card" :class="{ 'member-picker-invalid': classRosterMissing }">
          <div class="member-summary-head">
            <div>
              <strong>学生名单<RequiredMark v-if="classRosterRequired" /></strong>
              <small class="member-picker-count">已选 {{ selectedClassStudentCount }} 人 / 共 {{ classStudentCount }} 人</small>
            </div>
            <button class="secondary member-summary-trigger" type="button" :disabled="formReadonly" @click="openClassStudentPicker">
              <AppIcon name="add" :size="15" />{{ selectedClassStudentCount ? '管理名单' : '选择学生' }}
            </button>
          </div>
          <div v-if="selectedClassStudents.length" class="member-summary-chips">
            <button
              v-for="student in selectedClassStudents"
              :key="student.id"
              type="button"
              class="member-selected-chip"
              :disabled="formReadonly"
              @click="toggleStudentInClass(student.id)"
            >
              <StudentAvatar :student="student" size="28" />
              <span>{{ student.name }}</span>
              <AppIcon v-if="!formReadonly" name="close" :size="12" />
            </button>
          </div>
          <small v-else class="field-hint">
            {{ classRosterRequired ? '开班中的普通班级至少需要选择一名学生，请点击右上角选择。' : '暂未选择学生，可点击右上角从名单中添加。' }}
          </small>
          <small v-if="classRosterMissing" class="field-hint field-hint-error">开班中的普通班级至少需要选择一名学生。</small>
        </section>

        <!-- 桌面端保留内联多选框，并同步提供“只看未分班”开关 -->
        <div v-else class="member-picker" :class="{ 'member-picker-invalid': classRosterMissing }">
          <div class="member-picker-head">
            <strong>学生名单<span v-if="classRosterRequired" class="required-mark">（至少选择 1 名）</span></strong>
            <div class="member-picker-tools">
              <label class="member-unassigned-toggle">
                <input v-model="classStudentOnlyUnassigned" type="checkbox" :disabled="detailLoading || saving" />
                <span>只看未分班（{{ unassignedClassStudentCount }}）</span>
              </label>
              <small class="member-picker-count">已选 {{ selectedClassStudentCount }} 人 / 共 {{ classStudentCount }} 人</small>
            </div>
          </div>
          <label class="member-picker-search">
            <span class="visually-hidden">搜索学生</span>
            <input v-model="classStudentSearch" type="search" placeholder="搜索姓名、昵称、家长电话或学号" :disabled="detailLoading || saving" />
          </label>
          <div class="member-picker-list" role="group" aria-label="学生名单">
            <label v-for="student in visibleClassStudents" :key="student.id" class="inline-check member-picker-option">
              <input type="checkbox" :checked="draft.studentIds?.some((id) => sameId(id, student.id))" :disabled="formReadonly" @change="toggleStudentInClass(student.id)" />
              <StudentAvatar :student="student" size="32" />
              <span>{{ student.name }} · {{ student.status }} · {{ className(student.classId) }}</span>
            </label>
            <small v-if="!visibleClassStudents.length" class="field-hint">没有找到匹配的学生。</small>
          </div>
          <small v-if="classRosterMissing" class="field-hint field-hint-error">开班中的普通班级至少需要选择一名学生。</small>
        </div>
      </template>

      <template v-if="entity === 'courseCategories'">
        <section class="master-form-section">
          <h4>关联课程信息</h4>
          <div class="form-grid">
            <label><span>关联课程名称<RequiredMark /></span><input v-model="draft.name" placeholder="例如：综合视觉素养课（美术）/ 书法" :disabled="formReadonly" /></label>
            <div v-if="mode !== 'new'" class="form-select-field">
              <span class="form-select-label">状态</span>
              <AdaptiveSelect v-model="draft.status" :options="['启用', '停用']" :disabled="formReadonly" />
            </div>
          </div>
        </section>
      </template>

      <template v-if="entity === 'courses'">
        <section class="master-form-section">
          <strong>基础信息</strong>
          <div class="form-grid">
            <label><span>课程资料名称<RequiredMark /></span><input v-model="draft.title" placeholder="例如：《微光小筑》/ 创意水彩启蒙" :disabled="formReadonly" /></label>
            <label><span>适用年龄</span><input v-model="draft.age" placeholder="例如：5-7岁" :disabled="formReadonly" /></label>
            <label><span>默认关注点</span><input v-model="draft.defaultFocus" disabled /></label>
            <label><span>材料</span><input v-model="draft.materials" :disabled="formReadonly" /></label>
            <div class="form-select-field">
              <span class="form-select-label">课评模板</span>
              <AdaptiveSelect v-model="draft.commentTemplate" :options="state.templates.comment.map((template) => template.name)" disabled />
            </div>
            <div class="form-select-field">
              <span class="form-select-label">图片模板</span>
              <AdaptiveSelect v-model="draft.imageTemplate" :options="state.templates.image.map((template) => template.name)" disabled />
            </div>
            <label class="wide"><span>教学目标</span><textarea v-model="draft.goal" rows="3" :disabled="formReadonly" /></label>
            <label class="wide"><span>AI 参考材料和特殊话术</span><textarea v-model="draft.reference" rows="5" :disabled="formReadonly" /></label>
          </div>
        </section>
      </template>

      <template v-if="entity === 'externalLinks'">
        <section class="master-form-section">
          <strong>基础信息</strong>
          <div class="form-grid">
            <label><span>标题<RequiredMark /></span><input v-model="draft.title" placeholder="学习资源名称" :disabled="formReadonly" /></label>
            <div class="form-select-field">
              <span class="form-select-label">状态</span>
              <AdaptiveSelect v-model="draft.status" :options="['启用', '停用']" :disabled="formReadonly" />
            </div>
            <label><span>平台</span><input :value="draft.platform || '通用链接'" disabled /></label>
            <label class="wide"><span>链接地址<RequiredMark /></span><input v-model="draft.url" placeholder="https://..." :disabled="formReadonly" /></label>
            <div class="form-select-field wide">
              <span class="form-select-label">适用课程资料</span>
              <AdaptiveSelect
                v-model="draft.courseId"
                :options="[{ label: '未绑定课程资料', value: null }, ...activeItems(state.courses).map((course) => ({ label: course.title, value: course.id }))]"
                :disabled="formReadonly"
              />
            </div>
            <label class="wide"><span>备注</span><textarea v-model="draft.note" rows="4" :disabled="formReadonly" /></label>
          </div>
        </section>
      </template>
    </DirectoryDrawer>
  </section>
  <ClassLessonGenerationDialog
    v-if="showGenerationDialog && entity === 'classes'"
    :state="state"
    :class-record="generationClass"
    @close="showGenerationDialog = false"
    @generated="closeGenerationDialog"
  />
  <!-- 手机端班级选人独立抽屉：避免表单内部嵌套滚动 -->
  <div v-if="classStudentPickerOpen" class="drawer-backdrop student-picker-backdrop" @click.self="closeClassStudentPicker">
    <section class="library-drawer student-picker-sheet" role="dialog" aria-modal="true" aria-label="选择班级学生">
      <header class="drawer-head">
        <div>
          <strong>选择学生</strong>
          <small>已选 {{ selectedClassStudentCount }} 人 / 共 {{ classStudentCount }} 人</small>
        </div>
        <button class="icon-button drawer-close" type="button" aria-label="关闭" @click="closeClassStudentPicker">
          <AppIcon name="close" :size="17" />
        </button>
      </header>
      <div class="student-picker-toolbar">
        <div class="filter-search-box student-picker-search-box">
          <AppIcon name="search" :size="15" class="filter-search-icon" />
          <input
            v-model="classStudentSearch"
            type="text"
            inputmode="search"
            enterkeyhint="search"
            placeholder="搜索姓名、昵称、家长电话或学号"
          />
          <button
            v-if="classStudentSearch"
            type="button"
            class="filter-search-clear"
            aria-label="清空搜索"
            @click="classStudentSearch = ''"
          >
            <AppIcon name="close" :size="14" />
          </button>
        </div>
        <div class="student-picker-filters">
          <div class="student-picker-tabs" role="tablist" aria-label="筛选名单范围">
            <button
              type="button"
              role="tab"
              :aria-selected="classStudentFilterTab === 'all'"
              :class="{ active: classStudentFilterTab === 'all' }"
              @click="classStudentFilterTab = 'all'"
            >
              全部（{{ classStudentCount }}）
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="classStudentFilterTab === 'selected'"
              :class="{ active: classStudentFilterTab === 'selected' }"
              @click="classStudentFilterTab = 'selected'"
            >
              已选（{{ selectedClassStudentCount }}）
            </button>
          </div>
          <label class="member-unassigned-toggle">
            <input v-model="classStudentOnlyUnassigned" type="checkbox" />
            <span>只看未分班（{{ unassignedClassStudentCount }}）</span>
          </label>
        </div>
      </div>
      <div class="student-picker-list" role="group" aria-label="学生列表">
        <label
          v-for="student in visibleClassStudents"
          :key="student.id"
          class="student-picker-row"
          :class="{ selected: draft.studentIds?.some((id) => sameId(id, student.id)) }"
        >
          <input
            type="checkbox"
            :checked="draft.studentIds?.some((id) => sameId(id, student.id))"
            @change="toggleStudentInClass(student.id)"
          />
          <StudentAvatar :student="student" size="38" />
          <span class="student-picker-row-copy">
            <strong>{{ student.name }}</strong>
            <small>{{ student.status }} · {{ className(student.classId) }}</small>
          </span>
        </label>
        <EmptyState v-if="!visibleClassStudents.length" icon="student" title="没有匹配的学生" description="换个关键词或切换筛选开关试试。" compact />
      </div>
      <footer class="student-picker-footer">
        <button class="ghost" type="button" :disabled="!selectedClassStudentCount" @click="clearAllClassStudents">清空</button>
        <button class="primary student-picker-confirm" type="button" @click="closeClassStudentPicker">
          确定（已选 {{ selectedClassStudentCount }} 人）
        </button>
      </footer>
    </section>
  </div>
  <DirectoryDrawer
    :open="wecomGroupDialogOpen"
    :title="`${selected?.name || ''} 的家长群`"
    :close-disabled="wecomGroupLoading"
    :show-close="false"
    drawer-class="master-detail wecom-group-dialog"
    role="dialog"
    aria-modal="true"
    @close="closeStudentWecomGroupDialog"
  >
    <template #primary-actions>
      <button class="ghost directory-drawer-cancel" type="button" @click="closeStudentWecomGroupDialog" aria-label="取消" title="取消">
        <AppIcon name="close" :size="15" />
        <span class="directory-drawer-cancel-label">取消</span>
      </button>
      <button class="primary" type="button" :disabled="!selectedWecomGroupId || !availableWecomGroups.some((group) => sameId(group.id, selectedWecomGroupId)) || wecomGroupLoading" @click="bindSelectedWecomGroup">
        <AppIcon name="link" :size="16" />绑定选中客户群
      </button>
    </template>
    <HintTip text="每次打开都会实时查询企业微信客户群。请选择已有客户群，系统不会按群名自动匹配学生。" />
    <label class="wide">搜索群名、群主或群 ID<input v-model="wecomGroupQuery" placeholder="输入关键字筛选" /></label>
    <div v-if="wecomGroupLoading" class="notice-box"><LoadingSpinner /></div>
    <div v-else-if="!availableWecomGroups.length" class="notice-box">暂无可绑定的客户群，请检查企业微信权限和群状态</div>
    <div v-else class="wecom-group-picker">
      <label v-for="group in availableWecomGroups" :key="group.id" class="wecom-group-option">
        <input v-model="selectedWecomGroupId" type="radio" name="wecom-customer-group" :value="group.id" />
        <span>
          <strong>{{ group.name }}</strong>
          <small>群主：{{ group.ownerName || group.ownerUserid || '不可用' }} · {{ group.memberCount }} 人 · 同步于 {{ group.syncedAt ? new Date(group.syncedAt).toLocaleString('zh-CN', { hour12: false }) : '—' }}</small>
        </span>
      </label>
    </div>
  </DirectoryDrawer>
</template>

<style scoped>
.category-sort-col,
.category-sort-cell {
  width: 36px;
  padding-right: 0;
}

.category-drag-handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-muted);
  cursor: grab;
  padding: 4px;
  border-radius: 6px;
}

.category-drag-handle:active {
  cursor: grabbing;
}

.category-row-dragging {
  opacity: 0.45;
}

.category-row-drag-over td {
  box-shadow: inset 0 2px 0 0 var(--color-primary);
}

.directory-name-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.directory-card .directory-name-cell {
  color: var(--color-text);
  font-size: 14px;
}

.category-default-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
}

.directory-card-row {
  display: flex;
  align-items: stretch;
  gap: 8px;
}

.directory-card-row .directory-card {
  flex: 1 1 auto;
  min-width: 0;
}

.category-mobile-sort {
  display: grid;
  gap: 6px;
  align-content: center;
  flex: none;
}
</style>
