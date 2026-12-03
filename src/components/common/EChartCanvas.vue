<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { readChartPalette } from '../../utils/chartTheme.js'

echarts.use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])

const props = defineProps({
  // 可传入静态 option 对象，或接收当前主题色板的函数 (palette) => option。
  option: {
    type: [Object, Function],
    required: true
  },
  height: {
    type: String,
    default: '260px'
  },
  ariaLabel: {
    type: String,
    default: '数据统计图表'
  }
})

const emit = defineEmits(['chartClick'])

const containerRef = ref(null)
let chartInstance = null
let resizeObserver = null
let themeObserver = null

const renderChart = () => {
  if (!chartInstance) return
  const resolved = typeof props.option === 'function'
    ? props.option(readChartPalette())
    : props.option
  if (!resolved) return
  chartInstance.setOption(resolved, { notMerge: true, lazyUpdate: false })
}

onMounted(() => {
  if (!containerRef.value) return
  chartInstance = echarts.init(containerRef.value, null, { renderer: 'canvas' })
  chartInstance.on('click', (params) => emit('chartClick', params))
  renderChart()

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      chartInstance?.resize()
    })
    resizeObserver.observe(containerRef.value)
  }

  // 监听根节点主题切换，切换浅色/深色/日间主题时立即同步图表配色。
  if (typeof MutationObserver !== 'undefined') {
    themeObserver = new MutationObserver((mutations) => {
      if (mutations.some((item) => item.attributeName === 'data-theme')) renderChart()
    })
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  }
})

watch(() => props.option, () => {
  renderChart()
}, { deep: true })

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  themeObserver?.disconnect()
  chartInstance?.dispose()
  chartInstance = null
})
</script>

<template>
  <div
    ref="containerRef"
    class="echart-canvas"
    :style="{ height }"
    role="img"
    :aria-label="ariaLabel"
  ></div>
</template>
