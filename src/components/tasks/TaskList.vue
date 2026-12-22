<script setup>
import { computed, ref, watch } from 'vue'
import { useBackLayer } from '../../composables/useBackLayer'
import { sameId } from '../../services/mappers'
import DateTimeRangeField from '../common/DateTimeRangeField.vue'
import DirectoryDrawer from '../common/DirectoryDrawer.vue'
import AppIcon from '../common/AppIcon.vue'
import AppStatusTag from '../common/AppStatusTag.vue'

const props = defineProps({
  tasks: {
    type: Array,
    required: true
  },
  activeTaskId: {
    type: [Number, String],
    required: true
  },
  classes: {
    type: Array,
    required: true
  },
  courseCategories: {
    type: Array,
    default: () => []
  },
  courses: {
    type: Array,
    required: true
  },
  teachers: {
    type: Array,
    required: true
  },
  students: {
    type: Array,
    required: true
  },
  loadReferences: {
    type: Function,
    default: null
  },
  progressForTask: {
    type: Function,
    required: true
  }
})

const emit = defineEmits(['select-task', 'add-lesson'])

const showLessonDialog = ref(false)
const lessonTypeOptions = ['收费课', '免费课', '体验课']
const lessonModeOptions = [
  { label: '临时补课', value: 'temporary' },
  { label: '已有班级补录', value: 'class' }
]
const lessonDraft = ref(createLessonDraft('temporary'))
const formError = ref('')
const isSubmitting = ref(false)

function localDateValue() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function firstActive(items, predicate = () => true) {
  return items.find((item) => !item.archived && predicate(item))?.id
}

function createLessonDraft(mode = 'temporary') {
  const defaultClassId = mode === 'class' ? firstActive(props.classes, (item) => item.classTypeName !== '临时班') : null
  const defaultClass = props.classes.find((item) => sameId(item.id, defaultClassId))
  return {
    mode,
    dateValue: localDateValue(),
    startTime: '',
    endTime: '',
    classId: defaultClassId,
    teacherId: firstActive(props.teachers),
    courseCategoryId: defaultClass?.courseCategoryId ?? null,
    courseId: null,
    studentIds: [],
    topic: '',
    lessonType: '收费课'
  }
}

const openLessonDialog = async () => {
  formError.value = ''
  try {
    await props.loadReferences?.()
  } catch (error) {
    formError.value = error?.message || '课次所需的基础数据加载失败，请重试'
  }
  lessonDraft.value = createLessonDraft('temporary')
  isSubmitting.value = false
  showLessonDialog.value = true
}

const selectedClass = computed(() => props.classes.find((item) => sameId(item.id, lessonDraft.value.classId)))
const isTemporary = computed(() => lessonDraft.value.mode === 'temporary')
const activeClasses = computed(() => props.classes.filter((klass) => !klass.archived && klass.classTypeName !== '临时班'))
const activeTeachers = computed(() => props.teachers.filter((teacher) => !teacher.archived))
const activeCourseCategories = computed(() => props.courseCategories.filter((item) => !item.archived))
const activeCourses = computed(() => props.courses.filter((course) => !course.archived))
const activeStudents = computed(() => props.students.filter((student) => !student.archived && ['在读', '请假'].includes(student.status)))
const classOptions = computed(() => activeClasses.value.map((klass) => ({ label: klass.name, value: klass.id })))
const teacherOptions = computed(() =>
  activeTeachers.value.map((teacher) => ({ label: teacher.name, value: teacher.id }))
)
const courseCategoryOptions = computed(() => [
  { label: '未设置关联课程', value: null },
  ...activeCourseCategories.value.map((category) => ({ label: category.name, value: category.id }))
])
const courseOptions = computed(() => [
  { label: '暂不指定课程资料', value: null },
  ...activeCourses.value.map((course) => ({ label: course.title, value: course.id }))
])
const studentOptions = computed(() => activeStudents.value.map((student) => ({
  label: student.name,
  value: student.id,
  description: student.classIds?.length ? `已有 ${student.classIds.length} 个班级归属` : '暂无班级归属'
})))

watch(
  () => lessonDraft.value.mode,
  (mode) => {
    if (mode === 'temporary') {
      lessonDraft.value.classId = null
      lessonDraft.value.courseCategoryId = null
      return
    }
    lessonDraft.value.studentIds = []
    if (!lessonDraft.value.classId) {
      lessonDraft.value.classId = firstActive(activeClasses.value, () => true)
    }
  }
)

watch(
  () => lessonDraft.value.classId,
  () => {
    if (selectedClass.value) {
      lessonDraft.value.teacherId = selectedClass.value.teacherId
      lessonDraft.value.courseCategoryId = selectedClass.value.courseCategoryId ?? null
    }
  }
)

