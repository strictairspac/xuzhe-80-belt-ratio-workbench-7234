import type { Handoff } from './types'

export const reviewerOptions = [
  { value: 'reviewer-jia', label: '复核员甲' },
  { value: 'reviewer-yi', label: '复核员乙' },
] as const

export type Reviewer = (typeof reviewerOptions)[number]['value']

export function reviewerLabel(reviewer: string) {
  return reviewerOptions.find(option => option.value === reviewer)?.label ?? reviewer
}

/** 同一份演算上的签条，按签发先后排列（seq 越小越早）。 */
export function slipsForRun(handoffs: Handoff[], runId: string) {
  return handoffs.filter(handoff => handoff.runId === runId).sort((a, b) => a.seq - b.seq)
}

/**
 * 交接说明固定采用首签原话：seq 最小的签条决定导出凭证上的第一句口令，
 * 之后的签条只随凭证留档，不改写首讲口令。
 */
export function firstSlip(handoffs: Handoff[], runId: string) {
  return slipsForRun(handoffs, runId)[0]
}

/** 已签发过凭证的演算份数（一份演算无论几张签条都只算一份）。 */
export function signedRunCount(handoffs: Handoff[]) {
  return new Set(handoffs.map(handoff => handoff.runId)).size
}

/**
 * 同一位复核员对同一份演算重发同一句签语视为重试：命中已有签条即幂等返回，
 * 不新增签条，也不改变首讲口令。
 */
export function findReplay(handoffs: Handoff[], runId: string, reviewer: string, note: string) {
  return handoffs.find(handoff => handoff.runId === runId && handoff.reviewer === reviewer && handoff.note === note)
}

export function nextSeq(handoffs: Handoff[]) {
  return handoffs.reduce((max, handoff) => Math.max(max, handoff.seq), 0) + 1
}
