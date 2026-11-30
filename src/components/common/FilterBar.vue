<script setup>
import { computed, provide, reactive, ref } from 'vue'
import { useBackLayer } from '../../composables/useBackLayer'
import { useMobileMedia } from '../../composables/useMobileMedia'
import AppIcon from './AppIcon.vue'
import DrawerHead from './DrawerHead.vue'
import { FILTER_BAR_CONTEXT } from './filterBarContext'

// 统一的筛选区：
// - 桌面端内联展示全部筛选字段；
// - 手机端（<=680px）收拢为“顶部单行搜索/摘要 + 底部筛选抽屉”，避免表单挤压首屏列表空间。
const props = defineProps({
  showReset: { type: Boolean, default: true },
  showSubmit: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  ariaLabel: { type: String, default: '筛选条件' },
  sheetTitle: { type: String, default: '筛选条件' },
  summaryIcon: { type: String, default: 'filter' },
  mobileSummary: { type: String, default: '' },
  activeFilters: { type: Array, default: () => [] },
  activeCount: { type: Number, default: null },
  resultCount: { type: [Number, String], default: null }
})

const emit = defineEmits(['submit', 'reset'])

const isMobile = ref(false)
const mobileSheetOpen = ref(false)
const mobileSearchHostRef = ref(null)
const resetTick = ref(0)
const registeredFields = reactive(new Map())

const openMobileSheet = () => {
  mobileSheetOpen.value = true
}

const closeMobileSheet = () => {
  mobileSheetOpen.value = false
}

useMobileMedia(isMobile, (matches) => {
  if (!matches) closeMobileSheet()
})

useBackLayer(() => isMobile.value && mobileSheetOpen.value, closeMobileSheet)

const registerField = (id, kind) => {
  registeredFields.set(id, kind)
}

const unregisterField = (id) => {
  registeredFields.delete(id)
}

const hasSearchField = computed(() =>
  Array.from(registeredFields.values()).some((kind) => kind === 'search')
)

const hasSheetFields = computed(() =>
  Array.from(registeredFields.values()).some((kind) => kind !== 'search')
)

const normalizedActiveTags = computed(() =>
  (props.activeFilters || [])
    .map((item, index) => {
      if (!item) return null
      if (typeof item === 'string') return { key: `${index}-${item}`, label: item, onRemove: null }
      return {
        key: item.key ?? `${index}-${item.label}`,
        label: item.label,
        onRemove: typeof item.onRemove === 'function' ? item.onRemove : null
      }
    })
    .filter(Boolean)
)

const resolvedActiveCount = computed(() =>
  props.activeCount !== null && props.activeCount !== undefined
    ? Math.max(0, Number(props.activeCount) || 0)
    : normalizedActiveTags.value.length
)

const mobileDoneLabel = computed(() => {
  if (props.resultCount !== null && props.resultCount !== undefined && props.resultCount !== '') {
    return `查看结果（${props.resultCount}）`
  }
  return '查看结果'
})

const handleSubmit = () => {
  emit('submit')
  // 手机端点击软键盘搜索后收起键盘，让列表结果直接露出来。
  if (isMobile.value && document.activeElement instanceof HTMLElement && mobileSearchHostRef.value?.contains(document.activeElement)) {
    document.activeElement.blur()
  }
}

const handleReset = () => {
  resetTick.value += 1
  emit('reset')
}

provide(FILTER_BAR_CONTEXT, {
  isMobile,
  mobileSearchHost: mobileSearchHostRef,
  resetTick,
  registerField,
  unregisterField,
  requestSubmit: () => emit('submit')
})
</script>

