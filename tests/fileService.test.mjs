import assert from 'node:assert/strict'
import test from 'node:test'

const {
  putUploadSessionContent,
  sha256ForFile,
  uploadCoursewareFile,
  uploadFile,
  UPLOAD_CHUNK_SIZE_BYTES,
  UPLOAD_CONCURRENCY,
  SMALL_UPLOAD_THRESHOLD_BYTES
} =
  await import('../src/services/fileService.js')

const withTemporaryCrypto = async (cryptoValue, callback) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: cryptoValue
  })

  try {
    return await callback()
  } finally {
    if (descriptor) {
      Object.defineProperty(globalThis, 'crypto', descriptor)
    } else {
      delete globalThis.crypto
    }
  }
}

const jsonResponse = (payload, status = 200) => ({
  status,
  ok: status >= 200 && status < 300,
  statusText: '',
  headers: { get: (name) => name.toLowerCase() === 'content-type' ? 'application/json' : null },
  json: async () => payload,
  text: async () => JSON.stringify(payload)
})

const withTemporaryFetch = async (fetchValue, callback) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: fetchValue })

  try {
    return await callback()
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'fetch', descriptor)
    else delete globalThis.fetch
  }
}

const withTemporaryXmlHttpRequest = async (xmlHttpRequest, callback) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest')
  Object.defineProperty(globalThis, 'XMLHttpRequest', {
    configurable: true,
    writable: true,
    value: xmlHttpRequest
  })

  try {
    return await callback()
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'XMLHttpRequest', descriptor)
    else delete globalThis.XMLHttpRequest
  }
}

test('uses the pure JavaScript SHA-256 fallback when Web Crypto is unavailable', async () => {
  await withTemporaryCrypto({}, async () => {
    assert.equal(
      await sha256ForFile(new Blob(['abc'])),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    )
  })
})

test('keeps the SHA-256 output compatible with Web Crypto for binary content', async () => {
  const content = new Uint8Array([0, 1, 2, 127, 128, 254, 255])
  const expected = '7bb6463b30f9e301fed333cdf8960ca9497b602ccd8eeb46ae42693fdea15a4d'

  await withTemporaryCrypto({}, async () => {
    assert.equal(await sha256ForFile(new Blob([content])), expected)
  })
})

test('uses 1 MiB as the default upload chunk size for direct and fallback uploads', () => {
  assert.equal(UPLOAD_CHUNK_SIZE_BYTES, 1024 * 1024)
  assert.equal(UPLOAD_CONCURRENCY, 4)
})

test('sends the courseware validation profile through the three-step chunked upload', async () => {
  const file = new Blob([new Uint8Array([0, 1, 2])], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  })
  Object.defineProperty(file, 'name', { value: '课堂课件.pptx' })
  const calls = []

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url, options })
    if (String(url).endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '12', fileId: '34', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN',
        uploadUrl: '/api/v1/files/upload-sessions/12/content'
      }, meta: {} })
    }
    if (String(url).endsWith('/parts/0') && options.method === 'PUT') {
      return jsonResponse({ data: { chunkSizeBytes: file.size, receivedBytes: file.size }, meta: {} })
    }
    return jsonResponse({ data: { id: '34', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    const result = await uploadFile(file, 'lesson-7-asset', {
      sha256: 'a'.repeat(64),
      validationProfile: 'COURSEWARE',
      singleRequest: false
    })

    assert.equal(result.id, 34)
    assert.equal(JSON.parse(calls[0].options.body).validationProfile, 'COURSEWARE')
    assert.equal(calls.length, 3)
    assert.equal(calls[1].options.method, 'PUT')
    assert.match(String(calls[1].url), /files\/upload-sessions\/12\/parts\/0$/)
    assert.equal(calls[1].options.headers['X-Upload-Offset'], '0')
  })
})

test('uses the dedicated courseware chunk endpoint for courseware uploads', async () => {
  const file = new Blob([new Uint8Array([0, 1, 2, 3])], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  })
  Object.defineProperty(file, 'name', { value: '课件.pptx' })
  const calls = []

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url, options })
    const path = String(url)
    if (path.endsWith('/courseware/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '31', fileId: '41', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/courseware/upload-sessions/31/content'
      }, meta: {} })
    }
    if (path.endsWith('/courseware/upload-sessions/31/parts/0')) {
      return jsonResponse({ data: { chunkSizeBytes: file.size, receivedBytes: file.size }, meta: {} })
    }
    return jsonResponse({ data: { id: '41', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadCoursewareFile(file, { sha256: 'd'.repeat(64), singleRequest: false })
  })

  assert.equal(calls[1].options.method, 'PUT')
  assert.match(String(calls[1].url), /courseware\/upload-sessions\/31\/parts\/0$/)
  assert.equal(calls[1].options.headers['X-Upload-Offset'], '0')
})

