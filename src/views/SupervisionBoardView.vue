<script setup>
import { computed, reactive, ref, watch } from 'vue'
import AdaptiveSelect from '../components/common/AdaptiveSelect.vue'
import AppDatePicker from '../components/common/AppDatePicker.vue'
import AppIcon from '../components/common/AppIcon.vue'
import AppStatusTag from '../components/common/AppStatusTag.vue'
import EChartCanvas from '../components/common/EChartCanvas.vue'
import PageHead from '../components/layout/PageHead.vue'
import {
  buildSupervisionDailySeries,
  buildSupervisionScoreDistribution,
  buildSupervisionTeacherRanking,
  summarizeSupervisionStats
} from '../services/lessonWorkflow.js'
import { sameId } from '../services/mappers'
import { baseChartTooltip, withAlpha } from '../utils/chartTheme.js'
import { addDaysValue, startOfMonthValue, toDateValue } from '../utils/scheduleCalendar.js'

const props = defineProps({
  state: {
    type: Object,
    required: true
  },
  groupLabel: {
    type: String,
    default: ''
  }
})

defineEmits(['backToGroup'])

const todayValue = toDateValue(new Date())
const activeTab = ref('today')
const selectedDate = ref(props.state.latestLessonDate || todayValue)
const dateManuallyPicked = ref(false)
const selectedTeacherName = ref('')
const trendPreset = ref('7d')
const trendTeacherName = ref('all')
const reviewFilter = ref('all')
const activeLessonId = ref(null)
const reviewStage = ref('list')
const lessonDrafts = reactive({})

const teacherOptions = computed(() =>
  (props.state.teachers || []).filter((teacher) => teacher.role !== '管理员')
)
const isListStage = computed(() => activeTab.value !== 'reviews' || reviewStage.value === 'list')

watch(() => props.state.latestLessonDate, (value) => {
  if (!dateManuallyPicked.value && value && selectedDate.value !== value) {
    selectedDate.value = value
  }
}, { immediate: true })

// 计算趋势周期的起止日期：支持近7天、近30天和本月。
const trendRange = computed(() => {
  const anchor = todayValue
  if (trendPreset.value === '30d') {
    return { dateFrom: addDaysValue(anchor, -29), dateTo: anchor }
  }
  if (trendPreset.value === 'month') {
    return { dateFrom: startOfMonthValue(anchor), dateTo: anchor }
  }
  return { dateFrom: addDaysValue(anchor, -6), dateTo: anchor }
})

// 按当前选择的日期与趋势周期按需补齐后端教管记录。
const ensureSupervisionCoverage = (dateFrom, dateTo) => {
  if (typeof props.state.loadSupervisionData !== 'function' || !dateFrom || !dateTo) return
  void props.state.loadSupervisionData({ dateFrom, dateTo }).catch(() => {
    // 错误提示由 shell 统一接管。
  })
}

watch(selectedDate, (value) => {
  activeLessonId.value = null
  reviewStage.value = 'list'
  selectedTeacherName.value = ''
  if (value) {
    ensureSupervisionCoverage(addDaysValue(value, -7), addDaysValue(value, 7))
  }
}, { immediate: true })

watch([activeTab, trendRange], ([tab, range]) => {
  if (tab === 'trends' && range?.dateFrom && range?.dateTo) {
    ensureSupervisionCoverage(range.dateFrom, range.dateTo)
  }
}, { immediate: true })

const statusOrder = {
  异常: 0,
  待处理: 1,
  处理中: 2,
  已完成: 3,
  无人到课: 4
}

const scoreDraftFor = (lesson) => {
  if (!lessonDrafts[lesson.lessonId]) {
    lessonDrafts[lesson.lessonId] = {
      score: lesson.review?.score ?? 8,
      comment: lesson.review?.comment || ''
    }
  }
  return lessonDrafts[lesson.lessonId]
}

const allSupervisionLessons = computed(() => props.state.supervisionLessonRecords || [])

// 找出最近一次有排课的日期，方便当日无课时一键跳转。
const latestAvailableDate = computed(() => {
  const dates = [...new Set(allSupervisionLessons.value.map((item) => item.dateValue).filter(Boolean))].sort()
  return dates.filter((date) => date !== selectedDate.value).at(-1) || ''
})

const todayLessons = computed(() =>
  allSupervisionLessons.value
    .filter((lesson) => lesson.dateValue === selectedDate.value)
    .sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || String(a.time || '').localeCompare(String(b.time || '')))
)

const todayStats = computed(() => summarizeSupervisionStats(todayLessons.value))

// 当日仅展示有课的老师，避免无课老师空卡铺满屏幕。
const activeDayTeachers = computed(() =>
  buildSupervisionTeacherRanking(teacherOptions.value, todayLessons.value)
    .filter((item) => item.total > 0)
)

