<script setup>
import SkeletonList from '../components/common/SkeletonList.vue'
import RequiredMark from '../components/common/RequiredMark.vue'
import { computed, onMounted, ref, watch } from 'vue'
import PageHead from '../components/layout/PageHead.vue'
import AppIcon from '../components/common/AppIcon.vue'

const props = defineProps({
  state: { type: Object, required: true },
  initialType: { type: String, default: '综合课表' }
})
const emit = defineEmits(['open-schedule', 'open-classes'])

const mode = ref('home')
const dataType = ref(props.initialType)
const dataSource = '小麦 Excel 导出'
const fileName = ref('')
const selectedFile = ref(null)
const importError = ref('')
const mappingError = ref('')
const operation = ref('preview')
const showMapping = ref(false)
const teacherSelections = ref({})
const fieldMapping = ref({
  name: '学生姓名',
  classNames: '所在班级',
  phone: '手机号',
  age: '年龄',
  externalId: '学号',
  note: '备注',
  className: '班级名称',
  teacherName: '任课老师',
  courseTitle: '关联课程',
  topic: '内容/本次课题',
  classroom: '教室',
  capacity: '人数/容量',
  memberName: '学生姓名',
  memberPhone: '手机号'
})

watch(() => props.initialType, (value) => { dataType.value = value })
watch(dataType, () => {
  if (selectedFile.value && mode.value === 'select' && !isBusy.value) {
    props.state.stageImportFile(selectedFile.value, dataSource, dataType.value)
  }
})

onMounted(() => {
  void Promise.resolve(props.state.loadMasterData?.('teachers', { archiveState: 'ACTIVE', force: true })).catch(() => {
    // 页面自身的映射区在需要时显示重试状态，不打断导入流程。
  })
  void props.state.loadTeacherSourceMappings?.({ sourceType: 'WHEAT_EXCEL' })
})

const isBusy = computed(() => mode.value === 'processing')
const rows = computed(() => {
  if (dataType.value === '学生名单') return props.state.importPreviewRows.filter((row) => row.type === 'student')
  if (dataType.value === '班级信息') return props.state.importPreviewRows.filter((row) => row.type === 'class' || row.type === 'lesson')
  return props.state.importPreviewRows
})
const validRows = computed(() => rows.value.filter((row) => row.status === '可导入'))
const topicBackfillRows = computed(() => rows.value.filter((row) => row.type === 'lesson'
  && row.status !== '可导入' && row.duplicateObjectType === 'LESSON' && row.topic))
const confirmableRows = computed(() => [...validRows.value, ...topicBackfillRows.value])
const handledLessonCount = computed(() => rows.value.filter((row) => row.type === 'lesson'
  && (row.status === '可导入' || topicBackfillRows.value.some((candidate) => candidate.id === row.id))).length)
const warningRows = computed(() => rows.value.filter((row) => row.status !== '可导入'))
const latestBatch = computed(() => props.state.importBatches[0] || {
  source: '暂无导入记录',
  time: '',
  success: 0,
  failed: 0,
  note: '',
  statusLabel: ''
})
const columns = computed(() => {
  if (dataType.value === '学生名单') return ['学生姓名', '所在班级', '手机号', '年龄', '学号', '备注']
  if (dataType.value === '班级信息') return ['班级名称', '任课老师', '关联课程', '内容/本次课题', '学生姓名', '手机号', '教室', '人数/容量']
  return []
})
const mappingFields = computed(() => {
  if (dataType.value === '学生名单') {
    return [
      { key: 'name', label: '学生姓名', required: true },
      { key: 'classNames', label: '所在班级' },
      { key: 'phone', label: '家长手机号' },
      { key: 'age', label: '年龄' },
      { key: 'externalId', label: '学号' },
      { key: 'note', label: '备注' }
    ]
  }
  if (dataType.value === '班级信息') {
    return [
      { key: 'className', label: '班级名称', required: true },
      { key: 'teacherName', label: '任课老师' },
      { key: 'courseTitle', label: '关联课程' },
      { key: 'topic', label: '内容/本次课题' },
      { key: 'memberName', label: '学生姓名' },
      { key: 'memberPhone', label: '手机号' },
      { key: 'classroom', label: '教室' },
      { key: 'capacity', label: '人数/容量' }
    ]
  }
  return []
})
const mappingOptions = computed(() => [...new Set(['', ...columns.value, '学员姓名', '学生姓名', '姓名', '所在班级', '班级', '手机号', '手机号码', '年龄', '学号', '备注', '任课老师', '关联课程', '关联主要课程', '主要课程', '课程', '内容', '本次课题', '学生姓名', '教室', '人数/容量'])])
const processingTitle = computed(() => operation.value === 'confirm' ? '正在确认导入' : '正在上传并生成预览')
const processingDetail = computed(() => operation.value === 'confirm'
  ? '正在写入数据…'
  : '正在读取并检查文件…')
