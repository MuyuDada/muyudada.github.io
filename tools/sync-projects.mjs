#!/usr/bin/env node
/**
 * 同步博客项目列表 → tonks 版主页「我的最新动态」的「项目」标签页
 *
 * 博客是 Astro 静态站，/projects/ 页面里每个项目是一张 .project-card，
 * 带 data-tags 与 .post-card-title / .description 节点。博客没开 CORS，
 * 浏览器不能直接跨域抓，所以和文章快照一样做构建期快照。
 *
 * 输出：
 *   .tonks-home-upstream/public/muyu-projects.json  构建源
 *   jianjie/muyu-projects.json                      已部署副本
 *
 * 用法：
 *   node tools/sync-projects.mjs
 */

import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const OUT = join(ROOT, ".tonks-home-upstream", "public", "muyu-projects.json");
const DEPLOYED = join(ROOT, "jianjie", "muyu-projects.json");

const SITE = "https://muyudada.dpdns.org";
const PAGE = `${SITE}/projects/`;

function decodeEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function parseProjects(html) {
  // 每张卡片以 <div class="project-card 开头，切段后逐段提取字段
  const chunks = html.split('<div class="project-card').slice(1);
  const projects = [];

  for (const chunk of chunks) {
    const tags = (chunk.match(/data-tags="([^"]*)"/) || [])[1] || "";
    const url = (chunk.match(/href="(\/projects\/[^"]+)"/) || [])[1] || "";
    const titleHtml = (chunk.match(/class="post-card-title[^"]*"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || "";
    const descHtml = (chunk.match(/class="description[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div)>/) || [])[1] || "";

    const title = stripTags(titleHtml);
    if (!title || !url) continue;

    projects.push({
      title,
      url: `${SITE}${url}`,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      description: stripTags(descHtml),
    });
  }

  return projects;
}

async function fetchPage() {
  const attempts = 3;
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(PAGE, {
        headers: { "User-Agent": "muyu-projects-sync" },
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      if (!html || html.length < 1000) throw new Error(`响应过短（${html.length} 字节）`);
      return html;
    } catch (err) {
      lastErr = err;
      console.warn(`第 ${i}/${attempts} 次拉取失败：${err.message}`);
      if (i < attempts) await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  throw new Error(`拉取 ${PAGE} 失败：${lastErr?.message}`);
}

async function main() {
  const html = await fetchPage();
  const projects = parseProjects(html);
  if (!projects.length) {
    throw new Error("没解析出任何项目，中止以免把快照清空。");
  }

  const payload = JSON.stringify(
    { generated: new Date().toISOString().slice(0, 19), page: PAGE, items: projects },
    null,
    2,
  ) + "\n";

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, payload, "utf8");
  if (existsSync(dirname(DEPLOYED))) writeFileSync(DEPLOYED, payload, "utf8");

  console.log(`已同步 ${projects.length} 个项目：`);
  projects.slice(0, 5).forEach((p, i) => console.log(`  ${i + 1}. ${p.title} [${p.tags.join(" / ")}]`));
}

main().catch((err) => {
  console.error("同步失败：", err.message);
  process.exit(1);
});
