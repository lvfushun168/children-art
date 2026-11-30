<script setup>
import { ref } from 'vue'
import { useMobileMedia } from '../../composables/useMobileMedia'
import AppIcon from './AppIcon.vue'

// 主数据/配置详情共用的右侧滑出抽屉（桌面端）与全屏页骨架（手机端）：
// - 桌面端维持右上角操作按钮组；
// - 手机端固定顶部单行返回栏，主操作按钮统一沉底到吸底栏，便于长表单单手点击保存。
const props = defineProps({
  open: { type: Boolean, default: true },
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  closeDisabled: { type: Boolean, default: false },
  showClose: { type: Boolean, default: true },
  backdropClass: { type: [String, Array, Object], default: '' },
  drawerClass: { type: [String, Array, Object], default: '' },
  role: { type: String, default: undefined },
  ariaModal: { type: [Boolean, String], default: undefined },
  ariaLabel: { type: String, default: undefined }
})

const emit = defineEmits(['close'])

const isMobile = ref(false)
useMobileMedia(isMobile)

const requestClose = () => {
  if (!props.closeDisabled) emit('close')
}
</script>

<template>
  <div
    v-if="open"
    class="directory-drawer-backdrop"
    :class="backdropClass"
    @click.self="requestClose"
  >
    <section
      class="panel directory-drawer"
      :class="[drawerClass, { 'is-mobile-directory-drawer': isMobile }]"
      :role="role"
      :aria-modal="ariaModal"
      :aria-label="ariaLabel"
    >
      <header class="section-head directory-drawer-head">
        <button
          v-if="isMobile && showClose"
          class="ghost icon-only directory-drawer-back"
          type="button"
          :disabled="closeDisabled"
          aria-label="返回"
          title="返回"
          @click="requestClose"
        >
          <AppIcon name="back" :size="18" />
        </button>

        <div class="directory-drawer-title-wrap">
          <strong>{{ title }}</strong>
          <small v-if="subtitle" class="template-drawer-meta">{{ subtitle }}</small>
          <slot name="header-meta" />
        </div>

        <div
          v-if="!isMobile || $slots['secondary-actions']"
          class="button-pair directory-drawer-head-actions"
        >
          <button
            v-if="!isMobile && showClose"
            class="ghost icon-only"
            type="button"
            :disabled="closeDisabled"
            aria-label="关闭"
            title="关闭"
            @click="requestClose"
          >
            <AppIcon name="close" :size="15" />
          </button>
          <slot name="secondary-actions" />
          <slot v-if="!isMobile" name="primary-actions" />
        </div>
      </header>

      <div class="directory-drawer-body">
        <slot />
      </div>

      <footer v-if="isMobile && $slots['primary-actions']" class="directory-drawer-footer">
        <slot name="primary-actions" />
      </footer>
    </section>
  </div>
</template>