const teacherLoadError = computed(() => props.state.pageErrors?.['master:teachers'] || props.state.pageErrors?.teachers || '')

const retryTeacherLoad = async () => {
  try {
    await props.state.loadMasterData?.('teachers', { archiveState: 'ACTIVE', force: true })
  } catch {
    // 错误状态由页面内的重试入口继续保留。
  }
}

const relationText = (row) => {
  if (row.type === 'student') return [row.className, row.parent, row.phone].filter(Boolean).join(' · ') || '未填写关联信息'
  return [row.className, row.time, row.teacher, row.course].filter(Boolean).join(' · ') || '待识别'
}

const teacherMatchLabels = {
  MATCHED: '已匹配',
  UNMATCHED: '老师未匹配',
  AMBIGUOUS: '同名老师冲突',
  ARCHIVED: '老师已归档'
}
const isTeacherRow = (row) => row.type !== 'student' && Boolean(row.teacher)
const teacherMatchLabel = (row) => teacherMatchLabels[row.teacherMatchStatus] || (isTeacherRow(row) ? '待检查' : '')
const teacherOptions = (row) => {
  const candidates = (Array.isArray(row.teacherCandidates) ? row.teacherCandidates : []).filter((teacher) => !teacher.archived)
  const available = candidates.length
    ? candidates
    : (props.state.teachers || []).filter((teacher) => !teacher.archived && teacher.status === '启用')
  return available.map((teacher) => ({
    label: `${teacher.name || teacher.displayName || '未命名老师'}${teacher.userId ? ' · 已绑定账号' : ' · 未绑定账号'}`,
    value: teacher.id
  }))
}
const selectedTeacherId = (row) => teacherSelections.value[row.id] || (row.teacherMatchStatus === 'MATCHED' ? row.teacherId : null)
const saveTeacherMapping = async (row) => {
  mappingError.value = ''
  const teacherId = selectedTeacherId(row)
  if (!row.teacher || !teacherId) {
    props.state.notify('请先选择要关联的系统老师')
    return
  }
  let saved = null
  try {
    const mappings = await props.state.loadTeacherSourceMappings?.()
    if (mappings === null) {
      mappingError.value = props.state.toast || '老师来源映射加载失败，请稍后重试'
      return
    }
    const normalized = String(row.teacher).replace(/\s+/g, '').toLowerCase()
    const current = (props.state.teacherSourceMappings || []).find((mapping) =>
      String(mapping.sourceType || 'WHEAT_EXCEL') === 'WHEAT_EXCEL' &&
      String(mapping.sourceName || '').replace(/\s+/g, '').toLowerCase() === normalized
    )
    saved = await props.state.saveTeacherSourceMapping?.({
      sourceType: 'WHEAT_EXCEL',
      sourceName: row.teacher,
      teacherId,
      version: current?.version || 0
    })
  } catch (error) {
    mappingError.value = error?.message || '老师来源映射保存失败，请稍后重试'
    props.state.notify?.(mappingError.value)
    return
  }
  if (!saved) {
    mappingError.value = props.state.toast || '老师来源映射保存失败，请稍后重试'
    return
  }
  if (saved) await readPreview()
}

