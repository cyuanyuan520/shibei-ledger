<script setup lang="ts">
/**
 * 「正在更新」—— 屏幕上正显示着缓存里的数字，新请求还在路上。
 *
 * ## 为什么必须有这一条
 *
 * 缓存优先解决的是「iOS 从后台回来 = 一次冷启动」那三秒的空白。
 * 但它的代价是：**屏幕上那些数字可能不是现在的**。
 *
 * 本项目已经为「同一件事两个数字」打过两仗（统计页的天数标签、
 * 概览页两个月份的抬头），两次的共同点是**用户没有任何线索**
 * —— 两个数字都看起来对，而且永远不会自愈。
 *
 * 所以这里不是装饰，是那句话的替代品：**用户有权知道自己在看什么**。
 *
 * ## 为什么只写一处
 *
 * `stale` 是每个 `useResource` 各自的。三个视图各画一条 = 三处会漂的实现，
 * 而且两个资源同时陈旧时会出现两条提示。
 * `staleCount` 把它们汇总成一个数，这里只读它。
 *
 * ## 位置与形态
 *
 * 放在底部机台条**正上方**：那里是「机器」的一侧（见 main.css 的
 * 纸/机器二分），而这条信息确实是机器在说话 —— 内容正在被取回来。
 * `position: fixed` 覆盖上去，所以它出现与消失都**不会推挤任何东西**
 * （会出现布局位移的提示，比不提示更烦）。
 */
import { computed } from 'vue'
import { staleCount } from '@/composables/useResource'

const visible = computed(() => staleCount.value > 0)
</script>

<template>
  <!--
    z-30：在内容之上、在底部导航（z-40）之下。
    底部导航是不透明的，所以这条永远不会盖住导航本身。

    ★ 靠左而不是居中。
      居中时它正好落在「记一笔」那个凸起的按钮上方 —— 实测 y 770→788、
      导航顶 788，两者贴着，而那个按钮在视觉上是凸向上方的。
      一个临时提示跳到主操作的头顶上，是抢注意力，不是「低存在感」。
      靠左之后它读成一条机器状态标签，而机器正是它的归属。
  -->
  <div
    v-if="visible"
    data-testid="stale-hint"
    class="pointer-events-none fixed inset-x-0 z-30 flex justify-start pl-4"
    style="bottom: calc(3.5rem + env(safe-area-inset-bottom))"
    role="status"
    aria-live="polite"
  >
    <p
      class="bg-ink/85 px-2 pb-1 pt-0.5 font-mono text-[12px] leading-none tracking-[0.1em] text-paper"
    >
      正在更新
    </p>
  </div>
</template>
