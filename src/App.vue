<script setup lang="ts">
/**
 * 应用根。
 *
 * 只做两件全局的事：
 *   1. 路由切换的翻页过渡 —— 让「换了一页」可感知（详见 main.css 里的说明）
 *   2. 挂载 Toast 容器 —— 放在根部而不是各页面里，否则切页时正在显示的
 *      提示会跟着组件一起被卸载，用户刚提交完就看不到结果了。
 */
import { RouterView } from 'vue-router'
import { Toaster } from '@/components/ui/sonner'
</script>

<template>
  <RouterView v-slot="{ Component }">
    <Transition name="page" mode="out-in">
      <component :is="Component" />
    </Transition>
  </RouterView>

  <!-- 提示出现在底部导航之上，避免盖住「记一笔」入口 -->
  <Toaster position="top-center" :offset="12" :duration="2600" />
</template>
