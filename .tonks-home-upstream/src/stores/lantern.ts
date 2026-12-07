import { defineStore } from 'pinia'
import { ref } from 'vue'

/**
 * 春节灯笼开关
 *
 * 策略：春节期间默认开启，其余时间默认关闭；用户手动开关后以手动为准
 * （持久化在 localStorage，之后不再被季节判断覆盖）。
 */
const STORAGE_KEY = 'muyu_lanterns_enabled'

/** 历年春节（正月初一）日期，格式 YYYY-MM-DD，按需往后追加即可 */
const SPRING_FESTIVALS = [
  '2027-02-06',
  '2028-01-26',
  '2029-02-13',
  '2030-02-03',
  '2031-01-23',
  '2032-02-11',
]

/** 春节前多少天开始挂灯笼（腊月中旬） */
const LEAD_DAYS = 20
/** 春节后多少天收灯笼（正月十七） */
const TRAIL_DAYS = 16

const DAY_MS = 86_400_000

/** 今天是否落在某个春节的挂灯笼窗口内 */
export function isInSpringSeason(now = new Date()): boolean {
  // 用本地时间的「当天 0 点」比较，避免跨时区把边界算错
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return SPRING_FESTIVALS.some((iso) => {
    const [y, m, d] = iso.split('-').map(Number)
    const festival = new Date(y, m - 1, d).getTime()
    return today >= festival - LEAD_DAYS * DAY_MS && today <= festival + TRAIL_DAYS * DAY_MS
  })
}

export const useLanternStore = defineStore('lantern', () => {
  const inSeason = isInSpringSeason()
  const stored = localStorage.getItem(STORAGE_KEY)
  // 用户没手动设过 → 跟随季节；设过 → 尊重手动选择
  const enabled = ref(stored === null ? inSeason : stored === '1')

  function setEnabled(next: boolean) {
    enabled.value = next
    localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
  }

  function toggle() {
    setEnabled(!enabled.value)
  }

  /** 清除手动设置，回到「春节期间自动开」的默认行为 */
  function resetToDefault() {
    localStorage.removeItem(STORAGE_KEY)
    enabled.value = inSeason
  }

  return { enabled, inSeason, setEnabled, toggle, resetToDefault }
})