const saveLesson = () => {
  if (isSubmitting.value) return
  const draft = lessonDraft.value
  if (!draft.dateValue || !draft.startTime || !draft.endTime) {
    formError.value = '请填写日期、开始时间和结束时间'
    return
  }
  if (draft.endTime <= draft.startTime) {
    formError.value = '结束时间必须晚于开始时间'
    return
  }
  if (!draft.teacherId) {
    formError.value = '请选择任课老师'
    return
  }
  if (isTemporary.value && !draft.studentIds.length) {
    formError.value = '临时课至少需要选择一名学生'
    return
  }
  if (!isTemporary.value && !draft.classId) {
    formError.value = '请选择班级'
    return
  }
  formError.value = ''
  isSubmitting.value = true
  emit('add-lesson', {
    temporary: isTemporary.value,
    classId: isTemporary.value ? undefined : draft.classId,
    teacherId: draft.teacherId,
    courseCategoryId: draft.courseCategoryId || undefined,
    courseId: draft.courseId || undefined,
    dateValue: draft.dateValue,
    startTime: draft.startTime,
    endTime: draft.endTime,
    lessonType: draft.lessonType,
    topic: draft.topic,
    studentIds: isTemporary.value ? [...draft.studentIds] : undefined
  })
  showLessonDialog.value = false
}

useBackLayer(showLessonDialog, () => { showLessonDialog.value = false })
</script>

<template>
  <aside class="task-list panel">
    <div class="section-head">
      <div>
        <strong>{{ tasks.length }} 个课后任务</strong>
      </div>
      <button class="secondary" @click="openLessonDialog"><AppIcon name="add" :size="16" />新增临时课</button>
    </div>
    <button
      v-for="task in tasks"
      :key="task.id"
      class="task-card"
      :class="{ active: sameId(task.id, activeTaskId) }"
      @click="$emit('select-task', task)"
    >
      <span class="time">{{ task.time }}</span>
      <span>
        <small v-if="task.date || task.dateValue" class="task-date">{{ task.date || task.dateValue }}</small>
        <strong>
          {{ task.className || classes.find((item) => sameId(item.id, task.classId))?.name || '未配置班级' }}
          <em v-if="task.classArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em>
        </strong>
        <small>
          <template v-if="task.courseTitle">
            {{ task.courseTitle }}
            <em v-if="task.courseArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em>
          </template>
          <template v-else-if="task.topic">课题：{{ task.topic }}</template>
          <template v-else>{{ task.courseCategoryName || '待选择课程资料' }}</template>
          <template v-if="task.courseCategoryName && (task.courseTitle || task.topic)"> · {{ task.courseCategoryName }}</template>
          <em v-if="task.topic && task.courseTitle"> · 课题：{{ task.topic }}</em>
          · {{ task.teacher }}
          <em v-if="task.teacherArchived" class="archived-reference" title="已归档" aria-label="已归档"><AppIcon name="archive" :size="13" /></em>
          · {{ task.lessonType }}
        </small>
        <i class="mini-progress"><b :style="{ width: `${progressForTask(task)}%` }"></b></i>
      </span>
      <AppStatusTag :status="task.status === '无人到课' ? '无人到课' : `${task.status} · ${progressForTask(task)}%`" />
    </button>

    <DirectoryDrawer
      :open="showLessonDialog"
      :title="isTemporary ? '创建临时课' : '补录班级课次'"
      backdrop-class="lesson-drawer-backdrop"
      drawer-class="master-detail lesson-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="新增课次 / 手动补录"
      @close="showLessonDialog = false"
    >
      <template #primary-actions>
        <button class="primary" type="button" :class="{ 'is-loading': isSubmitting }" :disabled="isSubmitting" @click="saveLesson">
          <span v-if="isSubmitting" class="btn-spinner" aria-hidden="true"></span>
          <AppIcon v-else name="save" :size="16" />
          {{ isSubmitting ? '正在创建…' : isTemporary ? '创建临时课' : '创建课后待办' }}
        </button>
      </template>

      <div class="lesson-mode-switch" role="tablist" aria-label="课次类型">
          <button
            v-for="option in lessonModeOptions"
            :key="option.value"
            type="button"
            :class="{ active: lessonDraft.mode === option.value }"
            @click="lessonDraft.mode = option.value"
          >
            {{ option.label }}
          </button>
        </div>

        <div class="form-grid">
          <DateTimeRangeField
            class="wide"
            :date="lessonDraft.dateValue"
            :start-time="lessonDraft.startTime"
            :end-time="lessonDraft.endTime"
            @update:date="lessonDraft.dateValue = $event"
            @update:start-time="lessonDraft.startTime = $event"
            @update:end-time="lessonDraft.endTime = $event"
          />
          <label v-if="!isTemporary">
            班级
            <AdaptiveSelect v-model="lessonDraft.classId" :options="classOptions" />
          </label>
          <label>
            任课老师
            <AdaptiveSelect v-model="lessonDraft.teacherId" :options="teacherOptions" />
          </label>
          <label>
            关联课程
            <AdaptiveSelect v-model="lessonDraft.courseCategoryId" :options="courseCategoryOptions" />
          </label>
          <label>
            课程资料（单节，可选）
            <AdaptiveSelect v-model="lessonDraft.courseId" :options="courseOptions" />
          </label>
          <label v-if="isTemporary" class="wide">
            本次学生
            <AdaptiveMultiSelect
              v-model="lessonDraft.studentIds"
              :options="studentOptions"
              placeholder="请选择本节课学生"
              searchable
              search-placeholder="输入学生姓名搜索"
            />
          </label>
          <label>本次课题<input v-model="lessonDraft.topic" maxlength="255" placeholder="可选，如：素描考级" /></label>
          <label>
            课次类型
            <AdaptiveSelect v-model="lessonDraft.lessonType" :options="lessonTypeOptions" />
          </label>
        </div>

        <p v-if="formError" class="lesson-form-error">{{ formError }}</p>
    </DirectoryDrawer>
  </aside>
</template>