test('uses one routed request for small files and keeps the completion phase separate', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '小文件.jpg' })
  const calls = []
  const progress = []
  const phases = []
  const directOrigin = 'https://small-file-direct.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness`) return jsonResponse({ status: 'UP' })
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '18', fileId: '28', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/18/content'
      }, meta: {} })
    }
    if (path === `${directOrigin}/api/v1/files/upload-sessions/18/content`) {
      assert.equal(options.method, 'PUT')
      assert.equal((await options.body.arrayBuffer()).byteLength, file.size)
      return jsonResponse({ data: { sessionId: '18', sizeBytes: file.size, sha256: 'a'.repeat(64) }, meta: {} })
    }
    return jsonResponse({ data: { id: '28', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    const result = await uploadFile(file, 'artwork', {
      sha256: 'a'.repeat(64),
      directOrigin,
      onProgress: (event) => progress.push(event),
      onUploadPhaseChange: (phase) => phases.push(phase)
    })

    assert.equal(result.id, 28)
  })

  assert.equal(SMALL_UPLOAD_THRESHOLD_BYTES, 8 * 1024 * 1024)
  assert.equal(calls.filter(({ url }) => url.includes('/parts/')).length, 0)
  assert.equal(calls.filter(({ url, options }) => url.endsWith('/content') && options.method === 'PUT').length, 1)
  assert.equal(progress.at(-1).percent, 100)
  assert.deepEqual(phases, ['checking'])
})

test('uploads a file in concurrent chunks and completes with the original digest', async () => {
  const content = new Uint8Array([0, 1, 2, 3, 4])
  const file = new Blob([content], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '作品.jpg' })
  const calls = []
  const chunks = []

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url, options })
    if (String(url).endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '21', fileId: '34', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/21/content'
      }, meta: {} })
    }
    if (String(url).includes('/parts/') && options.method === 'PUT') {
      const partIndex = Number(String(url).match(/\/parts\/(\d+)$/)[1])
      const offset = Number(options.headers['X-Upload-Offset'])
      const bytes = new Uint8Array(await options.body.arrayBuffer())
      chunks.push({ partIndex, offset, bytes: [...bytes] })
      return jsonResponse({ data: { partIndex, offset, chunkSizeBytes: bytes.length, receivedBytes: bytes.length }, meta: {} })
    }
    return jsonResponse({ data: { id: '34', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    const result = await uploadFile(file, 'artwork', {
      sha256: 'b'.repeat(64),
      chunkSizeBytes: 2
    })

    assert.equal(result.id, 34)
    assert.deepEqual(chunks.sort((left, right) => left.partIndex - right.partIndex), [
      { partIndex: 0, offset: 0, bytes: [0, 1] },
      { partIndex: 1, offset: 2, bytes: [2, 3] },
      { partIndex: 2, offset: 4, bytes: [4] }
    ])
    assert.equal(calls.at(-1).options.method, 'POST')
    assert.deepEqual(JSON.parse(calls.at(-1).options.body), {
      sizeBytes: file.size,
      sha256: 'b'.repeat(64)
    })
  })
})

test('reports bytes while concurrent upload parts are still in flight', async () => {
  const body = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  const progress = []

  await putUploadSessionContent(
    { sessionId: 'smooth-progress', expectedSize: body.size, receivedBytes: 0 },
    body,
    body.type,
    'smooth-progress',
    undefined,
    {
      chunkSizeBytes: 2,
      concurrency: 2,
      uploadChunk: async () => ({ receivedBytes: body.size }),
      uploadPart: async (sessionId, partIndex, offset, chunk, contentType, onUploadProgress) => {
        onUploadProgress?.({ loaded: 1, total: chunk.size, lengthComputable: true })
        return { chunkSizeBytes: chunk.size, receivedBytes: offset + chunk.size }
      },
      onProgress: (event) => progress.push(event)
    }
  )

  assert.ok(progress.some((event) => event.receivedBytes === 2 && event.receivedBytes < event.totalBytes))
  assert.equal(progress.at(-1).receivedBytes, body.size)
})

