const providers = new Map()

export const rememberStorageProvider = (fileId, provider) => {
  if (!fileId || !provider) return
  providers.set(String(fileId), String(provider).toLowerCase())
}

export const storageProviderFor = (fileId) => providers.get(String(fileId)) || ''

export const clearStorageProviderCache = () => providers.clear()
