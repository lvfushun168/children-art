<script setup>
import { computed } from 'vue'
import ProtectedMedia from './ProtectedMedia.vue'

const props = defineProps({
  student: {
    type: Object,
    default: () => ({})
  },
  src: {
    type: String,
    default: ''
  },
  size: {
    type: [Number, String],
    default: 40
  }
})

const name = computed(() => String(props.student?.name || '学生').trim() || '学生')
const initial = computed(() => Array.from(name.value)[0] || '生')
const fileId = computed(() => props.src ? null : (props.student?.avatarFileId || null))
const avatarStyle = computed(() => ({ '--student-avatar-size': `${Number(props.size) || 40}px` }))
</script>

<template>
  <span class="student-avatar" :style="avatarStyle" aria-hidden="true">
    <span class="student-avatar-fallback">{{ initial }}</span>
    <ProtectedMedia
      v-if="fileId || src"
      class="student-avatar-media"
      :file-id="fileId"
      :src="src"
      alt=""
      root-margin="240px"
    />
  </span>
</template>
