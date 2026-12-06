import axios from 'axios'

/**
 * GitHub 统计 —— 直连公开接口，不依赖自建后端。
 *
 * 贡献热力图：github-contributions-api.jogruber.de（公开、CORS 开放，
 *   从 GitHub 公开贡献日历聚合，免 Token）
 * 语言分布：api.github.com 用户仓库列表（未认证限流 60 次/小时，
 *   一次页面加载只打一次，足够用）
 */

export interface ContributionDay {
  date: string
  count: number
  level: 0 | 1 | 2 | 3 | 4
}

export interface TopLanguage {
  name: string
  color: string
  repoCount?: number
  /** @deprecated Compatibility field from the old API. */
  stars: number
}

export interface GitHubStatsResponse {
  success: boolean
  username: string
  totalContributions: number
  days: ContributionDay[]
  topLanguages: TopLanguage[]
  error?: string
}

const USERNAME = (import.meta.env.VITE_GITHUB_USERNAME as string | undefined) || 'MuyuDada'

/** GitHub 官方语言配色（常用项，未命中走灰） */
const LANGUAGE_COLORS: Record<string, string> = {
  JavaScript: '#f1e05a',
  TypeScript: '#3178c6',
  Vue: '#41b883',
  HTML: '#e34c26',
  CSS: '#563d7c',
  SCSS: '#c6538c',
  Python: '#3572A5',
  Java: '#b07219',
  'C++': '#f34b7d',
  C: '#555555',
  'C#': '#178600',
  Go: '#00ADD8',
  Rust: '#dea584',
  PHP: '#4F5D95',
  Ruby: '#701516',
  Shell: '#89e051',
  PowerShell: '#012456',
  Dockerfile: '#384d54',
  Astro: '#ff5a03',
  Svelte: '#ff3e00',
  Kotlin: '#A97BFF',
  Swift: '#F05138',
  Dart: '#00B4AB',
  Lua: '#000080',
  Markdown: '#083fa1',
  Batchfile: '#C1F12E',
  Nix: '#7e7eff',
  Haskell: '#5e5086',
  Perl: '#0298c3',
  R: '#198CE7',
  'Jupyter Notebook': '#DA5B0B',
}

interface RepoItem {
  language?: string | null
  stargazers_count?: number
}

/** 从仓库列表聚合语言分布（按仓库数量排序，取前 6） */
function aggregateLanguages(repos: RepoItem[]): TopLanguage[] {
  const counter = new Map<string, { repoCount: number; stars: number }>()
  for (const repo of repos) {
    const name = repo.language
    if (!name) continue
    const prev = counter.get(name) || { repoCount: 0, stars: 0 }
    counter.set(name, {
      repoCount: prev.repoCount + 1,
      stars: prev.stars + (repo.stargazers_count || 0),
    })
  }
  return [...counter.entries()]
    .sort((a, b) => b[1].repoCount - a[1].repoCount)
    .slice(0, 6)
    .map(([name, stat]) => ({
      name,
      color: LANGUAGE_COLORS[name] || '#8b949e',
      repoCount: stat.repoCount,
      stars: stat.stars,
    }))
}

/** 获取 GitHub 贡献统计（贡献日历 + 语言分布） */
export async function getGitHubStats(): Promise<GitHubStatsResponse> {
  const [contribRes, reposRes] = await Promise.allSettled([
    axios.get(`https://github-contributions-api.jogruber.de/v4/${USERNAME}?y=last`, {
      timeout: 12_000,
    }),
    axios.get(`https://api.github.com/users/${USERNAME}/repos`, {
      timeout: 12_000,
      params: { per_page: 100, sort: 'pushed' },
    }),
  ])

  const days: ContributionDay[] = []
  let totalContributions = 0

  if (contribRes.status === 'fulfilled') {
    const raw = contribRes.value.data as {
      total?: Record<string, number>
      contributions?: Array<{ date: string; count: number; level: number }>
    }
    totalContributions = Number(raw?.total?.lastYear ?? 0)
    for (const item of raw?.contributions || []) {
      if (!item?.date) continue
      days.push({
        date: item.date,
        count: Number(item.count) || 0,
        level: Math.min(4, Math.max(0, Number(item.level) || 0)) as 0 | 1 | 2 | 3 | 4,
      })
    }
  }

  const topLanguages =
    reposRes.status === 'fulfilled' && Array.isArray(reposRes.value.data)
      ? aggregateLanguages(reposRes.value.data as RepoItem[])
      : []

  if (!days.length && !topLanguages.length) {
    return {
      success: false,
      username: USERNAME,
      totalContributions: 0,
      days: [],
      topLanguages: [],
      error: 'GitHub 公开接口暂不可用（可能触发限流，稍后再试）',
    }
  }

  return { success: true, username: USERNAME, totalContributions, days, topLanguages }
}
