<script setup lang="ts">
/**
 * 墨条 —— 这套设计里唯一的图形。
 *
 * ── 为什么是墨条而不是饼图 / 色块 ──
 *
 * 整个体系的颜色只有一个：黑。热敏打印机只有「烧」和「不烧」两种状态，
 * 没有第三种可以拿来区分两组数据的输出。所以饼图在这里是不可能的 ——
 * 不是「不用」，是**没有可用的手段**。
 *
 * 剩下能表达比例的物理量只有两个：长度与面积。长度更好读 ——
 * 眼睛比较两条同起点、同粗细的水平线，比比较两个不同位置的角度准得多。
 * 于是占比 = 墨条长度。
 *
 * ── 底部那条浅色轨道不是装饰 ──
 *
 * 没有它，读者看到的是几段长度不同的黑线，只能两两相比，
 * 无法知道「这段占全部的多少」。有一条等长的浅色轨道作参照，
 * 每一段都能单独读出「它离满还差多远」。
 *
 * 用 `--rule-soft` 而不是更浅的颜色：它必须能被看见，否则参照不存在；
 * 又必须明显弱于墨色，否则会和墨条抢注意力。
 */
withDefaults(
  defineProps<{
    /** 0–1 */
    value: number
    /** 条高（px）。统计页用 6，紧凑处用 4。 */
    height?: number
    /** 无障碍描述。墨条本身读不出数字，屏幕阅读器需要一个说话的人。 */
    label?: string
  }>(),
  { height: 6, label: '' },
)
</script>

<template>
  <div class="ink-bar" :style="{ height: `${height}px` }">
    <div class="ink-bar__track" />
    <div
      class="ink-bar__fill"
      :style="{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }"
      role="img"
      :aria-label="label || undefined"
    />
  </div>
</template>

<style scoped>
.ink-bar {
  position: relative;
  width: 100%;
  /* 纸上的墨迹没有圆角 */
  border-radius: 0;
  overflow: hidden;
}

.ink-bar__track {
  position: absolute;
  inset: 0;
  background: var(--rule-soft);
}

.ink-bar__fill {
  position: absolute;
  inset-block: 0;
  left: 0;
  background: var(--ink);
  /*
   * 不给 width 加 transition。
   *
   * 切月时占比会整体重算，动画会让两条相邻的墨条以不同速度移动 ——
   * 在一张「读数用」的图上，动起来的数字比不动更难读，而这里没有任何
   * 需要靠动画说明的状态变化。
   */
}
</style>
