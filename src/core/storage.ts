import { meta } from './workspace'
import type { Handoff, State } from './types'

const key = meta.slug + ':workspace:v1'
const legacyReviewer = 'reviewer-jia'

/**
 * 兼容备课机上已签过的旧演算：旧签条没有 reviewer 与 seq 字段。
 * 旧版本始终把新签条插到数组头部，数组顺序就是由新到旧；
 * 迁移时按由旧到新补发连续序号，使首签仍然是 seq 最小的那张。
 */
function normalizeHandoffs(entries: unknown[]): Handoff[] {
  const legacy = entries.filter((entry): entry is Omit<Handoff, 'reviewer' | 'seq'> & Partial<Handoff> => {
    if (!entry || typeof entry !== 'object') return false
    const row = entry as Record<string, unknown>
    return typeof row.runId === 'string' && typeof row.at === 'string' && typeof row.note === 'string'
  })
  return legacy.map((entry, index) => ({
    runId: entry.runId,
    at: entry.at,
    note: entry.note,
    reviewer: typeof entry.reviewer === 'string' && entry.reviewer ? entry.reviewer : legacyReviewer,
    seq: typeof entry.seq === 'number' && Number.isFinite(entry.seq) ? entry.seq : legacy.length - index,
  }))
}

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    return { items: data.items, runs: data.runs, handoffs: normalizeHandoffs(data.handoffs), role: data.role }
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
