import axios from 'axios'

export interface MuyuPost {
  title: string
  url: string
  date?: string
  summary?: string
  category?: string
}

function postsUrl(): string {
  const explicitApi = import.meta.env.VITE_ARTICLE_INDEX_URL as string | undefined
  if (explicitApi) return explicitApi
  // The documented Muyu feed has no CORS headers, so use a same-origin snapshot
  // published by the static site instead of coupling this UI to a 3rd-party API.
  return `${import.meta.env.BASE_URL}muyu-posts.json`
}

export async function getMuyuPosts(limit = 3): Promise<MuyuPost[]> {
  const response = await axios.get(postsUrl(), { timeout: 8000, params: { limit } })
  const raw = Array.isArray(response.data) ? response.data : response.data?.items
  if (!Array.isArray(raw)) return []
  return raw.map((post: any) => ({ ...post, url: post.url || post.link }))
    .filter((post: any): post is MuyuPost => Boolean(post && typeof post.title === 'string' && typeof post.url === 'string'))
    .slice(0, limit)
}
