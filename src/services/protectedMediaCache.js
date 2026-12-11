import { loadProtectedBlobUrl } from './fileService.js'
import { recordApiCacheHit } from './apiClient.js'
import {
  clearBrowserMediaCache,
  invalidateBrowserMediaCache
} from './browserMediaCache.js'
import { clearLocalOriginalCache, localOriginalUrl } from './localOriginalCache.js'
import { clearStorageProviderCache } from './storageProviderCache.js'
import { clearMediaRequestQueue, enqueueMediaRequest } from './mediaRequestQueue.js'

export const protectedMediaCache = new Map()
const externalUrlCacheTtlMs = 5 * 60 * 1000
const protectedMediaExpiry = new Map()

const normalizeVariant = (variant) => variant === 'preview' ? 'preview' : 'original'
const cacheKey = (fileId, variant) => `${String(fileId)}:${variant}`
const contentPath = (fileId, variant) => variant === 'preview'
  ? `/api/v1/files/${encodeURIComponent(String(fileId))}/preview`
  : `/api/v1/files/${encodeURIComponent(String(fileId))}/content`

export const protectedMediaUrl = (fileId, { variant = 'original', priority = 'low' } = {}) => {
  if (!fileId) return Promise.resolve('')
  const normalizedVariant = normalizeVariant(variant)
  if (normalizedVariant === 'original') {
    const localUrl = localOriginalUrl(fileId)
    if (localUrl) {
      recordApiCacheHit(contentPath(fileId, normalizedVariant))
      return Promise.resolve(localUrl)
    }
  }
  const key = cacheKey(fileId, normalizedVariant)
  const cachedExpiry = protectedMediaExpiry.get(key)
  if (cachedExpiry && cachedExpiry <= Date.now()) {
    protectedMediaCache.delete(key)
    protectedMediaExpiry.delete(key)
  }
  if (!protectedMediaCache.has(key)) {
    const promise = enqueueMediaRequest(
      () => loadProtectedBlobUrl(fileId, { variant: normalizedVariant }),
      priority
    ).then((url) => {
      if (protectedMediaCache.get(key) === promise && /^https?:\/\//i.test(String(url || ''))) {
        protectedMediaExpiry.set(key, Date.now() + externalUrlCacheTtlMs)
      }
      return url
    }).catch((error) => {
      if (protectedMediaCache.get(key) === promise) {
        protectedMediaCache.delete(key)
        protectedMediaExpiry.delete(key)
      }
      throw error
    })
    protectedMediaCache.set(key, promise)
  } else {
    recordApiCacheHit(contentPath(fileId, normalizedVariant))
  }
  return protectedMediaCache.get(key)
}

export const invalidateProtectedMedia = (fileId, { variant = 'original' } = {}) => {
  if (!fileId) return
  const key = cacheKey(fileId, normalizeVariant(variant))
  const value = protectedMediaCache.get(key)
  protectedMediaCache.delete(key)
  protectedMediaExpiry.delete(key)
  void invalidateBrowserMediaCache(fileId, normalizeVariant(variant))
  if (!value) return
  Promise.resolve(value).then((url) => {
    if (url && String(url).startsWith('blob:')) URL.revokeObjectURL(url)
  }).catch(() => {})
}

export const clearProtectedMediaCache = () => {
  protectedMediaCache.forEach((value) => {
    Promise.resolve(value).then((url) => {
      if (url && String(url).startsWith('blob:')) URL.revokeObjectURL(url)
    }).catch(() => {})
  })
  protectedMediaCache.clear()
  protectedMediaExpiry.clear()
  clearMediaRequestQueue()
  clearLocalOriginalCache()
  clearStorageProviderCache()
  void clearBrowserMediaCache()
}
