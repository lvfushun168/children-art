import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildLessonWarningItems,
  buildSupervisionDailySeries,
  buildSupervisionScoreDistribution,
  buildSupervisionTeacherRanking,
  finishArchiveAndExit,
  isAllStudentsAbsent,
  isLessonArchiveComplete,
  isLessonClosed,
  isLessonNoAttendanceClosed,
  lessonArchiveGuard,
  mergeAttendanceWithClassRoster,
  parentTouchHistoryFor,
  resolveSingleLessonCourseName,
  resolveTeacherEffectDefaultTitle,
  studentDeliveryReadiness,
  summarizeSupervisionStats
} from '../src/services/lessonWorkflow.js'
import { mapAttendance, mapClass, mapCloudArchiveBatch, mapCourse, mapCourseCategory, mapLesson, mapSharePage, mapWheat, toApiLessonStatus } from '../src/services/mappers.js'

test('keeps the complete class roster when a workspace response omits a student temporarily', () => {
  const rows = mergeAttendanceWithClassRoster({
    lessonId: 248,
    classStudentIds: ['1', '2', '3', '4', '5'],
    students: [
      { id: '1', name: '小明' },
      { id: '5', name: '小红' }
    ],
    attendance: [
      { studentId: '1', studentName: '小明', attendance: '到课' },
      { studentId: '2', studentName: '小李', attendance: '到课' },
      { studentId: '3', studentName: '小王', attendance: '到课' },
      { studentId: '4', studentName: '小赵', attendance: '到课' }
    ]
  })

  assert.equal(rows.length, 5)
  assert.deepEqual(rows.find((row) => row.studentId === '5'), {
    id: '5',
    lessonId: 248,
    studentId: '5',
    studentName: '小红',
    attendance: '未标记',
    rosterSource: 'CLASS_ROSTER',
    isTemporary: false,
    version: 0,
    attendanceVersion: 0
  })
})

test('allows archive preparation only for processing lessons', () => {
  assert.deepEqual(lessonArchiveGuard('PROCESSING'), {
    status: 'PROCESSING',
    action: 'PROCEED',
    message: ''
  })
})

test('marks pending lessons for one automatic processing transition', () => {
  assert.deepEqual(lessonArchiveGuard('待处理'), {
    status: 'PENDING',
    action: 'START_PROCESSING',
    message: ''
  })
})

test('blocks exception and completed lessons with contextual messages', () => {
  assert.equal(lessonArchiveGuard('EXCEPTION').message, '请先恢复异常课次')
  assert.equal(lessonArchiveGuard('COMPLETED').message, '课次已完成，无需重复归档')
})

test('treats completed lesson statuses as an archive terminal state', () => {
  assert.equal(isLessonArchiveComplete('COMPLETED'), true)
  assert.equal(isLessonArchiveComplete('已完成'), true)
  assert.equal(isLessonArchiveComplete('PROCESSING'), false)
})

test('closes the archive run and exits after archive succeeds', async () => {
  const events = []
  const result = await finishArchiveAndExit({
    archive: async () => {
      events.push('archive')
      return true
    },
    close: () => events.push('close'),
    exit: () => events.push('back')
  })

  assert.equal(result, true)
  assert.deepEqual(events, ['archive', 'close', 'back'])
})

test('stays in the workspace when archive validation fails', async () => {
  const events = []
  const result = await finishArchiveAndExit({
    archive: async () => false,
    close: () => events.push('close'),
    exit: () => events.push('back')
  })

  assert.equal(result, false)
  assert.deepEqual(events, [])
})

test('marks student delivery ready without requiring manual confirmations', () => {
  assert.deepEqual(studentDeliveryReadiness({
    artworkReady: true,
    record: '今天完成了构图练习',
    recordStatus: 'SAVED',
    comment: '孩子今天很专注，颜色搭配很有想法。',
    commentStatus: 'SAVED',
    commentJobStatus: 'SUCCEEDED'
  }), { ready: true, failures: [] })
})

test('does not require optional classroom records or personal feedback', () => {
  assert.deepEqual(studentDeliveryReadiness({
    artworkReady: false,
    record: '',
    comment: '已有课评',
    commentStatus: 'SAVED'
  }), {
    ready: false,
    failures: ['作品待准备']
  })
})

test('keeps saving and asynchronous failures from being reported as complete', () => {
  assert.equal(studentDeliveryReadiness({
    artworkReady: true,
    record: '课堂记录',
    recordStatus: 'SAVING',
    comment: '家长课评',
    commentStatus: 'SAVED',
    commentJobStatus: 'RUNNING'
  }).ready, false)
  assert.deepEqual(studentDeliveryReadiness({
    artworkReady: true,
    record: '课堂记录',
    recordStatus: 'ERROR',
    comment: '家长课评',
    commentStatus: 'SAVED',
    commentJobStatus: 'SUCCEEDED'
  }).failures, ['课堂记录保存失败'])
  assert.deepEqual(studentDeliveryReadiness({
    artworkReady: true,
    record: '课堂记录',
    recordStatus: 'CONFIRMING',
    comment: '家长课评',
    commentStatus: 'SAVED',
    commentJobStatus: 'SUCCEEDED'
  }).failures, ['课堂记录保存中'])
})

