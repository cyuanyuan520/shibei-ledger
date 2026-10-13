<script setup lang="ts">
/** 全局资源加载状态只驱动背景，不渲染文字或占用布局空间。 */
import { onScopeDispose, watch } from 'vue'
import { loadingCount } from '@/composables/useResource'

const root = document.documentElement
watch(loadingCount, (count) => {
  root.toggleAttribute('data-updating', count > 0)
}, { immediate: true, flush: 'sync' })
onScopeDispose(() => root.removeAttribute('data-updating'))
</script>

<template></template>
