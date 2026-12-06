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

export function getLyrics(filename: string): Promise<string> {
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
