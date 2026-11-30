<script setup>
import { computed, inject, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, useId, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { FILTER_BAR_CONTEXT } from './filterBarContext'

const props = defineProps({
  label: { type: String, required: true },
  // search：关键词框，占剩余宽度（手机端外露在顶部工具条）；range：日期范围，需要更宽
  kind: { type: String, default: 'default', validator: (value) => ['default', 'search', 'range'].includes(value) }
})

const fieldId = useId()
const filterBar = inject(FILTER_BAR_CONTEXT, null)
const searchBoxRef = ref(null)
const hasSearchValue = ref(false)

const teleportTarget = computed(() => filterBar?.mobileSearchHost.value || 'body')
const teleportToMobileSearch = computed(
  () => props.kind === 'search' && Boolean(filterBar?.isMobile.value && filterBar?.mobileSearchHost.value)
)

const getSearchInput = () => searchBoxRef.value?.querySelector('input') || null

const syncSearchInput = () => {
  if (props.kind !== 'search') return
  const input = getSearchInput()
  if (!input) {
    hasSearchValue.value = false
    return
  }
  if (!input.getAttribute('enterkeyhint')) input.setAttribute('enterkeyhint', 'search')
  if (!input.getAttribute('inputmode')) input.setAttribute('inputmode', 'search')
  hasSearchValue.value = Boolean(input.value)
}

const focusSearchInput = () => {
  getSearchInput()?.focus()
}

const clearSearch = () => {
  const input = getSearchInput()
  if (!input) return
  const hadFocus = document.activeElement === input
  input.value = ''
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  hasSearchValue.value = false
  filterBar?.requestSubmit?.()
  if (!filterBar?.isMobile.value || hadFocus) input.focus()
}

watch(
  () => props.kind,
  (kind) => {
    filterBar?.registerField(fieldId, kind)
    void nextTick(syncSearchInput)
  },
  { immediate: true }
)

watch(
  () => filterBar?.resetTick.value,
  () => {
    void nextTick(syncSearchInput)
  }
)

onMounted(syncSearchInput)
onUpdated(syncSearchInput)
onBeforeUnmount(() => filterBar?.unregisterField(fieldId))
</script>

<template>
  <Teleport :to="teleportTarget" :disabled="!teleportToMobileSearch">
    <div v-if="kind === 'search'" class="filter-field filter-field-search">
      <span class="filter-field-label" @click="focusSearchInput">{{ label }}</span>
      <div ref="searchBoxRef" class="filter-search-box" @input="syncSearchInput" @change="syncSearchInput">
        <AppIcon name="search" :size="15" class="filter-search-icon" />
        <slot />
        <button
          v-if="hasSearchValue"
          type="button"
          class="filter-search-clear"
          aria-label="清空关键词"
          title="清空关键词"
          @click.prevent.stop="clearSearch"
        >
          <AppIcon name="close" :size="14" />
        </button>
      </div>
    </div>
    <div v-else class="filter-field" :class="`filter-field-${kind}`">
      <span class="filter-field-label">{{ label }}</span>
      <slot />
    </div>
  </Teleport>
</template>
