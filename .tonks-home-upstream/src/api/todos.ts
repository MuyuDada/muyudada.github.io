/**
 * 待办数据层 —— 纯静态部署版本，存在浏览器 localStorage 里。
 * 上游依赖自建后端（/api/todos），纯静态托管没有后端，改为本机存储。
 */

export interface Todo {
  id: string
  text: string
  done: boolean
  completed_at: string | null
}

const TODOS_KEY = 'muyu-todos'

function readTodos(): Todo[] {
  try {
    const raw = localStorage.getItem(TODOS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is Todo => Boolean(item && typeof item.id === 'string' && typeof item.text === 'string'),
    )
  } catch {
    return []
  }
}

function writeTodos(list: Todo[]): void {
  try {
    localStorage.setItem(TODOS_KEY, JSON.stringify(list))
  } catch {
    /* 隐私模式写入失败，静默忽略 */
  }
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export async function getTodos(): Promise<{ success: boolean; todos: Todo[] }> {
  // 未完成在前，已完成按完成时间倒序
  const todos = readTodos().sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1
    if (!a.done) return 0
    return String(b.completed_at || '').localeCompare(String(a.completed_at || ''))
  })
  return { success: true, todos }
}

export async function addTodo(text: string): Promise<{ success: boolean; todo: Todo }> {
  const todo: Todo = { id: makeId(), text, done: false, completed_at: null }
  writeTodos([...readTodos(), todo])
  return { success: true, todo }
}

export async function completeTodo(id: string): Promise<{ success: boolean; todo?: Todo }> {
  const list = readTodos()
  const target = list.find((t) => t.id === id)
  if (!target) return { success: false }
  target.done = true
  target.completed_at = new Date().toISOString()
  writeTodos(list)
  return { success: true, todo: target }
}

export async function deleteTodo(id: string): Promise<{ success: boolean }> {
  writeTodos(readTodos().filter((t) => t.id !== id))
  return { success: true }
}
