import assert from 'node:assert/strict'
import test from 'node:test'

const storage = new Map()
const entries = new Map()
const cache = {
  match: async (key) => entries.get(String(key))?.clone?.() || entries.get(String(key)) || undefined,
  put: async (key, response) => entries.set(String(key), response),
  delete: async (key) => entries.delete(String(key))
}

globalThis.window = {
  localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key)
  }
}
globalThis.location = { origin: 'https://tunnel.example' }
globalThis.caches = {
  open: async () => cache,
  delete: async () => {
    entries.clear()
    return true
  }
}

const {
  clearBrowserMediaCache,
  readBrowserMediaCache,
  writeBrowserMediaCache
} = await import('../src/services/browserMediaCache.js')

test.afterEach(async () => {
  storage.clear()
  entries.clear()
  await clearBrowserMediaCache()
})

test('keeps preview blobs across page sessions within the same account and campus', async () => {
  window.localStorage.setItem('children-art-session', JSON.stringify({
    user: { id: 'teacher-1' },
    activeCampusId: 'campus-2'
  }))
  const response = new Response('preview', { headers: { 'Content-Type': 'image/webp' } })

  assert.equal(await writeBrowserMediaCache('42', 'preview', response), true)
  const cached = await readBrowserMediaCache('42', 'preview')

  assert.equal(await cached.text(), 'preview')
})

test('does not reuse a preview cached by another account or campus', async () => {
  window.localStorage.setItem('children-art-session', JSON.stringify({
    user: { id: 'teacher-1' },
    activeCampusId: 'campus-2'
  }))
  await writeBrowserMediaCache('42', 'preview', new Response('private-preview'))

  window.localStorage.setItem('children-art-session', JSON.stringify({
    user: { id: 'teacher-2' },
    activeCampusId: 'campus-2'
  }))

  assert.equal(await readBrowserMediaCache('42', 'preview'), null)
})

test('does not persist a preview without a complete session scope', async () => {
  assert.equal(await writeBrowserMediaCache('42', 'preview', new Response('private-preview')), false)
  assert.equal(await readBrowserMediaCache('42', 'preview'), null)
})
