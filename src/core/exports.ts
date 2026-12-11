import type { Handoff, Snapshot } from './types'
import { meta } from './workspace'
import { firstSlip, slipsForRun } from './handoffs'

/**
 * 导出的凭证里：
 * - handoff 仍是首签那张签条，note 即当班助教要照讲的第一句原话；
 * - signatures 保留这份演算上的全部签条（按签发先后），课后可分别核对原话。
 */
export function exportHandoff(run: Snapshot, handoffs: Handoff[]) {
  const handoff = firstSlip(handoffs, run.id) ?? null
  const signatures = slipsForRun(handoffs, run.id)
  const text = JSON.stringify({ workspace: meta.title, run, handoff, signatures }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
