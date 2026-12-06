import assert from 'node:assert/strict'
import test from 'node:test'

import { presentApiError, toastTypeForError } from '../src/services/errorPresentation.js'

test('keeps validation details local to fields without a toast message', () => {
  const result = presentApiError({
    status: 400,
    code: 'INVALID_REQUEST',
    message: '请求参数校验失败',
    details: { name: '校区名称不能为空' }
  })

  assert.equal(result.kind, 'VALIDATION')
  assert.equal(result.placement, 'field')
  assert.equal(result.message, '')
  assert.deepEqual(result.details, { name: '校区名称不能为空' })
})

test('does not expose server conflict explanations to users', () => {
  const result = presentApiError({ status: 409, code: 'VERSION_CONFLICT', message: '账号偏好已被其他请求修改' })

  assert.equal(result.kind, 'PRECONDITION')
  assert.equal(result.message, '操作未完成')
  assert.equal(result.message.includes('其他'), false)
  assert.equal(toastTypeForError(result), 'warning')
})

test('treats duplicate and in-progress commands as informational states', () => {
  const duplicate = presentApiError({ status: 409, code: 'DUPLICATE_RESOURCE' })
  const progress = presentApiError({ status: 409, code: 'INVALID_STATE_TRANSITION', message: '命令仍在处理中' })

  assert.equal(duplicate.message, '已存在')
  assert.equal(progress.message, '处理中')
  assert.equal(toastTypeForError(duplicate), 'info')
  assert.equal(toastTypeForError(progress), 'info')
})

test('maps transport and permission failures to short actionable states', () => {
  assert.deepEqual(
    [
      presentApiError({ status: 403, code: 'PERMISSION_DENIED' }).message,
      presentApiError({ code: 'NETWORK_ERROR' }).message,
      presentApiError({ status: 500, code: 'INTERNAL_ERROR' }).message
    ],
    ['无权限', '网络异常', '暂时不可用']
  )
})

