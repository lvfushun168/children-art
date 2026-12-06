<script setup>
import { computed } from 'vue'
import AppDrawer from '../common/AppDrawer.vue'
import AppStatusTag from '../common/AppStatusTag.vue'
import EmptyState from '../common/EmptyState.vue'
import { formatTimeRange, parseDateValue, weekdayIndex } from '../../utils/scheduleCalendar.js'

const props = defineProps({
  dateValue: { type: String, default: '' },
  lessons: { type: Array, default: () => [] }
})

const emit = defineEmits(['close', 'select-lesson'])

const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日']
const sourceLabels = {
  WHEAT_CALENDAR: '小麦课表',
  WHEAT_COPY: '小麦复制',
  WHEAT_EXCEL: '小麦 Excel',
  CLASS_SCHEDULE: '固定排课',
  MANUAL: '手动补录'
}

const dateLabel = computed(() => {
  const date = parseDateValue(props.dateValue)
  if (!date) return '当天'
  return `${date.getMonth() + 1}月${date.getDate()}日（周${weekdayLabels[weekdayIndex(props.dateValue)]}）`
})

const drawerTitle = computed(() => `${dateLabel.value}课次`)
const drawerSubtitle = computed(() => `${props.lessons.length} 节课次`)

const lessonTime = (lesson) => formatTimeRange(lesson)
const lessonClassName = (lesson) => lesson?.className || '未配置班级'
const lessonTeacher = (lesson) => lesson?.teacher || '未配置老师'
const lessonCourse = (lesson) => lesson?.courseTitle || lesson?.topic || lesson?.courseCategoryName || lesson?.course || '未关联课程'
const lessonStatus = (lesson) => lesson?.status || '待处理'
const lessonSource = (lesson) => sourceLabels[lesson?.sourceType] || lesson?.sourceType || '未标记来源'
const lessonAriaLabel = (lesson) => `${lessonTime(lesson)}，${lessonClassName(lesson)}，${lessonStatus(lesson)}，查看本节课操作`

const selectLesson = (lesson) => emit('select-lesson', lesson)
</script>

<template>
  <AppDrawer
    :title="drawerTitle"
    :subtitle="drawerSubtitle"
    backdrop-class="schedule-day-drawer-backdrop"
    drawer-class="schedule-day-drawer"
    @close="emit('close')"
  >
    <div class="schedule-day-drawer-content">

      <EmptyState v-if="!lessons.length" icon="calendar" title="当天没有课次" compact />
      <div v-else class="schedule-day-drawer-list">
        <button
          v-for="lesson in lessons"
          :key="lesson.id"
          class="schedule-day-drawer-card"
          type="button"
          :aria-label="lessonAriaLabel(lesson)"
          @contextmenu.prevent.stop="selectLesson(lesson)"
          @click="selectLesson(lesson)"
        >
          <span class="schedule-day-drawer-card-time">{{ lessonTime(lesson) }}</span>
          <span class="schedule-day-drawer-card-main">
            <strong>{{ lessonClassName(lesson) }}</strong>
            <small>{{ lessonTeacher(lesson) }} · {{ lessonCourse(lesson) }}</small>
            <small :class="{ 'topic-empty': !lesson.topic }">课题：{{ lesson.topic || '未填写' }}</small>
          </span>
          <span class="schedule-day-drawer-card-side">
            <AppStatusTag class="schedule-day-drawer-status" :status="lessonStatus(lesson)" />
            <small>{{ lessonSource(lesson) }}</small>
          </span>
        </button>
      </div>
    </div>
  </AppDrawer>
</template>

<style scoped>
:deep(.schedule-day-drawer) {
  grid-template-rows: auto minmax(0, 1fr);
}

.schedule-day-drawer-content {
  display: grid;
  align-content: start;
  gap: 12px;
  min-height: 0;
  overflow: auto;
  padding-right: 2px;
}

.schedule-day-drawer-summary {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 18%, var(--color-border-soft));
  border-radius: 10px;
  background: color-mix(in srgb, var(--color-primary-soft) 42%, var(--color-surface));
}

.schedule-day-drawer-summary strong {
  color: var(--color-heading);
  font-size: 14px;
}

.schedule-day-drawer-summary small,
.schedule-day-drawer-card small {
  color: var(--color-muted);
  font-size: 12px;
}

.schedule-day-drawer-list {
  display: grid;
  gap: 8px;
}

.schedule-day-drawer-card {
  display: grid;
  grid-template-columns: minmax(108px, 132px) minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 11px 12px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 18%, var(--color-border-soft));
  border-radius: 9px;
  background: var(--color-surface);
  color: var(--color-heading);
  text-align: left;
}

.schedule-day-drawer-card:hover,
.schedule-day-drawer-card:focus-visible {
  border-color: var(--color-primary);
  outline: none;
}

.schedule-day-drawer-card-time {
  color: var(--color-heading);
  font-size: 13px;
  font-weight: 800;
}

.schedule-day-drawer-card-main,
.schedule-day-drawer-card-side {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.schedule-day-drawer-card-main strong,
.schedule-day-drawer-card-main small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schedule-day-drawer-card-side {
  justify-items: end;
}

.schedule-day-drawer-card-side small {
  white-space: nowrap;
}

:deep(.schedule-day-drawer-status) {
  min-height: 22px;
  padding: 3px 7px;
  font-size: 11px;
}

.topic-empty {
  opacity: .72;
}

@media (max-width: 680px) {
  .schedule-day-drawer-card {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 7px 10px;
    padding: 11px;
  }

  .schedule-day-drawer-card-time {
    grid-column: 1 / -1;
  }

  .schedule-day-drawer-card-side small {
    max-width: 110px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
</style>