const problemStatusCodes = ['INVALID', 'DUPLICATE', 'SKIPPED']
const detailBatch = ref(null)
const detailRows = ref([])
const detailLoading = ref(false)
const detailError = ref('')
const detailShowAll = ref(false)
const detailProblemRows = computed(() => detailRows.value.filter((row) => problemStatusCodes.includes(row.statusCode)))
const detailVisibleRows = computed(() => detailShowAll.value ? detailRows.value : detailProblemRows.value)
const reasonHints = {
  CLASS_NOT_FOUND: '班级还没有建立。先到「班级」里创建与课表同名的班级，再重新导入这份文件。',
  PARENT_CLASS_NOT_READY: '所属班级本身有问题，先处理班级行后再重新导入。',
  MISSING_TEACHER: '课表里没有填写任课老师，补全后重新导入。',
  TEACHER_NOT_FOUND: '系统里找不到这位老师。重新导入时在预览里选择系统老师并保存映射。',
  TEACHER_AMBIGUOUS: '存在同名老师。重新导入时在预览里选择具体的系统老师并保存映射。',
  TEACHER_ARCHIVED: '对应老师已归档。恢复老师或改选其他老师后重新导入。',
  DUPLICATE_LESSON: '系统里已经有这节课，无需处理。',
  DUPLICATE_CLASS: '系统里已经有这个班级，无需处理。',
  DUPLICATE_STUDENT: '系统里已经有这位学生，无需处理。',
  USER_SKIPPED: '确认导入时被跳过，原始原因没有保留。重新导入同一文件可以再次检查。'
}
const detailReasonGroups = computed(() => {
  const groups = new Map()
  for (const row of detailProblemRows.value) {
    const key = row.reasonCode || 'UNKNOWN'
    const group = groups.get(key) || { key, issue: row.issue || '原因未记录', hint: reasonHints[key] || '', count: 0 }
    group.count += 1
    groups.set(key, group)
  }
  return [...groups.values()].sort((left, right) => right.count - left.count)
})
const detailNeedsClasses = computed(() => detailReasonGroups.value.some((group) => group.key === 'CLASS_NOT_FOUND'))
const canOpenDetail = (batch) => Number(batch.totalRows || 0) > 0

const openBatchDetail = async (batch) => {
  if (!batch || isBusy.value) return
  detailBatch.value = batch
  detailRows.value = []
  detailError.value = ''
  detailShowAll.value = false
  detailLoading.value = true
  mode.value = 'detail'
  const loaded = await props.state.loadImportBatchRows(batch.id)
  // 加载期间用户可能已经离开或切换了批次，此时丢弃结果。
  if (mode.value !== 'detail' || detailBatch.value?.id !== batch.id) return
  detailLoading.value = false
  if (!loaded) {
    detailError.value = props.state.toast || '导入明细加载失败，请稍后重试'
    return
  }
  detailRows.value = loaded
}

const closeBatchDetail = () => {
  detailBatch.value = null
  detailRows.value = []
  mode.value = 'home'
}

const resetSelection = () => {
  fileName.value = ''
  selectedFile.value = null
  importError.value = ''
  mappingError.value = ''
  showMapping.value = false
  teacherSelections.value = {}
  operation.value = 'preview'
}

const startImport = () => {
  resetSelection()
  mode.value = 'select'
}

const exitImport = () => {
  if (isBusy.value) return
  resetSelection()
  mode.value = 'home'
}

const errorMessageFromState = () => props.state.toast || '文件读取失败，请检查文件格式后重试。'

const readPreview = async () => {
  if (!selectedFile.value || isBusy.value) return false
  importError.value = ''
  operation.value = 'preview'
  mode.value = 'processing'
  const result = await props.state.previewImport(showMapping.value ? fieldMapping.value : {})
  if (!result) {
    importError.value = errorMessageFromState()
    mode.value = 'select'
    return false
  }
  showMapping.value = false
  mode.value = 'preview'
  return true
}

const handleFile = async (event) => {
  const file = event.target.files?.[0]
  if (!file || isBusy.value) return
  selectedFile.value = file
  fileName.value = file.name
  importError.value = ''
  showMapping.value = false
  props.state.stageImportFile(file, dataSource, dataType.value)
  await readPreview()
}

const retryPreview = async () => readPreview()

const confirmImport = async () => {
  if (isBusy.value || !confirmableRows.value.length) return
  importError.value = ''
  operation.value = 'confirm'
  mode.value = 'processing'
  const result = await props.state.applyImportRows()
  if (!result) {
    importError.value = errorMessageFromState()
    mode.value = 'preview'
    return
  }
  mode.value = 'done'
}
</script>