test('reports a feedback generation failure even before content exists', () => {
  assert.deepEqual(studentDeliveryReadiness({
    artworkReady: true,
    record: '课堂记录',
    recordStatus: 'SAVED',
    comment: '',
    commentStatus: 'SAVED',
    commentJobStatus: 'FAILED'
  }), {
    ready: false,
    failures: ['课评生成失败']
  })
})

test('uses the send checklist when a completed lesson has no old notification tasks', () => {
  const result = parentTouchHistoryFor({
    fallbackItem: { status: '待创建', sentCount: 0, detail: '' },
    lessonId: 17,
    checklistLessonId: 17,
    checklistStudents: [
      { studentId: 101, checked: true },
      { studentId: 102, checked: true }
    ],
    attendingStudentIds: [101, 102]
  })

  assert.deepEqual(result, {
    status: '已发送',
    sentCount: 2,
    detail: '2/2 已发送'
  })
})

test('keeps the legacy notification-task status when the checklist is incomplete', () => {
  const fallback = { status: '待创建', sentCount: 0, detail: '' }

  const result = parentTouchHistoryFor({
    fallbackItem: fallback,
    lessonId: 17,
    checklistLessonId: 17,
    checklistStudents: [{ studentId: 101, checked: true }, { studentId: 102, checked: false }],
    attendingStudentIds: [101, 102]
  })

  assert.strictEqual(result, fallback)
})

test('maps canceled no-attendance lessons and exempted wheat traces', () => {
  const mappedLesson = mapLesson({
    id: '301',
    status: 'CANCELED',
    canceledAt: '2026-11-30T10:00:00Z',
    cancelReason: '全员请假顺延'
  })
  assert.equal(mappedLesson.status, '无人到课')
  assert.equal(mappedLesson.archived, true)
  assert.equal(mappedLesson.archiveStatus, 'FORMAL')
  assert.equal(mappedLesson.cancelReason, '全员请假顺延')
  assert.equal(toApiLessonStatus('无人到课'), 'CANCELED')

  const mappedWheat = mapWheat({ id: '99', lessonId: '301', status: 'NOT_REQUIRED' })
  assert.equal(mappedWheat.status, '免确认')
})

test('detects all-absent attendance and no-attendance closure guards', () => {
  assert.equal(isAllStudentsAbsent([]), false)
  assert.equal(isAllStudentsAbsent([{ attendance: '请假' }, { attendance: '未标记' }]), false)
  assert.equal(isAllStudentsAbsent([{ attendance: '到课' }, { attendance: '请假' }]), false)
  assert.equal(isAllStudentsAbsent([{ attendance: '请假' }, { attendance: '旷课' }]), true)

  assert.equal(isLessonNoAttendanceClosed('CANCELED'), true)
  assert.equal(isLessonNoAttendanceClosed('无人到课'), true)
  assert.equal(isLessonClosed('CANCELED'), true)
  assert.equal(isLessonClosed('已完成'), true)
  assert.equal(isLessonArchiveComplete('CANCELED'), false)

  assert.deepEqual(lessonArchiveGuard('无人到课'), {
    status: 'CANCELED',
    action: 'BLOCK',
    message: '课次已按无人到课归档，无需重复操作'
  })
})

test('excludes no-attendance lessons from completion rate denominator in supervision stats', () => {
  const stats = summarizeSupervisionStats([
    { status: '已完成', review: { status: '已评分', score: 9 } },
    { status: '处理中', review: null },
    { status: '无人到课', review: null }
  ])
  assert.equal(stats.total, 3)
  assert.equal(stats.deliverableTotal, 2)
  assert.equal(stats.noAttendance, 1)
  assert.equal(stats.completed, 1)
  assert.equal(stats.working, 1)
  assert.equal(stats.pendingReview, 0)
  assert.equal(stats.completionRate, 50)
  assert.equal(stats.averageScore, 9)

  const allCanceledStats = summarizeSupervisionStats([{ status: '无人到课', review: null }])
  assert.equal(allCanceledStats.deliverableTotal, 0)
  assert.equal(allCanceledStats.noAttendance, 1)
  assert.equal(allCanceledStats.completionRate, 0)
})

