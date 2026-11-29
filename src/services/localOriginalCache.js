const MAX_LOCAL_ORIGINAL_BYTES = 256 * 1024 * 1024

const entries = new Map()
let totalBytes = 0

const normalizedKey = (fileId) => fileId === null || fileId === undefined || fileId === ''
  ? ''
  : String(fileId)

const revokeObjectUrl = (url) => {
  if (!url || typeof globalThis.URL?.revokeObjectURL !== 'function') return
  try {
    globalThis.URL.revokeObjectURL(url)
  } catch {
    // 清理本地对象 URL 失败时不影响其他缓存项。
  }
}

const removeEntry = (key) => {
  const entry = entries.get(key)
  if (!entry) return
  entries.delete(key)
  totalBytes = Math.max(0, totalBytes - entry.sizeBytes)
  revokeObjectUrl(entry.url)
}

const trimToLimit = () => {
  while (totalBytes > MAX_LOCAL_ORIGINAL_BYTES && entries.size) {
    const oldestKey = entries.keys().next().value
    removeEntry(oldestKey)
  }
}

/** 保存当前浏览器会话内刚上传的原始图片，供后续预览优先读取。 */
export const rememberLocalOriginal = (fileId, blob) => {
  const key = normalizedKey(fileId)
  if (!key || !blob || typeof blob.size !== 'number' || typeof globalThis.URL?.createObjectURL !== 'function') {
    return false
  }

  removeEntry(key)
  const entry = {
    blob,
    sizeBytes: Math.max(0, Number(blob.size) || 0),
    url: globalThis.URL.createObjectURL(blob)
  }
  entries.set(key, entry)
  totalBytes += entry.sizeBytes
  trimToLimit()
  return entries.has(key)
}

/** 读取本地原始图片的对象 URL，并将其更新为最近使用项。 */
export const localOriginalUrl = (fileId) => {
  const key = normalizedKey(fileId)
  if (!key) return ''
  const entry = entries.get(key)
  if (!entry) return ''
  entries.delete(key)
  entries.set(key, entry)
  return entry.url
}

/** 删除指定文件的本地原图缓存。 */
export const forgetLocalOriginal = (fileId) => {
  const key = normalizedKey(fileId)
  if (key) removeEntry(key)
}

/** 清理当前会话内保存的全部本地原图和对象 URL。 */
export const clearLocalOriginalCache = () => {
  [...entries.keys()].forEach(removeEntry)
  totalBytes = 0
}

/** 返回本地原图缓存的轻量统计信息，便于调试和监控。 */
export const localOriginalCacheStats = () => ({
  count: entries.size,
  totalBytes,
  maxBytes: MAX_LOCAL_ORIGINAL_BYTES
})
