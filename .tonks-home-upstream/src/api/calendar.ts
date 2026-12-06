/**
 * 日历数据层 —— 纯静态部署版本。
 *
 * 上游依赖自建后端（/api/calendar/events、/api/calendar/holidays）。
 * 这里改成：
 * - 节假日：内置国务院办公厅公布的中国法定节假日表（含调休上班日），不联网
 * - 自定义事件：浏览器 localStorage，只在本设备可见
 *
 * 返回结构保持与上游一致，组件无需改动。
 */

export type EventType = 'personal' | 'work' | 'holiday'

export interface CalendarEvent {
  id: string
  date: string
  name: string
  type: EventType
}

export interface Holiday {
  date: string
  name: string
  countryCode?: string
  isOffDay?: boolean
  inferredWeekend?: boolean
}

export interface CalendarEventsResponse {
  success: boolean
  events: CalendarEvent[]
}

export interface HolidaysResponse {
  success: boolean
  year: number
  country: string
  publicHolidays: Holiday[]
  customHolidays: CalendarEvent[]
  workdays?: Holiday[]
  holidayStatus?: 'available' | 'unpublished' | 'unavailable'
  holidayStale?: boolean
}

// ===== 自定义事件（localStorage）=====
const EVENTS_KEY = 'muyu-calendar-events'

function readEvents(): CalendarEvent[] {
  try {
    const raw = localStorage.getItem(EVENTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is CalendarEvent =>
        Boolean(item && typeof item.id === 'string' && typeof item.date === 'string' && typeof item.name === 'string'),
    )
  } catch {
    return []
  }
}

function writeEvents(list: CalendarEvent[]): void {
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(list))
  } catch {
    /* 隐私模式下写入失败，静默忽略 */
  }
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** 获取日历事件（date 支持 YYYY-MM 前缀匹配） */
export async function getCalendarEvents(params?: { date?: string; type?: EventType }): Promise<CalendarEventsResponse> {
  let list = readEvents()
  if (params?.date) list = list.filter((e) => e.date.startsWith(params.date as string))
  if (params?.type) list = list.filter((e) => e.type === params.type)
  return { success: true, events: list.sort((a, b) => a.date.localeCompare(b.date)) }
}

/** 增/改/删事件（本地存储，无需管理员密钥） */
export async function manageEvent(
  action: 'add' | 'update' | 'delete',
  event: Partial<CalendarEvent> & { id?: string },
): Promise<{ success: boolean; event?: CalendarEvent; code?: string }> {
  const list = readEvents()

  if (action === 'delete') {
    if (!event.id) return { success: false, code: 'missing id' }
    writeEvents(list.filter((e) => e.id !== event.id))
    return { success: true }
  }

  if (action === 'add') {
    if (!event.date || !event.name) return { success: false, code: 'missing fields' }
    const created: CalendarEvent = {
      id: makeId(),
      date: event.date,
      name: event.name,
      type: event.type || 'personal',
    }
    writeEvents([...list, created])
    return { success: true, event: created }
  }

  // update
  const index = list.findIndex((e) => e.id === event.id)
  if (index < 0) return { success: false, code: 'not found' }
  const merged: CalendarEvent = {
    ...list[index],
    ...(event.date ? { date: event.date } : {}),
    ...(event.name ? { name: event.name } : {}),
    ...(event.type ? { type: event.type } : {}),
  }
  const next = [...list]
  next[index] = merged
  writeEvents(next)
  return { success: true, event: merged }
}

// ===== 中国法定节假日（国务院办公厅通知，含调休上班日）=====
interface HolidayPlan {
  name: string
  start: string
  end: string
  /** 调休上班的日期 */
  workdays?: string[]
}

/**
 * 数据来源：
 * - 2026 年：国办发明电〔2025〕7 号
 * - 2027 年：国办发明电〔2026〕10 号
 * 每年国务院办公厅公布新一年安排后，在这里补一条即可。
 */
const CN_HOLIDAYS: Record<number, HolidayPlan[]> = {
  2026: [
    { name: '元旦', start: '2026-01-01', end: '2026-01-03', workdays: ['2026-01-04'] },
    { name: '春节', start: '2026-02-15', end: '2026-02-23', workdays: ['2026-02-14', '2026-02-28'] },
    { name: '清明节', start: '2026-04-04', end: '2026-04-06' },
    { name: '劳动节', start: '2026-05-01', end: '2026-05-05', workdays: ['2026-05-09'] },
    { name: '端午节', start: '2026-06-19', end: '2026-06-21' },
    { name: '中秋节', start: '2026-09-25', end: '2026-09-27' },
    { name: '国庆节', start: '2026-10-01', end: '2026-10-07', workdays: ['2026-09-20', '2026-10-10'] },
  ],
  2027: [
    { name: '元旦', start: '2027-01-01', end: '2027-01-03' },
    { name: '春节', start: '2027-02-05', end: '2027-02-13', workdays: ['2027-01-31', '2027-02-14'] },
    { name: '清明节', start: '2027-04-03', end: '2027-04-05' },
    { name: '劳动节', start: '2027-05-01', end: '2027-05-05', workdays: ['2027-05-08'] },
    { name: '端午节', start: '2027-06-09', end: '2027-06-09' },
    { name: '中秋节', start: '2027-09-15', end: '2027-09-15' },
    { name: '国庆节', start: '2027-10-01', end: '2027-10-07', workdays: ['2027-09-26', '2027-10-09'] },
  ],
}

/** 展开 [start, end] 区间内的每一天（UTC 计算，避免时区漂移） */
function expandRange(start: string, end: string): string[] {
  const out: string[] = []
  const cursor = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  // 防御：异常数据时最多展开 31 天
  for (let guard = 0; cursor <= last && guard < 31; guard++) {
    out.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return out
}

const holidayRequests = new Map<string, Promise<HolidaysResponse>>()

/** 获取某年节假日（内置表，未收录的年份返回 unpublished） */
export function getHolidays(year = new Date().getFullYear(), country = 'CN'): Promise<HolidaysResponse> {
  const key = `${country}:${year}`
  const pending = holidayRequests.get(key)
  if (pending) return pending

  const request = Promise.resolve().then<HolidaysResponse>(() => {
    const plan = country === 'CN' ? CN_HOLIDAYS[year] : undefined
    if (!plan) {
      return {
        success: true,
        year,
        country,
        publicHolidays: [],
        customHolidays: [],
        workdays: [],
        holidayStatus: 'unpublished',
      }
    }

    const publicHolidays: Holiday[] = []
    const workdays: Holiday[] = []

    for (const item of plan) {
      for (const date of expandRange(item.start, item.end)) {
        publicHolidays.push({ date, name: item.name, countryCode: 'CN', isOffDay: true })
      }
      for (const date of item.workdays || []) {
        workdays.push({ date, name: item.name, countryCode: 'CN', isOffDay: false })
      }
    }

    return {
      success: true,
      year,
      country,
      publicHolidays,
      customHolidays: [],
      workdays,
      holidayStatus: 'available',
    }
  })

  holidayRequests.set(key, request)
  // 数据本身是静态的，缓存一分钟即可，避免长期占用内存
  setTimeout(() => holidayRequests.delete(key), 60_000)
  return request
}