const visibleTodayLessons = computed(() => {
  if (!selectedTeacherName.value) return todayLessons.value
  return todayLessons.value.filter((lesson) => lesson.teacher === selectedTeacherName.value)
})

const teacherStatusTags = (item) => [
  item.working ? { label: `${item.working} 处理中`, tone: 'working' } : null,
  item.exception ? { label: `${item.exception} 异常`, tone: 'danger' } : null,
  item.pendingReview ? { label: `${item.pendingReview} 待评分`, tone: 'accent' } : null,
  item.noAttendance ? { label: `${item.noAttendance} 无人到课`, tone: 'muted' } : null
].filter(Boolean)

// 周期趋势筛选后的数据集。
const trendWindowLessons = computed(() => {
  const { dateFrom, dateTo } = trendRange.value
  return allSupervisionLessons.value.filter((lesson) => {
    const dateValue = lesson.dateValue || ''
    if (!dateValue || dateValue < dateFrom || dateValue > dateTo) return false
    if (trendTeacherName.value !== 'all' && lesson.teacher !== trendTeacherName.value) return false
    return true
  })
})

const trendStats = computed(() => summarizeSupervisionStats(trendWindowLessons.value))

const trendDailySeries = computed(() =>
  buildSupervisionDailySeries(trendWindowLessons.value, trendRange.value.dateFrom, trendRange.value.dateTo)
)

const trendScoreDistribution = computed(() =>
  buildSupervisionScoreDistribution(trendWindowLessons.value)
)

// 趋势图与明细仅统计周期内有排课的老师，保持坐标与列表紧凑可读。
const trendActiveTeachers = computed(() =>
  buildSupervisionTeacherRanking(teacherOptions.value, allSupervisionLessons.value.filter((lesson) => {
    const dateValue = lesson.dateValue || ''
    return dateValue >= trendRange.value.dateFrom && dateValue <= trendRange.value.dateTo
  })).filter((item) => item.total > 0)
)

const trendTeacherSelectOptions = computed(() => {
  const names = new Set(teacherOptions.value.map((teacher) => teacher.name).filter(Boolean))
  allSupervisionLessons.value.forEach((lesson) => {
    if (lesson.teacher) names.add(lesson.teacher)
  })
  return [
    { value: 'all', label: '全部老师' },
    ...[...names].sort((a, b) => a.localeCompare(b, 'zh-CN')).map((name) => ({ value: name, label: name }))
  ]
})

const reviewLessons = computed(() =>
  allSupervisionLessons.value
    .filter((lesson) => lesson.lessonId && lesson.status === '已完成')
    .sort((a, b) => {
      const pendingOrder = Number(a.review?.status === '已评分') - Number(b.review?.status === '已评分')
      return pendingOrder || String(b.dateValue || '').localeCompare(String(a.dateValue || '')) || String(b.time || '').localeCompare(String(a.time || ''))
    })
)

const pendingReviewLessons = computed(() =>
  reviewLessons.value.filter((lesson) => lesson.review?.status !== '已评分')
)

const visibleReviewLessons = computed(() =>
  reviewFilter.value === 'pending' ? pendingReviewLessons.value : reviewLessons.value
)

const activeLesson = computed(() =>
  reviewLessons.value.find((lesson) => sameId(lesson.lessonId, activeLessonId.value)) || null
)

watch(reviewLessons, (lessons) => {
  if (!lessons.some((lesson) => sameId(lesson.lessonId, activeLessonId.value))) {
    activeLessonId.value = null
    reviewStage.value = 'list'
  }
}, { immediate: true })

const checkpointsFor = (lesson) => [
  { label: '资料', done: lesson.status === '已完成' || (lesson.materials?.length || 0) > 0 },
  { label: '作品', done: lesson.status === '已完成' || Number(lesson.worksCount || 0) > 0 },
  { label: '课评', done: lesson.status === '已完成' || lesson.totalFeedbackReady || Boolean(String(lesson.totalFeedback || '').trim()) },
  { label: '展示', done: lesson.status === '已完成' || Number(lesson.shareReadyCount || 0) > 0 },
  { label: '归档', done: lesson.status === '已完成' || Number(lesson.archivedCount || 0) > 0 },
  { label: '小麦', done: lesson.wheatStatus === '已确认' || lesson.wheatStatus === '已免除' }
]

const lessonLeadLabel = (lesson) => lesson.time || (lesson.dateValue ? lesson.dateValue.slice(5) : lesson.date || '')

const submitLessonReview = (lesson) => {
  const draft = scoreDraftFor(lesson)
  props.state.saveQualityReview({
    lessonId: lesson.lessonId,
    score: draft.score,
    comment: draft.comment
  })
}

