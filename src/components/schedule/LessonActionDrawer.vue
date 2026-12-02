<script setup>
import AppDrawer from '../common/AppDrawer.vue'
import { computed } from 'vue'
import AppIcon from '../common/AppIcon.vue'
import AppStatusTag from '../common/AppStatusTag.vue'

const props = defineProps({
  lesson: { type: Object, default: null },
  canEdit: { type: Boolean, default: false },
  busy: { type: Boolean, default: false }
})

defineEmits(['close', 'enter', 'edit', 'delete'])

const isClosed = computed(() => ['已完成', '无人到课', 'COMPLETED', 'CANCELED'].includes(props.lesson?.status))
const statusClass = computed(() => ({
  已完成: 'is-done',
  处理中: 'is-processing',
  异常: 'is-warning',
  无人到课: 'is-muted'
}[props.lesson?.status] || 'is-pending'))
const lessonName = computed(() => props.lesson?.className || '未配置班级')
const lessonTime = computed(() => {
  const start = props.lesson?.time || props.lesson?.startTime || ''
  const end = props.lesson?.endTime || ''
  return end ? `${start}-${end}` : start || '时间待定'
})
const lessonSource = computed(() => ({
  WHEAT_CALENDAR: '小麦课表',
  WHEAT_COPY: '小麦复制',
  WHEAT_EXCEL: '小麦 Excel',
  CLASS_SCHEDULE: '固定排课',
  MANUAL: '手动补录'
}[props.lesson?.sourceType] || props.lesson?.sourceType || '未标记来源'))
</script>

<template>
  <AppDrawer v-if="lesson" :title="lessonName" :close-disabled="busy" backdrop-class="lesson-action-drawer-backdrop" drawer-class="lesson-action-drawer" @close="$emit('close')">
      <div class="lesson-action-content">
        <div class="lesson-action-summary">
          <strong>{{ lessonTime }}</strong>
          <AppStatusTag class="schedule-status-tag" :class="statusClass" :status="lesson.status || '待处理'" />
          <small>{{ lesson.date || lesson.dateValue || '日期待定' }} · {{ lessonSource }}</small>
        </div>

        <dl class="lesson-action-details">
          <div><dt>任课老师</dt><dd>{{ lesson.teacher || lesson.teacherName || '未配置老师' }}</dd></div>
          <div><dt>关联课程</dt><dd>{{ lesson.courseCategoryName || '未设置关联课程' }}</dd></div>
          <div><dt>课程资料</dt><dd>{{ lesson.courseTitle || '暂未关联（可进入课次选择）' }}</dd></div>
          <div><dt>课题</dt><dd>{{ lesson.topic || '未填写' }}</dd></div>
          <div><dt>课次类型</dt><dd>{{ lesson.lessonType || '其他' }}</dd></div>
          <div><dt>来源</dt><dd>{{ lessonSource }}</dd></div>
          <div v-if="lesson.cancelReason"><dt>收口说明</dt><dd>{{ lesson.cancelReason }}</dd></div>
        </dl>

        <div class="lesson-action-buttons">
          <button class="primary lesson-action-button" type="button" :disabled="busy" @click="$emit('enter')">
            <AppIcon name="play" :size="16" />
            <strong>进入课后处理</strong>
          </button>
          <button v-if="canEdit" class="secondary lesson-action-button" type="button" :disabled="busy || isClosed" @click="$emit('edit')">
            <AppIcon name="edit" :size="16" />
            <strong>编辑课次</strong>
          </button>
          <button v-if="canEdit" class="secondary lesson-action-button" type="button" :disabled="busy || isClosed" @click="$emit('delete')">
            <AppIcon name="delete" :size="16" />
            <strong>删除课次</strong>
          </button>
        </div>

        <p v-if="isClosed" class="lesson-action-hint">{{ lesson.status === '无人到课' || lesson.status === 'CANCELED' ? '已按无人到课归档，不可编辑或删除；如需调整可进入课后处理重开。' : '已完成课次不可删除，如需调整请进入课后处理查看归档状态。' }}</p>
      </div>
  </AppDrawer>
</template>

<style scoped>
/* 抽屉外壳在 AppDrawer 里，scoped 样式需要穿透 */
:deep(.lesson-action-drawer) {
  grid-template-rows: auto minmax(0, 1fr);
}

.lesson-action-content {
  display: grid;
  align-content: start;
  gap: 16px;
  overflow: auto;
}

.lesson-action-summary {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px 10px;
  padding: 14px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 20%, var(--color-border-soft));
  border-radius: 10px;
  background: color-mix(in srgb, var(--color-primary-soft) 42%, var(--color-surface));
}

.lesson-action-summary strong {
  color: var(--color-heading);
  font-size: 18px;
}

.lesson-action-summary .schedule-status-tag {
  justify-self: end;
}

.lesson-action-summary small {
  grid-column: 1 / -1;
  color: var(--color-muted);
  font-size: 12px;
}

.lesson-action-details {
  display: grid;
  gap: 1px;
  margin: 0;
  border: 1px solid var(--color-border-soft);
  border-radius: 10px;
  overflow: hidden;
}

.lesson-action-details > div {
  display: grid;
  grid-template-columns: 74px minmax(0, 1fr);
  gap: 10px;
  padding: 10px 12px;
  background: var(--color-surface);
}

.lesson-action-details > div + div {
  border-top: 1px solid var(--color-border-soft);
}

.lesson-action-details dt {
  color: var(--color-muted);
  font-size: 12px;
}

.lesson-action-details dd {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--color-heading);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lesson-action-buttons {
  display: grid;
  gap: 9px;
}

.lesson-action-button {
  display: grid;
  gap: 3px;
  justify-items: center;
  min-height: 54px;
  padding: 10px 13px;
  text-align: center;
}

.lesson-action-button strong {
  font-size: 14px;
}

.lesson-action-button small {
  color: inherit;
  font-size: 11px;
  opacity: .78;
}

.lesson-action-hint {
  margin: 0;
  color: var(--color-muted);
  font-size: 12px;
  line-height: 1.6;
}

</style>
