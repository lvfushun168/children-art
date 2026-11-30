/**
 * 从选项列表中解析展示文案，兼容纯字符串和对象选项。
 */
export const findFilterOptionLabel = (options = [], value) => {
  const target = String(value ?? '')
  for (const option of options) {
    if (option && typeof option === 'object') {
      const optionValue = Object.prototype.hasOwnProperty.call(option, 'value') ? option.value : option.id
      if (String(optionValue ?? '') === target) {
        return option.label ?? option.name ?? target
      }
    } else if (String(option ?? '') === target) {
      return String(option)
    }
  }
  return target
}

/**
 * 格式化日期范围文案，兼容只填开始或只填结束日期的场景。
 */
export const formatFilterDateRange = (start, end) => {
  if (start && end) return start === end ? start : `${start} 至 ${end}`
  if (start) return `${start} 起`
  if (end) return `截至 ${end}`
  return ''
}

/**
 * 构造单条已激活筛选条件标签；命中默认值或空值时返回 null。
 */
export const buildSelectFilterTag = ({ key, prefix, value, options = [], defaultValue = 'all', onRemove }) => {
  if (value === undefined || value === null || value === '' || value === defaultValue) return null
  const label = findFilterOptionLabel(options, value)
  if (!label) return null
  return {
    key,
    label: prefix ? `${prefix}：${label}` : label,
    onRemove
  }
}

/**
 * 构造日期范围筛选标签；开始和结束都为空时返回 null。
 */
export const buildDateRangeFilterTag = ({ key = 'dateRange', prefix = '日期', start, end, onRemove }) => {
  const text = formatFilterDateRange(start, end)
  if (!text) return null
  return {
    key,
    label: prefix ? `${prefix}：${text}` : text,
    onRemove
  }
}
