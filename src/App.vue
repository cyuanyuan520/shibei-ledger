<script setup lang="ts">
/** 应用根组件，承载路由过渡与全局提示，避免切页时丢失提示。 */
import { RouterView } from 'vue-router'
import { Toaster } from '@/components/ui/sonner'
import BackgroundActivity from '@/components/BackgroundActivity.vue'
</script>

<template>
  <BackgroundActivity />
  <RouterView v-slot="{ Component }">
    <Transition name="page" mode="out-in">
      <component :is="Component" />
    </Transition>
  </RouterView>

  <!-- 提示出现在底部导航之上，避免盖住「记一笔」入口 -->
  <Toaster position="top-center" :offset="12" :duration="2600" />
</template>
