const STATUS_CODES = {
  authentication: new Set([401]),
  permission: new Set([403]),
  notFound: new Set([404]),
  validation: new Set([400]),
  unsupported: new Set([415]),
  tooLarge: new Set([413])
}

const textFor = (value) => String(value || '').trim()

const validationDetails = (details) => {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return {}
  return Object.fromEntries(Object.entries(details).map(([field, value]) => [field, textFor(value)]).filter(([, value]) => value))
}

/**
 * 将接口错误转换为界面展示所需的最小状态信息。
 * 页面只消费 kind、message 和 placement，原始 requestId 仅供日志使用。
 */
export const presentApiError = (error, { fallback = '操作失败', placement = 'toast', background = false } = {}) => {
  const status = Number(error?.status || 0)
  const code = String(error?.code || '').toUpperCase()
  const backendMessage = textFor(error?.message)
  const details = validationDetails(error?.details)
  const base = {
    kind: 'UNKNOWN',
    message: textFor(fallback) || '操作失败',
    placement,
    retryable: true,
    details,
    requestId: textFor(error?.requestId)
  }

  if (code === 'INVALID_REQUEST' || STATUS_CODES.validation.has(status)) {
    return {
      ...base,
      kind: 'VALIDATION',
      message: Object.keys(details).length ? '' : '请求有误',
      placement: Object.keys(details).length ? 'field' : placement,
      retryable: false
    }
  }
  if (code === 'INVALID_ID_FORMAT') return { ...base, kind: 'VALIDATION', message: '数据有误', retryable: false }
  if (code === 'TOKEN_EXPIRED' || STATUS_CODES.authentication.has(status)) {
    return { ...base, kind: 'AUTHENTICATION', message: '请重新登录', retryable: false }
  }
  if (code === 'PERMISSION_DENIED' || code === 'CAMPUS_ACCESS_DENIED' || STATUS_CODES.permission.has(status)) {
    return { ...base, kind: 'PERMISSION', message: '无权限', retryable: false }
  }
  if (code === 'RESOURCE_NOT_FOUND' || code === 'LESSON_NOT_FOUND' || code === 'FILE_NOT_FOUND' || STATUS_CODES.notFound.has(status)) {
    return { ...base, kind: 'NOT_FOUND', message: '内容不存在' }
  }
  if (code === 'VERSION_CONFLICT') {
    return { ...base, kind: 'PRECONDITION', message: '操作未完成', placement: background ? 'silent' : placement }
  }
  if (code === 'IDEMPOTENCY_KEY_REUSED' || code === 'STALE_JOB_ATTEMPT') {
    return { ...base, kind: 'ALREADY_DONE', message: '已处理', placement: background ? 'silent' : 'inline', retryable: false }
  }
  if (code === 'DUPLICATE_RESOURCE') {
    return { ...base, kind: 'ALREADY_DONE', message: '已存在', placement: background ? 'silent' : 'inline', retryable: false }
  }
  if (code === 'INVALID_STATE_TRANSITION') {
    const processing = /处理中|正在处理|命令仍在|正在发送|正在运行/.test(backendMessage)
    return {
      ...base,
      kind: processing ? 'IN_PROGRESS' : 'PRECONDITION',
      message: processing ? '处理中' : '无法完成',
      placement: background ? 'silent' : 'inline',
      retryable: !processing
    }
  }
  if (status === 409) {
    return { ...base, kind: 'PRECONDITION', message: '操作未完成', placement: background ? 'silent' : placement }
  }
  if (code === 'TRANSITION_PRECONDITION_FAILED' || code === 'LESSON_COMPLETION_BLOCKED') {
    return { ...base, kind: 'PRECONDITION', message: '无法完成', placement: background ? 'silent' : placement }
  }
  if (code === 'UPLOAD_INCOMPLETE' || code === 'FILE_NOT_READY') {
    return { ...base, kind: 'UPLOAD', message: '上传未完成' }
  }
  if (code === 'FILE_TOO_LARGE' || STATUS_CODES.tooLarge.has(status)) {
    return { ...base, kind: 'UPLOAD', message: '文件过大', retryable: false }
  }
  if (code === 'UNSUPPORTED_MEDIA_TYPE' || code === 'IMPORT_UNSUPPORTED_FORMAT' || STATUS_CODES.unsupported.has(status)) {
    return { ...base, kind: 'UPLOAD', message: '格式不支持', retryable: false }
  }
  if (code === 'IMPORT_PREVIEW_NOT_READY' || code === 'IMPORT_NO_VALID_ROWS') {
    return { ...base, kind: 'IMPORT', message: '无法导入', retryable: false }
  }
  if (code === 'RATE_LIMITED' || code === 'PROVIDER_TEMPORARILY_UNAVAILABLE') {
    return { ...base, kind: 'PROVIDER', message: '暂时不可用' }
  }
  if (code === 'NETWORK_ERROR' || status === 0) return { ...base, kind: 'NETWORK', message: '网络异常' }
  if (status >= 500 || code === 'INTERNAL_ERROR') return { ...base, kind: 'SYSTEM', message: '暂时不可用' }
  return { ...base, kind: 'UNKNOWN', message: base.message }
}

export const toastTypeForError = (presentation) => {
  if (presentation?.kind === 'ALREADY_DONE' || presentation?.kind === 'IN_PROGRESS') return 'info'
  if (presentation?.kind === 'PRECONDITION') return 'warning'
  if (presentation?.kind === 'AUTHENTICATION' || presentation?.kind === 'PERMISSION'
    || presentation?.kind === 'NETWORK' || presentation?.kind === 'SYSTEM'
    || presentation?.kind === 'UPLOAD' || presentation?.kind === 'IMPORT'
    || presentation?.kind === 'UNKNOWN') return 'error'
  return 'warning'
}