<template>
  <PageHead title="数据导入">
    <button v-if="mode === 'home'" class="primary" type="button" @click="startImport"><AppIcon name="upload" :size="16" />选择文件</button>
    <button v-else-if="mode === 'detail'" class="ghost" type="button" @click="closeBatchDetail"><AppIcon name="back" :size="16" />返回数据导入</button>
    <button v-else class="ghost" type="button" :disabled="isBusy" @click="exitImport"><AppIcon name="close" :size="16" />退出本次导入</button>
  </PageHead>

  <template v-if="mode === 'home'">
    <section class="import-home-hero panel">
      <div>
        <span>最近一次导入</span>
        <h2>{{ latestBatch.source }}</h2>
        <p v-if="latestBatch.statusCode === 'IMPORTED'">{{ latestBatch.time }} · 已写入 {{ latestBatch.importedRows }} 条数据</p>
        <p v-else-if="latestBatch.statusCode === 'PREVIEW_READY'">{{ latestBatch.time }} · 已生成预览，待确认写入 {{ latestBatch.readyRows }} 条</p>
        <p v-else>{{ latestBatch.time }} · {{ latestBatch.statusLabel || latestBatch.note || '暂无导入记录' }}</p>
      </div>
      <button v-if="latestBatch.failed && canOpenDetail(latestBatch)" class="import-attention" type="button" @click="openBatchDetail(latestBatch)">
        <strong>{{ latestBatch.failed }} 条数据需要留意</strong>
        <span>点击查看是哪几条、为什么</span>
      </button>
      <div v-else-if="latestBatch.failed" class="import-attention">
        <strong>{{ latestBatch.failed }} 条数据需要留意</strong>
      </div>
      <div v-else-if="latestBatch.statusCode === 'IMPORTED'" class="import-complete">✓ 已全部完成</div>
    </section>

    <section class="import-start-card panel">
      <div>
        <strong>导入新的数据</strong>
      </div>
      <button class="primary" type="button" @click="startImport"><AppIcon name="upload" :size="16" />选择文件</button>
    </section>

    <details class="import-history panel">
      <summary>查看历史导入记录 <span>{{ state.importBatches.length }} 个批次</span></summary>
      <article v-for="batch in state.importBatches" :key="batch.id" class="import-history-row">
        <div><strong>{{ batch.source }}</strong><small>{{ batch.time }}</small></div>
        <span>{{ batch.statusLabel || batch.note }}</span>
        <small>已写入 {{ batch.importedRows }} · 可导入 {{ batch.readyRows }} · 需处理 {{ batch.failed }}</small>
        <button v-if="canOpenDetail(batch)" class="ghost" type="button" @click="openBatchDetail(batch)">查看明细</button>
        <span v-else></span>
      </article>
    </details>
  </template>

  <section v-else class="import-workspace panel">
    <section v-if="mode === 'select'" class="import-focus-step">
      <div class="import-step-copy">
        <h2>选择文件，系统会自动生成预览</h2>
      </div>

      <div class="import-type-picker">
        <button v-for="type in ['综合课表', '学生名单', '班级信息']" :key="type" type="button" :class="{ selected: dataType === type }" @click="dataType = type">
          <strong>{{ type }}</strong>
        </button>
      </div>

      <div v-if="teacherLoadError" class="import-error" role="alert">
        <strong>加载失败</strong>
        <button class="secondary" type="button" @click="retryTeacherLoad"><AppIcon name="retry" :size="15" />重试</button>
      </div>


      <label class="upload-zone" :class="{ disabled: isBusy }">
        <strong>选择 Excel 文件</strong>
        <span>支持 .xls、.xlsx</span>
        <input type="file" accept=".xlsx,.xls" :disabled="isBusy" @click="$event.target.value = ''" @change="handleFile" />
      </label>

      <div v-if="fileName" class="file-pill">
        <strong>{{ fileName }}</strong>
        <small>{{ dataType }} · {{ dataSource }}</small>
      </div>

      <div v-if="importError" class="import-error" role="alert">
        <strong>读取失败</strong>
        <span>{{ importError }}</span>
        <div class="import-error-actions">
          <button class="secondary" type="button" @click="retryPreview"><AppIcon name="retry" :size="15" />重试读取</button>
          <button v-if="mappingFields.length" class="ghost" type="button" @click="showMapping = true"><AppIcon name="settings" :size="15" />调整字段映射</button>
        </div>
      </div>

      <details v-if="showMapping && mappingFields.length" class="import-mapping-fallback" open>
        <summary>字段映射</summary>
        <div class="mapping-grid">
          <label v-for="field in mappingFields" :key="field.key">
            {{ field.label }}<RequiredMark v-if="field.required" />
            <AdaptiveSelect v-model="fieldMapping[field.key]" :options="[{ label: '自动识别', value: '' }, ...mappingOptions.filter((option) => option)]" />
          </label>
        </div>
        <button class="primary" type="button" @click="retryPreview"><AppIcon name="retry" :size="16" />按此映射重新读取</button>
      </details>
    </section>

    <section v-else-if="mode === 'detail'" class="import-focus-step">
      <div class="import-step-copy">
        <span>导入明细</span>
        <h2>{{ detailBatch?.source }}</h2>
        <p>{{ detailBatch?.time }} · {{ detailBatch?.statusLabel }} · 共 {{ detailBatch?.totalRows || 0 }} 行，已写入 {{ detailBatch?.importedRows || 0 }} 条</p>
      </div>

      <SkeletonList v-if="detailLoading" variant="table" :rows="6" />
      <div v-else-if="detailError" class="import-error" role="alert">
        <strong>加载失败</strong>
        <span>{{ detailError }}</span>
        <div class="import-error-actions">
          <button class="secondary" type="button" @click="openBatchDetail(detailBatch)"><AppIcon name="retry" :size="15" />重试</button>
        </div>
      </div>
      <template v-else>
        <div v-if="detailReasonGroups.length" class="notice-box import-detail-reasons">
          <strong>{{ detailProblemRows.length }} 条数据没有写入，原因如下</strong>
          <ul>
            <li v-for="group in detailReasonGroups" :key="group.key">
              <b>{{ group.issue }}（{{ group.count }} 条）</b>
              <small v-if="group.hint">{{ group.hint }}</small>
            </li>
          </ul>
          <div class="import-done-actions">
            <button v-if="detailNeedsClasses" class="secondary" type="button" @click="emit('open-classes')"><AppIcon name="settings" :size="15" />去创建班级</button>
            <button class="primary" type="button" @click="startImport"><AppIcon name="upload" :size="15" />重新导入</button>
          </div>
        </div>
        <div v-else class="notice-box"><strong>这个批次没有需要处理的数据。</strong></div>

        <div class="import-detail-filter">
          <button type="button" :class="{ selected: !detailShowAll }" @click="detailShowAll = false">仅看需处理 {{ detailProblemRows.length }}</button>
          <button type="button" :class="{ selected: detailShowAll }" @click="detailShowAll = true">全部 {{ detailRows.length }}</button>
        </div>
        <div class="preview-table">
          <div class="preview-row head"><strong>名称</strong><strong>关联信息</strong><strong>本次课题</strong><strong>结果</strong><strong>说明</strong></div>
          <div v-for="row in detailVisibleRows" :key="row.id" class="preview-row" :class="row.status">
            <span>{{ row.name }}<small class="teacher-match-line">{{ row.sourceSheet }} 第 {{ row.rowNumber }} 行</small></span>
            <span>{{ relationText(row) }}</span>
            <span :class="{ 'import-topic-empty': row.type !== 'lesson' || !row.topic }">{{ row.type === 'lesson' ? (row.topic || '未填写') : '—' }}</span>
            <span>{{ row.status }}</span>
            <span>{{ row.issue || '已写入' }}</span>
          </div>
          <div v-if="!detailVisibleRows.length" class="import-empty-preview">没有可展示的数据。</div>
        </div>
      </template>
    </section>

    <section v-else-if="mode === 'processing'" class="import-processing import-focus-step" aria-live="polite">
      <div class="import-processing-icon"><span></span></div>
      <h2>{{ processingTitle }}</h2>
      <p>{{ processingDetail }}</p>
      <div class="import-processing-file">{{ fileName }}</div>
    </section>

    <section v-else-if="mode === 'preview'" class="import-focus-step">
      <div class="import-step-copy">
        <span>预览结果</span>
        <h2>{{ warningRows.length ? `有 ${warningRows.length} 条数据需要留意` : '数据已经可以导入' }}</h2>
        <p>{{ fileName }} · 当前仍处于预览阶段，尚未写入正式数据。</p>
      </div>
      <div class="import-summary">
        <article><span>本次识别</span><strong>{{ rows.length }}</strong></article>
        <article><span>可以导入</span><strong>{{ validRows.length }}</strong></article>
        <article><span>暂不导入</span><strong>{{ warningRows.length }}</strong></article>
      </div>
      <div class="notice-box">
        <strong>异常行不会写入，正常行仍可导入。</strong>
        <small>老师未匹配、同名冲突或已归档的班级/课次行需要先选择系统老师并保存映射，再重新检查当前批次。</small>
      </div>
      <div class="preview-table">
        <div class="preview-row head"><strong>名称</strong><strong>关联信息</strong><strong>本次课题</strong><strong>结果</strong><strong>说明</strong></div>
        <div v-for="row in rows" :key="row.id" class="preview-row" :class="row.status">
          <span>{{ row.name }}</span>
          <span>
            {{ relationText(row) }}
            <small v-if="isTeacherRow(row)" class="teacher-match-line">老师：{{ row.teacher }} · {{ teacherMatchLabel(row) }}</small>
            <template v-if="isTeacherRow(row) && row.teacherMatchStatus !== 'MATCHED'">
              <AdaptiveSelect v-model="teacherSelections[row.id]" :options="[{ label: '选择系统老师', value: null }, ...teacherOptions(row)]" />
              <button class="ghost" type="button" :disabled="!selectedTeacherId(row)" @click="saveTeacherMapping(row)"><AppIcon name="save" :size="15" />选择并保存映射</button>
            </template>
          </span>
          <span :class="{ 'import-topic-empty': row.type !== 'lesson' || !row.topic }">{{ row.type === 'lesson' ? (row.topic || '未填写') : '—' }}</span>
          <span>{{ row.status }}</span>
          <span>{{ row.issue || '可以写入' }}</span>
        </div>
        <div v-if="!rows.length" class="import-empty-preview">没有识别到可展示的数据，请返回重试或检查文件内容。</div>
      </div>
      <div v-if="mappingError" class="import-error" role="alert"><strong>老师映射保存失败</strong><span>{{ mappingError }}</span></div>
      <div v-if="importError" class="import-error" role="alert"><strong>确认失败</strong><span>{{ importError }}</span></div>
      <footer class="modal-actions">
        <button class="ghost" type="button" @click="startImport"><AppIcon name="upload" :size="15" />重新选择</button>
        <button class="primary" type="button" :disabled="!confirmableRows.length" @click="confirmImport"><AppIcon name="check" :size="16" />确认导入 {{ confirmableRows.length }} 条</button>
      </footer>
    </section>

    <section v-else class="import-done">
      <span>✓</span>
      <h2>导入完成</h2>
      <p v-if="handledLessonCount">本批次已处理 {{ handledLessonCount }} 条课次，{{ warningRows.length }} 条问题数据已保留。</p>
      <p v-else>{{ confirmableRows.length }} 条{{ dataType === '学生名单' ? '资料' : '数据' }}已经处理，{{ warningRows.length }} 条问题数据已保留。</p>
      <div class="import-done-actions">
        <button v-if="dataType !== '学生名单'" class="primary" type="button" @click="emit('open-schedule')"><AppIcon name="calendar" :size="16" />查看课表</button>
        <button class="ghost" type="button" @click="mode = 'home'"><AppIcon name="back" :size="16" />返回数据导入</button>
      </div>
    </section>
  </section>
</template>

<style scoped>
button.import-attention {
  border: 0;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

button.import-attention:hover {
  filter: brightness(0.97);
}

.import-detail-reasons ul {
  display: grid;
  gap: 8px;
  margin: 10px 0 14px;
  padding-left: 18px;
}

.import-detail-reasons li small {
  display: block;
  color: var(--color-muted);
}

.import-detail-filter {
  display: flex;
  gap: 8px;
  margin: 14px 0 10px;
}

.import-detail-filter button {
  padding: 6px 14px;
  border: 1px solid var(--color-border-soft);
  border-radius: 999px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.import-detail-filter button.selected {
  border-color: var(--color-primary);
  color: var(--color-primary);
  font-weight: 800;
}

.import-topic-empty {
  color: var(--color-muted);
  opacity: 0.72;
}

.import-done-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
}
</style>
