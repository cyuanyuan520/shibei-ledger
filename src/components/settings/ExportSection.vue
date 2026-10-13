<!-- 使用浏览器原生下载，入口注明金额单位。 -->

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
        包含账户、分类、流水、预算和周期规则<br />
        金额单位为<span class="text-ink">分</span>（1820 表示 ¥18.20）
      </p>

      <a
        href="/api/export?format=csv"
        download
        class="mt-5 block border border-rule px-4 py-3 text-center text-[0.9375rem] text-ink transition-colors active:bg-paper-sunk"
      >
        导出流水表（CSV）
      </a>
      <p class="machine leading-relaxed">
        可用 Excel 或 Numbers 打开，包含分类和账户<br />
        金额单位为<span class="text-ink">元</span>（−18.20 表示支出）<br />
        汇总收支时请排除转账
      </p>
    </div>

    <div class="px-5 pt-4">
      <div class="perf" role="separator" aria-hidden="true" />
    </div>

    <p class="px-5 pb-4 pt-3 text-[0.75rem] leading-relaxed text-ink-faint">
      导出全部历史记录，不限当前月。<br />
      导出不会修改原数据。
    </p>
  </div>
</template>
