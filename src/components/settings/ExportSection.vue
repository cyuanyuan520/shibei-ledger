<script setup lang="ts">
/**
 * 设置页的「数据导出」版块。
 *
 * ── 为什么用 <a> 而不是 fetch + Blob ──
 *
 * 用 fetch 拿数据、手工造一个 Blob、再 createObjectURL + 隐藏的 <a>.click()
 * 是一条很长的链路，而它换来的只是「能用 JS 控制文件名」——
 * 而文件名服务端本来就已经通过 Content-Disposition 定好了。
 *
 * 一个普通的 <a download> 有三个额外好处：
 *   · 浏览器原生 UI 会显示真实的下载进度与失败原因
 *   · 大数据量不会先整份读进内存再写出去
 *   · Session Cookie 由浏览器自己带上，不经过任何 JS
 *
 * ── 这里最重要的一段字 ──
 *
 * 「导出的文件里，金额是分还是元」。JSON 与 CSV 在这件事上是**不一样**的
 * （JSON 用整数分以免丢精度，CSV 用带符号的元以便直接算），
 * 而用户不会去读文件里的 `_meta` —— 他只会在半年后打开 CSV 发现
 * 「怎么这么多零」，或者打开 JSON 发现「怎么都是 1.82 这种小数」。
 * 所以这件事必须写在按钮旁边，而不是写在文件里。
 */
import { computed } from 'vue'
import { useLedgerStore } from '@/stores/ledger'

const ledger = useLedgerStore()

/** 导出的规模提示。数据量大的时候用户需要知道会等多久。 */
const txnCount = computed(() =>
  ledger.accounts.reduce((total, account) => total + account.transactionCount, 0),
)
</script>

<template>
  <div>
    <div class="px-5 pt-4">
      <h2 class="font-mono text-[0.9375rem] font-medium text-ink">导出</h2>
    </div>

    <div class="px-5 pt-3">
      <div class="h-px bg-rule-soft" role="separator" aria-hidden="true" />
    </div>

    <div class="space-y-3 px-5 pt-4">
      <a
        href="/api/export?format=json"
        download
        class="block border-2 border-ink px-4 py-3 text-center text-[0.9375rem] font-medium text-ink transition-colors active:bg-paper-sunk"
      >
        导出全部数据（JSON）
      </a>
      <p class="machine leading-relaxed">
        完整转储：账户、分类、流水、预算、周期规则<br />
        金额是<span class="text-ink">整数分</span>（1820 表示 ¥18.20）<br />
        这个文件可以用来把账本搬到别处
      </p>

      <a
        href="/api/export?format=csv"
        download
        class="mt-5 block border border-rule px-4 py-3 text-center text-[0.9375rem] text-ink transition-colors active:bg-paper-sunk"
      >
        导出流水表（CSV）
      </a>
      <p class="machine leading-relaxed">
        Excel / Numbers 直接打得开<br />含 UTF-8 BOM，中文不会乱码<br />
        金额是<span class="text-ink">带符号的元</span>（−18.20 表示支出）<br />
        没有分类归属，表格里自己筛
      </p>
    </div>

    <div class="px-5 pt-4">
      <div class="perf" role="separator" aria-hidden="true" />
    </div>

    <p class="px-5 pb-4 pt-3 text-[0.75rem] leading-relaxed text-ink-faint">
      <template v-if="txnCount > 0">
        本账簿累计 {{ txnCount }} 笔，导出的是全部历史，不是当前月。<br />
      </template>
      导出不会修改任何数据，随时可以导。
    </p>
  </div>
</template>
