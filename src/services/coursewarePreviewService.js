import { request } from './apiClient.js'

// 课件下载不设置自动超时，由用户通过关闭、刷新或重新加载主动结束。
const DEFAULT_PREVIEW_TIMEOUT_MS = 0
const PREVIEW_RELAY_ORIGIN = String(
  import.meta.env?.VITE_COURSEWARE_PREVIEW_RELAY_ORIGIN
  || import.meta.env?.VITE_UPLOAD_RELAY_ORIGIN
  || ''
).trim().replace(/\/+$/, '')

const normalizeOrigin = (value) => {
  const origin = String(value || '').trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(origin) ? origin : ''
}

const normalizePreviewPath = (itemId, previewUrl) => {
  const value = String(previewUrl || '').trim()
  if (/^https?:\/\//i.test(value)) return value
  if (value) return value.startsWith('/') ? value : `/${value}`
  return `/courseware/items/${encodeURIComponent(String(itemId))}/preview-content`
}

const relayPath = (path) => path.startsWith('/api/') ? path : `/api/v1${path}`

let previewTraceSequence = 0

const previewNow = () => typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now()
  : Date.now()

const safePreviewPath = (path) => String(path || '').replace(
  /(office-preview-content\/)[^/?]+/i,
  '$1<signed-token>'
)

const safePreviewLogPath = (path) => {
  const value = safePreviewPath(path)
  if (!/^https?:\/\//i.test(value)) return value
  try {
    const url = new URL(value)
    return `${url.origin}${url.pathname}`
  } catch {
    return value.split('?')[0]
  }
}

const previewErrorDetails = (error) => ({
  name: String(error?.name || ''),
  message: String(error?.message || error || ''),
  code: String(error?.code || ''),
  status: Number(error?.status || 0)
})

const recordPreviewLog = (event, details = {}) => {
  const entry = { at: new Date().toISOString(), event, ...details }
  try {
    const previous = Array.isArray(globalThis.__childrenArtPreviewLogs)
      ? globalThis.__childrenArtPreviewLogs
      : []
    globalThis.__childrenArtPreviewLogs = [...previous.slice(-99), entry]
  } catch {
    // 诊断日志不能影响预览请求。
  }
  try { console.info('[courseware-preview]', event, details) } catch { /* 控制台不可用时忽略 */ }
}

const isRetryablePreviewError = (error) => {
  const status = Number(error?.status || 0)
  return error?.code === 'NETWORK_ERROR' || status === 0 || status === 408 || status === 429 || status >= 500
}

const requestWithTimeout = async (path, options, timeoutMs, trace) => {
  const startedAt = previewNow()
  const safePath = safePreviewLogPath(path)
  recordPreviewLog('content-request-start', {
    ...trace,
    path: safePath,
    timeoutMs
  })
  if (typeof AbortController !== 'function' || timeoutMs <= 0) {
    try {
      const value = await request(path, options)
      recordPreviewLog('content-request-success', {
        ...trace,
        path: safePath,
        elapsedMs: Math.round(previewNow() - startedAt),
        blobSize: Number(value?.size || 0),
        contentType: String(value?.type || '')
      })
      return value
    } catch (error) {
      recordPreviewLog('content-request-error', {
        ...trace,
        path: safePath,
        elapsedMs: Math.round(previewNow() - startedAt),
        ...previewErrorDetails(error)
      })
      throw error
    }
  }

  const controller = new AbortController()
  const externalSignal = options?.signal
  let timeoutTriggered = false
  const abortFromExternalSignal = () => {
    recordPreviewLog('content-request-external-abort', { ...trace, path: safePath })
    controller.abort()
  }
  if (externalSignal?.aborted) controller.abort()
  else externalSignal?.addEventListener?.('abort', abortFromExternalSignal, { once: true })

  const timer = globalThis.setTimeout(() => {
    timeoutTriggered = true
    recordPreviewLog('content-request-timeout', { ...trace, path: safePath, timeoutMs })
    controller.abort()
  }, timeoutMs)
  try {
    const value = await request(path, { ...options, signal: controller.signal })
    recordPreviewLog('content-request-success', {
      ...trace,
      path: safePath,
      elapsedMs: Math.round(previewNow() - startedAt),
      blobSize: Number(value?.size || 0),
      contentType: String(value?.type || ''),
      timeoutTriggered
    })
    return value
  } catch (error) {
    recordPreviewLog('content-request-error', {
      ...trace,
      path: safePath,
      elapsedMs: Math.round(previewNow() - startedAt),
      timeoutTriggered,
      signalAborted: Boolean(controller.signal.aborted),
      signalReason: String(controller.signal.reason?.message || controller.signal.reason || ''),
      ...previewErrorDetails(error)
    })
    throw error
  } finally {
    globalThis.clearTimeout(timer)
    externalSignal?.removeEventListener?.('abort', abortFromExternalSignal)
  }
}

/**
 * 读取课件预览内容；主 API 的网络链路异常时再切换到公网中转地址。
 */
export const fetchCoursewarePreviewContent = async (itemId, options = {}) => {
  if (itemId === null || itemId === undefined || itemId === '') {
    throw new Error('课件不存在')
  }

  const path = normalizePreviewPath(itemId, options.previewUrl)
  const relayOrigin = normalizeOrigin(options.relayOrigin ?? PREVIEW_RELAY_ORIGIN)
  const routes = [path]
  if (relayOrigin && !/^https?:\/\//i.test(path)) routes.push(`${relayOrigin}${relayPath(path)}`)

  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Math.max(0, Number(options.timeoutMs))
    : DEFAULT_PREVIEW_TIMEOUT_MS
  const traceId = `preview-${Date.now().toString(36)}-${(++previewTraceSequence).toString(36)}`
  recordPreviewLog('content-load-start', {
    traceId,
    itemId: String(itemId),
    routeCount: routes.length,
    timeoutMs
  })
  const requestOptions = {
    auth: !path.includes('/courseware/office-preview-content/') && !/^https?:\/\//i.test(path),
    responseType: 'blob',
    headers: { ...(options.headers || {}) },
    signal: options.signal
  }

  let lastError = null
  for (let index = 0; index < routes.length; index += 1) {
    try {
      const routeOptions = {
        ...requestOptions,
        onDownloadProgress: (progress) => options.onDownloadProgress?.({
          ...progress,
          traceId,
          routeIndex: index,
          routeCount: routes.length
        })
      }
      return await requestWithTimeout(routes[index], routeOptions, timeoutMs, {
        traceId,
        routeIndex: index,
        routeCount: routes.length
      })
    } catch (error) {
      lastError = error
      recordPreviewLog('content-route-failed', {
        traceId,
        routeIndex: index,
        retryable: isRetryablePreviewError(error),
        ...previewErrorDetails(error)
      })
      if (options.signal?.aborted || index === routes.length - 1 || !isRetryablePreviewError(error)) throw error
    }
  }

  throw lastError || new Error('课件内容加载失败')
}

