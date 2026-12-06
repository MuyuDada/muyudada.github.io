# 构建源说明

这个目录是 `/jianjie/` 主页的**构建源**，基于 [DrTonks/tonks-home](https://github.com/DrTonks/tonks-home) 魔改。

## 为什么这里没有 .git

原本是 `git clone` 下来的独立仓库，但嵌套在主仓库里会被 git 当成 submodule
（只记录一个 commit 指针，源码不进主仓库）。为了让魔改内容能随主仓库一起版本化，
这里把上游 `.git` 剥掉了，改由主仓库统一管理。

剥离时的上游基线：`9d55e73 fix(home): open project and timeline pages from update cards`

## 同步上游更新

```bash
# 在仓库外找一个临时目录
git clone https://github.com/DrTonks/tonks-home.git /tmp/tonks-upstream
# 对比改动（上游 → 本项目）
diff -ru --exclude=node_modules --exclude=dist /tmp/tonks-upstream/src ./src
```

上游改动通常集中在 `src/components`、`src/composables`，本项目在 `src/api/*` 做了
「去后端化」改造（见下），直接覆盖文件前先确认没把本地适配冲掉。

## 本项目的改造点（与上游的差异）

| 文件 | 改了什么 |
|---|---|
| `src/api/music.ts` | 走 `VITE_MUSIC_LIST_URL`（网易云 Meting 歌单） |
| `src/api/device.ts` | 主接口缺失时直接用 Gist 兜底；毫秒时间戳转秒 |
| `src/api/github.ts` | 改为直连 `github-contributions-api.jogruber.de` + `api.github.com` |
| `src/api/calendar.ts` | 节假日内置（国务院办公厅表），事件改 localStorage |
| `src/api/todos.ts` | 待办改 localStorage |
| `src/api/agent.ts` | Agent 热力图直接返回空，避免 404 |
| `src/api/muyuPosts.ts` / `muyuProjects.ts` | 读同源快照 JSON |
| `src/composables/useWeatherVisitor.ts` | 和风天气 v1 直连 + `v2.xxapi.cn` IP 定位 |
| `src/components/blog/BlogUpdates.vue` | 去掉评论/社区入口，项目 tab 读快照 |
| `src/views/HomeView.vue` | 移除管理员登录、社区深链；移动端补音乐卡 |
| `vite.config.ts` | `base: /jianjie/`；资源前缀插件处理 assets/emojis/models/mediapipe |

## 构建与部署

```bash
cd ..                      # 回仓库根目录
node tools/deploy-jianjie.mjs --build
```

产物会整体替换 `jianjie/`，并同步根目录 `404.html` 与文章/项目快照。
