<script setup lang="ts">
/**
 * 中心头像。
 *
 * 用主页同一张动图 static/img/favicon.gif（圆形 Nyan cat），不再叠加
 * logokuang 边框装饰 —— 110px 的小尺寸下边框细节会挤在一起，只保留干净的圆头像。
 */
import { ref } from 'vue'

withDefaults(
  defineProps<{
    size?: number
  }>(),
  { size: 100 },
)

const emit = defineEmits<{ click: [] }>()

const faceReady = ref(false)
</script>

<template>
  <div class="relative inline-flex">
    <!-- 暗色自发光呼吸层（在 button 外层，不被裁切）-->
    <div
      class="hidden dark:block absolute -inset-1 rounded-full pointer-events-none animate-avatar-glow"
    />
    <button
      class="avatar-logo group relative rounded-full bg-transparent p-0 border-0 transition-transform duration-300 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 cursor-pointer"
      :style="{ width: `${size}px`, height: `${size}px` }"
      aria-label="点击展开主页"
      @click="emit('click')"
    >
      <!-- 圆形头像：与主页 .logo 同一张动图 -->
      <img
        src="/static/img/favicon.gif"
        alt="Muyu"
        class="avatar-face absolute inset-0 w-full h-full rounded-full object-cover pointer-events-none select-none"
        :class="faceReady ? 'opacity-100' : 'opacity-0'"
        style="transition: opacity 0.4s"
        draggable="false"
        @load="faceReady = true"
      />
    </button>
  </div>
</template>

<style scoped>
.avatar-face {
  /* 主页 .logo 的投影 */
  box-shadow: 0 12px 30px -14px rgba(23, 43, 74, 0.35);
}
</style>
