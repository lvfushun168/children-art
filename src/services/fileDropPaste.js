const CLIPBOARD_IMAGE_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

const asArray = (value) => {
  if (!value) return []
  try {
    return Array.from(value).filter(Boolean)
  } catch {
    return []
  }
}

const extensionFor = (file) => {
  const type = String(file?.type || '').toLowerCase()
  if (CLIPBOARD_IMAGE_EXTENSIONS[type]) return CLIPBOARD_IMAGE_EXTENSIONS[type]
  const name = String(file?.name || '').trim()
  const match = name.match(/\.([a-z0-9]+)$/i)
  return match?.[1]?.toLowerCase() || 'png'
}

const safeBaseName = (value, fallback) => String(value || '')
  .replace(/\.[^.]+$/, '')
  .replace(/[\\/:*?"<>|]/g, '-')
  .trim()
  .slice(0, 80) || fallback

/** 从文件选择、拖拽或上传事件中提取文件列表。 */
export const filesFromInput = (input) => {
  if (Array.isArray(input)) return input.filter(Boolean)
  if (input?.target?.files) return asArray(input.target.files)
  if (input?.dataTransfer?.files) return asArray(input.dataTransfer.files)
  if (input?.files) return asArray(input.files)
  return []
}

/** 将剪贴板中的图片文件补齐为后端可识别的文件名。 */
export const fileWithClipboardName = (file, index = 0) => {
  if (!file || typeof Blob === 'undefined' || !(file instanceof Blob)) return null
  const type = String(file.type || 'image/png').toLowerCase()
  const name = String(file.name || '').trim()
  if (name && /\.[a-z0-9]+$/i.test(name)) return file
  if (typeof File !== 'function') return file
  const base = safeBaseName(name, '粘贴图片')
  const stamp = Date.now()
  return new File([file], `${base}-${stamp}-${index + 1}.${extensionFor(file)}`, {
    type,
    lastModified: stamp
  })
}

/** 从剪贴板提取图片数据，兼容截图和浏览器提供的 DataTransfer 文件。 */
export const filesFromClipboard = (clipboardData) => {
  if (!clipboardData) return []
  const itemFiles = asArray(clipboardData.items)
    .filter((item) => item?.kind === 'file')
    .map((item) => item.getAsFile?.())
    .filter(Boolean)
  const candidates = itemFiles.length ? itemFiles : asArray(clipboardData.files)
  return candidates
    .filter((file) => String(file?.type || '').toLowerCase().startsWith('image/'))
    .map((file, index) => fileWithClipboardName(file, index))
    .filter(Boolean)
}

/** 判断文件是否符合 input 的 accept 规则。 */
export const acceptsFile = (file, accept = '') => {
  const rules = String(accept || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
  if (!rules.length) return true
  const type = String(file?.type || '').toLowerCase()
  const name = String(file?.name || '').toLowerCase()
  return rules.some((rule) => {
    if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1))
    if (rule.startsWith('.')) return name.endsWith(rule)
    return type === rule
  })
}

/** 按 accept 和单选/多选规则整理文件，并保留不符合规则的文件供界面提示。 */
export const filterAcceptedFiles = (files, accept = '', multiple = true) => {
  const accepted = []
  const rejected = []
  for (const file of filesFromInput(files)) {
    if (acceptsFile(file, accept)) accepted.push(file)
    else rejected.push(file)
  }
  return {
    accepted: multiple ? accepted : accepted.slice(0, 1),
    rejected: multiple ? rejected : [...rejected, ...accepted.slice(1)]
  }
}