const setLessonScore = (lesson, score) => {
  if (lesson.status !== '已完成') return
  scoreDraftFor(lesson).score = score
}

const stepSelectedDate = (offset) => {
  if (!selectedDate.value) return
  dateManuallyPicked.value = true
  selectedDate.value = addDaysValue(selectedDate.value, offset)
}

const handlePickDate = (value) => {
  dateManuallyPicked.value = true
  selectedDate.value = value || todayValue
}

const jumpToDate = (value) => {
  if (!value) return
  dateManuallyPicked.value = true
  selectedDate.value = value
}

const switchTab = (tab) => {
  activeTab.value = tab
  activeLessonId.value = null
  reviewStage.value = 'list'
}

const openReviewLesson = (lesson) => {
  activeTab.value = 'reviews'
  activeLessonId.value = lesson.lessonId
  reviewStage.value = 'review'
}

const backToReviewList = () => {
  activeLessonId.value = null
  reviewStage.value = 'list'
}

const toggleTeacherSelection = (teacherName) => {
  selectedTeacherName.value = selectedTeacherName.value === teacherName ? '' : teacherName
}

const toggleTrendTeacher = (teacherName) => {
  trendTeacherName.value = trendTeacherName.value === teacherName ? 'all' : teacherName
}

// 今日老师交付对比柱状图配置。
const todayTeacherChartOption = computed(() => {
  const rows = activeDayTeachers.value.slice(0, 10)
  return (palette) => ({
    animationDuration: 360,
    tooltip: {
      ...baseChartTooltip(palette),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params) => {
        const idx = params?.[0]?.dataIndex ?? 0
        const item = rows[idx]
        if (!item) return ''
        const scoreText = item.averageScore === null ? '—' : `${item.averageScore} 分`
        return [
          `<strong>${item.teacher.name}</strong>`,
          `完成 ${item.completed}/${item.deliverableTotal} 节（${item.completionRate}%）`,
          `处理中 ${item.working} · 异常 ${item.exception} · 均分 ${scoreText}`
        ].join('<br/>')
      }
    },
    legend: {
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 10,
      icon: 'roundRect',
      textStyle: { color: palette.muted, fontSize: 12 }
    },
    grid: { left: 8, right: 12, top: 34, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: rows.map((item) => item.teacher.name),
      axisLine: { lineStyle: { color: palette.borderSoft } },
      axisTick: { show: false },
      axisLabel: { color: palette.text, fontSize: 12, interval: 0 }
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: { lineStyle: { color: palette.borderSoft, type: 'dashed' } },
      axisLabel: { color: palette.muted, fontSize: 11 }
    },
    series: [
      {
        name: '已完成',
        type: 'bar',
        stack: 'today',
        barMaxWidth: 34,
        itemStyle: { color: palette.primary },
        data: rows.map((item) => item.completed)
      },
      {
        name: '处理中',
        type: 'bar',
        stack: 'today',
        barMaxWidth: 34,
        itemStyle: { color: palette.working },
        data: rows.map((item) => item.working)
      },
      {
        name: '异常',
        type: 'bar',
        stack: 'today',
        barMaxWidth: 34,
        itemStyle: { color: palette.danger },
        data: rows.map((item) => item.exception)
      },
      {
        name: '无人到课',
        type: 'bar',
        stack: 'today',
        barMaxWidth: 34,
        itemStyle: { color: palette.neutral, borderRadius: [4, 4, 0, 0] },
        data: rows.map((item) => item.noAttendance)
      }
    ]
  })
})

// 今日状态分布环形图配置。
const todayStatusDonutOption = computed(() => {
  const stats = todayStats.value
  return (palette) => ({
    animationDuration: 360,
    tooltip: {
      ...baseChartTooltip(palette),
      trigger: 'item',
      formatter: '{b}：{c} 节（{d}%）'
    },
    legend: {
      bottom: 0,
      left: 'center',
      itemWidth: 10,
      itemHeight: 10,
      icon: 'circle',
      textStyle: { color: palette.muted, fontSize: 12 }
    },
    series: [
      {
        name: '当日状态',
        type: 'pie',
        radius: ['54%', '76%'],
        center: ['50%', '43%'],
        avoidLabelOverlap: true,
        itemStyle: {
          borderColor: palette.surface,
          borderWidth: 2,
          borderRadius: 4
        },
        label: {
          show: true,
          position: 'center',
          formatter: () => `${stats.completionRate}%\n{sub|完成率}`,
          fontSize: 22,
          fontWeight: 800,
          color: palette.heading,
          lineHeight: 24,
          rich: {
            sub: { fontSize: 11, fontWeight: 600, color: palette.muted, lineHeight: 18 }
          }
        },
        data: [
          { value: stats.completed, name: '已完成', itemStyle: { color: palette.primary } },
          { value: stats.working, name: '处理中', itemStyle: { color: palette.working } },
          { value: stats.exception, name: '异常', itemStyle: { color: palette.danger } },
          { value: stats.noAttendance, name: '无人到课', itemStyle: { color: palette.neutral } }
        ]
      }
    ]
  })
})

