import axios from 'axios'

/**
 * 博客项目快照（同源 JSON）
 *
 * 由 tools/sync-projects.mjs 从 https://muyudada.dpdns.org/projects/ 抓取生成，
 * 落到 public/muyu-projects.json。博客站点没有 CORS 头，浏览器不能直接抓，
 * 所以走构建期快照，页面同源读取。
 */

export interface MuyuProject {
  title: string
  url: string
  tags: string[]
  description: string
}

function projectsUrl(): string {
  return `${import.meta.env.BASE_URL}muyu-projects.json`
}

export async function getMuyuProjects(limit = 4): Promise<MuyuProject[]> {
  const response = await axios.get(projectsUrl(), { timeout: 8000 })
  const raw = Array.isArray(response.data) ? response.data : response.data?.items
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item: any) => item && typeof item.title === 'string' && typeof item.url === 'string')
    .map((item: any) => ({
      title: item.title,
      url: item.url,
      tags: Array.isArray(item.tags) ? item.tags : [],
      description: typeof item.description === 'string' ? item.description : '',
    }))
    .slice(0, limit)
}
