import { addMonths, addYears } from 'date-fns'
import {
  addDaysValue,
  endOfMonthValue,
  endOfWeekValue,
  parseDateValue,
  startOfMonthValue,
  startOfWeekValue,
  toDateValue
} from './scheduleCalendar.js'

// 固定排课单次最大跨度，与后端 plusDays(366) 校验保持一致。
export const LESSON_GENERATION_MAX_DAYS = 366

// 固定排课快捷结束日期选项。
export const LESSON_GENERATION_DURATION_PRESETS = [
  { key: 'monthEnd', label: '本月底' },
  { key: 'quarter', label: '一个季度后' },
  { key: 'halfYear', label: '半年后' },
  { key: 'year', label: '一年后' }
]

// 根据开始日期与快捷周期推算结束日期（自然同月同日，月末由 date-fns 自动截断）。
export const computeGenerationEndDate = (startDate, presetKey) => {
  const base = parseDateValue(startDate)
  if (!base) return ''
  if (presetKey === 'monthEnd') return endOfMonthValue(startDate)
  if (presetKey === 'quarter') return toDateValue(addMonths(base, 3))
  if (presetKey === 'halfYear') return toDateValue(addMonths(base, 6))
  if (presetKey === 'year') return toDateValue(addYears(base, 1))
  return ''
}

// 计算固定排课允许选择的最晚结束日期。
export const maxGenerationEndDate = (startDate) => (
  parseDateValue(startDate) ? addDaysValue(startDate, LESSON_GENERATION_MAX_DAYS) : ''
)

export const todayValue = () => toDateValue(new Date())

// 日期范围选择器的快捷项，值都是 yyyy-MM-dd 字符串，周一为一周起点。
export const rangePresetDefinitions = (today = todayValue()) => [
  { key: 'today', label: '今天', start: today, end: today },
  { key: 'thisWeek', label: '本周', start: startOfWeekValue(today), end: endOfWeekValue(today) },
  { key: 'thisMonth', label: '本月', start: startOfMonthValue(today), end: endOfMonthValue(today) },
  { key: 'last7', label: '近 7 天', start: addDaysValue(today, -6), end: today },
  { key: 'last30', label: '近 30 天', start: addDaysValue(today, -29), end: today }
]

export const rangePresetDates = (today) => rangePresetDefinitions(today).map((item) => ({
  label: item.label,
  value: () => [parseDateValue(item.start), parseDateValue(item.end)]
}))

export const singlePresetDates = () => [
  { label: '今天', value: () => parseDateValue(todayValue()) },
  { label: '明天', value: () => parseDateValue(addDaysValue(todayValue(), 1)) }
]

export const normalizeTimeValue = (value) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return ''
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return ''
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export const timeToMinutes = (value) => {
  const normalized = normalizeTimeValue(value)
  if (!normalized) return null
  const [hours, minutes] = normalized.split(':').map(Number)
  return hours * 60 + minutes
}

// 加上分钟数后仍落在当天，超过 23:59 时停在 23:59。
export const addMinutesToTime = (value, minutes) => {
  const start = timeToMinutes(value)
  if (start === null) return ''
  const total = Math.min(23 * 60 + 59, start + Number(minutes || 0))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
