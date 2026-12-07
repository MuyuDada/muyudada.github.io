<script setup lang="ts">
import { useLanternStore } from '@/stores/lantern'

// 春节灯笼开关：春节期间默认开启，手动切换后以手动为准
const lantern = useLanternStore()
</script>

<template>
  <footer class="app-footer" aria-label="网站备案信息">
    <div class="app-footer__content">
      <span>© 2026 Muyu. All Rights Reserved.</span>
      <span class="app-footer__divider" aria-hidden="true">·</span>
      <a href="https://icp.gov.moe/?keyword=20266619" target="_blank" rel="noopener noreferrer" title="萌 ICP 备 20266619 号">
        萌ICP备20266619号
      </a>
      <span class="app-footer__divider" aria-hidden="true">·</span>
      <button
        type="button"
        class="app-footer__lantern"
        :class="{ 'is-on': lantern.enabled }"
        :aria-pressed="lantern.enabled"
        :title="lantern.enabled ? '关闭春节灯笼' : '打开春节灯笼'"
        @click="lantern.toggle()"
      >
        <span aria-hidden="true">🏮</span>
        <span>灯笼</span>
      </button>
    </div>
  </footer>
</template>

<style scoped>
.app-footer {
  position: fixed;
  z-index: 35;
  right: 0;
  bottom: max(6px, env(safe-area-inset-bottom));
  left: 0;
  display: flex;
  justify-content: center;
  padding: 0 3.5rem;
  pointer-events: none;
}

.app-footer__content {
  display: inline-flex;
  max-width: 100%;
  min-height: 24px;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 0.25rem 0.7rem;
  color: hsl(var(--muted-foreground));
  background: hsl(var(--background) / 0);
  font-size: 9px;
  letter-spacing: 0.035em;
  line-height: 1.3;
  /* 0.2 几乎看不见；页脚现在有可点的灯笼开关，抬到 0.3 保证能找到 */
  opacity: 0.3;
  pointer-events: auto;
  transition:
    opacity 220ms ease,
    border-color 220ms ease,
    background-color 220ms ease,
    box-shadow 220ms ease,
    backdrop-filter 220ms ease;
}

.app-footer__content:hover,
.app-footer__content:focus-within {
  border-color: hsl(var(--border) / 0.75);
  background: hsl(var(--background) / 0.72);
  box-shadow: 0 6px 22px hsl(var(--foreground) / 0.08);
  backdrop-filter: blur(12px);
  opacity: 0.86;
}

.app-footer a {
  color: inherit;
  transition: color 160ms ease;
}

.app-footer a:hover,
.app-footer a:focus-visible {
  color: hsl(var(--primary));
  outline: none;
}

/* 春节灯笼开关：关闭态淡出，开启态高亮 */
.app-footer__lantern {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
  border: none;
  background: none;
  padding: 0;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  line-height: inherit;
  cursor: pointer;
  opacity: 0.55;
  transition:
    opacity 160ms ease,
    color 160ms ease;
}

.app-footer__lantern.is-on {
  opacity: 1;
  color: hsl(var(--primary));
}

.app-footer__lantern:hover,
.app-footer__lantern:focus-visible {
  opacity: 1;
  color: hsl(var(--primary));
  outline: none;
}

@media (max-width: 520px) {
  .app-footer {
    padding: 0 2.75rem;
  }

  .app-footer__content {
    flex-wrap: wrap;
    gap: 0.15rem 0.35rem;
    text-align: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-footer__content,
  .app-footer a {
    transition: none;
  }
}
</style>
