/**
 * 签发并发与幂等验收脚本（Node 22 原生执行 TS，不依赖浏览器）：
 *   node scripts/verify-signing.ts
 *
 * 用内存版 localStorage 垫片驱动 src/core 下的真实生产代码，
 * 覆盖：旧凭证迁移、双签条并存、首签原话导出、幂等重试、250ms 限时。
 */

import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

// 让 Node 能解析源码里的无扩展名相对导入，并直接把 .json 当作 ESM 模块加载。
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('.') || specifier.startsWith('/')) && context.parentURL) {
      const candidate = new URL(specifier, context.parentURL)
      if (!existsSync(fileURLToPath(candidate))) {
        for (const ext of ['.ts', '.json']) {
          if (existsSync(fileURLToPath(new URL(specifier + ext, context.parentURL)))) {
            return { ...nextResolve(specifier + ext, context), shortCircuit: true }
          }
        }
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) {
      return { format: 'module', source: 'export default ' + readFileSync(fileURLToPath(url), 'utf8'), shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})

// --- 内存版 Web Storage 垫片，放在导入被测模块之前 ---
const memory = new Map<string, string>()
const localStorageShim = {
  getItem: (key: string) => memory.has(key) ? memory.get(key)! : null,
  setItem: (key: string, value: string) => { memory.set(key, String(value)) },
  removeItem: (key: string) => { memory.delete(key) },
  clear: () => memory.clear(),
  key: (index: number) => [...memory.keys()][index] ?? null,
  get length() { return memory.size },
}
;(globalThis as { localStorage?: Storage }).localStorage = localStorageShim as Storage

const [{ createWorkspace }, { readState }, handoffs, { default: meta }] = await Promise.all([
  import('../src/core/state'),
  import('../src/core/storage'),
  import('../src/core/handoffs'),
  import('../brief.json'),
])
const { firstSlip, findReplay, slipsForRun, signedRunCount } = handoffs
const storageKey = meta.slug + ':workspace:v1'

import type { Handoff, Item, Snapshot, State } from '../src/core/types'

let passed = 0
function check(name: string, condition: boolean, detail = '') {
  if (!condition) throw new Error('验收失败：' + name + (detail ? '（' + detail + '）' : ''))
  passed++
  console.log('  ✓ ' + name)
}

function seedState(extraHandoffs: Handoff[], runCount: number): State {
  const items: Item[] = [{ id: 'item-1', name: '24/48 齿同步轮', group: '轮组', values: {}, note: '' }]
  const runs: Snapshot[] = Array.from({ length: runCount }, (_, index) => ({
    id: 'run-' + (index + 1),
    at: new Date(Date.now() - index * 1000).toISOString(),
    scenario: '桌面演示档',
    parameters: {},
    inputs: ['24/48 齿同步轮 · item-1'],
    result: { headline: '', summary: '', metrics: [], findings: [], plot: { title: '', unit: '', marks: [], variant: 'bars' } },
  }))
  return { items, runs, handoffs: extraHandoffs, role: 'reviewer' }
}

function freshWorkspace(state: State) {
  memory.clear()
  localStorageShim.setItem(storageKey, JSON.stringify(state))
  return createWorkspace()
}

const whiteLine = '先看主动轮上的白线'
const yellowDot = '先看从动轮上的黄点'

// 1. 备课机已有 200 份签过的旧演算（旧格式：无 reviewer、无 seq，数组由新到旧）
console.log('1) 200 份旧凭证迁移')
const legacyHandoffs: Handoff[] = Array.from({ length: 200 }, (_, index) => {
  const seqFromNew = index // 0 是最新一张
  return { runId: 'legacy-' + (index + 1), at: new Date(Date.now() - index * 1000).toISOString(), note: '旧签语 ' + (index + 1) } as unknown as Handoff
})
{
  const migrated = freshWorkspace(seedState(legacyHandoffs, 1)).state().handoffs
  check('旧签条数量保持 200 张', migrated.length === 200)
  check('旧签条补齐复核员身份', migrated.every(h => h.reviewer === 'reviewer-jia'))
  check('旧签条补齐连续序号', [...migrated].sort((a, b) => a.seq - b.seq).map(h => h.seq).join(',') === Array.from({ length: 200 }, (_, i) => i + 1).join(','))
  const oldest = migrated.find(h => h.runId === 'legacy-200')!
  const newest = migrated.find(h => h.runId === 'legacy-1')!
  check('数组头部（旧版最新一张）拿到最大 seq', newest.seq === 200 && oldest.seq === 1)
  check('迁移后首签仍是最早留档那张', firstSlip(migrated, 'legacy-1')?.note === '旧签语 1')
}

// 2. 两张新签条接连送到：甲先签白线、乙后签黄点
console.log('2) 同时提交的两张签条都留档，交接说明取首签原话')
{
  const workspace = freshWorkspace(seedState([], 2))
  const runId = workspace.state().runs[0].id
  check('甲签发成功', workspace.sign(runId, whiteLine, 'reviewer-jia') === '')
  check('乙再签发成功（不再被“已签发”拦截）', workspace.sign(runId, yellowDot, 'reviewer-yi') === '')
  const handoffs = workspace.state().handoffs
  check('两张签条都留在同一份凭证里', slipsForRun(handoffs, runId).length === 2)
  const order = slipsForRun(handoffs, runId)
  check('首签是甲的白线', order[0].reviewer === 'reviewer-jia' && order[0].note === whiteLine)
  check('后签是乙的黄点', order[1].reviewer === 'reviewer-yi' && order[1].note === yellowDot)
  check('交接说明固定采用首签原话', firstSlip(handoffs, runId)?.note === whiteLine)
  check('已签发凭证按演算只算一份', signedRunCount(handoffs) === 1)
  // 重新打开凭证（重新从存储装载）结论不变
  const reopened = readState()!
  check('重开凭证后两张签条仍在', slipsForRun(reopened.handoffs, runId).length === 2)
  check('重开凭证后首讲口令不改换', firstSlip(reopened.handoffs, runId)?.note === whiteLine)
}

// 3. 甲在仍开着的备课窗口重试同一句签语：幂等，不加签条、不改口令
console.log('3) 同复核员同签语重试幂等')
{
  const workspace = freshWorkspace(seedState([], 1))
  const runId = workspace.state().runs[0].id
  workspace.sign(runId, whiteLine, 'reviewer-jia')
  workspace.sign(runId, yellowDot, 'reviewer-yi')
  const before = workspace.state().handoffs.length
  check('甲重试同一句返回成功而不是报错', workspace.sign(runId, whiteLine, 'reviewer-jia') === '')
  check('重试不多出一张签条', workspace.state().handoffs.length === before)
  check('重试不改换首讲口令', firstSlip(workspace.state().handoffs, runId)?.note === whiteLine)
  check('重试命中既有签条（幂等键=演算+复核员+原话）', !!findReplay(workspace.state().handoffs, runId, 'reviewer-jia', whiteLine))
  // 同一位复核员换一句新签语，属于新意见，应留档
  check('同人不同原话仍可再签', workspace.sign(runId, '先确认皮带张紧', 'reviewer-jia') === '')
  check('新意见产生第三张签条', slipsForRun(workspace.state().handoffs, runId).length === 3)
  check('首签原话依然不变', firstSlip(workspace.state().handoffs, runId)?.note === whiteLine)
}

// 4. 第二张签条从点签发到本页可导出，耗时上限 250ms
console.log('4) 250ms 签发耗时上限（200 份旧演算背景下）')
{
  const workspace = freshWorkspace(seedState(legacyHandoffs, 3))
  const runId = workspace.state().runs[0].id
  workspace.sign(runId, whiteLine, 'reviewer-jia') // 第一张
  const start = performance.now()
  const error = workspace.sign(runId, yellowDot, 'reviewer-yi') // 第二张
  const elapsed = performance.now() - start
  check('第二张签发成功', error === '')
  check('第二张签发耗时 ' + elapsed.toFixed(1) + 'ms < 250ms', elapsed < 250)
  check('签发后本页立刻可导出（两张签条与首签原话齐备）',
    slipsForRun(workspace.state().handoffs, runId).length === 2 && firstSlip(workspace.state().handoffs, runId)?.note === whiteLine)
}

// 5. 其他防线
console.log('5) 权限与数据防线')
{
  const workspace = freshWorkspace(seedState([], 1))
  const runId = workspace.state().runs[0].id
  workspace.role('reader')
  check('访客不能签发', workspace.sign(runId, whiteLine, 'reviewer-jia') !== '')
  workspace.role('operator')
  check('录入员不能签发', workspace.sign(runId, whiteLine, 'reviewer-jia') !== '')
  workspace.role('reviewer')
  check('空签语被拒绝', workspace.sign(runId, '   ', 'reviewer-jia') !== '')
  check('不存在的演算被拒绝', workspace.sign('missing-run', whiteLine, 'reviewer-jia') !== '')
  check('失败时不写入任何签条', workspace.state().handoffs.length === 0)
}
{
  // 存储里混入损坏条目时不炸页面，损坏条目被丢弃，合法条目保留
  memory.clear()
  const broken = {
    items: [], runs: [{ id: 'run-1' }], role: 'reviewer',
    handoffs: [
      { runId: 'run-1', at: new Date().toISOString(), note: '合法签语' },
      { runId: 'run-1', at: 42, note: '时间戳损坏' },
      'not-an-object',
      null,
    ],
  }
  localStorageShim.setItem(storageKey, JSON.stringify(broken))
  const state = readState()!
  check('损坏签条被丢弃、合法签条保留并迁移', state.handoffs.length === 1 && state.handoffs[0].note === '合法签语')
}

console.log('\n全部 ' + passed + ' 项验收通过。')
