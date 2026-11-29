<script setup>
import { computed, ref } from 'vue'
import { filesFromClipboard, filesFromInput, filterAcceptedFiles } from '../../services/fileDropPaste.js'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  tag: { type: String, default: 'label' },
  accept: { type: String, default: '' },
  multiple: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  clickToOpen: { type: Boolean, default: false },
  focusable: { type: Boolean, default: false },
  inputId: { type: String, default: '' },
  name: { type: String, default: '' }
})

const emit = defineEmits(['files', 'invalid'])
const root = ref(null)
const input = ref(null)
const dragDepth = ref(0)
const dragging = ref(false)
const generatedInputId = `file-drop-paste-${Math.random().toString(36).slice(2, 10)}`
const resolvedInputId = computed(() => props.inputId || generatedInputId)

const open = () => {
  if (props.disabled) return
  input.value?.click()
  root.value?.focus?.()
}

const focus = () => root.value?.focus?.()

const emitFiles = (files, source) => {
  const result = filterAcceptedFiles(files, props.accept, props.multiple)
  if (result.accepted.length) emit('files', result.accepted, source)
  if (result.rejected.length) emit('invalid', result.rejected, source)
  return result.accepted.length > 0
}

const handleInput = (event) => {
  emitFiles(filesFromInput(event), 'input')
  event.target.value = ''
}

const handleDragEnter = (event) => {
  if (props.disabled) return
  event.preventDefault()
  dragDepth.value += 1
  dragging.value = true
}

const handleDragOver = (event) => {
  if (props.disabled) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dragging.value = true
}

const handleDragLeave = (event) => {
  if (props.disabled) return
  event.preventDefault()
  dragDepth.value = Math.max(0, dragDepth.value - 1)
  if (!dragDepth.value) dragging.value = false
}

const handleDrop = (event) => {
  if (props.disabled) return
  event.preventDefault()
  event.stopPropagation()
  dragDepth.value = 0
  dragging.value = false
  emitFiles(filesFromInput(event), 'drop')
}

const handlePaste = (event) => {
  if (props.disabled) return
  const files = filesFromClipboard(event.clipboardData)
  if (!files.length) return
  event.preventDefault()
  event.stopPropagation()
  emitFiles(files, 'paste')
}

const handleRootKeydown = (event) => {
  if (!props.clickToOpen || props.disabled) return
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  open()
}

const handleRootClick = () => {
  if (props.disabled) return
  if (props.tag === 'label' || props.focusable) root.value?.focus?.()
  if (props.clickToOpen) open()
}

defineExpose({ open, focus })
</script>

<template>
  <component
    :is="tag"
    ref="root"
    v-bind="$attrs"
    class="file-drop-paste-zone"
    :class="{ 'is-dragging': dragging, 'is-disabled': disabled, 'is-clickable': tag === 'label' || clickToOpen || focusable }"
    :tabindex="tag === 'label' || focusable ? 0 : tag === 'div' ? -1 : undefined"
    :aria-disabled="disabled ? 'true' : undefined"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
    @paste="handlePaste"
    @keydown="handleRootKeydown"
    @click="handleRootClick"
  >
    <slot :open="open" :focus="focus" :dragging="dragging" />
    <input
      :id="resolvedInputId"
      ref="input"
      class="file-drop-paste-input visually-hidden"
      type="file"
      :name="name || undefined"
      :accept="accept || undefined"
      :multiple="multiple"
      :disabled="disabled"
      @change="handleInput"
    />
  </component>
</template>
