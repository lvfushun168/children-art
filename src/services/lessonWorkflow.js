import { sameId, toApiLessonStatus } from './mappers.js'
import { dateRangeDays } from '../utils/scheduleCalendar.js'

const lessonStatusLabel = {
  PENDING: '待处理',
  PROCESSING: '处理中',
  EXCEPTION: '异常',
  COMPLETED: '已完成',
  CANCELED: '无人到课'
}

const draftPendingStatuses = new Set(['DIRTY', 'SAVING', 'CONFIRMING'])

/**
 * 汇总学生交付内容的完成条件。
 *
 * 这里刻意不读取“作品确认”或“课评确认”字段。第三步只负责判断内容
 * 是否已经准备好，确认动作由自动保存流程和最终收口保护负责。
 */
export const studentDeliveryReadiness = ({
  artworkReady = false,
  artworkStatus = '',
  record = '',
  recordStatus = 'SAVED',
  comment = '',
  commentStatus = 'SAVED',
  commentJobStatus = ''
} = {}) => {
  const failures = []
  const normalizedArtworkStatus = String(artworkStatus || '').toUpperCase()
  const normalizedRecordStatus = String(recordStatus || 'SAVED').toUpperCase()
  const normalizedCommentStatus = String(commentStatus || 'SAVED').toUpperCase()
  const normalizedCommentJobStatus = String(commentJobStatus || '').toUpperCase()

  if (normalizedArtworkStatus === 'PROCESSING') failures.push('作品处理中')
  else if (normalizedArtworkStatus === 'FAILED') failures.push('作品处理失败')
  else if (!artworkReady) failures.push('作品待准备')

  if (normalizedRecordStatus === 'ERROR' && String(record || '').trim()) failures.push('课堂记录保存失败')
  else if (draftPendingStatuses.has(normalizedRecordStatus)) failures.push('课堂记录保存中')

  if (normalizedCommentJobStatus === 'FAILED' || normalizedCommentJobStatus === 'CANCELED') failures.push('课评生成失败')
  else if (normalizedCommentJobStatus && !['SUCCEEDED', 'COMPLETED'].includes(normalizedCommentJobStatus)) failures.push('课评生成中')
  else if (normalizedCommentStatus === 'ERROR' && String(comment || '').trim()) failures.push('课评保存失败')
  else if (draftPendingStatuses.has(normalizedCommentStatus)) failures.push('课评保存中')

  return { ready: failures.length === 0, failures }
}

/** 以班级名单为基准补齐工作台学生行，避免远端记录暂时缺失时漏显示学生。 */
export const mergeAttendanceWithClassRoster = ({
  attendance = [],
  classStudentIds = [],
  existingRows = [],
  students = [],
  lessonId = null
} = {}) => {
  const rows = Array.isArray(attendance) ? attendance.map((item) => ({ ...item })) : []
  const rowsByStudentId = new Map(rows
    .filter((item) => item?.studentId !== null && item?.studentId !== undefined)
    .map((item) => [String(item.studentId), item]))
  const existingByStudentId = new Map((Array.isArray(existingRows) ? existingRows : [])
    .filter((item) => item?.studentId !== null && item?.studentId !== undefined)
    .map((item) => [String(item.studentId), item]))
  const studentById = new Map((Array.isArray(students) ? students : [])
    .filter((item) => item?.id !== null && item?.id !== undefined)
    .map((item) => [String(item.id), item]))
  const expectedIds = new Set((Array.isArray(classStudentIds) ? classStudentIds : []).map(String))

  // 保留当前工作台已有的正式班级学生，防止刷新响应暂时少一条时出现闪烁或丢失本地内容。
  ;(Array.isArray(existingRows) ? existingRows : [])
    .filter((item) => !item?.isTemporary && item?.studentId !== null && item?.studentId !== undefined)
    .forEach((item) => expectedIds.add(String(item.studentId)))

  expectedIds.forEach((studentId) => {
    if (rowsByStudentId.has(studentId)) return
    const existing = existingByStudentId.get(studentId) || {}
    const student = studentById.get(studentId)
    rows.push({
      ...existing,
      id: existing.id ?? studentId,
      lessonId: existing.lessonId ?? lessonId,
      studentId,
      studentName: existing.studentName || student?.name || '未命名学生',
      attendance: '未标记',
      rosterSource: 'CLASS_ROSTER',
      isTemporary: false,
      version: 0,
      attendanceVersion: 0
    })
  })

  return rows
}

