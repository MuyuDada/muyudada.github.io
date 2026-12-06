#!/usr/bin/env node
/**
 * 部署 tonks 版主页：.tonks-home-upstream/dist → jianjie/
 *
 * 为什么需要这个脚本：
 * 1. jianjie/ 是「整体替换」式部署，旧文件必须清干净。
 *    曾经因为 jianjie/fonts 是个文件、dist 里是目录，导致 caveat.woff2 一直 404。
 * 2. 根目录 404.html 是全站 404 页（GitHub Pages 只认根目录这个），
 *    它的文件名带 hash，每次构建都会变，必须跟着 dist/404.html 一起换，
 *    否则 404 页会引用到已经不存在的 JS。
 * 3. 文章 / 项目快照要顺带刷新，免得新文章要等定时任务。
 *
 * 用法：
 *   node tools/deploy-jianjie.mjs            # 用现有 dist 部署
 *   node tools/deploy-jianjie.mjs --build    # 先构建再部署
 */

import { cpSync, existsSync, rmSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const UPSTREAM = join(ROOT, ".tonks-home-upstream");
const DIST = join(UPSTREAM, "dist");
const TARGET = join(ROOT, "jianjie");

const DO_BUILD = process.argv.includes("--build");

function run(cmd, args, cwd, useShell = false) {
  console.log(`\n$ ${cmd} ${args.join(" ")}`);
  // npx 在 Windows 上是 .cmd，必须走 shell；node 不能走 shell，
  // 否则含空格的绝对路径（C:\Users\...\HOME page\...）会被截断成 MODULE_NOT_FOUND
  execFileSync(cmd, args, { cwd, stdio: "inherit", shell: useShell });
}

function main() {
  if (DO_BUILD) {
    run("npx", ["vue-tsc", "-b"], UPSTREAM, true);
    run("npx", ["vite", "build"], UPSTREAM, true);
  }

  if (!existsSync(DIST)) {
    throw new Error(`找不到构建产物 ${DIST}，先跑一次构建（或加 --build）`);
  }

  // 1. 整体替换 jianjie/（不留旧文件，避免目录/文件同名冲突）
  console.log("\n替换 jianjie/ …");
  rmSync(TARGET, { recursive: true, force: true });
  cpSync(DIST, TARGET, { recursive: true });

  // 2. 根目录 404.html 跟随最新产物（文件名带 hash，必须一起换）
  const dist404 = join(DIST, "404.html");
  if (existsSync(dist404)) {
    copyFileSync(dist404, join(ROOT, "404.html"));
    console.log("已同步根 404.html");
  }

  // 3. 刷新文章 / 项目 / 语言快照（失败不阻断部署，页面会读上一版快照）
  for (const script of ["sync-posts.mjs", "sync-projects.mjs", "sync-langs.mjs"]) {
    try {
      run("node", [join(HERE, script)], ROOT);
    } catch (err) {
      console.warn(`⚠ ${script} 失败（沿用旧快照）：${err.message}`);
    }
  }

  console.log("\n部署完成：jianjie/ + 404.html 已更新");
}

try {
  main();
} catch (err) {
  console.error("部署失败：", err.message);
  process.exit(1);
}