test('builds supervision daily series, score distribution and teacher ranking', () => {
  const lessons = [
    { dateValue: '2026-12-01', teacher: '林老师', status: '已完成', review: { status: '已评分', score: 9.5 } },
    { dateValue: '2026-12-01', teacher: '张老师', status: '处理中', review: null },
    { dateValue: '2026-12-02', teacher: '林老师', status: '无人到课', review: null },
    { dateValue: '2026-12-03', teacher: '林老师', status: '已完成', review: { status: '待评分', score: null } },
    { dateValue: '2026-12-03', teacher: '王老师', status: '已完成', review: { status: '已评分', score: 7.5 } }
  ]

  // 验证每日趋势序列：无应交付课次的日期（如 12-02 仅无人到课）完成率记为 null。
  const daily = buildSupervisionDailySeries(lessons, '2026-12-01', '2026-12-03')
  assert.equal(daily.length, 3)
  assert.equal(daily[0].shortDate, '12-01')
  assert.equal(daily[0].completionRateValue, 50)
  assert.equal(daily[0].averageScore, 9.5)
  assert.equal(daily[1].noAttendance, 1)
  assert.equal(daily[1].completionRateValue, null)
  assert.equal(daily[2].completionRateValue, 100)
  assert.equal(daily[2].pendingReview, 1)

  // 验证质量评分区间直方图分桶。
  const buckets = buildSupervisionScoreDistribution(lessons)
  const bucketMap = Object.fromEntries(buckets.map((item) => [item.key, item.count]))
  assert.deepEqual(bucketMap, {
    excellent: 1,
    good: 1,
    fair: 0,
    low: 0,
    pending: 1
  })

  // 验证老师排行：包含管理员过滤及课次缺失老师兜底合并。
  const ranking = buildSupervisionTeacherRanking(
    [
      { id: '1', name: '张老师', role: '老师' },
      { id: '2', name: '林老师', role: '老师' },
      { id: '3', name: '教务主管', role: '管理员' }
    ],
    lessons
  )
  assert.equal(ranking.length, 3)
  assert.equal(ranking[0].teacher.name, '林老师')
  assert.equal(ranking[0].deliverableTotal, 2)
  assert.equal(ranking.some((item) => item.teacher.name === '王老师'), true)
  assert.equal(ranking.some((item) => item.teacher.name === '教务主管'), false)
})

test('resolves single-lesson course name and teacher effect title without class package category', () => {
  // 同时填写单节课程名称和关联课程资料时，优先取手填的单节课程名称，绝不使用课包名称。
  assert.equal(
    resolveSingleLessonCourseName({
      lesson: {
        courseCategoryName: '西盛梦地美术课',
        courseTitle: '《微光小筑》',
        topic: '奇异世界的旅行'
      }
    }),
    '奇异世界的旅行'
  )
  assert.equal(
    resolveTeacherEffectDefaultTitle({
      lesson: {
        dateValue: '2026-11-29',
        className: '詹詹周日探索9:00-11:00',
        courseCategoryName: '西盛梦地美术课',
        courseTitle: '《微光小筑》',
        topic: '奇异世界的旅行',
        teacher: '詹詹老师',
        time: '09:00'
      }
    }),
    '2026-11-29《詹詹周日探索9:00-11:00--奇异世界的旅行》詹詹老师 09:00'
  )

  // 未手填单节课程名称但关联了课程资料时，使用课程资料名称。
  assert.equal(
    resolveTeacherEffectDefaultTitle({
      lesson: {
        dateValue: '2026-11-29',
        className: '詹詹周日探索9:00-11:00',
        courseCategoryName: '西盛梦地美术课',
        courseTitle: '《微光小筑》',
        topic: '',
        teacher: '詹詹老师',
        time: '09:00'
      }
    }),
    '2026-11-29《詹詹周日探索9:00-11:00--《微光小筑》》詹詹老师 09:00'
  )

  // 两者都为空时（仅有课包名），单节课程名称为空，且课效长图标题不再回退拼接课包名称。
  assert.equal(
    resolveSingleLessonCourseName({
      lesson: {
        courseCategoryName: '西盛梦地美术课',
        courseTitle: '',
        topic: '   '
      }
    }),
    ''
  )
  assert.equal(
    resolveTeacherEffectDefaultTitle({
      lesson: {
        dateValue: '2026-11-29',
        className: '詹詹周日探索9:00-11:00',
        courseCategoryName: '西盛梦地美术课',
        teacher: '詹詹老师',
        time: '09:00'
      }
    }),
    '2026-11-29《詹詹周日探索9:00-11:00》詹詹老师 09:00'
  )
})

