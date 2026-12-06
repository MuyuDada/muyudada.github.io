#!/usr/bin/env node
/**
 * 同步 GitHub 语言分布 → tonks 版主页「最近在鼓捣什么」卡片
 *
 * 为什么不用 api.github.com：
 *   未认证的 REST API 限流 60 次/小时（按出口 IP 计），
 *   一旦撞上限流，卡片就只剩一个空圆环。改成构建期快照后彻底摆脱限流。
 *
 * 抓取方式：解析个人主页的仓库列表页
 *   https://github.com/MuyuDada?tab=repositories&per_page=100
 *   每个仓库的语言在 <span itemprop="programmingLanguage"> 里，无需 Token。
 *
 * 输出：
 *   .tonks-home-upstream/public/muyu-langs.json   构建源
 *   jianjie/muyu-langs.json                       已部署副本
 *
 * 用法：
 *   node tools/sync-langs.mjs
 */

import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const OUT = join(ROOT, ".tonks-home-upstream", "public", "muyu-langs.json");
const DEPLOYED = join(ROOT, "jianjie", "muyu-langs.json");

const USERNAME = process.env.GITHUB_USERNAME || "MuyuDada";
const PAGE = `https://github.com/${USERNAME}?tab=repositories&per_page=100`;

/** 与前端 src/api/github.ts 的 LANGUAGE_COLORS 保持一致的常用配色 */
const LANGUAGE_COLORS = {
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  Vue: "#41b883",
  HTML: "#e34c26",
  CSS: "#563d7c",
  SCSS: "#c6538c",
  Python: "#3572A5",
  Java: "#b07219",
  "C++": "#f34b7d",
  C: "#555555",
  "C#": "#178600",
  Go: "#00ADD8",
  Rust: "#dea584",
  PHP: "#4F5D95",
  Ruby: "#701516",
  Shell: "#89e051",
  PowerShell: "#012456",
  Dockerfile: "#384d54",
  Astro: "#ff5a03",
  Svelte: "#ff3e00",
  Kotlin: "#A97BFF",
  Swift: "#F05138",
  Dart: "#00B4AB",
  Lua: "#000080",
  Markdown: "#083fa1",
  Batchfile: "#C1F12E",
  Nix: "#7e7eff",
  Haskell: "#5e5086",
  Perl: "#0298c3",
  R: "#198CE7",
  "Jupyter Notebook": "#DA5B0B",
};

async function fetchPage() {
  const attempts = 3;
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(PAGE, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36",
          "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        },
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      if (!html || html.length < 5000) throw new Error(`响应过短（${html.length} 字节）`);
      return html;
    } catch (err) {
      lastErr = err;
      console.warn(`第 ${i}/${attempts} 次拉取失败：${err.message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  throw new Error(`拉取 ${PAGE} 失败：${lastErr?.message}`);
}

function parseLanguages(html) {
  const counter = new Map();
  // 仓库条目与语言标记一一对应（无语言的仓库不渲染该 span）
  for (const m of html.matchAll(/itemprop="programmingLanguage"[^>]*>([^<]+)</g)) {
    const name = m[1].trim();
    if (!name) continue;
    counter.set(name, (counter.get(name) || 0) + 1);
  }
  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, repoCount]) => ({
      name,
      repoCount,
      color: LANGUAGE_COLORS[name] || "#8b949e",
    }));
}

async function main() {
  const html = await fetchPage();
  const langs = parseLanguages(html);
  if (!langs.length) throw new Error("没解析出任何语言，中止以免把快照清空。");

  const repoTotal = (html.match(/itemprop="name codeRepository"/g) || []).length;

  const payload =
    JSON.stringify(
      {
        generated: new Date().toISOString().slice(0, 19),
        source: PAGE,
        username: USERNAME,
        repoTotal,
        items: langs,
      },
      null,
      2,
    ) + "\n";

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, payload, "utf8");
  if (existsSync(dirname(DEPLOYED))) writeFileSync(DEPLOYED, payload, "utf8");

  console.log(`已同步 ${langs.length} 种语言（共 ${repoTotal} 个仓库）：`);
  langs.slice(0, 8).forEach((l) => console.log(`  ${l.name} × ${l.repoCount}`));
}

main().catch((err) => {
  console.error("同步失败：", err.message);
  process.exit(1);
});