<template>
  <form
    class="filter-bar panel"
    :class="{ 'is-mobile-filter-bar': isMobile, 'has-search': hasSearchField }"
    role="search"
    :aria-label="ariaLabel"
    @submit.prevent="handleSubmit"
  >
    <!-- 手机端顶部单行工具栏：有关键词框时左搜索右筛选；无关键词框时展示当前条件摘要 + 筛选按钮 -->
    <div v-if="isMobile" class="filter-bar-mobile-bar">
      <div v-show="hasSearchField" ref="mobileSearchHostRef" class="filter-bar-mobile-search-host" />
      <button
        v-if="!hasSearchField"
        type="button"
        class="filter-bar-mobile-summary"
        :class="{ 'is-active': resolvedActiveCount > 0 }"
        :aria-expanded="mobileSheetOpen"
        @click="openMobileSheet"
      >
        <AppIcon :name="summaryIcon" :size="16" class="filter-bar-summary-icon" />
        <span class="filter-bar-summary-text">{{ mobileSummary || '点击筛选条件' }}</span>
        <span v-if="resolvedActiveCount > 0" class="filter-bar-badge">{{ resolvedActiveCount }}</span>
        <span class="filter-bar-summary-action">筛选</span>
        <AppIcon name="expand" :size="15" class="filter-bar-summary-chevron" />
      </button>
      <button
        v-if="hasSearchField && hasSheetFields"
        type="button"
        class="filter-bar-mobile-trigger"
        :class="{ 'is-active': resolvedActiveCount > 0 }"
        :aria-expanded="mobileSheetOpen"
        @click="openMobileSheet"
      >
        <AppIcon name="filter" :size="16" />
        <span>筛选</span>
        <span v-if="resolvedActiveCount > 0" class="filter-bar-badge">{{ resolvedActiveCount }}</span>
      </button>
      <button
        v-if="!hasSearchField && showReset && resolvedActiveCount > 0"
        type="button"
        class="filter-bar-mobile-clear-btn"
        aria-label="重置筛选"
        title="重置筛选"
        @click="handleReset"
      >
        <AppIcon name="reset" :size="15" />
      </button>
    </div>

    <!-- 手机端已激活条件条：仅在存在非默认筛选时露出，方便确认和一键移除 -->
    <div v-if="isMobile && (normalizedActiveTags.length > 0 || resolvedActiveCount > 0)" class="filter-bar-mobile-active">
      <div class="filter-bar-mobile-chips">
        <template v-if="normalizedActiveTags.length">
          <button
            v-for="tag in normalizedActiveTags"
            :key="tag.key"
            type="button"
            class="filter-active-chip"
            :class="{ removable: Boolean(tag.onRemove) }"
            :disabled="!tag.onRemove"
            @click="tag.onRemove?.()"
          >
            <span>{{ tag.label }}</span>
            <AppIcon v-if="tag.onRemove" name="close" :size="12" />
          </button>
        </template>
        <span v-else class="filter-active-chip">已筛选 {{ resolvedActiveCount }} 项</span>
      </div>
      <button v-if="showReset" type="button" class="filter-bar-mobile-reset-link" @click="handleReset">
        <AppIcon name="reset" :size="13" />重置
      </button>
    </div>

    <!-- 桌面端直接内联展示；手机端收进底部半屏抽屉，同时保持挂载以保留内部筛选控件状态 -->
    <div
      v-show="!isMobile || mobileSheetOpen"
      :class="isMobile ? 'drawer-backdrop filter-sheet-backdrop' : 'filter-bar-desktop-shell'"
      @click.self="isMobile && closeMobileSheet()"
    >
      <div
        :class="isMobile ? 'library-drawer filter-sheet' : 'filter-bar-desktop-inner'"
        :role="isMobile ? 'dialog' : undefined"
        :aria-modal="isMobile ? 'true' : undefined"
        :aria-label="isMobile ? sheetTitle : undefined"
      >
        <DrawerHead v-if="isMobile" :title="sheetTitle" @close="closeMobileSheet" />
        <div class="filter-bar-fields">
          <slot />
        </div>
        <div v-if="showReset || showSubmit || $slots.actions || isMobile" class="filter-bar-actions">
          <slot name="actions" />
          <button v-if="showSubmit && !isMobile" class="secondary" type="submit" :disabled="loading"><AppIcon name="search" :size="15" />查询</button>
          <button v-if="showReset" class="ghost" type="button" @click="handleReset"><AppIcon name="reset" :size="15" />重置</button>
          <button v-if="isMobile" class="primary filter-sheet-done" type="button" @click="closeMobileSheet">
            {{ mobileDoneLabel }}
          </button>
        </div>
      </div>
    </div>
  </form>
</template>
