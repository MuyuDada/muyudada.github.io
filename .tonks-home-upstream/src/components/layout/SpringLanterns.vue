<script setup lang="ts">
/**
 * 春节灯笼挂件（纯 CSS，无图片、无外部依赖）
 *
 * 源自 huangwb8/bloghelper 的 deng.css，做了这些适配：
 * 1. 原 CSS 只写了 -webkit-animation 和 @-moz-keyframes，没有标准属性/关键帧。
 *    这里补全标准 @keyframes + animation，Firefox / 新版 Chrome 都能摆。
 * 2. 原来 z-index: 9999 会盖住右上角的主题切换按钮（z-40），降到 15。
 * 3. 右侧灯笼下移错落，避开主题按钮；吊绳相应加长，仍从视口顶部垂下。
 * 4. 暗色模式类名从 .night 改为本项目在用的 .dark。
 * 5. 窄屏整体 scale 缩小并贴边，右灯笼继续下移避开按钮。
 * 6. 展开态（卡片铺满）自动淡出让位，避免压住卡片标题和桌宠。
 * 7. 尊重 prefers-reduced-motion，用户关掉动效就不摆。
 */
defineProps<{
  /** 首页展开态：灯笼淡出让位给卡片内容 */
  dimmed?: boolean
}>()
</script>

<template>
  <div class="muyu-lanterns" :class="{ 'is-dimmed': dimmed }" aria-hidden="true">
    <div class="deng-box">
      <div class="deng">
        <div class="xian"></div>
        <div class="deng-a">
          <div class="deng-b"><div class="deng-t">春节</div></div>
        </div>
        <div class="shui shui-a"><div class="shui-c"></div><div class="shui-b"></div></div>
      </div>
    </div>
    <div class="deng-box1">
      <div class="deng">
        <div class="xian"></div>
        <div class="deng-a">
          <div class="deng-b"><div class="deng-t">快乐</div></div>
        </div>
        <div class="shui shui-a"><div class="shui-c"></div><div class="shui-b"></div></div>
      </div>
    </div>
  </div>
</template>

<style>
/* ---------- 位置与层级 ---------- */
.muyu-lanterns .deng-box,
.muyu-lanterns .deng-box1 {
  position: fixed;
  top: -30px;
  z-index: 15;
  pointer-events: none;
  transition: opacity 0.5s ease, filter 0.5s ease;
}

/* 展开态：卡片铺满整屏，灯笼淡出让位，避免压住卡片标题和桌宠 */
.muyu-lanterns.is-dimmed .deng-box,
.muyu-lanterns.is-dimmed .deng-box1 {
  opacity: 0.38;
  filter: saturate(0.75);
}
.muyu-lanterns .deng-box {
  left: 5px;
}
/* 右侧灯笼下移错落：右上角有主题切换按钮（fixed top-5 right-5, z-40），
   贴顶挂会和按钮压在一起。下移后两个灯笼高低错落反而更自然。 */
.muyu-lanterns .deng-box1 {
  right: 5px;
  top: 34px;
}

/* ---------- 灯笼主体 ---------- */
.muyu-lanterns .deng {
  position: relative;
  width: 120px;
  height: 90px;
  margin: 50px;
  background: rgba(216, 0, 15, 0.8);
  border-radius: 50% 50%;
  transform-origin: 50% -100px;
  animation: muyu-lantern-swing 3s infinite ease-in-out;
  box-shadow: -5px 5px 50px 4px rgba(250, 108, 0, 1);
}
/* 左右两个灯笼摆动周期错开，看起来才自然 */
.muyu-lanterns .deng-box1 .deng {
  animation-duration: 5s;
  box-shadow: -5px 5px 30px 4px rgba(252, 144, 61, 1);
}

.muyu-lanterns .deng-a {
  width: 100px;
  height: 90px;
  background: rgba(216, 0, 15, 0.1);
  margin: 12px 8px 8px 10px;
  border-radius: 50% 50%;
  border: 2px solid #dc8f03;
}