test('maps course categories separately from single-lesson courses on classes and lessons', () => {
  const category = mapCourseCategory({
    id: '9007199254740993',
    name: '综合视觉素养课（美术）',
    status: 'ENABLED',
    activeClassCount: 4,
    version: 2
  })
  assert.equal(category.id, '9007199254740993')
  assert.equal(category.name, '综合视觉素养课（美术）')
  assert.equal(category.status, '启用')
  assert.equal(category.activeClassCount, 4)

  const mappedClass = mapClass({
    id: '11',
    name: '周六上午班',
    courseCategoryId: '9007199254740993',
    courseCategoryName: '综合视觉素养课（美术）',
    status: 'ACTIVE',
    studentIds: ['1']
  })
  assert.equal(mappedClass.courseCategoryId, '9007199254740993')
  assert.equal(mappedClass.courseCategoryName, '综合视觉素养课（美术）')
  assert.equal(mappedClass.courseId, undefined)

  const mappedCourse = mapCourse({
    id: '55',
    title: '《微光小筑》',
    ageRange: '6-8岁',
    lessonCount: 6,
    externalLinkCount: 2,
    status: 'ENABLED'
  })
  assert.equal(mappedCourse.title, '《微光小筑》')
  assert.equal(mappedCourse.lessonCount, 6)

  const mappedLesson = mapLesson({
    id: '302',
    courseCategoryId: '9007199254740993',
    courseCategoryName: '综合视觉素养课（美术）',
    courseId: null,
    courseTitle: null,
    topic: '',
    status: 'PROCESSING'
  })
  assert.equal(mappedLesson.courseCategoryId, '9007199254740993')
  assert.equal(mappedLesson.courseCategoryName, '综合视觉素养课（美术）')
  assert.equal(mappedLesson.courseId, null)
  assert.equal(mappedLesson.courseTitle, '')
})

test('maps temporary attendance flag, pending auto-republish share state, and invalidated cloud batch', () => {
  const tempAttendance = mapAttendance({
    id: '101',
    lessonId: '202',
    studentId: '303',
    studentName: '临时生',
    status: 'ATTENDED',
    rosterSource: 'TEMPORARY',
    temporary: true,
    version: 1
  })
  assert.equal(tempAttendance.attendance, '到课')
  assert.equal(tempAttendance.rosterSource, 'TEMPORARY')
  assert.equal(tempAttendance.isTemporary, true)

  const regularAttendance = mapAttendance({
    id: '102',
    lessonId: '202',
    studentId: '304',
    studentName: '原班生',
    status: 'ATTENDED',
    version: 1
  })
  assert.equal(regularAttendance.rosterSource, 'CLASS_ROSTER')
  assert.equal(regularAttendance.isTemporary, false)

  const share = mapSharePage({
    id: '401',
    lessonId: '202',
    status: 'REVOKED',
    pendingAutoRepublish: true,
    revokedReason: '出勤名单变更，旧发布展示页已过期，待自动更新发布',
    version: 3
  })
  assert.equal(share.statusCode, 'REVOKED')
  assert.equal(share.pendingAutoRepublish, true)

  const batch = mapCloudArchiveBatch({
    id: '501',
    lessonId: '202',
    status: 'SUCCEEDED',
    rosterInvalidated: true,
    rosterInvalidatedReason: '出勤名单变更，请重新同步网盘',
    version: 2
  })
  assert.equal(batch.rosterInvalidated, true)
  assert.equal(batch.rosterInvalidatedReason, '出勤名单变更，请重新同步网盘')
})

test('builds clickable archive warning items with target step and student IDs', () => {
  const items = buildLessonWarningItems({
    lessonStatus: '处理中',
    hasRoster: true,
    attendanceAllMarked: true,
    allStudentsAbsent: false,
    materialsReady: true,
    homeworkMissing: false,
    hasAttending: true,
    totalFeedbackReady: false,
    totalFeedbackHasContent: false,
    studentFailures: [
      { studentId: 101, studentName: '书屋李昕媛', failures: ['作品待准备'] },
      { studentId: 102, studentName: '书屋王妤苏', failures: ['作品处理失败'] }
    ]
  })

  assert.deepEqual(items.map((item) => ({
    stepIndex: item.stepIndex,
    studentId: item.studentId ?? null,
    label: item.label
  })), [
    { stepIndex: 2, studentId: null, label: '总课评未填写' },
    { stepIndex: 2, studentId: 101, label: '书屋李昕媛 · 作品待准备' },
    { stepIndex: 2, studentId: 102, label: '书屋王妤苏 · 作品处理失败' }
  ])

  const unsavedTotal = buildLessonWarningItems({
    lessonStatus: '处理中',
    hasAttending: true,
    totalFeedbackReady: false,
    totalFeedbackHasContent: true
  })
  assert.equal(unsavedTotal[0].label, '总课评未保存')

  assert.deepEqual(buildLessonWarningItems({ lessonStatus: '无人到课', hasRoster: false }), [])
})