// 周期趋势折线图配置：去掉坐标轴名称避免与右上角图例重叠。
const trendLineChartOption = computed(() => {
  const series = trendDailySeries.value
  const dense = series.length > 14
  return (palette) => ({
    animationDuration: 420,
    tooltip: {
      ...baseChartTooltip(palette),
      trigger: 'axis',
      formatter: (params) => {
        const idx = params?.[0]?.dataIndex ?? 0
        const day = series[idx]
        if (!day) return ''
        const rateText = day.deliverableTotal ? `${day.completionRate}%` : '无排课'
        const scoreText = day.averageScore === null ? '—' : `${day.averageScore} 分`
        return [
          `<strong>${day.dateValue}</strong>`,
          `完成 ${day.completed}/${day.deliverableTotal} 节 · 完成率 ${rateText}`,
          `质量均分 ${scoreText}`
        ].join('<br/>')
      }
    },
    legend: {
      top: 0,
      right: 0,
      itemWidth: 14,
      itemHeight: 8,
      textStyle: { color: palette.muted, fontSize: 12 }
    },
    grid: { left: 8, right: 8, top: 38, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: series.map((day) => day.shortDate),
      axisLine: { lineStyle: { color: palette.borderSoft } },
      axisTick: { show: false },
      axisLabel: { color: palette.muted, fontSize: 11, interval: dense ? 2 : 0 }
    },
    yAxis: [
      {
        type: 'value',
        min: 0,
        max: 100,
        splitLine: { lineStyle: { color: palette.borderSoft, type: 'dashed' } },
        axisLabel: { color: palette.muted, fontSize: 11, formatter: '{value}%' }
      },
      {
        type: 'value',
        min: 0,
        max: 10,
        splitLine: { show: false },
        axisLabel: { color: palette.muted, fontSize: 11, formatter: '{value}分' }
      }
    ],
    series: [
      {
        name: '交付完成率',
        type: 'line',
        yAxisIndex: 0,
        smooth: 0.35,
        connectNulls: true,
        symbol: 'circle',
        symbolSize: dense ? 5 : 7,
        lineStyle: { width: 2.5, color: palette.primary },
        itemStyle: { color: palette.primary },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: withAlpha(palette.primary, palette.isNight ? 0.28 : 0.18) },
              { offset: 1, color: withAlpha(palette.primary, 0.02) }
            ]
          }
        },
        data: series.map((day) => day.completionRateValue)
      },
      {
        name: '平均质量分',
        type: 'line',
        yAxisIndex: 1,
        smooth: 0.35,
        connectNulls: true,
        symbol: 'diamond',
        symbolSize: dense ? 6 : 7,
        lineStyle: { width: 2, type: 'dashed', color: palette.accent },
        itemStyle: { color: palette.accent },
        data: series.map((day) => day.averageScore)
      }
    ]
  })
})

// 质量评分分布直方图配置。
const scoreHistogramOption = computed(() => {
  const buckets = trendScoreDistribution.value
  return (palette) => {
    const toneColors = {
      primary: palette.primary,
      success: palette.working,
      warning: palette.accent,
      danger: palette.danger,
      muted: palette.neutral
    }
    return {
      animationDuration: 380,
      tooltip: {
        ...baseChartTooltip(palette),
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params) => {
          const item = params?.[0]
          return item ? `${item.name}：${item.value} 节` : ''
        }
      },
      grid: { left: 8, right: 12, top: 24, bottom: 8, containLabel: true },
      xAxis: {
        type: 'category',
        data: buckets.map((bucket) => bucket.label),
        axisLine: { lineStyle: { color: palette.borderSoft } },
        axisTick: { show: false },
        axisLabel: { color: palette.text, fontSize: 12, interval: 0 }
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.borderSoft, type: 'dashed' } },
        axisLabel: { color: palette.muted, fontSize: 11 }
      },
      series: [
        {
          name: '课次数',
          type: 'bar',
          barMaxWidth: 36,
          label: {
            show: true,
            position: 'top',
            color: palette.heading,
            fontSize: 12,
            fontWeight: 700
          },
          data: buckets.map((bucket) => ({
            value: bucket.count,
            itemStyle: {
              color: toneColors[bucket.tone] || palette.primary,
              borderRadius: [6, 6, 0, 0]
            }
          }))
        }
      ]
    }
  }
})

