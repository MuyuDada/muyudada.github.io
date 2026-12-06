import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import searchPlugin from './scripts/search-artifacts.mjs'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = process.env.VITE_API_TARGET || env.VITE_API_TARGET || 'http://localhost:9010'
  const articleIndexTarget = process.env.VITE_ARTICLE_INDEX_TARGET || env.VITE_ARTICLE_INDEX_TARGET || 'https://muyudada.dpdns.org'

  return {
    base: '/jianjie/',
    plugins: [
      vue(),
      searchPlugin(),
      {
        // 把产物里「运行时才拼出来」的根级资源路径补上子路径前缀。
        //
        // 这些路径写在 TS 字符串或 JSON 数据里（如 pet-reaction-assets.json 的
        // `/emojis/v1/laopu/happy-1.jpg`），Vite 不会像处理模板那样自动加 base，
        // 部署到 /jianjie/ 后会打到站点根目录而 404。
        //
        // 注意：Vite 已按 base 把模板里的绝对路径重写成 `/jianjie/assets/xxx`，
        // 直接 replaceAll 会二次前缀成 `/jianjie/jianjie/...`，所以先用占位符保护。
        name: 'jianjie-asset-paths',
        enforce: 'post',
        generateBundle(_options, bundle) {
          const BASE = '/jianjie/'
          const PREFIXES = ['assets/', 'emojis/', 'models/', 'mediapipe/']
          for (const output of Object.values(bundle)) {
            if (output.type !== 'chunk') continue
            let code = output.code
            // 1. 保护已经带过前缀的路径
            const guards = PREFIXES.map((prefix, i) => ({
              prefixed: `${BASE}${prefix}`,
              guard: `\u0000JIANJIE_${i}\u0000`,
            }))
            for (const { prefixed, guard } of guards) code = code.replaceAll(prefixed, guard)
            // 2. 给裸路径补前缀
            for (const prefix of PREFIXES) code = code.replaceAll(`/${prefix}`, `${BASE}${prefix}`)
            // 3. 还原
            for (const { prefixed, guard } of guards) code = code.replaceAll(guard, prefixed)
            output.code = code
          }
        },
      },
    ],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '^/community/articles\\.json(?:\\?|$)': { target: articleIndexTarget, changeOrigin: true },
        '/api': { target: apiTarget, changeOrigin: true, rewrite: path => path.slice(4) },
        '/images': { target: apiTarget, changeOrigin: true },
        '/music': { target: apiTarget, changeOrigin: true },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      rollupOptions: { output: { manualChunks: {
        'vue-vendor': ['vue', 'vue-router', 'pinia'],
        'echarts-vendor': ['echarts', 'vue-echarts'],
        'mediapipe-vendor': ['@mediapipe/tasks-vision'],
        'pixi-vendor': ['pixi.js', 'pixi-live2d-display'],
      } } },
    },
  }
})
