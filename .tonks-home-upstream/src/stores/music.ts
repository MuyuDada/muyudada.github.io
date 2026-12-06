import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import {
  getMusicList, uploadMusic, deleteMusic, reorderMusic, getMusicStreamUrl,
  getMusicCoverUrl, uploadMusicCover, type MusicFile,
} from '@/api/music'

type ExtendedMusicFile = MusicFile & { streamUrl?: string; lyricsUrl?: string | null }
export type ShuffleMode = 'off' | 'on'
export type RepeatMode = 'off' | 'all' | 'one'

export const useMusicStore = defineStore('music', () => {
  const songs = ref<ExtendedMusicFile[]>([])
  const currentIndex = ref(-1)
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const loading = ref(false)
  const shuffleMode = ref<ShuffleMode>('off')
  const repeatMode = ref<RepeatMode>('all')
  const currentSong = computed<ExtendedMusicFile | null>(() => currentIndex.value >= 0 && currentIndex.value < songs.value.length ? songs.value[currentIndex.value] : null)
  const isEmpty = computed(() => songs.value.length === 0)

  async function fetchList() {
    loading.value = true
    try {
      const res = await getMusicList()
      if (!res.success) return
      const prevFilename = currentSong.value?.filename
      songs.value = res.music as ExtendedMusicFile[]
      if (prevFilename && !songs.value.some(song => song.filename === prevFilename)) { currentIndex.value = -1; isPlaying.value = false }
      else if (prevFilename) currentIndex.value = songs.value.findIndex(song => song.filename === prevFilename)
      if (songs.value.length && currentIndex.value < 0) currentIndex.value = 0
    } finally { loading.value = false }
  }
  function play(index: number) { if (index >= 0 && index < songs.value.length) { currentIndex.value = index; isPlaying.value = true } }
  function playSong(song: MusicFile) { const index = songs.value.findIndex(item => item.filename === song.filename); if (index >= 0) play(index) }
  function togglePlay() { if (currentIndex.value < 0 && songs.value.length) play(0); else isPlaying.value = !isPlaying.value }
  function next() { if (!songs.value.length) return; if (shuffleMode.value === 'on' && songs.value.length > 1) { let index = Math.floor(Math.random() * songs.value.length); if (index === currentIndex.value) index = (index + 1) % songs.value.length; currentIndex.value = index } else currentIndex.value = (currentIndex.value + 1) % songs.value.length; isPlaying.value = true }
  function prev() { if (!songs.value.length) return; currentIndex.value = (currentIndex.value - 1 + songs.value.length) % songs.value.length; isPlaying.value = true }
  function toggleShuffle() { shuffleMode.value = shuffleMode.value === 'off' ? 'on' : 'off' }
  function cycleRepeat() { const modes: RepeatMode[] = ['off','all','one']; repeatMode.value = modes[(modes.indexOf(repeatMode.value)+1)%modes.length] }
  function stop() { isPlaying.value = false; currentIndex.value = -1 }
  async function upload(file: File, title?: string, artist?: string, lyrics?: File | null, cover?: File | null) { const result = await uploadMusic(file,title,artist,lyrics,cover); if(result.success) await fetchList(); return result }
  async function uploadCover(filename: string, cover: File) { const result = await uploadMusicCover(filename,cover); if(result.success) await fetchList(); return result }
  async function remove(filename: string) { const result = await deleteMusic(filename); if(result.success) await fetchList(); return result }
  async function reorder(order: string[]) { const result = await reorderMusic(order); if(result.success) await fetchList(); return result }
  function getStreamUrl(filename: string) { const song = songs.value.find(item=>item.filename===filename); return song?.streamUrl || getMusicStreamUrl(filename) }
  function getCoverUrl(filename: string) { const song=songs.value.find(item=>item.filename===filename); return song?.coverUrl || getMusicCoverUrl(filename) }
  return { songs,currentIndex,currentSong,isPlaying,currentTime,duration,loading,shuffleMode,repeatMode,isEmpty,fetchList,play,playSong,togglePlay,next,prev,toggleShuffle,cycleRepeat,stop,upload,uploadCover,remove,reorder,getStreamUrl,getCoverUrl }
})