test('retries the same concurrent part when its response is lost', async () => {
  const file = new Blob([new Uint8Array([10, 11, 12, 13])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '断线.jpg' })
  const partAttempts = []

  await withTemporaryFetch(async (url, options) => {
    const path = String(url)
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '22', fileId: '35', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/22/content'
      }, meta: {} })
    }
    if (path.includes('/parts/') && options.method === 'PUT') {
      const offset = Number(options.headers['X-Upload-Offset'])
      partAttempts.push(offset)
      if (offset === 0 && partAttempts.filter((value) => value === 0).length === 1) {
        return jsonResponse({ error: { message: '网关超时' }, meta: {} }, 502)
      }
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '35', sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', { sha256: 'c'.repeat(64), chunkSizeBytes: 2, maxRetries: 1 })
  })

  assert.deepEqual(partAttempts.sort((left, right) => left - right), [0, 0, 2])
})

test('keeps the ordered append path available when no parallel endpoint is supplied', async () => {
  const file = new Blob([new Uint8Array([10, 11, 12, 13])], { type: 'image/jpeg' })
  const patchOffsets = []
  let statusCalls = 0

  await withTemporaryFetch(async (url, options) => {
    const path = String(url)
    if (options.method === 'PATCH' && path.endsWith('/content')) {
      const offset = Number(options.headers['X-Upload-Offset'])
      patchOffsets.push(offset)
      return jsonResponse({ data: { receivedBytes: offset + (await options.body.arrayBuffer()).byteLength }, meta: {} })
    }
    if (path.endsWith('/upload-sessions/22')) {
      statusCalls += 1
      return jsonResponse({ data: { receivedBytes: 2 }, meta: {} })
    }
    return jsonResponse({ data: { id: '35', sizeBytes: file.size }, meta: {} })
  }, async () => {
    await putUploadSessionContent(
      { sessionId: '22', expectedSize: file.size, receivedBytes: 0 },
      file,
      file.type,
      'legacy',
      undefined,
      {
        chunkSizeBytes: 2,
        uploadChunk: async (sessionId, offset, body, contentType) => {
          const response = await fetch(`/api/v1/files/upload-sessions/${sessionId}/content`, {
            method: 'PATCH',
            headers: { 'X-Upload-Offset': String(offset), 'Content-Type': contentType },
            body
          })
          return (await response.json()).data
        },
        uploadStatus: async (sessionId) => {
          const response = await fetch(`/api/v1/files/upload-sessions/${sessionId}`)
          return (await response.json()).data
        }
      }
    )
  })

  assert.deepEqual(patchOffsets, [0, 2])
  assert.equal(statusCalls, 0)
})

test('uses the direct upload origin for file parts after a successful probe', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '直传.jpg' })
  const calls = []
  const directOrigin = 'https://direct-success.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness`) return jsonResponse({ status: 'UP' })
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '51', fileId: '61', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/51/content'
      }, meta: {} })
    }
    if (path.startsWith(directOrigin) && path.includes('/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '61', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', {
      sha256: 'e'.repeat(64),
      directOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.equal(partCalls.length, 2)
  assert.ok(partCalls.every(({ url }) => url.startsWith(directOrigin)))
  assert.ok(calls.some(({ url }) => url === '/api/v1/files/upload-sessions'))
  assert.equal(calls.at(-1).url, '/api/v1/files/upload-sessions/51/complete')
})

test('uses the direct upload origin for courseware parts after a successful probe', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  })
  Object.defineProperty(file, 'name', { value: '直传课件.pptx' })
  const calls = []
  const directOrigin = 'https://direct-courseware.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness`) return jsonResponse({ status: 'UP' })
    if (path.endsWith('/courseware/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '56', fileId: '66', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/courseware/upload-sessions/56/content'
      }, meta: {} })
    }
    if (path.startsWith(directOrigin) && path.includes('/courseware/upload-sessions/56/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '66', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadCoursewareFile(file, {
      sha256: 'c'.repeat(64),
      directOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.equal(partCalls.length, 2)
  assert.ok(partCalls.every(({ url }) => url.startsWith(`${directOrigin}/api/v1/courseware/`)))
  assert.ok(calls.some(({ url }) => url === '/api/v1/courseware/upload-sessions'))
  assert.equal(calls.at(-1).url, '/api/v1/courseware/upload-sessions/56/complete')
})

