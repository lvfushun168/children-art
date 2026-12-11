const CACHE_NAME = 'children-art-media-v1'

const cacheSupported = () => typeof globalThis.caches?.open === 'function'

const cacheScope = () => {
  if (typeof window === 'undefined') return ''
  try {
    const raw = window.localStorage.getItem('children-art-session')
    const session = raw ? JSON.parse(raw) : null
    const userId = session?.user?.id
    const campusId = session?.activeCampusId
    if (userId === undefined || userId === null || campusId === undefined || campusId === null) return ''
    return `${String(userId)}:${String(campusId)}`
  } catch {
    return ''
  }
}

const cacheKey = (fileId, variant) => {
  const scope = cacheScope()
  if (!scope) return ''
  const origin = globalThis.location?.origin || 'https://children-art.invalid'
  return `${origin}/__children-art-media-cache/${encodeURIComponent(scope)}/${encodeURIComponent(String(fileId))}/${encodeURIComponent(String(variant))}`
}

/** 读取当前账号和校区范围内缓存的媒体 Blob。 */
export const readBrowserMediaCache = async (fileId, variant = 'preview') => {
  if (!fileId || !cacheSupported()) return null
  const key = cacheKey(fileId, variant)
  if (!key) return null
  try {
    const cache = await globalThis.caches.open(CACHE_NAME)
    const response = await cache.match(key)
    if (!response || response.ok === false || response.type === 'opaque') return null
    const blob = await response.blob()
    return blob?.size ? blob : null
  } catch {
    return null
  }
}

/** 将跨页面可复用的媒体响应写入浏览器 Cache Storage。 */
export const writeBrowserMediaCache = async (fileId, variant, response) => {
  if (!fileId || !cacheSupported() || !response || response.ok === false || response.type === 'opaque') return false
  if (typeof response.clone !== 'function') return false
  const key = cacheKey(fileId, variant)
  if (!key) return false
  try {
    const cache = await globalThis.caches.open(CACHE_NAME)
    await cache.put(key, response.clone())
    return true
  } catch {
    return false
  }
}

/** 删除指定媒体的持久化缓存，供失败重试或文件失效时调用。 */
export const invalidateBrowserMediaCache = async (fileId, variant = 'preview') => {
  if (!fileId || !cacheSupported()) return false
  const key = cacheKey(fileId, variant)
  if (!key) return false
  try {
    const cache = await globalThis.caches.open(CACHE_NAME)
    return cache.delete(key)
  } catch {
    return false
  }
}

/** 清理当前应用写入的全部媒体缓存，避免账号或校区切换后复用旧内容。 */
export const clearBrowserMediaCache = async () => {
  if (!cacheSupported()) return false
  try {
    return await globalThis.caches.delete(CACHE_NAME)
  } catch {
    return false
  }
}
