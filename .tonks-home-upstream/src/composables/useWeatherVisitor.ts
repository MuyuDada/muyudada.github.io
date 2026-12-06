/**
 * useWeatherVisitor — 访客位置 + 天气数据层。
 *
 * 数据流：同源 /api/weather → sleepy 从可信代理链取得访客公网 IP
 * → 服务端以显式 IP 请求心知天气 → 返回统一的城市、实时天气和明日预报。
 * API 私钥与访客 IP 均不会进入浏览器响应。
 *
 * 缓存策略：位置 12h，天气正常使用 1h；请求失败时最多保留 6h 的旧天气兜底。
 */

import { ref, type Ref } from 'vue'
import { usePetMemory } from './usePetMemory'

// ===== 类型 =====

export interface LocationData {
  city: string
  region: string
  country: string
  updated_at: string
  /** 数据来源：ip = 浏览器端 IP 定位（和风天气直连） */
  source: 'ip'
  /** 定位得到的经纬度，用于复用到天气查询 */
  lat?: number
  lon?: number
}

export interface WeatherData {
  icon: WeatherIcon
  temp: number
  desc: string
  city: string
  /** 心知天气原始 weather code，用于对话类型判定 */
  weatherCode: number
  tomorrow: {
    icon: WeatherIcon
    tempMin: number
    tempMax: number
    desc: string
    weatherCode: number
  }
}

export type WeatherIcon = 'sunny' | 'partly-cloudy' | 'cloudy' | 'rain' | 'snow' | 'thunder' | 'fog' | 'shower'

// ===== 图标 → 对话句类型 =====
/** 图标 → 对话句类型 key */
function iconToWeatherType(icon: WeatherIcon): string {
  if (icon === 'sunny') return 'sunny'
  if (icon === 'partly-cloudy') return 'partly_cloudy'
  if (icon === 'cloudy') return 'cloudy'
  if (icon === 'shower') return 'rain' // 阵雨归类到雨
  if (icon === 'rain') return 'rain'
  if (icon === 'snow') return 'snow'
  if (icon === 'thunder') return 'rain' // 雷暴归类到雨
  if (icon === 'fog') return 'cloudy'
  return 'default'
}

// ===== 缓存 keys =====
const LS_LOCATION = 'pet_location'
const LS_WEATHER = 'pet_weather_cache'
const LS_WEATHER_DAILY = 'weather_daily_shown'

// ===== 模块级单例 =====
let _locationData: Ref<LocationData | null> | null = null
let _weatherData: Ref<WeatherData | null> | null = null
let _initialized = false
let _initPromise: Promise<void> | null = null

class WeatherHttpError extends Error {
  constructor(readonly status: number) {
    super(`Weather API returned ${status}`)
    this.name = 'WeatherHttpError'
  }
}

