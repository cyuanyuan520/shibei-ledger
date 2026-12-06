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

      <a
        href="/api/export?format=csv"
        download
        class="mt-5 block border border-rule px-4 py-3 text-center text-[0.9375rem] text-ink transition-colors active:bg-paper-sunk"
      >
        导出流水表（CSV）
      </a>
    </div>

    <div class="px-5 pt-4">
      <div class="perf" role="separator" aria-hidden="true" />
    </div>
  </div>
</template>