// 汇总课次归档前的前置未完成项，附带目标步骤与学生 ID，供归档页直接定位跳转。
export const buildLessonWarningItems = ({
  lessonStatus = '',
  hasRoster = true,
  attendanceAllMarked = true,
  allStudentsAbsent = false,
  materialsReady = true,
  homeworkMissing = false,
  hasAttending = false,
  totalFeedbackReady = true,
  totalFeedbackHasContent = false,
  studentFailures = []
} = {}) => {
  const items = []
  if (lessonStatus === '无人到课' || toApiLessonStatus(lessonStatus) === 'CANCELED') return items
  if (!hasRoster) {
    items.push({ key: 'no-roster', stepIndex: 1, stepTitle: '课次与出勤', label: '无学生名单' })
  } else if (!attendanceAllMarked) {
    items.push({ key: 'attendance', stepIndex: 1, stepTitle: '课次与出勤', label: '出勤未确认' })
  }
  if (allStudentsAbsent) return items
  if (!materialsReady) {
    items.push({ key: 'materials', stepIndex: 0, stepTitle: '课堂素材', label: '课堂素材待完善' })
  }
  if (homeworkMissing) {
    items.push({ key: 'homework', stepIndex: 3, stepTitle: '课后任务与家长页面', label: '课后任务为空' })
  }
  if (hasAttending && !totalFeedbackReady) {
    items.push({
      key: 'total-feedback',
      stepIndex: 2,
      stepTitle: '学生作品与课评',
      label: totalFeedbackHasContent ? '总课评未保存' : '总课评未填写'
    })
  }
  studentFailures.forEach((entry) => {
    const name = String(entry?.studentName || '学生').trim() || '学生'
    ;(entry?.failures || []).forEach((failure, index) => {
      items.push({
        key: `student-${entry.studentId ?? name}-${index}`,
        stepIndex: 2,
        stepTitle: '学生作品与课评',
        studentId: entry.studentId ?? null,
        label: `${name} · ${failure}`
      })
    })
  })
  return items
}

export const lessonArchiveGuard = (status) => {
  const normalizedStatus = toApiLessonStatus(status)
  if (normalizedStatus === 'PROCESSING') {
    return { status: normalizedStatus, action: 'PROCEED', message: '' }
  }
  if (normalizedStatus === 'PENDING') {
    return { status: normalizedStatus, action: 'START_PROCESSING', message: '' }
  }
  if (normalizedStatus === 'EXCEPTION') {
    return { status: normalizedStatus, action: 'BLOCK', message: '请先恢复异常课次' }
  }
  if (normalizedStatus === 'COMPLETED') {
    return { status: normalizedStatus, action: 'BLOCK', message: '课次已完成，无需重复归档' }
  }
  if (normalizedStatus === 'CANCELED') {
    return { status: normalizedStatus, action: 'BLOCK', message: '课次已按无人到课归档，无需重复操作' }
  }
  return {
    status: normalizedStatus,
    action: 'BLOCK',
    message: `课次当前为“${lessonStatusLabel[normalizedStatus] || normalizedStatus || '未知'}”，暂不能归档`
  }
}

/** 判断课次是否处于常规已完成状态 */
export const isLessonArchiveComplete = (status) => toApiLessonStatus(status) === 'COMPLETED'

/** 判断课次是否处于“无人到课”终态 */
export const isLessonNoAttendanceClosed = (status) => toApiLessonStatus(status) === 'CANCELED'

/** 判断课次是否已结束（常规完成或无人到课） */
export const isLessonClosed = (status) => ['COMPLETED', 'CANCELED'].includes(toApiLessonStatus(status))

