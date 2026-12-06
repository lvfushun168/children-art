<script setup>
import SkeletonList from '../components/common/SkeletonList.vue'
import { confirmAction } from '../services/confirmDialog'
import { computed, onMounted, ref, watch } from 'vue'
import AppIcon from '../components/common/AppIcon.vue'
import PageHead from '../components/layout/PageHead.vue'
import AdaptiveSelect from '../components/common/AdaptiveSelect.vue'
import AppDateRangePicker from '../components/common/AppDateRangePicker.vue'
import FilterBar from '../components/common/FilterBar.vue'
import FilterField from '../components/common/FilterField.vue'
import ClassLessonGenerationDialog from '../components/masterdata/ClassLessonGenerationDialog.vue'
import ScheduleCalendar from '../components/schedule/ScheduleCalendar.vue'
import ScheduleDayDrawer from '../components/schedule/ScheduleDayDrawer.vue'
import LessonActionDrawer from '../components/schedule/LessonActionDrawer.vue'
import LessonEditorDrawer from '../components/schedule/LessonEditorDrawer.vue'
import { buildSelectFilterTag, findFilterOptionLabel, formatFilterDateRange } from '../utils/filterSummary'
import {
  endOfMonthValue,
  endOfWeekValue,
  resolveCalendarMode,
  shiftDateRange,
  startOfMonthValue,
  startOfWeekValue,
  toDateValue
} from '../utils/scheduleCalendar.js'

const props = defineProps({
  state: { type: Object, required: true },
  groupLabel: { type: String, default: '' }
})

const emit = defineEmits(['backToGroup', 'open-task'])

const today = new Date()
const todayValue = toDateValue(today)
const preset = ref('month')
const dateFrom = ref(startOfMonthValue(todayValue))
const dateTo = ref(endOfMonthValue(todayValue))
const teacherId = ref('all')
const classId = ref('all')
const ready = ref(false)
const showGenerationDialog = ref(false)
const selectedLesson = ref(null)
const showDayDrawer = ref(false)
const dayDrawerDate = ref('')
const showLessonActions = ref(false)
const showLessonEditor = ref(false)
const rangeOptions = [
  { value: 'today', label: '今天' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'custom', label: '自定义' }
]

const applyPreset = (value) => {
  preset.value = value
  const base = new Date()
  if (value === 'today') {
    dateFrom.value = toDateValue(base)
    dateTo.value = toDateValue(base)
  } else if (value === 'month') {
    const current = toDateValue(base)
    dateFrom.value = startOfMonthValue(current)
    dateTo.value = endOfMonthValue(current)
  } else if (value === 'week') {
    const current = toDateValue(base)
    dateFrom.value = startOfWeekValue(current)
    dateTo.value = endOfWeekValue(current)
  }
}

const markCustom = () => {
  preset.value = 'custom'
}

const teacherOptions = computed(() => (props.state.teachers || [])
  .filter((teacher) => !teacher.archived)
  .map((teacher) => ({ value: String(teacher.id), label: teacher.name || '未命名老师' })))
const classOptions = computed(() => (props.state.classes || [])
  .filter((klass) => !klass.archived)
  .map((klass) => ({ value: String(klass.id), label: klass.name || '未命名班级' })))
const canGenerateLessons = computed(() => {
  const read = (value) => value?.value ?? value
  return read(props.state.canEditMasterData) !== false && read(props.state.canEditLessons) !== false
})
const canEditLessons = computed(() => {
  const read = (value) => value?.value ?? value
  return read(props.state.canEditLessons) !== false
})
const closeGenerationDialog = (result) => {
  showGenerationDialog.value = false
  props.state.notify?.(`新生成 ${result?.createdCount || 0} 节，已有 ${result?.existingCount || 0} 节，跳过 ${result?.skippedCount || 0} 节`)
}

const visibleLessons = computed(() => {
  const lessons = Array.isArray(props.state.scheduleLessons) ? props.state.scheduleLessons : []
  if (props.state.isAdmin) return lessons
  const allowed = new Set((props.state.authorizedClassIds || []).map((id) => String(id)))
  return lessons.filter((lesson) => allowed.has(String(lesson.classId)))
})

const dayDrawerLessons = computed(() => {
  if (!dayDrawerDate.value) return []
  return visibleLessons.value.filter((lesson) => String(lesson.dateValue) === dayDrawerDate.value)
})

const rangeLabel = computed(() => {
  if (!dateFrom.value || !dateTo.value) return '请选择日期范围'
  return dateFrom.value === dateTo.value ? dateFrom.value : `${dateFrom.value} 至 ${dateTo.value}`
})
const calendarMode = computed(() => resolveCalendarMode(preset.value, dateFrom.value, dateTo.value))

