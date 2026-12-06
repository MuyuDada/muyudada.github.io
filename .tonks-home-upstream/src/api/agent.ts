import { api } from './index'

export interface AgentActivity {
  date: string
  messageCount: number
  sessionCount: number
  toolCallCount: number
  intensity: 0 | 1 | 2 | 3 | 4
}

export interface AgentActivityResponse {
  success: boolean
  activities: AgentActivity[]
  note?: string
}

/** 获取 Agent 活动热力图数据
 *
 * 纯静态部署没有自建后端，这里直接返回空，让热力图面板切到 GitHub 贡献图，
 * 同时避免每次进页面都打一次必然 404 的 /api/agent-activity。
 */
export function getAgentActivity(): Promise<AgentActivityResponse> {
  return Promise.resolve({ success: true, activities: [] })
}

/** 上传 Agent 活动数据（管理员） */
export function uploadAgentActivity(data: AgentActivity[] | { dailyActivity: AgentActivity[] }) {
  return api.post('/agent-activity', data).then((r) => r.data)
}
