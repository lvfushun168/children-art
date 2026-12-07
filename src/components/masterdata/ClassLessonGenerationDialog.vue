<script setup>
import { computed, ref, watch } from 'vue'
import AppIcon from '../common/AppIcon.vue'
import AppModal from '../common/AppModal.vue'
import AppDatePicker from '../common/AppDatePicker.vue'
import {
  LESSON_GENERATION_DURATION_PRESETS,
  computeGenerationEndDate,
  maxGenerationEndDate,
  todayValue
} from '../../utils/datePresets.js'

const props = defineProps({
  state: { type: Object, required: true },
  classRecord: { type: Object, default: null },
  classOptions: { type: Array, default: () => [] },
  allowClassSelect: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'generated'])

const DEFAULT_DURATION_PRESET = 'monthEnd'

const selectedClassId = ref(null)
const dateFrom = ref(todayValue())
const activeDurationPreset = ref(DEFAULT_DURATION_PRESET)
const dateTo = ref(computeGenerationEndDate(dateFrom.value, DEFAULT_DURATION_PRESET))
const lessonType = ref('PAID')
const preview = ref(null)
const loading = ref(false)
const error = ref('')

const selectedClass = computed(() => {
  if (props.classRecord) return props.classRecord
  return props.classOptions.find((item) => String(item.id) === String(selectedClassId.value)) || null
})

const options = computed(() => props.classOptions
  .filter((item) => !item.archived && item.status === '开班中'
    && item.scheduleConfigured !== false && item.classTypeName !== '临时班')
  .map((item) => ({ value: String(item.id), label: item.name })))

const maxDateTo = computed(() => maxGenerationEndDate(dateFrom.value))
const endBeforeStart = computed(() => Boolean(dateFrom.value && dateTo.value && dateTo.value < dateFrom.value))
const rangeExceedsMax = computed(() => Boolean(dateFrom.value && dateTo.value && maxDateTo.value && dateTo.value > maxDateTo.value))
const dateValidationError = computed(() => {
  if (endBeforeStart.value) return '结束日期不能早于开始日期'
  if (rangeExceedsMax.value) return '单次最多生成一年内的固定课次'
  return ''
})

const canSubmit = computed(() => Boolean(
  selectedClass.value?.id && dateFrom.value && dateTo.value && !endBeforeStart.value && !rangeExceedsMax.value
))

// 点击快捷周期按钮：若未选开始日期则自动以今天为基准，再推算结束日期。
const applyDurationPreset = (presetKey) => {
  if (loading.value) return
  if (!dateFrom.value) dateFrom.value = todayValue()
  activeDurationPreset.value = presetKey
  dateTo.value = computeGenerationEndDate(dateFrom.value, presetKey)
}

// 修改开始日期时，若当前选中了快捷周期，则同步按该周期重新推算结束日期。
const handleDateFromChange = (value) => {
  dateFrom.value = value
  if (activeDurationPreset.value && value) {
    dateTo.value = computeGenerationEndDate(value, activeDurationPreset.value)
  }
}

// 手动修改结束日期后切回自定义状态，避免后续修改开始日期时覆盖手选结果。
const handleDateToChange = (value) => {
  dateTo.value = value
  activeDurationPreset.value = null
}

const reset = () => {
  selectedClassId.value = props.classRecord?.id || options.value[0]?.value || null
  const base = todayValue()
  dateFrom.value = base
  activeDurationPreset.value = DEFAULT_DURATION_PRESET
  dateTo.value = computeGenerationEndDate(base, DEFAULT_DURATION_PRESET)
  lessonType.value = 'PAID'
  preview.value = null
  error.value = ''
}