const reload = async () => {
  if (!dateFrom.value || !dateTo.value || dateFrom.value > dateTo.value) return
  try {
    await props.state.loadScheduleLessons({
      dateFrom: dateFrom.value,
      dateTo: dateTo.value,
      teacherId: teacherId.value === 'all' ? undefined : teacherId.value,
      classId: classId.value === 'all' ? undefined : classId.value
    }, { force: true, allPages: true })
  } catch (error) {
    // 课表区域会保留重试入口，同时通过 shell 的统一提示显示本次请求失败。
    props.state.notify?.(props.state.scheduleError || error?.message || '课表加载失败，请稍后重试')
  }
}

const resetFilters = () => {
  teacherId.value = 'all'
  classId.value = 'all'
  applyPreset('month')
}

const activeFilterTags = computed(() => [
  preset.value !== 'month'
    ? {
        key: 'range',
        label: preset.value === 'custom'
          ? `日期：${formatFilterDateRange(dateFrom.value, dateTo.value)}`
          : `范围：${findFilterOptionLabel(rangeOptions, preset.value)}`,
        onRemove: () => applyPreset('month')
      }
    : null,
  buildSelectFilterTag({
    key: 'teacher',
    prefix: '老师',
    value: teacherId.value,
    options: teacherOptions.value,
    onRemove: () => { teacherId.value = 'all' }
  }),
  buildSelectFilterTag({
    key: 'class',
    prefix: '班级',
    value: classId.value,
    options: classOptions.value,
    onRemove: () => { classId.value = 'all' }
  })
].filter(Boolean))

const mobileFilterSummary = computed(() => {
  const scopeText = preset.value === 'custom'
    ? formatFilterDateRange(dateFrom.value, dateTo.value)
    : findFilterOptionLabel(rangeOptions, preset.value)
  const teacherText = teacherId.value === 'all' ? '全部老师' : findFilterOptionLabel(teacherOptions.value, teacherId.value)
  const classText = classId.value === 'all' ? '' : findFilterOptionLabel(classOptions.value, classId.value)
  return [scopeText, teacherText, classText].filter(Boolean).join(' · ')
})

const navigateRange = (direction) => {
  if (!dateFrom.value || !dateTo.value) return
  const mode = preset.value === 'custom' ? 'custom' : calendarMode.value
  const next = shiftDateRange(dateFrom.value, dateTo.value, direction, mode)
  if (preset.value === 'today') preset.value = 'custom'
  dateFrom.value = next.dateFrom
  dateTo.value = next.dateTo
}

const openDayLessons = (dateValue) => {
  if (!dateValue) return
  dayDrawerDate.value = dateValue
  showDayDrawer.value = true
}

const closeDayLessons = () => {
  showDayDrawer.value = false
  dayDrawerDate.value = ''
}

const selectLesson = (lesson) => {
  if (!lesson?.id) return
  showDayDrawer.value = false
  dayDrawerDate.value = ''
  selectedLesson.value = lesson
  showLessonEditor.value = false
  showLessonActions.value = true
}

const closeLessonActions = () => {
  showLessonActions.value = false
  if (!showLessonEditor.value) selectedLesson.value = null
}

const enterLesson = () => {
  if (!selectedLesson.value) return
  const lesson = selectedLesson.value
  showLessonActions.value = false
  selectedLesson.value = null
  emit('open-task', lesson)
}

const editLesson = () => {
  if (!selectedLesson.value || !canEditLessons.value) return
  showLessonActions.value = false
  showLessonEditor.value = true
}

const closeLessonEditor = () => {
  showLessonEditor.value = false
  selectedLesson.value = null
}

const saveLesson = async (payload) => {
  const lesson = selectedLesson.value
  if (!lesson || typeof props.state.updateLesson !== 'function') {
    props.state.notify?.('当前页面暂不支持编辑课次')
    return
  }
  const updated = await props.state.updateLesson(lesson.id, payload)
  if (!updated) return
  selectedLesson.value = { ...lesson, ...updated }
  showLessonEditor.value = false
  showLessonActions.value = true
  await reload()
}

const deleteLesson = async () => {
  const lesson = selectedLesson.value
  if (!lesson || !canEditLessons.value || ['已完成', '无人到课', 'COMPLETED', 'CANCELED'].includes(lesson.status)) return
  const confirmed = await confirmAction({ title: '删除课次', message: '删除后该课次及出勤记录将永久移除，确定删除吗？', confirmText: '确认删除', tone: 'danger' })
  if (!confirmed || typeof props.state.deleteLesson !== 'function') return
  const deleted = await props.state.deleteLesson(lesson.id, lesson.version)
  if (!deleted) return
  showLessonActions.value = false
  showLessonEditor.value = false
  selectedLesson.value = null
  await reload()
}

watch([dateFrom, dateTo, teacherId, classId], () => {
  if (!ready.value) return
  void reload()
})

onMounted(async () => {
  try {
    await props.state.ensurePageData?.('schedule')
  } catch {
    // 页面仍保留日期筛选和服务端错误空态。
  }
  ready.value = true
  await reload()
})

