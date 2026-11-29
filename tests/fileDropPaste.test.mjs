import test from 'node:test'
import assert from 'node:assert/strict'
import {
  acceptsFile,
  fileWithClipboardName,
  filesFromClipboard,
  filterAcceptedFiles
} from '../src/services/fileDropPaste.js'

const file = (name, type) => new File(['content'], name, { type })

test('按 MIME 和扩展名过滤拖拽文件', () => {
  const result = filterAcceptedFiles([
    file('作品.png', 'image/png'),
    file('课堂.mp4', 'video/mp4'),
    file('说明.txt', 'text/plain')
  ], 'image/*,video/*', true)
  assert.deepEqual(result.accepted.map((item) => item.name), ['作品.png', '课堂.mp4'])
  assert.deepEqual(result.rejected.map((item) => item.name), ['说明.txt'])
  assert.equal(acceptsFile(file('课件.PPTX', 'application/octet-stream'), '.pptx'), true)
})

test('单文件上传只保留第一个符合规则的文件', () => {
  const result = filterAcceptedFiles([
    file('一张.png', 'image/png'),
    file('二张.jpg', 'image/jpeg')
  ], 'image/*', false)
  assert.deepEqual(result.accepted.map((item) => item.name), ['一张.png'])
  assert.deepEqual(result.rejected.map((item) => item.name), ['二张.jpg'])
})

test('从剪贴板文件项提取图片并补齐文件名', () => {
  const clipboardImage = new Blob(['image'], { type: 'image/png' })
  const result = filesFromClipboard({
    items: [
      { kind: 'file', getAsFile: () => clipboardImage },
      { kind: 'string', getAsFile: () => null }
    ],
    files: []
  })
  assert.equal(result.length, 1)
  assert.match(result[0].name, /^粘贴图片-\d+-1\.png$/)
  assert.equal(result[0].type, 'image/png')
})

test('已有合法文件名时不重复改名', () => {
  const original = file('截图.jpg', 'image/jpeg')
  assert.equal(fileWithClipboardName(original), original)
})
