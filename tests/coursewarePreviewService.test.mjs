import assert from 'node:assert/strict'
import test from 'node:test'

const { fetchCoursewarePreviewContent } = await import('../src/services/coursewarePreviewService.js')

const response = (status, payload, contentType = 'application/octet-stream') => ({
  status,
  ok: status >= 200 && status < 300,
  statusText: status === 200 ? 'OK' : 'Error',
  headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : null },
  text: async () => typeof payload === 'string' ? payload : JSON.stringify(payload),
  json: async () => payload,
  blob: async () => payload
})

test.afterEach(() => {
  delete globalThis.fetch
})

test('loads courseware preview content from the main API first', async () => {
  const calls = []
  const blob = new Blob(['pptx'])
  globalThis.fetch = async (url) => {
    calls.push(String(url))
    return response(200, blob)
  }

  const result = await fetchCoursewarePreviewContent('42', { timeoutMs: 1000 })

  assert.equal(await result.text(), 'pptx')
  assert.deepEqual(calls, ['/api/v1/courseware/items/42/preview-content'])
})

test('reports streamed courseware download progress before returning the blob', async () => {
  const progress = []
  const chunks = [new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])]
  globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    statusText: 'OK',
    headers: {
      get: (name) => ({ 'content-type': 'application/octet-stream', 'content-length': '5' }[name.toLowerCase()] || null)
    },
    body: new ReadableStream({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(chunk))
        controller.close()
      }
    }),
    blob: async () => new Blob(chunks)
  })

  const result = await fetchCoursewarePreviewContent('42', {
    timeoutMs: 1000,
    onDownloadProgress: (value) => progress.push(value)
  })

  assert.deepEqual([...new Uint8Array(await result.arrayBuffer())], [1, 2, 3, 4, 5])
  assert.equal(progress[0].loaded, 0)
  assert.equal(progress.at(-1).loaded, 5)
  assert.equal(progress.at(-1).total, 5)
  assert.equal(progress.at(-1).lengthComputable, true)
  assert.equal(progress.at(-1).routeIndex, 0)
})

test('uses the signed preview URL for browser content and the relay', async () => {
  const calls = []
  const relayOrigin = 'https://preview-relay.example'
  const previewUrl = '/api/v1/courseware/office-preview-content/signed-token'
  globalThis.fetch = async (url) => {
    calls.push(String(url))
    if (String(url) === previewUrl) throw new TypeError('主 API 不可达')
    return response(200, new Blob(['pptx']))
  }

  const result = await fetchCoursewarePreviewContent('42', { previewUrl, relayOrigin, timeoutMs: 1000 })

  assert.equal(await result.text(), 'pptx')
  assert.deepEqual(calls, [previewUrl, `${relayOrigin}${previewUrl}`])
})

test('falls back to the preview relay after a main API network failure', async () => {
  const calls = []
  const relayOrigin = 'https://preview-relay.example'
  const blob = new Blob(['pdf'])
  globalThis.fetch = async (url) => {
    calls.push(String(url))
    if (String(url).startsWith('/api/v1/')) throw new TypeError('主 API 不可达')
    return response(200, blob, 'application/pdf')
  }

  const result = await fetchCoursewarePreviewContent(42, { relayOrigin, timeoutMs: 1000 })

  assert.equal(await result.text(), 'pdf')
  assert.deepEqual(calls, [
    '/api/v1/courseware/items/42/preview-content',
    `${relayOrigin}/api/v1/courseware/items/42/preview-content`
  ])
})

test('falls back to the preview relay after the main API times out', async () => {
  const calls = []
  const relayOrigin = 'https://preview-relay.example'
  const blob = new Blob(['video'])
  globalThis.fetch = async (url, options = {}) => {
    calls.push(String(url))
    if (String(url).startsWith('/api/v1/')) {
      return new Promise((resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          const error = new Error('请求超时')
          error.name = 'AbortError'
          reject(error)
        }, { once: true })
      })
    }
    return response(200, blob, 'video/mp4')
  }

  const result = await fetchCoursewarePreviewContent(42, { relayOrigin, timeoutMs: 10 })

  assert.equal(await result.text(), 'video')
  assert.deepEqual(calls, [
    '/api/v1/courseware/items/42/preview-content',
    `${relayOrigin}/api/v1/courseware/items/42/preview-content`
  ])
})

test('does not hide a courseware permission or not-found error behind the relay', async () => {
  const calls = []
  const relayOrigin = 'https://preview-relay.example'
  globalThis.fetch = async (url) => {
    calls.push(String(url))
    return response(403, { error: { code: 'PERMISSION_DENIED', message: '没有预览权限' }, meta: {} }, 'application/json')
  }

  await assert.rejects(
    fetchCoursewarePreviewContent(42, { relayOrigin, timeoutMs: 1000 }),
    (error) => error.status === 403 && error.code === 'PERMISSION_DENIED'
  )
  assert.deepEqual(calls, ['/api/v1/courseware/items/42/preview-content'])
})