/** 判断点名名单是否已全部标记且无一人到课 */
export const isAllStudentsAbsent = (rows = []) => {
  if (!Array.isArray(rows) || !rows.length) return false
  return rows.every((row) => row?.attendance && row.attendance !== '未标记' && row.attendance !== '到课')
}

/** 汇总督导课次指标，计算完成率时将“无人到课”课次从应交付分母中剔除 */
export const summarizeSupervisionStats = (lessons = []) => {
  const list = Array.isArray(lessons) ? lessons : []
  const noAttendance = list.filter((lesson) => lesson?.status === '无人到课').length
  const deliverable = list.filter((lesson) => lesson?.status !== '无人到课')
  const completed = deliverable.filter((lesson) => lesson?.status === '已完成')
  const scores = completed
    .map((lesson) => lesson?.review?.score)
    .filter((score) => score !== null && score !== undefined && Number.isFinite(Number(score)))
    .map(Number)
  return {
    total: list.length,
    deliverableTotal: deliverable.length,
    noAttendance,
    completed: completed.length,
    working: deliverable.filter((lesson) => ['待处理', '处理中'].includes(lesson?.status)).length,
    exception: deliverable.filter((lesson) => lesson?.status === '异常').length,
    pendingReview: completed.filter((lesson) => lesson?.review?.status !== '已评分').length,
    averageScore: scores.length ? Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10 : null,
    completionRate: deliverable.length ? Math.round((completed.length / deliverable.length) * 100) : 0
  }
}

/** 按日期范围生成教管看板每日趋势序列，空排课日期完成率记为 null 以便折线图平滑衔接 */
export const buildSupervisionDailySeries = (lessons = [], dateFrom = '', dateTo = '') => {
  const list = Array.isArray(lessons) ? lessons : []
  const days = dateRangeDays(dateFrom, dateTo)
  const grouped = new Map()
  list.forEach((lesson) => {
    const key = String(lesson?.dateValue || '')
    if (!key) return
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(lesson)
  })
  return days.map((dateValue) => {
    const dayLessons = grouped.get(dateValue) || []
    const stats = summarizeSupervisionStats(dayLessons)
    return {
      dateValue,
      shortDate: dateValue.slice(5),
      ...stats,
      completionRateValue: stats.deliverableTotal ? stats.completionRate : null
    }
  })
}

/** 统计已完成课次的质量评分区间分布，供直方图展示 */
export const buildSupervisionScoreDistribution = (lessons = []) => {
  const buckets = [
    { key: 'excellent', label: '9-10 分', count: 0, tone: 'primary' },
    { key: 'good', label: '7-8 分', count: 0, tone: 'success' },
    { key: 'fair', label: '5-6 分', count: 0, tone: 'warning' },
    { key: 'low', label: '0-4 分', count: 0, tone: 'danger' },
    { key: 'pending', label: '待评分', count: 0, tone: 'muted' }
  ]
  const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]))
  const list = Array.isArray(lessons) ? lessons : []
  list.forEach((lesson) => {
    if (lesson?.status !== '已完成') return
    const rawScore = lesson?.review?.score
    const reviewed = lesson?.review?.status === '已评分'
      && rawScore !== null
      && rawScore !== undefined
      && Number.isFinite(Number(rawScore))
    if (!reviewed) {
      byKey.get('pending').count += 1
      return
    }
    const score = Number(rawScore)
    if (score >= 9) byKey.get('excellent').count += 1
    else if (score >= 7) byKey.get('good').count += 1
    else if (score >= 5) byKey.get('fair').count += 1
    else byKey.get('low').count += 1
  })
  return buckets
}