test('uses the relay origin when the IPv6 direct probe fails', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '中转.jpg' })
  const calls = []
  const directOrigin = 'https://direct-unavailable-for-relay.example'
  const relayOrigin = 'https://relay-success.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness`) throw new TypeError('IPv6 不可达')
    if (path === `${relayOrigin}/actuator/health/liveness`) return jsonResponse({ status: 'UP' })
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '57', fileId: '67', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/57/content'
      }, meta: {} })
    }
    if (path.startsWith(relayOrigin) && path.includes('/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '67', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', {
      sha256: 'd'.repeat(64),
      directOrigin,
      relayOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.equal(partCalls.length, 2)
  assert.ok(partCalls.every(({ url }) => url.startsWith(`${relayOrigin}/api/v1/`)))
  assert.equal(calls.filter(({ url }) => url.startsWith('/api/v1/files/upload-sessions/57/parts/')).length, 0)
})

test('uses the relay origin for courseware parts when IPv6 is unavailable', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  })
  Object.defineProperty(file, 'name', { value: '中转课件.pptx' })
  const calls = []
  const directOrigin = 'https://direct-courseware-unavailable.example'
  const relayOrigin = 'https://relay-courseware.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness`) throw new TypeError('IPv6 不可达')
    if (path === `${relayOrigin}/actuator/health/liveness`) return jsonResponse({ status: 'UP' })
    if (path.endsWith('/courseware/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '60', fileId: '70', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/courseware/upload-sessions/60/content'
      }, meta: {} })
    }
    if (path.startsWith(relayOrigin) && path.includes('/courseware/upload-sessions/60/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '70', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadCoursewareFile(file, {
      sha256: 'a'.repeat(64),
      directOrigin,
      relayOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.equal(partCalls.length, 2)
  assert.ok(partCalls.every(({ url }) => url.startsWith(`${relayOrigin}/api/v1/courseware/`)))
})

test('switches from IPv6 direct upload to the relay without recreating the session', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '直传中断转中转.jpg' })
  const calls = []
  const directOrigin = 'https://direct-interrupted-for-relay.example'
  const relayOrigin = 'https://relay-after-interruption.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness` || path === `${relayOrigin}/actuator/health/liveness`) {
      return jsonResponse({ status: 'UP' })
    }
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '58', fileId: '68', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/58/content'
      }, meta: {} })
    }
    if (path.startsWith(directOrigin) && path.includes('/parts/')) throw new TypeError('IPv6 直传中断')
    if (path.startsWith(relayOrigin) && path.includes('/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '68', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', {
      sha256: 'e'.repeat(64),
      directOrigin,
      relayOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.deepEqual(partCalls.map(({ url }) => url), [
    `${directOrigin}/api/v1/files/upload-sessions/58/parts/0`,
    `${relayOrigin}/api/v1/files/upload-sessions/58/parts/0`,
    `${relayOrigin}/api/v1/files/upload-sessions/58/parts/1`
  ])
  assert.equal(calls.filter(({ url }) => url.endsWith('/files/upload-sessions')).length, 1)
})

test('falls back from the relay to the Tunnel after a relay transport failure', async () => {
  const file = new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '中转失败回退.jpg' })
  const calls = []
  const directOrigin = 'https://direct-before-relay-failure.example'
  const relayOrigin = 'https://relay-failure.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness` || path === `${relayOrigin}/actuator/health/liveness`) {
      return jsonResponse({ status: 'UP' })
    }
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '59', fileId: '69', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/59/content'
      }, meta: {} })
    }
    if (path.startsWith(directOrigin) && path.includes('/parts/')) throw new TypeError('IPv6 直传失败')
    if (path.startsWith(relayOrigin) && path.includes('/parts/')) throw new TypeError('中转链路失败')
    if (path.includes('/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '69', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', {
      sha256: 'f'.repeat(64),
      directOrigin,
      relayOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.deepEqual(partCalls.map(({ url }) => url), [
    `${directOrigin}/api/v1/files/upload-sessions/59/parts/0`,
    `${relayOrigin}/api/v1/files/upload-sessions/59/parts/0`,
    '/api/v1/files/upload-sessions/59/parts/0'
  ])
})

test('falls back to the Tunnel when the direct upload probe fails', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '回退.jpg' })
  const calls = []
  const directOrigin = 'https://direct-unavailable.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness`) throw new TypeError('IPv6 不可达')
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '52', fileId: '62', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/52/content'
      }, meta: {} })
    }
    if (path.includes('/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '62', originalFilename: file.name, sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', {
      sha256: 'f'.repeat(64),
      directOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.equal(partCalls.length, 2)
  assert.ok(partCalls.every(({ url }) => !url.startsWith(directOrigin)))
})

test('switches the current upload session to the Tunnel after a direct part failure', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '中途回退.jpg' })
  const calls = []
  const directOrigin = 'https://direct-interrupted.example'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path === `${directOrigin}/actuator/health/liveness`) return jsonResponse({ status: 'UP' })
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '53', fileId: '63', expectedSize: file.size,
        mediaType: file.type, originalFilename: file.name,
        expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
        uploadUrl: '/api/v1/files/upload-sessions/53/content'
      }, meta: {} })
    }
    if (path.startsWith(directOrigin) && path.includes('/parts/')) {
      throw new TypeError('直连中断')
    }
    if (path.includes('/parts/')) {
      const size = (await options.body.arrayBuffer()).byteLength
      return jsonResponse({ data: { chunkSizeBytes: size, receivedBytes: size }, meta: {} })
    }
    return jsonResponse({ data: { id: '63', sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', {
      sha256: 'a'.repeat(64),
      directOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })
  })

  const partCalls = calls.filter(({ url }) => url.includes('/parts/'))
  assert.equal(partCalls[0].url, `${directOrigin}/api/v1/files/upload-sessions/53/parts/0`)
  assert.equal(partCalls[1].url, '/api/v1/files/upload-sessions/53/parts/0')
  assert.equal(partCalls[2].url, '/api/v1/files/upload-sessions/53/parts/1')
})