</script>

<template>
  <div class="schedule-page directory-page">
    <button v-if="groupLabel" class="module-back-link" type="button" @click="emit('backToGroup')"><AppIcon name="back" :size="16" />返回{{ groupLabel }}</button>
    <PageHead title="课表 / 上课安排">
      <button class="primary" type="button" :disabled="!canGenerateLessons" @click="showGenerationDialog = true"><AppIcon name="add" :size="16" />创建固定排课</button>
    </PageHead>

    <FilterBar
      class="schedule-toolbar"
      :loading="state.scheduleLoading"
      sheet-title="筛选课表"
      summary-icon="calendar"
      :mobile-summary="mobileFilterSummary"
      :active-filters="activeFilterTags"
      :result-count="visibleLessons.length"
      @reset="resetFilters"
    >
      <FilterField label="查看范围">
        <AdaptiveSelect v-model="preset" :options="rangeOptions" @change="applyPreset" />
      </FilterField>
      <FilterField label="日期范围" kind="range">
        <AppDateRangePicker v-model:start="dateFrom" v-model:end="dateTo" aria-label="课表日期范围" :clearable="false" @change="markCustom" />
      </FilterField>
      <FilterField label="任课老师">
        <AdaptiveSelect v-model="teacherId" :options="[{ label: '全部老师', value: 'all' }, ...teacherOptions]" />
      </FilterField>
      <FilterField label="班级">
        <AdaptiveSelect v-model="classId" :options="[{ label: '全部班级', value: 'all' }, ...classOptions]" />
      </FilterField>
    </FilterBar>

    <section class="master-list panel directory-list-panel">


      <div v-if="state.scheduleError" class="notice-box error-box" role="alert">
        <small>{{ state.scheduleError }}</small>
        <button class="ghost" type="button" @click="reload"><AppIcon name="retry" :size="15" />重试</button>
      </div>
      <SkeletonList v-else-if="state.scheduleLoading" variant="table" :rows="7" />
      <div v-else class="schedule-calendar-state">
        <div v-if="!visibleLessons.length" class="notice-box">
          <strong>当前范围没有课次</strong>
        </div>
        <ScheduleCalendar
          :lessons="visibleLessons"
          :date-from="dateFrom"
          :date-to="dateTo"
          :mode="calendarMode"
          :today="todayValue"
          @select-lesson="selectLesson"
          @open-day-lessons="openDayLessons"
        />
      </div>
    </section>
  </div>
  <ScheduleDayDrawer
    v-if="showDayDrawer"
    :date-value="dayDrawerDate"
    :lessons="dayDrawerLessons"
    @close="closeDayLessons"
    @select-lesson="selectLesson"
  />
  <LessonActionDrawer
    v-if="showLessonActions"
    :lesson="selectedLesson"
    :can-edit="canEditLessons"
    :busy="Boolean(state.processingAction)"
    @close="closeLessonActions"
    @enter="enterLesson"
    @edit="editLesson"
    @delete="deleteLesson"
  />
  <LessonEditorDrawer
    v-if="showLessonEditor"
    :lesson="selectedLesson"
    :teachers="state.teachers || []"
    :course-categories="state.courseCategories || []"
    :courses="state.courses || []"
    :saving="Boolean(state.processingAction)"
    @close="closeLessonEditor"
    @save="saveLesson"
  />
  <ClassLessonGenerationDialog
    v-if="showGenerationDialog"
    :state="state"
    :class-options="state.classes || []"
    allow-class-select
    @close="showGenerationDialog = false"
    @generated="closeGenerationDialog"
  />
</template>

<style scoped>
.schedule-page {
  min-width: 0;
}

.schedule-calendar-state {
  display: grid;
  gap: 12px;
}

.schedule-calendar-state > .notice-box {
  border-color: color-mix(in srgb, var(--color-primary) 22%, var(--color-border-soft));
  background: color-mix(in srgb, var(--color-primary-soft) 42%, var(--color-surface));
}

.schedule-toolbar {
  align-items: end;
}

.schedule-range-select {
  flex: 0 1 190px;
  min-width: 180px;
}

.schedule-range-select > span {
  color: var(--color-muted);
  font-size: 13px;
}

.schedule-calendar-head-actions {
  display: grid;
  justify-items: end;
  gap: 7px;
}

.schedule-calendar-nav {
  display: flex;
  align-items: center;
  gap: 6px;
}

.schedule-calendar-nav button {
  min-width: 38px;
  min-height: 32px;
  padding: 0 9px;
}

@media (max-width: 680px) {
  .schedule-range-select {
    grid-column: 1 / -1;
  }

  .schedule-calendar-head-actions {
    justify-items: stretch;
  }

  .schedule-calendar-nav {
    justify-content: space-between;
  }

  .schedule-calendar-nav button {
    flex: 1;
  }
}
</style>