/** 汇总老师在当前统计集合下的课次交付与评分排行 */
export const buildSupervisionTeacherRanking = (teachers = [], lessons = []) => {
  const teacherMap = new Map()
  ;(Array.isArray(teachers) ? teachers : [])
    .filter((teacher) => teacher && teacher.role !== '管理员')
    .forEach((teacher) => {
      const name = String(teacher.name || '').trim()
      if (!name) return
      teacherMap.set(name, { teacher, lessons: [] })
    })

  ;(Array.isArray(lessons) ? lessons : []).forEach((lesson) => {
    const name = String(lesson?.teacher || '').trim()
    if (!name) return
    if (!teacherMap.has(name)) {
      teacherMap.set(name, {
        teacher: { id: lesson?.teacherId || `teacher-${name}`, name, role: '老师' },
        lessons: []
      })
    }
    teacherMap.get(name).lessons.push(lesson)
  })

  return [...teacherMap.values()]
    .map(({ teacher, lessons: teacherLessons }) => ({
      teacher,
      lessons: teacherLessons,
      ...summarizeSupervisionStats(teacherLessons)
    }))
    .sort((left, right) =>
      right.deliverableTotal - left.deliverableTotal
      || right.total - left.total
      || right.completionRate - left.completionRate
      || String(left.teacher?.name || '').localeCompare(String(right.teacher?.name || ''), 'zh-CN')
    )
}

/**
 * 为已完成课次恢复家长发送记录展示状态。
 *
 * 新流程使用逐学生发送确认记录，历史课次可能仍只有旧的通知任务记录。
 * 只有确认记录覆盖全部到课学生时才覆盖旧记录，避免影响历史数据回显。
 */
export const parentTouchHistoryFor = ({
  fallbackItem = {},
  lessonId,
  checklistLessonId,
  checklistStudents = [],
  attendingStudentIds = []
} = {}) => {
  if (!sameId(lessonId, checklistLessonId)) return fallbackItem
  const attendingIds = (Array.isArray(attendingStudentIds) ? attendingStudentIds : [])
    .filter((studentId) => studentId !== null && studentId !== undefined)
  if (!attendingIds.length) return fallbackItem
  const checkedIds = new Set((Array.isArray(checklistStudents) ? checklistStudents : [])
    .filter((student) => student?.checked)
    .map((student) => String(student.studentId ?? '')))
  if (!attendingIds.every((studentId) => checkedIds.has(String(studentId)))) return fallbackItem
  const confirmedCount = attendingIds.length
  return {
    ...fallbackItem,
    status: '已发送',
    sentCount: confirmedCount,
    detail: `${confirmedCount}/${confirmedCount} 已发送`
  }
}

export const finishArchiveAndExit = async ({ archive, close, exit }) => {
  const finished = await archive()
  if (finished !== true) return false

  close?.()
  exit()
  return true
}

/**
 * 解析单节课程名称。
 *
 * 优先使用课次手填的单节课程名称（lesson.topic），其次关联的课程资料标题，
 * 绝不回退班级关联课包名称（courseCategoryName）。
 */
export const resolveSingleLessonCourseName = ({
  lesson = {},
  courseTitle = ''
} = {}) => {
  return String(
    lesson.topic
    || courseTitle
    || lesson.courseTitle
    || ''
  ).trim()
}

/**
 * 解析老师课效长图默认标题。
 *
 * 仅使用单节课程名称（手填单节课程名或课程资料标题），未填写时不拼接课包名称。
 */
export const resolveTeacherEffectDefaultTitle = ({
  lesson = {},
  className = '',
  courseTitle = '',
  teacherName = ''
} = {}) => {
  const date = String(lesson.dateValue || lesson.date || '').trim()
  const resolvedClassName = String(className || lesson.className || '未命名班级').trim() || '未命名班级'
  const resolvedCourse = resolveSingleLessonCourseName({ lesson, courseTitle })
  const resolvedTeacher = String(teacherName || lesson.teacher || lesson.teacherName || '未命名老师').trim() || '未命名老师'
  const time = String(lesson.time || lesson.startTime || '').trim()
  const bracketTitle = resolvedCourse ? `${resolvedClassName}--${resolvedCourse}` : resolvedClassName
  return `${date}《${bracketTitle}》${resolvedTeacher}${time ? ` ${time}` : ''}`.trim()
}
