import assert from 'node:assert/strict'
import test from 'node:test'

import {
  LESSON_GENERATION_DURATION_PRESETS,
  addMinutesToTime,
  computeGenerationEndDate,
  maxGenerationEndDate,
  normalizeTimeValue,
  rangePresetDefinitions,
  timeToMinutes
} from '../src/utils/datePresets.js'

test('range presets are anchored on a Monday-based week', () => {
  const presets = Object.fromEntries(rangePresetDefinitions('2026-10-30').map((item) => [item.key, item]))
  assert.deepEqual([presets.today.start, presets.today.end], ['2026-10-30', '2026-10-30'])
  assert.deepEqual([presets.thisWeek.start, presets.thisWeek.end], ['2026-10-26', '2026-11-01'])
  assert.deepEqual([presets.thisMonth.start, presets.thisMonth.end], ['2026-10-01', '2026-10-31'])
  assert.deepEqual([presets.last7.start, presets.last7.end], ['2026-10-24', '2026-10-30'])
  assert.deepEqual([presets.last30.start, presets.last30.end], ['2026-10-01', '2026-10-30'])
})

test('computeGenerationEndDate calculates natural same-day offsets and clamps month ends', () => {
  assert.deepEqual(
    LESSON_GENERATION_DURATION_PRESETS.map((item) => item.key),
    ['monthEnd', 'quarter', 'halfYear', 'year']
  )
  assert.equal(computeGenerationEndDate('2026-12-06', 'monthEnd'), '2026-12-31')
  assert.equal(computeGenerationEndDate('2026-12-06', 'quarter'), '2027-03-06')
  assert.equal(computeGenerationEndDate('2026-12-06', 'halfYear'), '2027-06-06')
  assert.equal(computeGenerationEndDate('2026-12-06', 'year'), '2027-12-06')

  // 月末及闰年边界验证：自动截断到目标月最后一天，不发生跨月溢出。
  assert.equal(computeGenerationEndDate('2026-11-30', 'quarter'), '2027-02-28')
  assert.equal(computeGenerationEndDate('2026-08-31', 'halfYear'), '2027-02-28')
  assert.equal(computeGenerationEndDate('2027-11-30', 'quarter'), '2028-02-29')
  assert.equal(computeGenerationEndDate('2028-02-29', 'year'), '2029-02-28')

  // 跨闰年 2 月 29 日时，自然一年后仍不超过后端 366 天上限。
  assert.equal(computeGenerationEndDate('2027-03-01', 'year'), '2028-03-01')
  assert.equal(maxGenerationEndDate('2027-03-01'), '2028-03-01')
  assert.equal(maxGenerationEndDate('2026-12-06'), '2027-12-07')

  assert.equal(computeGenerationEndDate('', 'year'), '')
  assert.equal(computeGenerationEndDate('2026-12-06', 'unknown'), '')
  assert.equal(maxGenerationEndDate(''), '')
})

test('normalizeTimeValue accepts HH:mm and rejects out-of-range values', () => {
  assert.equal(normalizeTimeValue('8:05'), '08:05')
  assert.equal(normalizeTimeValue('18:30:00'), '18:30')
  assert.equal(normalizeTimeValue('24:00'), '')
  assert.equal(normalizeTimeValue('09:60'), '')
  assert.equal(normalizeTimeValue(''), '')
})

test('addMinutesToTime moves a time forward and stops at the end of the day', () => {
  assert.equal(addMinutesToTime('18:30', 60), '19:30')
  assert.equal(addMinutesToTime('09:05', 90), '10:35')
  assert.equal(addMinutesToTime('23:30', 120), '23:59')
  assert.equal(addMinutesToTime('', 60), '')
  assert.equal(timeToMinutes('01:30'), 90)
  assert.equal(timeToMinutes('nope'), null)
})