test('does not hide direct-upload business errors behind the Tunnel fallback', async () => {
  const file = new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: '业务错误.jpg' })
  const calls = []
  const directOrigin = 'https://direct-business-error.example'
  const relayOrigin = 'https://relay-business-error.example'

  await assert.rejects(
    withTemporaryFetch(async (url, options) => {
      calls.push({ url: String(url), options })
      const path = String(url)
      if (path === `${directOrigin}/actuator/health/liveness`) return jsonResponse({ status: 'UP' })
      if (path.endsWith('/files/upload-sessions')) {
        return jsonResponse({ data: {
          sessionId: '54', fileId: '64', expectedSize: file.size,
          mediaType: file.type, originalFilename: file.name,
          expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN', receivedBytes: 0,
          uploadUrl: '/api/v1/files/upload-sessions/54/content'
        }, meta: {} })
      }
      if (path.startsWith(directOrigin) && path.includes('/parts/')) {
        return jsonResponse({ error: { message: '没有上传权限' }, meta: {} }, 403)
      }
      return jsonResponse({ data: { id: '64', sizeBytes: file.size }, meta: {} })
    }, () => uploadFile(file, 'artwork', {
      sha256: 'b'.repeat(64),
      directOrigin,
      relayOrigin,
      chunkSizeBytes: 2,
      concurrency: 1
    })),
    (error) => error.status === 403
  )

  assert.equal(calls.filter(({ url }) => url.includes('/parts/') && !url.startsWith(directOrigin)).length, 0)
  assert.equal(calls.filter(({ url }) => url === `${relayOrigin}/actuator/health/liveness`).length, 0)
})

test('uploads an OSS single PUT without application credentials or relay fallback', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: 'oss.jpg' })
  const calls = []
  const uploadUrl = 'https://oss-cn-chengdu.aliyuncs.com/mengdi/oss.jpg?x-amz-signature=test'

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '71', fileId: '81', expectedSize: file.size, mediaType: file.type,
        originalFilename: file.name, provider: 'oss', transferMode: 'OSS_SINGLE_PUT',
        uploadUrl, expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN'
      }, meta: {} })
    }
    if (path === uploadUrl) return { ok: true, status: 200, headers: { get: () => null } }
    return jsonResponse({ data: { id: '81', storageProvider: 'oss', sizeBytes: file.size }, meta: {} })
  }, async () => {
    const result = await uploadFile(file, 'artwork', { sha256: 'a'.repeat(64) })
    assert.equal(result.id, 81)
  })

  const direct = calls.find(({ url }) => url === uploadUrl)
  assert.equal(direct.options.credentials, 'omit')
  assert.equal(direct.options.headers.Authorization, undefined)
  assert.equal(direct.options.headers['Idempotency-Key'], undefined)
  assert.equal(direct.options.headers['x-oss-meta-sha256'], 'a'.repeat(64))
  assert.equal(calls.some(({ url }) => url.includes('/parts/')), false)
})