// 各老师周期交付对比柱状图：仅展示周期内有课的老师。
const trendTeacherBarOption = computed(() => {
  const rows = trendActiveTeachers.value.slice(0, 10)
  return (palette) => ({
    animationDuration: 380,
    tooltip: {
      ...baseChartTooltip(palette),
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params) => {
        const idx = params?.[0]?.dataIndex ?? 0
        const item = rows[idx]
        if (!item) return ''
        const scoreText = item.averageScore === null ? '—' : `${item.averageScore} 分`
        return [
          `<strong>${item.teacher.name}</strong>`,
          `完成 ${item.completed}/${item.deliverableTotal} 节（${item.completionRate}%）`,
          `处理中 ${item.working} · 异常 ${item.exception} · 均分 ${scoreText}`
        ].join('<br/>')
      }
    },
    legend: {
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 10,
      icon: 'roundRect',
      textStyle: { color: palette.muted, fontSize: 12 }
    },
    grid: { left: 8, right: 12, top: 34, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: rows.map((item) => item.teacher.name),
      axisLine: { lineStyle: { color: palette.borderSoft } },
      axisTick: { show: false },
      axisLabel: { color: palette.text, fontSize: 12, interval: 0 }
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: { lineStyle: { color: palette.borderSoft, type: 'dashed' } },
      axisLabel: { color: palette.muted, fontSize: 11 }
    },
    series: [
      {
        name: '已完成',
        type: 'bar',
        stack: 'period',
        barMaxWidth: 34,
        itemStyle: { color: palette.primary },
        data: rows.map((item) => item.completed)
      },
      {
        name: '处理中',
        type: 'bar',
        stack: 'period',
        barMaxWidth: 34,
        itemStyle: { color: palette.working },
        data: rows.map((item) => item.working)
      },
      {
        name: '异常',
        type: 'bar',
        stack: 'period',
        barMaxWidth: 34,
        itemStyle: { color: palette.danger, borderRadius: [4, 4, 0, 0] },
        data: rows.map((item) => item.exception)
      }
    ]
  })
})

const handleTodayBarClick = (params) => {
  if (params?.name) toggleTeacherSelection(params.name)
}

const handleTrendTeacherBarClick = (params) => {
  if (params?.name) toggleTrendTeacher(params.name)
}
</script>

