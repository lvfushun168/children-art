<script setup>
import AppDrawer from '../common/AppDrawer.vue'
import { computed, ref, watch } from 'vue'
import { sameId } from '../../services/mappers'
import DateTimeRangeField from '../common/DateTimeRangeField.vue'
import AppIcon from '../common/AppIcon.vue'

const props = defineProps({
  lesson: { type: Object, default: null },
  teachers: { type: Array, default: () => [] },
  courseCategories: { type: Array, default: () => [] },
  courses: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'save'])

const form = ref({
  dateValue: '',
  startTime: '',
  endTime: '',
  teacherId: '',
  courseCategoryId: '',
  courseId: '',
  topic: '',
  lessonType: '收费课'
})
const formError = ref('')
const lessonTypeOptions = ['收费课', '免费课', '体验课', '其他']

const timeValue = (value) => String(value || '').slice(0, 5)

const syncForm = (lesson) => {
  if (!lesson) return
  Object.assign(form.value, {
    dateValue: lesson.dateValue || '',
    startTime: timeValue(lesson.startTime || lesson.time),
    endTime: timeValue(lesson.endTime),
    teacherId: lesson.teacherId ?? '',
    courseCategoryId: lesson.courseCategoryId ?? '',
    courseId: lesson.courseId ?? '',
    topic: lesson.topic || '',
    lessonType: lesson.lessonType || '其他'
  })
  formError.value = ''
}

watch(() => props.lesson, syncForm, { immediate: true, deep: true })

const optionsFor = (items, selectedId, labelFor, archivedLabel) => {
  const options = items
    .filter((item) => !item.archived)
    .map((item) => ({ value: item.id, label: labelFor(item) }))
  if (selectedId !== '' && selectedId !== null && selectedId !== undefined
    && !options.some((option) => sameId(option.value, selectedId))) {
    options.unshift({ value: selectedId, label: archivedLabel })
  }
  return options
}

const teacherOptions = computed(() => optionsFor(
  props.teachers,
  form.value.teacherId,
  (teacher) => teacher.name || '未命名老师',
  `${props.lesson?.teacher || '当前老师'}（已归档）`
))
const courseCategoryOptions = computed(() => [
  { value: '', label: '未设置关联课程' },
  ...optionsFor(
    props.courseCategories,
    form.value.courseCategoryId,
    (category) => category.name || '未命名关联课程',
    `${props.lesson?.courseCategoryName || '当前关联课程'}（已归档）`
  )
])
const courseOptions = computed(() => [
  { value: '', label: '暂未选择（可不选）' },
  ...optionsFor(
    props.courses,
    form.value.courseId,
    (course) => course.title || '未命名课程资料',
    `${props.lesson?.courseTitle || '当前课程资料'}（已归档）`
  )
])

const save = () => {
  if (!props.lesson || props.saving) return
  if (!form.value.dateValue || !form.value.startTime) {
    formError.value = '请填写日期和开始时间'
    return
  }
  if (form.value.endTime && form.value.endTime <= form.value.startTime) {
    formError.value = '结束时间必须晚于开始时间'
    return
  }
  if (!form.value.teacherId) {
    formError.value = '请选择任课老师'
    return
  }
  formError.value = ''
  emit('save', {
    teacherId: form.value.teacherId,
    courseCategoryId: form.value.courseCategoryId || null,
    courseId: form.value.courseId || null,
    dateValue: form.value.dateValue,
    startTime: form.value.startTime,
    endTime: form.value.endTime || undefined,
    lessonType: form.value.lessonType,
    topic: form.value.topic,
    version: Number(props.lesson.version || 0)
  })
}
</script>

<template>
  <AppDrawer v-if="lesson" title="编辑课次" :subtitle="lesson.className || '未配置班级'" :close-disabled="saving" backdrop-class="lesson-editor-drawer-backdrop" drawer-class="lesson-editor-drawer" @close="$emit('close')">
      <form class="lesson-editor-form" @submit.prevent="save">
        <DateTimeRangeField
          class="wide"
          :date="form.dateValue"
          :start-time="form.startTime"
          :end-time="form.endTime"
          @update:date="form.dateValue = $event"
          @update:start-time="form.startTime = $event"
          @update:end-time="form.endTime = $event"
        />
        <label>
          任课老师
          <AdaptiveSelect v-model="form.teacherId" :options="teacherOptions" :disabled="saving" />
        </label>
        <label>
          关联课程
          <AdaptiveSelect v-model="form.courseCategoryId" :options="courseCategoryOptions" :disabled="saving" />
        </label>
        <label>
          课程资料（单节）
          <AdaptiveSelect v-model="form.courseId" :options="courseOptions" :disabled="saving" />
        </label>
        <label class="wide">
          本次课题
          <input v-model="form.topic" maxlength="255" placeholder="可选，如：素描考级" :disabled="saving" />
        </label>
        <label>
          课次类型
          <AdaptiveSelect v-model="form.lessonType" :options="lessonTypeOptions" :disabled="saving" />
        </label>

        <p v-if="formError" class="lesson-form-error" role="alert">{{ formError }}</p>
        <div class="lesson-editor-actions">
          <button class="ghost icon-only" type="button" :disabled="saving" @click="$emit('close')" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
          <button class="primary" type="submit" :class="{ 'is-loading': saving }" :disabled="saving">
            <span v-if="saving" class="btn-spinner" aria-hidden="true"></span>
            <AppIcon v-else name="save" :size="16" />
            {{ saving ? '正在保存…' : '保存课次' }}
          </button>
        </div>
      </form>
  </AppDrawer>
</template>

<style scoped>
/* 抽屉外壳在 AppDrawer 里，scoped 样式需要穿透 */
:deep(.lesson-editor-drawer) {
  grid-template-rows: auto minmax(0, 1fr);
}

.lesson-editor-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-content: start;
  gap: 14px;
  overflow: auto;
}

.lesson-editor-form > .wide,
.lesson-editor-readonly,
.lesson-form-error,
.lesson-editor-actions {
  grid-column: 1 / -1;
}

.lesson-editor-form > label {
  display: grid;
  gap: 6px;
  color: var(--color-muted);
  font-size: 12px;
  font-weight: 700;
}

.lesson-editor-form input {
  width: 100%;
}

.lesson-editor-readonly,
.lesson-form-error {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
}

.lesson-editor-readonly {
  color: var(--color-muted);
}

.lesson-form-error {
  color: var(--color-status-warning-text);
}

.lesson-editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 2px;
}

@media (max-width: 680px) {
  .lesson-editor-form {
    grid-template-columns: 1fr;
  }

  .lesson-editor-form > label,
  .lesson-editor-form > .wide,
  .lesson-editor-readonly,
  .lesson-form-error,
  .lesson-editor-actions {
    grid-column: 1;
  }
}
</style>