test('reports smooth OSS single PUT progress through XHR without application credentials', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
  Object.defineProperty(file, 'name', { value: 'oss-progress.jpg' })
  const progress = []
  const requests = []
  class FakeXMLHttpRequest {
    constructor() {
      this.upload = {}
      this.headers = {}
      this.withCredentials = true
      this.status = 200
    }

    open(method, url) {
      this.method = method
      this.url = url
      requests.push(this)
    }

    setRequestHeader(name, value) {
      this.headers[name] = value
    }

    getResponseHeader() {
      return null
    }

    send(body) {
      this.body = body
      this.upload.onprogress?.({ loaded: 1, total: 4, lengthComputable: true })
      this.upload.onprogress?.({ loaded: 3, total: 4, lengthComputable: true })
      this.upload.onprogress?.({ loaded: 4, total: 4, lengthComputable: true })
      this.onload()
    }
  }

  await withTemporaryFetch(async (url, options) => {
    const path = String(url)
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '73', fileId: '83', expectedSize: file.size, mediaType: file.type,
        originalFilename: file.name, provider: 'oss', transferMode: 'OSS_SINGLE_PUT',
        uploadUrl: 'https://oss.example/oss-progress', expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN'
      }, meta: {} })
    }
    return jsonResponse({ data: { id: '83', storageProvider: 'oss', sizeBytes: file.size }, meta: {} })
  }, async () => withTemporaryXmlHttpRequest(FakeXMLHttpRequest, async () => {
    await uploadFile(file, 'artwork', {
      sha256: 'c'.repeat(64),
      onProgress: (event) => progress.push(event)
    })
  }))

  assert.deepEqual(progress.map((event) => event.receivedBytes), [0, 1, 3, 4, 4])
  assert.equal(requests.length, 1)
  assert.equal(requests[0].method, 'PUT')
  assert.equal(requests[0].withCredentials, false)
  assert.equal(requests[0].headers.Authorization, undefined)
  assert.equal(requests[0].headers['x-oss-meta-sha256'], 'c'.repeat(64))
})

test('uploads OSS Multipart parts, collects ETags and submits the exact part list', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'video/mp4' })
  Object.defineProperty(file, 'name', { value: 'oss.mp4' })
  const calls = []

  await withTemporaryFetch(async (url, options) => {
    calls.push({ url: String(url), options })
    const path = String(url)
    if (path.endsWith('/files/upload-sessions')) {
      return jsonResponse({ data: {
        sessionId: '72', fileId: '82', expectedSize: file.size, mediaType: file.type,
        originalFilename: file.name, provider: 'oss', transferMode: 'OSS_MULTIPART',
        partSizeBytes: 2, totalParts: 3,
        parts: [1, 2, 3].map((partNumber) => ({
          partNumber, offset: (partNumber - 1) * 2, sizeBytes: partNumber === 3 ? 1 : 2,
          uploadUrl: `https://oss.example/part-${partNumber}`,
          expiresAt: '2026-08-31T00:00:00Z'
        })), expiresAt: '2026-08-31T00:00:00Z', status: 'OPEN'
      }, meta: {} })
    }
    if (path.startsWith('https://oss.example/')) {
      const partNumber = Number(path.match(/part-(\d+)/)[1])
      return { ok: true, status: 200, headers: { get: (name) => name.toLowerCase() === 'etag' ? `"etag-${partNumber}"` : null } }
    }
    return jsonResponse({ data: { id: '82', storageProvider: 'oss', sizeBytes: file.size }, meta: {} })
  }, async () => {
    await uploadFile(file, 'artwork', { sha256: 'b'.repeat(64), concurrency: 4 })
  })

  const directCalls = calls.filter(({ url }) => url.startsWith('https://oss.example/'))
  assert.equal(directCalls.length, 3)
  assert.ok(directCalls.every(({ options }) => options.credentials === 'omit' && !options.headers.Authorization))
  const complete = calls.at(-1)
  assert.equal(complete.options.method, 'POST')
  assert.deepEqual(JSON.parse(complete.options.body).parts, [
    { partNumber: 1, etag: '"etag-1"', sizeBytes: 2 },
    { partNumber: 2, etag: '"etag-2"', sizeBytes: 2 },
    { partNumber: 3, etag: '"etag-3"', sizeBytes: 1 }
  ])
})
