import { api } from './index'
import axios from 'axios'

interface MuyuWorkerStatus {
  success?: boolean
  online?: boolean
  state?: string
  app?: string
  process?: string
  quip?: string
  title?: string
  reportedAt?: string | number
  record?: {
    state?: string
    app?: string
    process?: string
    quip?: string
    title?: string
    reportedAt?: number
    host?: string
  } | null
  stale?: boolean
  ageSeconds?: number
  host?: string
}

async function getMuyuStatus(): Promise<QueryResponse> {
  const endpoint = import.meta.env.VITE_DEVICE_STATUS_URL as string | undefined
  const fallback = import.meta.env.VITE_DEVICE_STATUS_FALLBACK_URL as string | undefined
  const normalize = (data: MuyuWorkerStatus): QueryResponse => {
    const record = data.record || data
    const online = Boolean(data.online) && !data.stale
    const state = record.state || 'unknown'
    const name = online ? (record.app || '在线') : state === 'locked' ? '锁屏' : state === 'away' ? '暂时离开' : '电脑已离线'
    const desc = record.quip || record.title || (state === 'locked' ? '电脑处于锁屏状态' : online ? '正在使用电脑' : '暂未收到最新状态')
    const info: StatusInfo = { id: online ? 1 : 0, name, desc, color: online ? 'awake' : 'sleeping' }
    const timestamp = record.reportedAt || data.reportedAt
    return { success: true, status: online ? 1 : 0, info, timestamp: timestamp ? (typeof timestamp === 'number' ? timestamp : Date.parse(timestamp)) : null }
  }
  if (!endpoint) {
    // 没有配置主接口时，直接走 Gist 兜底；两者都没配才回落到自建后端
    if (!fallback) return api.get<QueryResponse>('/query').then(r => r.data)
    const { data } = await axios.get<MuyuWorkerStatus>(fallback, { timeout: 8000, params: { _: Date.now() } })
    return normalizeFallback(data)
  }
  try {
    const { data } = await axios.get<MuyuWorkerStatus>(endpoint, { timeout: 8000 })
    if (data.record || data.online !== undefined) return normalize(data)
    throw new Error('Unexpected device status payload')
  } catch (error) {
    if (!fallback) throw error
    const { data } = await axios.get<MuyuWorkerStatus>(fallback, { timeout: 8000, params: { _: Date.now() } })
    return normalizeFallback(data)
  }
}

/** Gist 兜底数据没有 online 字段，按最近上报时间判断是否新鲜 */
function normalizeFallback(data: MuyuWorkerStatus): QueryResponse {
  const record = data.record || data
  // reportedAt 可能是毫秒（上报脚本 Date.now()）也可能是秒，统一按毫秒判新鲜度
  const rawReportedAt = Number(record.reportedAt) || 0
  const reportedAtMs = rawReportedAt > 1e12 ? rawReportedAt : rawReportedAt * 1000
  const heartbeat = Number((record as { heartbeatSeconds?: number }).heartbeatSeconds) || 600
  const stale = !reportedAtMs || Date.now() - reportedAtMs > Math.max(120_000, heartbeat * 2_000, (heartbeat + 60) * 1_000)
  const online = !stale
  const state = record.state || 'unknown'
  const name = online ? (record.app || '在线') : state === 'locked' ? '锁屏' : state === 'away' ? '暂时离开' : '电脑已离线'
  const desc = record.quip || record.title || (state === 'locked' ? '电脑处于锁屏状态' : online ? '正在使用电脑' : '暂未收到最新状态')
  const info: StatusInfo = { id: online ? 1 : 0, name, desc, color: online ? 'awake' : 'sleeping' }
  return {
    success: true,
    status: online ? 1 : 0,
    info,
    // 前端 formatTimestamp/timeAgo 按「秒」处理
    timestamp: reportedAtMs ? Math.floor(reportedAtMs / 1000) : null,
  }
}

export interface StatusInfo {
  id: number
  name: string
  desc: string
  color: string
}

export interface QueryResponse {
  success: boolean
  status: number
  info: StatusInfo | { status: number; name: string }
  timestamp: number | null
}

export interface OnlineCountResponse {
  success: boolean
  online_count: number
  mobile_count: number
}

export interface StatusHistoryItem {
  status: number
  app_name: string
  timestamp: number
  info: StatusInfo | { status: number; name: string }
}

export interface StatusHistoryResponse {
  success: boolean
  history: StatusHistoryItem[]
}

/** 获取当前 PC 状态 */
export function getQuery() {
  return getMuyuStatus()
}

/** 获取最近五次不同的 PC 状态 */
export function getStatusHistory() {
  return api.get<StatusHistoryResponse>('/status-history').then((r) => r.data)
}

/** 获取全部状态定义 */
export function getStatusList() {
  return api.get<StatusInfo[]>('/get/status_list').then((r) => r.data)
}

/** 获取在线人数 */
export function getOnlineCount() {
  return api.get<OnlineCountResponse>('/online_count').then((r) => r.data)
}

/** 更新 PC 状态（PC 密钥，非管理员） */
export function updateStatus(params: { secret: string; status: number; app_name: string; timestamp?: number }) {
  return api.get('/set', { params }).then((r) => r.data)
}
