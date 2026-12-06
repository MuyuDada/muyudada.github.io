import { api } from './index'
import axios from 'axios'

export interface MusicFile {
  filename: string
  title: string
  artist: string
  hasLyrics?: boolean
  hasCover?: boolean
  coverUrl?: string | null
  coverVersion?: number | null
  /** 外部歌单（Meting）直链：音频地址 */
  streamUrl?: string
  /** 外部歌单（Meting）直链：LRC 地址 */
  lyricsUrl?: string | null
}

export interface MusicListResponse {
  success: boolean
  music: MusicFile[]
}

/** Read-only public playlist endpoint. When configured, translate Meting API
 * output to the library contract used by the upstream vinyl/player widgets. */
export async function getMusicList() {
  const externalUrl = import.meta.env.VITE_MUSIC_LIST_URL as string | undefined
  if (externalUrl) {
    const response = await axios.get<any[]>(externalUrl, { timeout: 12000 })
    const music = (Array.isArray(response.data) ? response.data : []).filter(song => song?.name && song?.url)
      .map((song, index) => ({
        filename: `playlist-${index + 1}`,
        title: String(song.name),
        artist: String(song.artist || '未知歌手'),
        hasLyrics: Boolean(song.lrc),
        hasCover: Boolean(song.pic),
        coverUrl: song.pic || null,
        streamUrl: song.url,
        lyricsUrl: song.lrc || null,
      }))
    return { success: true, music } as MusicListResponse & { music: Array<MusicFile & { streamUrl: string; lyricsUrl: string | null }> }
  }
  return api.get<MusicListResponse>('/music/list').then(r => r.data)
}

/** Upload music (requires compatible backend). */
export function uploadMusic(file: File, title?: string, artist?: string, lyrics?: File | null, cover?: File | null) {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('title', title || file.name.replace(/\.[^.]+$/, ''))
  formData.append('artist', artist || 'Unknown')
  if (lyrics) formData.append('lyrics', lyrics)
  if (cover) formData.append('cover', cover)
  return api.post('/music/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
}

export function uploadMusicCover(filename: string, cover: File) {
  const formData = new FormData()
  formData.append('filename', filename)
  formData.append('cover', cover)
  return api.post('/music/cover/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
}

export function getMusicCoverUrl(filename: string): string {
  const externalBase = import.meta.env.VITE_MUSIC_BASE_URL as string | undefined
  if (externalBase) return `${externalBase.replace(/\/$/, '')}/cover/${encodeURIComponent(filename)}`
  return `/music/cover/${encodeURIComponent(filename)}`
}

/**
 * 给封面地址追加版本号（换封面后强制刷新缓存）。
 *
 * 注意：Meting 的 type=pic 地址本身就带查询串（?server=netease&type=pic&id=...），
 * 若直接用 `?v=0` 追加，id 会变成 `xxx?v=0`，网易云重定向出
 * `.../109951165566698811?v=0.jpg` 这种不存在的路径，封面 404。
 * 所以已有查询串时必须用 & 连接。
 */
export function withCoverVersion(url: string, version?: number | null): string {
  if (!url) return url
  const sep = url.includes('?') ? '&' : '?'
  return `${url}${sep}v=${version || 0}`
}

/**
 * 拉取歌词文本。
 *
 * 兼容两种来源：
 * 1. 外部歌单（Meting）：每首歌自带 `lyricsUrl`（type=lrc 的纯文本 LRC，带 CORS），
 *    直接请求它 —— 本站是纯静态托管，没有 `/api/music/lyrics/*` 后端。
 * 2. 自建后端：走 `/api/music/lyrics/:filename`。
 *
 * 优先用直链，否则用后端；失败一律返回空串（桌宠歌词模式会退化成音符）。
 */
export function getLyrics(song: string | MusicFile): Promise<string> {
  const directUrl = typeof song === 'string' ? null : song.lyricsUrl
  if (directUrl) {
    // 用裸 axios：不走 api 实例的 baseURL / 管理员密钥拦截器
    return axios
      .get(directUrl, { responseType: 'text', timeout: 12000 })
      .then((r) => (typeof r.data === 'string' ? r.data : ''))
      .catch(() => '')
  }
  const filename = typeof song === 'string' ? song : song.filename
  return api.get(`/music/lyrics/${encodeURIComponent(filename)}`, { responseType: 'text' })
    .then(r => typeof r.data === 'string' ? r.data : '').catch(() => '')
}

export function deleteMusic(filename: string) {
  return api.post('/music/delete', { filename }).then(r => r.data)
}

export function reorderMusic(order: string[]) {
  return api.post('/music/reorder', { order }).then(r => r.data)
}

/** Get stream from a public Muyu playlist service or a configured backend. */
export function getMusicStreamUrl(filename: string): string {
  const base = import.meta.env.VITE_MUSIC_BASE_URL as string | undefined
  if (base && filename.startsWith('playlist-')) return `${base.replace(/\/$/, '')}/${encodeURIComponent(filename)}`
  return `/music/${encodeURIComponent(filename)}`
}