<template>
  <button v-if="groupLabel && isListStage" class="module-back-link" type="button" @click="$emit('backToGroup')"><AppIcon name="back" :size="16" />返回{{ groupLabel }}</button>

  <PageHead title="教管看板" />

  <section class="supervision-view">
    <div class="supervision-head-bar">
      <div class="supervision-tabs" role="tablist" aria-label="教管看板维度">
        <button
          :class="{ active: activeTab === 'today' }"
          type="button"
          role="tab"
          :aria-selected="activeTab === 'today'"
          @click="switchTab('today')"
        >
          今日跟进
        </button>
        <button
          :class="{ active: activeTab === 'trends' }"
          type="button"
          role="tab"
          :aria-selected="activeTab === 'trends'"
          @click="switchTab('trends')"
        >
          数据趋势
        </button>
        <button
          v-if="state.canQualityReview"
          :class="{ active: activeTab === 'reviews' }"
          type="button"
          role="tab"
          :aria-selected="activeTab === 'reviews'"
          @click="switchTab('reviews')"
        >
          质量评分
          <em v-if="pendingReviewLessons.length" class="supervision-tab-badge">{{ pendingReviewLessons.length }}</em>
        </button>
      </div>

      <div v-if="activeTab === 'today'" class="supervision-date-field">
        <div class="supervision-date-stepper">
          <button class="ghost icon-only" type="button" aria-label="前一天" :disabled="!selectedDate" @click="stepSelectedDate(-1)"><AppIcon name="back" :size="15" /></button>
          <AppDatePicker :model-value="selectedDate" aria-label="督导日期" :clearable="false" @update:model-value="handlePickDate" />
          <button class="ghost icon-only" type="button" aria-label="后一天" :disabled="!selectedDate" @click="stepSelectedDate(1)"><AppIcon name="next" :size="15" /></button>
          <button class="ghost supervision-today-btn" type="button" :disabled="selectedDate === todayValue" @click="jumpToDate(todayValue)">今天</button>
        </div>
      </div>

      <div v-else-if="activeTab === 'trends'" class="supervision-trend-controls">
        <div class="supervision-period-pills" role="group" aria-label="统计周期">
          <button :class="{ active: trendPreset === '7d' }" type="button" @click="trendPreset = '7d'">近 7 天</button>
          <button :class="{ active: trendPreset === '30d' }" type="button" @click="trendPreset = '30d'">近 30 天</button>
          <button :class="{ active: trendPreset === 'month' }" type="button" @click="trendPreset = 'month'">本月</button>
        </div>
        <div class="supervision-trend-teacher-filter">
          <AdaptiveSelect v-model="trendTeacherName" :options="trendTeacherSelectOptions" placeholder="全部老师" />
        </div>
      </div>

      <div v-else-if="reviewStage === 'list'" class="supervision-period-pills" role="group" aria-label="评分状态筛选">
        <button :class="{ active: reviewFilter === 'all' }" type="button" @click="reviewFilter = 'all'">全部（{{ reviewLessons.length }}）</button>
        <button :class="{ active: reviewFilter === 'pending' }" type="button" @click="reviewFilter = 'pending'">待评分（{{ pendingReviewLessons.length }}）</button>
      </div>
    </div>

    <template v-if="activeTab === 'today'">
      <div class="supervision-toolbar-metrics">
        <article class="kpi-card tone-primary">
          <span>今日课次</span>
          <strong>{{ todayStats.total }}</strong>
        </article>
        <article class="kpi-card tone-success">
          <span>已完成</span>
          <strong>{{ todayStats.completed }}</strong>
        </article>
        <article class="kpi-card tone-muted">
          <span>无人到课</span>
          <strong>{{ todayStats.noAttendance }}</strong>
        </article>
        <article class="kpi-card tone-working">
          <span>处理中</span>
          <strong>{{ todayStats.working }}</strong>
        </article>
        <article class="kpi-card tone-danger" :class="{ 'has-alert': todayStats.exception > 0 }">
          <span>异常</span>
          <strong>{{ todayStats.exception }}</strong>
        </article>
        <article class="kpi-card tone-accent">
          <span>待评分</span>
          <strong>{{ todayStats.pendingReview }}</strong>
        </article>
      </div>

      <template v-if="todayStats.total > 0">
        <section class="supervision-today-visuals">
          <article class="supervision-chart-card">
            <header class="supervision-card-head">
              <strong>老师交付</strong>
              <span v-if="selectedTeacherName" class="supervision-filter-pill">
                {{ selectedTeacherName }}
                <button type="button" aria-label="清除老师筛选" @click="selectedTeacherName = ''">×</button>
              </span>
            </header>
            <EChartCanvas
              :option="todayTeacherChartOption"
              height="220px"
              aria-label="老师今日交付对比柱状图"
              @chart-click="handleTodayBarClick"
            />
          </article>

          <article class="supervision-chart-card">
            <header class="supervision-card-head">
              <strong>完成率</strong>
            </header>
            <EChartCanvas
              :option="todayStatusDonutOption"
              height="220px"
              aria-label="当日课次状态分布环形图"
            />
          </article>
        </section>

        <section v-if="activeDayTeachers.length" class="supervision-section">
          <header class="supervision-section-head">
            <strong>老师进度</strong>
          </header>
          <div class="supervision-teacher-grid">
            <button
              v-for="item in activeDayTeachers"
              :key="item.teacher.id"
              class="supervision-teacher-card"
              :class="{ active: selectedTeacherName === item.teacher.name, 'has-exception': item.exception > 0 }"
              type="button"
              @click="toggleTeacherSelection(item.teacher.name)"
            >
              <div class="supervision-teacher-top">
                <div class="supervision-teacher-identity">
                  <i class="supervision-avatar">{{ String(item.teacher.name || '师').slice(0, 1) }}</i>
                  <span>{{ item.teacher.name }}</span>
                </div>
                <em v-if="item.averageScore !== null">{{ item.averageScore }} 分</em>
              </div>

              <div class="supervision-teacher-progress">
                <strong>{{ item.completed }}/{{ item.deliverableTotal }}</strong>
                <span>{{ item.completionRate }}%</span>
              </div>
              <div class="progress-track slim"><i :style="{ width: `${item.completionRate}%` }"></i></div>
              <div v-if="teacherStatusTags(item).length" class="supervision-teacher-tags">
                <span
                  v-for="tag in teacherStatusTags(item)"
                  :key="tag.label"
                  class="supervision-mini-tag"
                  :class="`is-${tag.tone}`"
                >
                  {{ tag.label }}
                </span>
              </div>
            </button>
          </div>
        </section>

        <section class="supervision-section">
          <header class="supervision-section-head">
            <strong>{{ selectedTeacherName ? `${selectedTeacherName} · 课次` : '当日课次' }}（{{ visibleTodayLessons.length }}）</strong>
            <button v-if="selectedTeacherName" class="ghost" type="button" @click="selectedTeacherName = ''">全部</button>
          </header>
          <div class="supervision-lesson-list">
            <article
              v-for="lesson in visibleTodayLessons"
              :key="lesson.id"
              class="supervision-lesson-row"
            >
              <div class="supervision-lesson-main">
                <span class="time">{{ lessonLeadLabel(lesson) }}</span>
                <div>
                  <strong>{{ lesson.className }} · {{ lesson.course }}</strong>
                  <small>{{ lesson.teacher || '未指派' }} · {{ lesson.lessonType }}</small>
                  <div class="supervision-checkpoints">
                    <span v-for="checkpoint in checkpointsFor(lesson)" :key="checkpoint.label" :class="{ done: checkpoint.done }">
                      {{ checkpoint.label }}
                    </span>
                  </div>
                </div>
                <AppStatusTag :status="`${lesson.status} · ${lesson.progress}%`" />
              </div>
              <div class="supervision-review-state">
                <strong>{{ lesson.review?.score !== null && lesson.review?.score !== undefined ? `${lesson.review.score} 分` : lesson.reviewStatus }}</strong>
                <button
                  v-if="state.canQualityReview && lesson.status === '已完成'"
                  class="secondary"
                  type="button"
                  @click="openReviewLesson(lesson)"
                >
                  {{ lesson.review?.status === '已评分' ? '调整' : '评分' }}
                </button>
              </div>
            </article>
          </div>
        </section>
      </template>

      <div v-else class="supervision-day-empty">
        <strong>{{ state.supervisionLoading ? '加载中...' : `${selectedDate} 暂无课次` }}</strong>
        <div v-if="!state.supervisionLoading && (latestAvailableDate || true)" class="supervision-empty-actions">
          <button v-if="latestAvailableDate" class="secondary" type="button" @click="jumpToDate(latestAvailableDate)">
            查看最近有课 {{ latestAvailableDate }}
          </button>
          <button class="ghost" type="button" @click="switchTab('trends')">查看数据趋势</button>
        </div>
      </div>
    </template>

    <template v-else-if="activeTab === 'trends'">
      <div class="supervision-trend-kpis">
        <article class="kpi-card tone-primary">
          <span>总课次</span>
          <strong>{{ trendStats.total }}</strong>
        </article>
        <article class="kpi-card tone-success">
          <span>交付完成率</span>
          <strong>{{ trendStats.completionRate }}%</strong>
        </article>
        <article class="kpi-card tone-danger" :class="{ 'has-alert': trendStats.exception > 0 }">
          <span>待收口 / 异常</span>
          <strong>{{ trendStats.working + trendStats.exception }}</strong>
        </article>
        <article class="kpi-card tone-accent">
          <span>平均质量分</span>
          <strong>{{ trendStats.averageScore === null ? '—' : `${trendStats.averageScore} 分` }}</strong>
        </article>
      </div>

      <article class="supervision-chart-card">
        <header class="supervision-card-head">
          <strong>交付与评分趋势</strong>
          <span v-if="trendTeacherName !== 'all'" class="supervision-filter-pill">
            {{ trendTeacherName }}
            <button type="button" aria-label="清除老师筛选" @click="trendTeacherName = 'all'">×</button>
          </span>
        </header>
        <EChartCanvas
          v-if="trendWindowLessons.length"
          :option="trendLineChartOption"
          height="270px"
          aria-label="每日交付完成率与质量均分折线图"
        />
        <div v-else class="supervision-chart-empty">
          <strong>{{ state.supervisionLoading ? '加载中...' : '暂无趋势数据' }}</strong>
        </div>
      </article>

      <section class="supervision-trend-split">
        <article class="supervision-chart-card">
          <header class="supervision-card-head">
            <strong>评分分布</strong>
          </header>
          <EChartCanvas
            v-if="trendStats.completed > 0"
            :option="scoreHistogramOption"
            height="230px"
            aria-label="质量评分分布直方图"
          />
          <div v-else class="supervision-chart-empty compact">
            <strong>暂无评分数据</strong>
          </div>
        </article>

        <article class="supervision-chart-card">
          <header class="supervision-card-head">
            <strong>老师对比</strong>
          </header>
          <EChartCanvas
            v-if="trendActiveTeachers.length"
            :option="trendTeacherBarOption"
            height="230px"
            aria-label="各老师周期交付柱状图"
            @chart-click="handleTrendTeacherBarClick"
          />
          <div v-else class="supervision-chart-empty compact">
            <strong>暂无老师数据</strong>
          </div>
        </article>
      </section>

      <section v-if="trendActiveTeachers.length" class="supervision-section">
        <header class="supervision-section-head">
          <strong>老师明细</strong>
        </header>
        <div class="supervision-ranking-list">
          <button
            v-for="item in trendActiveTeachers"
            :key="item.teacher.id"
            class="supervision-ranking-row"
            :class="{ active: trendTeacherName === item.teacher.name }"
            type="button"
            @click="toggleTrendTeacher(item.teacher.name)"
          >
            <div class="supervision-ranking-teacher">
              <i class="supervision-avatar">{{ String(item.teacher.name || '师').slice(0, 1) }}</i>
              <strong>{{ item.teacher.name }}</strong>
            </div>
            <div class="supervision-ranking-progress">
              <div class="supervision-teacher-progress">
                <span>{{ item.completed }}/{{ item.deliverableTotal }}</span>
                <strong>{{ item.completionRate }}%</strong>
              </div>
              <div class="progress-track slim"><i :style="{ width: `${item.completionRate}%` }"></i></div>
            </div>
            <div class="supervision-ranking-meta">
              <em>{{ item.averageScore === null ? '—' : `${item.averageScore} 分` }}</em>
            </div>
          </button>
        </div>
      </section>
    </template>

    <template v-else-if="reviewStage === 'list'">
      <section class="supervision-today-layout">
        <div class="supervision-lesson-list">
          <article
            v-for="lesson in visibleReviewLessons"
            :key="lesson.id"
            class="supervision-lesson-row"
            :class="{ active: sameId(lesson.lessonId, activeLesson?.lessonId) }"
            role="button"
            tabindex="0"
            @click="openReviewLesson(lesson)"
            @keydown.enter.prevent="openReviewLesson(lesson)"
            @keydown.space.prevent="openReviewLesson(lesson)"
          >
            <div class="supervision-lesson-main">
              <span class="time">{{ lessonLeadLabel(lesson) }}</span>
              <div>
                <strong>{{ lesson.className }} · {{ lesson.course }}</strong>
                <small>{{ lesson.teacher }} · {{ lesson.lessonType }} · {{ lesson.date }}</small>
                <div class="supervision-checkpoints">
                  <span v-for="checkpoint in checkpointsFor(lesson)" :key="checkpoint.label" :class="{ done: checkpoint.done }">
                    {{ checkpoint.label }}
                  </span>
                </div>
              </div>
              <AppStatusTag :status="lesson.status" />
            </div>
            <div class="supervision-review-state">
              <strong>{{ lesson.review?.score !== null && lesson.review?.score !== undefined ? `${lesson.review.score} 分` : lesson.reviewStatus }}</strong>
              <button class="secondary" type="button" @click.stop="openReviewLesson(lesson)">
                {{ lesson.review?.status === '已评分' ? '调整' : '评分' }}
              </button>
            </div>
          </article>
          <small v-if="!visibleReviewLessons.length" class="empty-note">{{ reviewFilter === 'pending' ? '暂无待评分课次' : '暂无已完成课次' }}</small>
        </div>
      </section>
    </template>

    <template v-else>
      <button class="back-link" type="button" @click="backToReviewList"><AppIcon name="back" :size="16" />返回质量评分</button>
      <section class="supervision-review-page">
        <aside class="supervision-review-panel">
          <template v-if="activeLesson">
            <div class="mini-head">
              <div>
                <strong>{{ activeLesson.teacher }} · {{ activeLesson.className }}</strong>
              </div>
              <AppStatusTag :status="activeLesson.status" />
            </div>
            <small>{{ activeLesson.date }} {{ activeLesson.time }} · {{ activeLesson.course }}</small>
            <div class="supervision-checkpoints review-checkpoints">
              <span v-for="checkpoint in checkpointsFor(activeLesson)" :key="checkpoint.label" :class="{ done: checkpoint.done }">
                {{ checkpoint.label }}
              </span>
            </div>
            <div class="star-score-control" :class="{ disabled: activeLesson.status !== '已完成' }">
              <div class="star-score-head">
                <strong>{{ scoreDraftFor(activeLesson).score }} 分</strong>
                <button class="ghost" type="button" :disabled="activeLesson.status !== '已完成'" @click="setLessonScore(activeLesson, 0)">清零</button>
              </div>
              <div class="star-score-row" aria-label="课次评分">
                <button
                  v-for="point in 10"
                  :key="point"
                  type="button"
                  :class="{ active: point <= scoreDraftFor(activeLesson).score }"
                  :disabled="activeLesson.status !== '已完成'"
                  :title="`${point} 分`"
                  @click="setLessonScore(activeLesson, point)"
                >
                  {{ point <= scoreDraftFor(activeLesson).score ? '★' : '☆' }}
                </button>
              </div>
            </div>
            <textarea v-model="scoreDraftFor(activeLesson).comment" rows="5" placeholder="评语" :disabled="activeLesson.status !== '已完成'"></textarea>
            <button class="primary" type="button" :disabled="activeLesson.status !== '已完成'" @click="submitLessonReview(activeLesson)"><AppIcon name="save" :size="16" />保存课次评分</button>
            <div v-if="activeLesson.review" class="review-history-note">
              <strong>{{ activeLesson.review.reviewer }} · {{ activeLesson.review.reviewedAt }}</strong>
              <span>{{ activeLesson.review.comment || '未填写评语' }}</span>
            </div>
          </template>
          <small v-else class="empty-note">暂无可评分课次</small>
        </aside>
      </section>
    </template>
  </section>
</template>