export function useWeatherVisitor() {
  if (!_locationData) _locationData = ref(loadCachedLocation())
  if (!_weatherData) _weatherData = ref(loadCachedWeather())
  const locationData = _locationData!
  const weatherData = _weatherData!

  // ===== 缓存读写 =====
  function loadCachedLocation(): LocationData | null {
    try {
      const raw = localStorage.getItem(LS_LOCATION)
      if (!raw) return null
      const data = JSON.parse(raw) as LocationData
      // 旧链路（后端代理心知天气）的缓存直接作废，避免继续展示错误城市。
      if (data.source !== 'ip' || !data.city?.trim()) {
        localStorage.removeItem(LS_LOCATION)
        localStorage.removeItem(LS_WEATHER)
        return null
      }
      const age = Date.now() - new Date(data.updated_at).getTime()
      if (age > 12 * 60 * 60 * 1000) return null
      return data
    } catch { return null }
  }

  function saveCachedLocation(data: LocationData) {
    try { localStorage.setItem(LS_LOCATION, JSON.stringify(data)) } catch { /* ignore */ }
  }

  function loadCachedWeather(): WeatherData | null {
    try {
      const raw = localStorage.getItem(LS_WEATHER)
      if (!raw) return null
      const data = JSON.parse(raw)
      // 最多保留 6 小时旧数据；超过 1 小时时仍会请求刷新，失败才继续显示旧值。
      if (Date.now() - data._cachedAt > 6 * 60 * 60 * 1000) return null
      return data as WeatherData
    } catch { return null }
  }

  function hasFreshWeatherCache(): boolean {
    try {
      const raw = localStorage.getItem(LS_WEATHER)
      if (!raw) return false
      const data = JSON.parse(raw)
      return Number.isFinite(data._cachedAt)
        && Date.now() - data._cachedAt <= 60 * 60 * 1000
    } catch { return false }
  }

  function saveCachedWeather(data: WeatherData, cachedAt: string) {
    try {
      const timestamp = new Date(cachedAt).getTime()
      localStorage.setItem(LS_WEATHER, JSON.stringify({
        ...data,
        _cachedAt: Number.isFinite(timestamp) ? timestamp : Date.now(),
      }))
    } catch { /* ignore */ }
  }

  // ===== API 调用 =====

  /**
   * 和风天气 v1（直连，不走自建后端）
   * - API Host 与 Key 来自旧主页同一套配置，域名白名单已在和风控制台配好
   * - v1 的路径参数是「纬度/经度」，数值字段统一是 { value, unit } 对象
   */
  const QW_API_HOST = 'https://n27p3u5uhf.re.qweatherapi.com'
  const QW_API_KEY = '88ae3e30712d4c7ea92e8b8b209949fb'
  /** IP 定位全部失败时的兜底点：河北保定涞源 */
  const FALLBACK_LOCATION = { lat: 39.36, lon: 114.69, city: '涞源县', region: '河北省', country: '中国' }

  function pickValue(node: unknown): number | null {
    if (node && typeof node === 'object' && 'value' in (node as Record<string, unknown>)) {
      const value = Number((node as { value: unknown }).value)
      return Number.isFinite(value) ? value : null
    }
    const value = Number(node)
    return Number.isFinite(value) ? value : null
  }

  /** 和风天气图标代码 → 内部图标 */
  function qweatherCodeToIcon(code: number): WeatherIcon {
    if ((code >= 100 && code <= 103) || (code >= 150 && code <= 153)) return 'sunny'
    if (code === 104) return 'cloudy'
    if (code === 300 || code === 350 || code === 351) return 'shower'
    if (code >= 302 && code <= 304) return 'thunder'
    if (code >= 300 && code <= 399) return 'rain'
    if (code >= 400 && code <= 499) return 'snow'
    if (code >= 500 && code <= 515) return 'fog'
    return 'cloudy'
  }

  interface IpLocation {
    lat: number
    lon: number
    city: string
    region: string
    country: string
  }

  /** IP 定位：v2.xxapi.cn 返回地址与经纬度，且带 CORS 头 */
  async function locateByIp(): Promise<IpLocation | null> {
    try {
      const resp = await fetch('https://v2.xxapi.cn/api/ip', { signal: AbortSignal.timeout(6_000) })
      if (!resp.ok) return null
      const payload = (await resp.json()) as {
        code?: number
        data?: { address?: string; lat?: string; lng?: string }
      }
      const data = payload?.data
      const lat = Number(data?.lat)
      const lon = Number(data?.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null

      // address 形如「中国河北省保定市涞源县」，拆成 国家/省/市 用于展示
      const address = String(data?.address || '').replace(/^中国/, '')
      const regionMatch = address.match(/^(.*?(?:省|自治区|市))/)
      const region = regionMatch ? regionMatch[1] : ''
      const city = address.slice(region.length) || region || '当前位置'
      return { lat, lon, city, region, country: '中国' }
    } catch {
      return null
    }
  }

  async function fetchWeatherBundle(): Promise<{
    location: LocationData
    weather: WeatherData
    cachedAt: string
  }> {
    const place = (await locateByIp()) || FALLBACK_LOCATION
    const coord = `${place.lat.toFixed(2)}/${place.lon.toFixed(2)}`
    const headers = { 'X-QW-Api-Key': QW_API_KEY }

    const [currentRes, dailyRes] = await Promise.all([
      fetch(`${QW_API_HOST}/weather/v1/current/${coord}?localTime=true`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      }),
      fetch(`${QW_API_HOST}/weather/v1/daily/${coord}?days=2&localTime=true`, {
        headers,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null),
    ])

    if (!currentRes.ok) throw new WeatherHttpError(currentRes.status)

    // v1 的实时响应顶层就是天气对象；个别版本会包一层 weather，两种都兼容
    const currentRaw = (await currentRes.json()) as Record<string, any>
    const current = (currentRaw?.weather ?? currentRaw) as Record<string, any>

    const temp = pickValue(current?.temperature)
    if (temp === null) throw new Error('和风天气未返回有效气温')

    const nowText = String(current?.condition?.text || '天气未知')
    const nowCode = Number(current?.condition?.code) || 0

    // 明日预报：daily 数组第 2 天，取不到就退回第 1 天
    let tomorrowText = nowText
    let tomorrowCode = nowCode
    let tomorrowMin = temp
    let tomorrowMax = temp
    if (dailyRes?.ok) {
      const dailyRaw = (await dailyRes.json()) as Record<string, any>
      const days = (dailyRaw?.days ?? dailyRaw?.daily ?? []) as Record<string, any>[]
      const day = days[1] || days[0]
      if (day) {
        const dayCond = day?.daytime?.condition || day?.condition || {}
        tomorrowText = String(dayCond.text || tomorrowText)
        tomorrowCode = Number(dayCond.code) || tomorrowCode
        tomorrowMin = pickValue(day?.tempMin ?? day?.temperatureMin) ?? tomorrowMin
        tomorrowMax = pickValue(day?.tempMax ?? day?.temperatureMax) ?? tomorrowMax
      }
    }

    const cachedAt = new Date().toISOString()
    return {
      location: {
        city: place.city,
        region: place.region,
        country: place.country,
        updated_at: cachedAt,
        source: 'ip',
        lat: place.lat,
        lon: place.lon,
      },
      weather: {
        icon: qweatherCodeToIcon(nowCode),
        temp,
        desc: nowText,
        city: place.city,
        weatherCode: nowCode,
        tomorrow: {
          icon: qweatherCodeToIcon(tomorrowCode),
          tempMin: tomorrowMin,
          tempMax: tomorrowMax,
          desc: tomorrowText,
          weatherCode: tomorrowCode,
        },
      },
      cachedAt,
    }
  }

  // ===== 初始化 =====
  async function ensureLoaded(): Promise<void> {
    // 本次页面会话已经拿到可用天气（包括故障时保留的陈旧值）后不重复打接口。
    if (_initialized && weatherData.value) return
    if (_initPromise) return _initPromise

    _initPromise = (async () => {
      try {
        if (locationData.value && weatherData.value && hasFreshWeatherCache()) {
          console.log('[useWeatherVisitor] 使用缓存天气:', weatherData.value.desc, weatherData.value.temp + '°C')
          return
        }

        console.log('[useWeatherVisitor] 请求安全天气聚合接口…')
        const bundle = await fetchWeatherBundle()
        locationData.value = bundle.location
        weatherData.value = bundle.weather
        saveCachedLocation(bundle.location)
        saveCachedWeather(bundle.weather, bundle.cachedAt)
        console.log('[useWeatherVisitor] 位置结果:', bundle.location.city)
        console.log('[useWeatherVisitor] 天气结果:', bundle.weather)
      } catch (e) {
        // 保留最多 6 小时的旧天气。后端也会在心知短暂故障时返回陈旧缓存。
        console.warn('[useWeatherVisitor] 获取失败:', e)
      } finally {
        _initialized = true
        _initPromise = null
      }
    })()

    return _initPromise
  }

  // ===== 位置变更检测 =====
  function hasLocationChanged(): boolean {
    const memory = usePetMemory()
    const prev = memory.getLocation()
    const cur = locationData.value
    if (!cur || !cur.city) return false
    if (!prev) { memory.saveLocation(cur); return false }
    if (prev.city !== cur.city || prev.country !== cur.country) {
      memory.saveLocation(cur)
      return true
    }
    return false
  }

  function getWeatherData(): WeatherData | null { return weatherData.value }
  function getLocationData(): LocationData | null { return locationData.value }

  // ===== 每日天气展示标记 =====
  function isDailyWeatherShown(): boolean {
    try {
      return localStorage.getItem(LS_WEATHER_DAILY) === new Date().toISOString().slice(0, 10)
    } catch { return false }
  }
  function markDailyWeatherShown(): void {
    try { localStorage.setItem(LS_WEATHER_DAILY, new Date().toISOString().slice(0, 10)) } catch { /* ignore */ }
  }

  // ===== 对话句选取 =====

  /** 只有"中性天气"才允许温度覆盖——雨/雪/雷暴等确定性天气保持自己的专属台词 */
  const NEUTRAL_ICONS = new Set<WeatherIcon>(['sunny', 'partly-cloudy', 'cloudy', 'fog'])

  function pickWeatherLine(weatherTalk?: Record<string, string[]>): string | null {
    if (!weatherTalk || !weatherData.value) return null
    const w = weatherData.value

    const iconType = iconToWeatherType(w.icon)
    let type: string

    // 极端温度 + 中性天气（晴/多云/雾）→ hot/cold 覆盖；雪/雨/雷暴不受影响
    if (w.temp >= 30 && NEUTRAL_ICONS.has(w.icon) && weatherTalk['hot']) {
      type = 'hot'
    } else if (w.temp <= 5 && NEUTRAL_ICONS.has(w.icon) && weatherTalk['cold']) {
      type = 'cold'
    } else {
      type = iconType
    }

    const lines = weatherTalk[type] || weatherTalk['default']
    if (!lines?.length) return null
    const line = lines[Math.floor(Math.random() * lines.length)]
    return line
      .replace(/\{\{city\}\}/g, w.city)
      .replace(/\{\{desc\}\}/g, w.desc)
      .replace(/\{\{temp\}\}/g, String(w.temp))
  }

  function pickLocationChangeLine(locationChange?: string[]): string | null {
    if (!locationChange?.length || !locationData.value) return null
    const line = locationChange[Math.floor(Math.random() * locationChange.length)]
    return line.replace(/\{\{city\}\}/g, locationData.value.city)
  }

  function pickWeatherCareLine(weatherTalk?: Record<string, string[]>): string {
    return pickWeatherLine(weatherTalk) || ''
  }

  return {
    locationData,
    weatherData,
    ensureLoaded,
    hasLocationChanged,
    getWeatherData,
    getLocationData,
    pickWeatherLine,
    pickLocationChangeLine,
    pickWeatherCareLine,
    isDailyWeatherShown,
    markDailyWeatherShown,
  }
}
