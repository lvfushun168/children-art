import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildDateRangeFilterTag,
  buildSelectFilterTag,
  findFilterOptionLabel,
  formatFilterDateRange
} from '../src/utils/filterSummary.js'

test('findFilterOptionLabel resolves object and primitive options', () => {
  const options = [
    { label: '全部状态', value: 'all' },
    { label: '启用', value: 'ENABLED' },
    { name: '启蒙一班', id: 12 },
    '亲子观察任务'
  ]
  assert.equal(findFilterOptionLabel(options, 'ENABLED'), '启用')
  assert.equal(findFilterOptionLabel(options, 12), '启蒙一班')
  assert.equal(findFilterOptionLabel(options, '亲子观察任务'), '亲子观察任务')
  assert.equal(findFilterOptionLabel(options, 'UNKNOWN'), 'UNKNOWN')
})

test('formatFilterDateRange formats full, single-day and open-ended ranges', () => {
  assert.equal(formatFilterDateRange('', ''), '')
  assert.equal(formatFilterDateRange('2026-11-01', '2026-11-01'), '2026-11-01')
  assert.equal(formatFilterDateRange('2026-11-01', '2026-11-30'), '2026-11-01 至 2026-11-30')
  assert.equal(formatFilterDateRange('2026-11-01', ''), '2026-11-01 起')
  assert.equal(formatFilterDateRange('', '2026-11-30'), '截至 2026-11-30')
})

test('buildSelectFilterTag ignores default or empty values and preserves removal handler', () => {
  const options = [
    { label: '全部状态', value: 'all' },
    { label: '停用', value: 'DISABLED' }
  ]
  assert.equal(buildSelectFilterTag({ key: 'status', prefix: '状态', value: 'all', options }), null)
  assert.equal(buildSelectFilterTag({ key: 'status', prefix: '状态', value: '', options }), null)
  let removed = false
  const tag = buildSelectFilterTag({
    key: 'status',
    prefix: '状态',
    value: 'DISABLED',
    options,
    onRemove: () => { removed = true }
  })
  assert.equal(tag.key, 'status')
  assert.equal(tag.label, '状态：停用')
  tag.onRemove()
  assert.equal(removed, true)
})

test('buildDateRangeFilterTag builds label only when at least one date exists', () => {
  assert.equal(buildDateRangeFilterTag({ start: '', end: '' }), null)
  const tag = buildDateRangeFilterTag({ key: 'due', prefix: '截止', start: '2026-11-01', end: '2026-11-15' })
  assert.deepEqual(tag, { key: 'due', label: '截止：2026-11-01 至 2026-11-15', onRemove: undefined })
})
