<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { firstSlip, reviewerLabel, reviewerOptions, slipsForRun } from '../core/handoffs'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const reviewer = ref(reviewerOptions[0].value)
const error = ref('')
const info = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const slips = computed(() => run.value ? slipsForRun(app.state.handoffs, run.value.id) : [])
const canonical = computed(() => run.value ? firstSlip(app.state.handoffs, run.value.id) : undefined)

function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
  info.value = ''
}

function submit() {
  if (!run.value) return
  const before = app.state.handoffs.length
  error.value = workspace.sign(run.value.id, note.value, reviewer.value)
  if (!error.value) {
    info.value = app.state.handoffs.length === before
      ? '同一句签语此前已留档，本次为重试：未新增签条，首讲口令保持不变。'
      : '签条已留档。'
    note.value = ''
  }
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="检查输入快照和演算结论，签发并导出交接凭证。" />
    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="slips.length ? 'good' : 'neutral'">{{ slips.length ? '已签发' : '待签发' }}</StatusPill></div>
          <div v-if="canonical" class="signed-note">
            <strong>交接说明（首签原话）：</strong>{{ canonical.note }}
            <br /><small>{{ reviewerLabel(canonical.reviewer) }} · {{ rowTime(canonical.at) }}</small>
          </div>
          <ul v-if="slips.length" class="slip-list">
            <li v-for="slip in slips" :key="slip.seq" class="slip-row" :class="{ canonical: slip.seq === canonical?.seq }">
              <span class="slip-meta">{{ reviewerLabel(slip.reviewer) }} · {{ rowTime(slip.at) }}<em v-if="slip.seq === canonical?.seq">首签·交接说明</em></span>
              <span class="slip-note">{{ slip.note }}</span>
            </li>
          </ul>
          <div v-if="app.state.role === 'reviewer'" class="form-grid">
            <label class="field"><span>复核员</span>
              <select v-model="reviewer">
                <option v-for="option in reviewerOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <label class="field"><span>交接说明</span><textarea v-model="note" rows="3" /></label>
          </div>
          <div class="actions action-row">
            <AppButton v-if="app.state.role === 'reviewer'" primary :disabled="!note.trim()" @click="submit">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!slips.length || app.state.role === 'reader'" @click="exportHandoff(run, app.state.handoffs)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="info" class="feedback info" role="status">{{ info }}</p>
          <p v-if="app.state.role !== 'reviewer'">请切换到复核员签发。</p>
          <p v-else class="slip-hint">两位复核员可对同一份演算分别签发；同一位复核员重发同一句签语不会重复留档。</p>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