.muyu-lanterns .deng-b {
  width: 45px;
  height: 90px;
  background: rgba(216, 0, 15, 0.1);
  margin: -2px 8px 8px 26px;
  border-radius: 50% 50%;
  border: 2px solid #dc8f03;
}

.muyu-lanterns .deng-t {
  font-family: 华文行楷, 'STXingkai', KaiTi, Arial, sans-serif;
  font-size: 1.5rem;
  color: #ffa500;
  font-weight: bold;
  line-height: 42px;
  text-align: center;
  width: 25px;
  margin: 0 auto;
}

/* ---------- 吊绳与流苏 ---------- */
.muyu-lanterns .xian {
  position: absolute;
  top: -20px;
  left: 60px;
  width: 2px;
  height: 20px;
  background: #dc8f03;
}
/* 右侧灯笼整体下移了 64px，吊绳跟着加长，仍然从视口顶部垂下来 */
.muyu-lanterns .deng-box1 .xian {
  top: -84px;
  height: 84px;
}

.muyu-lanterns .shui-a {
  position: relative;
  width: 5px;
  height: 20px;
  margin: -5px 0 0 59px;
  transform-origin: 50% -45px;
  animation: muyu-lantern-swing 4s infinite ease-in-out;
  background: #ffa500;
  border-radius: 0 0 5px 5px;
}

.muyu-lanterns .shui-b {
  position: absolute;
  top: 14px;
  left: -2px;
  width: 10px;
  height: 10px;
  background: #dc8f03;
  border-radius: 50%;
}

.muyu-lanterns .shui-c {
  position: absolute;
  top: 18px;
  left: -2px;
  width: 10px;
  height: 35px;
  background: #ffa500;
  border-radius: 0 0 0 5px;
}

/* ---------- 上下金边 ---------- */
.muyu-lanterns .deng::before {
  position: absolute;
  top: -7px;
  left: 29px;
  height: 12px;
  width: 60px;
  content: ' ';
  display: block;
  z-index: 2;
  border-radius: 5px 5px 0 0;
  border: solid 1px #dc8f03;
  background: linear-gradient(to right, #dc8f03, #ffa500, #dc8f03, #ffa500, #dc8f03);
}

.muyu-lanterns .deng::after {
  position: absolute;
  bottom: -7px;
  left: 10px;
  height: 12px;
  width: 60px;
  content: ' ';
  display: block;
  margin-left: 20px;
  border-radius: 0 0 5px 5px;
  border: solid 1px #dc8f03;
  background: linear-gradient(to right, #dc8f03, #ffa500, #dc8f03, #ffa500, #dc8f03);
}

/* ---------- 摆动 ---------- */
@keyframes muyu-lantern-swing {
  0% {
    transform: rotate(-10deg);
  }
  50% {
    transform: rotate(10deg);
  }
  100% {
    transform: rotate(-10deg);
  }
}

/* ---------- 窄屏：整体缩小并贴边 ---------- */
@media (max-width: 768px) {
  .muyu-lanterns .deng-box {
    top: -34px;
  }
  /* 窄屏右灯笼继续下移：主题按钮在 top-5 right-5，贴顶挂会直接压在按钮上 */
  .muyu-lanterns .deng-box1 {
    top: 46px;
  }
  /* 吊绳按缩放比例加长，视觉上仍从视口顶部垂下来 */
  .muyu-lanterns .deng-box1 .xian {
    top: -124px;
    height: 124px;
  }
  .muyu-lanterns .deng-box {
    left: -34px;
    transform: scale(0.62);
    transform-origin: top left;
  }
  .muyu-lanterns .deng-box1 {
    right: -34px;
    transform: scale(0.62);
    transform-origin: top right;
  }
}

/* ---------- 尊重系统的减少动效设置 ---------- */
@media (prefers-reduced-motion: reduce) {
  .muyu-lanterns .deng,
  .muyu-lanterns .shui-a {
    animation: none;
  }
}
</style>