const loadPreview = async () => {
  if (!canSubmit.value) return
  loading.value = true
  error.value = ''
  try {
    preview.value = await props.state.previewLessonGeneration?.(selectedClass.value.id, {
      dateFrom: dateFrom.value, dateTo: dateTo.value, lessonType: lessonType.value
    })
  } catch (cause) {
    error.value = cause?.message || '预览失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

const generate = async () => {
  if (!canSubmit.value) return
  if (!preview.value) {
    await loadPreview()
    if (!preview.value) return
  }
  loading.value = true
  error.value = ''
  try {
    const result = await props.state.generateLessonGeneration?.(selectedClass.value.id, {
      dateFrom: dateFrom.value, dateTo: dateTo.value, lessonType: lessonType.value
    })
    if (!result) return
    emit('generated', result)
  } catch (cause) {
    error.value = cause?.message || '生成失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

watch(() => [props.classRecord?.id, props.classOptions.length], reset, { immediate: true })
watch(() => [selectedClassId.value, dateFrom.value, dateTo.value, lessonType.value], () => {
  preview.value = null
  error.value = ''
})
</script>

<template>
  <AppModal title="固定排课" size="lg" :close-disabled="loading" modal-class="generation-dialog" @close="emit('close')">
      <div class="generation-form">
        <label v-if="allowClassSelect">
          <span>班级</span>
          <AdaptiveSelect v-model="selectedClassId" :options="options" />
        </label>
        <div v-else class="generation-class-summary">
          <span>班级</span>
          <strong>{{ selectedClass?.name || '未选择班级' }}</strong>
        </div>
        <label>
          <span>课次类型</span>
          <AdaptiveSelect v-model="lessonType" :options="[{ label: '收费课', value: 'PAID' }, { label: '免费课', value: 'FREE' }, { label: '体验课', value: 'TRIAL' }]" />
        </label>
        <label>
          <span>开始日期</span>
          <AppDatePicker
            :model-value="dateFrom"
            aria-label="开始日期"
            placeholder="开始日期"
            :presets="false"
            :disabled="loading"
            @update:model-value="handleDateFromChange"
          />
        </label>
        <label>
          <span>结束日期</span>
          <AppDatePicker
            :model-value="dateTo"
            aria-label="结束日期"
            placeholder="结束日期"
            :min="dateFrom"
            :max="maxDateTo"
            :presets="false"
            :disabled="loading"
            @update:model-value="handleDateToChange"
          />
        </label>
        <div class="generation-presets" role="group" aria-label="快捷结束周期">
          <div class="generation-presets-head">
            <span>快捷选择</span>
          </div>
          <div class="generation-preset-list">
            <button
              v-for="preset in LESSON_GENERATION_DURATION_PRESETS"
              :key="preset.key"
              type="button"
              class="generation-preset-chip"
              :class="{ active: activeDurationPreset === preset.key }"
              :aria-pressed="activeDurationPreset === preset.key"
              :disabled="loading"
              @click="applyDurationPreset(preset.key)"
            >
              {{ preset.label }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="dateValidationError || error" class="notice-box error-box">{{ dateValidationError || error }}</div>
      <div v-if="preview" class="generation-preview">
        <strong>预计 {{ preview.candidateCount || 0 }} 节</strong>
        <span>其中已有 {{ preview.existingCount || 0 }} 节，待新生成 {{ preview.candidateCount - preview.existingCount || 0 }} 节。</span>
        <small v-if="preview.conflicts?.length">已存在的课次不会被覆盖。</small>
      </div>

      <template #actions>
        <button class="ghost icon-only" type="button" :disabled="loading" @click="emit('close')" aria-label="取消" title="取消"><AppIcon name="close" :size="15" /></button>
        <button class="secondary" type="button" :disabled="loading || !canSubmit" @click="loadPreview"><AppIcon name="view" :size="15" />{{ loading ? '处理中…' : '预览数量' }}</button>
        <button class="primary" type="button" :disabled="loading || !canSubmit" @click="generate"><AppIcon name="calendar" :size="16" />确认生成</button>
      </template>
  </AppModal>
</template>

<style scoped>
.generation-class-summary span,
.generation-form label span,
.generation-presets-head span,
.generation-preview span,
.generation-preview small {
  color: var(--color-muted);
  font-size: 13px;
}
.generation-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.generation-form label,
.generation-class-summary,
.generation-presets {
  display: grid;
  gap: 6px;
}
.generation-class-summary {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--color-surface-muted);
}
.generation-presets {
  grid-column: 1 / -1;
  gap: 8px;
}
.generation-presets-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.generation-presets-head small {
  color: var(--color-muted);
  font-size: 12px;
}
.generation-preset-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.generation-preset-chip {
  min-height: 34px;
  padding: 6px 14px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}
.generation-preset-chip:hover:not(:disabled) {
  border-color: var(--color-primary);
  color: var(--color-primary);
  background: var(--color-primary-soft);
}
.generation-preset-chip.active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
  font-weight: 600;
}
.generation-preset-chip:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.generation-preview {
  display: grid;
  gap: 5px;
  padding: 14px;
  border-radius: 12px;
  background: var(--color-status-success-bg);
  color: var(--color-status-success-text);
}
.generation-preview strong {
  font-size: 20px;
}
@media (max-width: 680px) {
  .generation-form { grid-template-columns: 1fr; }
  .generation-preset-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .generation-preset-chip {
    min-height: 38px;
    text-align: center;
  }
}
</style>
