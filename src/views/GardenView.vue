<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useSpaceStore } from '@/stores/space'
import {
  actGarden,
  gardenEvents,
  gardenTrees,
  GardenRequestError,
  latestTreeEvents,
  recentGardenEvents,
} from '@/api/garden'
import {
  actionAllowed,
  actionDelta,
  actionName,
  gardenTime,
  growthStage,
  treeName,
} from '@/utils/garden'
import { errorText, success } from '@/lib/feedback'
import GardenTreeCard from '@/components/GardenTreeCard.vue'
import AppModal from '@/components/AppModal.vue'
import PhotoImage from '@/components/PhotoImage.vue'
import PageState from '@/components/PageState.vue'
import type { GardenAction, GardenEvent, GardenIntent, GardenTree } from '@/types/garden'
const auth = useAuthStore(),
  space = useSpaceStore()
const trees = ref<GardenTree[]>([]),
  latest = ref<GardenEvent[]>([]),
  received = ref<GardenEvent[]>([]),
  events = ref<GardenEvent[]>([])
const loading = ref(true),
  error = ref(''),
  historyError = ref(''),
  historyLoading = ref(false),
  busy = ref(false),
  uncertain = ref(false),
  actionError = ref('')
const count = ref(0),
  page = ref(0),
  intent = ref<GardenIntent | null>(null)
const filter = reactive({ from: '', type: '', delta: '', start: '', end: '', ascending: false })
const effects = reactive<Record<string, { id: string; action: GardenAction }>>({})
const partner = computed(() => space.profiles.find((p) => p.user_id !== auth.user?.id))
const incoming = computed(() =>
  trees.value.filter(
    (t) => t.to_user_id === auth.user?.id && t.from_user_id === partner.value?.user_id,
  ),
)
const outgoing = computed(() =>
  trees.value.filter(
    (t) => t.from_user_id === auth.user?.id && t.to_user_id === partner.value?.user_id,
  ),
)
const pages = computed(() => Math.max(1, Math.ceil(count.value / 20)))
const detailId = ref('')
const detailTree = computed(() => trees.value.find((tree) => tree.id === detailId.value))
const detailEditable = computed(() => detailTree.value?.from_user_id === auth.user?.id)
const detailActions = computed<GardenAction[]>(() =>
  detailTree.value?.tree_type === 'heart' ? ['water', 'leaf'] : ['rain', 'sun'],
)
function showDetails(tree: GardenTree) {
  if (!busy.value && !intent.value) detailId.value = tree.id
}
async function actFromDetails(action: GardenAction) {
  const tree = detailTree.value
  if (!tree || !detailEditable.value) return
  detailId.value = ''
  await nextTick()
  start(tree, action)
}
const pendingKey = () => `ourlove:garden:${auth.user?.id}`
const matchingLatest = (tree: GardenTree) =>
  latest.value.find(
    (e) =>
      e.from_user_id === tree.from_user_id &&
      e.to_user_id === tree.to_user_id &&
      e.tree_type === tree.tree_type,
  )
let alive = true,
  loadVersion = 0,
  historyVersion = 0,
  timer: ReturnType<typeof setInterval> | undefined
async function loadHistory() {
  const version = ++historyVersion
  historyLoading.value = true
  historyError.value = ''
  try {
    const data = await gardenEvents({ ...filter, page: page.value })
    if (alive && version === historyVersion) {
      events.value = data.rows
      count.value = data.count
    }
  } catch (e) {
    if (alive && version === historyVersion) historyError.value = errorText(e)
  } finally {
    if (alive && version === historyVersion) historyLoading.value = false
  }
}
async function load(initial = false) {
  const version = ++loadVersion
  if (initial) loading.value = true
  error.value = ''
  try {
    const data = await gardenTrees()
    if (!alive || version !== loadVersion) return
    trees.value = data
    const [last, incomingEvents] = await Promise.all([
      latestTreeEvents(data),
      recentGardenEvents(auth.user!.id),
    ])
    if (!alive || version !== loadVersion) return
    latest.value = last
    received.value = incomingEvents
    await loadHistory()
  } catch (e) {
    if (alive && version === loadVersion) error.value = errorText(e)
  } finally {
    if (alive && version === loadVersion) loading.value = false
  }
}
function start(tree: GardenTree, action: GardenAction) {
  if (
    busy.value ||
    intent.value ||
    tree.from_user_id !== auth.user?.id ||
    !actionAllowed(tree.tree_type, action)
  )
    return
  if (tree.score + actionDelta(action) < 0 || tree.score + actionDelta(action) > 100) return
  intent.value = { request_id: crypto.randomUUID(), tree_type: tree.tree_type, action, reason: '' }
  actionError.value = ''
  uncertain.value = false
}
function close() {
  if (!busy.value && !uncertain.value) {
    intent.value = null
    actionError.value = ''
  }
}
async function confirm() {
  if (busy.value || !intent.value) return
  loadVersion++
  busy.value = true
  actionError.value = ''
  const operation = { ...intent.value, reason: intent.value.reason.trim() }
  // Retain an unacknowledged intent across reloads; retries reuse its ID and exact payload.
  try {
    sessionStorage.setItem(pendingKey(), JSON.stringify(operation))
  } catch {
    /* Server-side idempotency still applies. */
  }
  try {
    const result = await actGarden(operation)
    if (!alive) return
    try {
      sessionStorage.removeItem(pendingKey())
    } catch {
      /* unavailable storage */
    }
    const index = trees.value.findIndex((t) => t.id === result.tree.id)
    if (index >= 0 && !result.replayed) trees.value[index] = result.tree
    if (result.changed && !result.replayed && result.event)
      effects[result.tree.id] = { id: result.event.id, action: result.event.action }
    intent.value = null
    uncertain.value = false
    success(
      result.changed
        ? `${actionName(operation.action)}已保存，${operation.tree_type === 'heart' ? '心动值' : '情绪值'} ${actionDelta(operation.action) > 0 ? '+1' : '−1'}。`
        : '已到数值边界，本次没有变化。',
    )
    await load()
  } catch (e) {
    if (!alive) return
    uncertain.value = e instanceof GardenRequestError && e.uncertain
    intent.value = operation
    actionError.value = errorText(e)
    if (!uncertain.value) {
      try {
        sessionStorage.removeItem(pendingKey())
      } catch {
        /* unavailable storage */
      }
    }
  } finally {
    if (alive) busy.value = false
  }
}
function applyFilter() {
  page.value = 0
  void loadHistory()
}
function turn(step: number) {
  page.value += step
  void loadHistory()
}
function foreground() {
  if (!document.hidden && !busy.value && !intent.value) void load()
}
onMounted(() => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKey()) || 'null')
    if (
      saved &&
      /^[0-9a-f-]{36}$/i.test(saved.request_id) &&
      ['heart', 'mood'].includes(saved.tree_type) &&
      actionAllowed(saved.tree_type, saved.action) &&
      typeof saved.reason === 'string' &&
      saved.reason.length <= 500
    ) {
      intent.value = saved
      uncertain.value = true
      actionError.value = '上次操作结果尚未确认，请使用原请求重试。'
    }
  } catch {
    /* No usable pending intent. */
  }
  void load(true)
  window.addEventListener('focus', foreground)
  document.addEventListener('visibilitychange', foreground)
  timer = setInterval(foreground, 30000)
})
onBeforeUnmount(() => {
  alive = false
  historyVersion++
  clearInterval(timer)
  window.removeEventListener('focus', foreground)
  document.removeEventListener('visibilitychange', foreground)
})
</script>
<template>
  <div class="garden-page">
    <header class="garden-hero">
      <div>
        <p class="garden-kicker">OUR LITTLE GARDEN</p>
        <h1>心意花园</h1>
        <p>把说不完的心意，种进日常里。</p>
      </div>
      <button type="button" class="btn secondary" :disabled="loading || busy" @click="load()">
        刷新花园
      </button>
    </header>
    <PageState :loading="loading" :error="error" @retry="load(true)" />
    <template v-if="!loading && trees.length">
      <section class="garden-section incoming-section" aria-labelledby="received-title">
        <header class="garden-section-head">
          <div>
            <p class="garden-kicker">RECEIVED WITH LOVE</p>
            <h2 id="received-title">对方眼中的我</h2>
            <p>这是对方送给你的心意，只能由对方照料。</p>
          </div>
          <span class="garden-mobile-role">只读 · 对方照料</span>
          <div v-if="partner" class="garden-person">
            <span class="avatar"
              ><PhotoImage
                v-if="partner.avatar_photo_id"
                :id="partner.avatar_photo_id"
                alt=""
              /><template v-else>{{ partner.nickname.slice(0, 1) }}</template></span
            ><span>来自 {{ partner.nickname }}</span>
          </div>
        </header>
        <div class="garden-pair">
          <GardenTreeCard
            v-for="tree in incoming"
            :key="tree.id"
            :tree="tree"
            :latest="matchingLatest(tree)"
            @details="showDetails"
          />
        </div>
      </section>
      <section class="received-notes" aria-label="最近收到的心意">
        <h3>最近收到的心意</h3>
        <p v-if="!received.length" class="muted">还没有新的心意动态，小树正安静地等着。</p>
        <article v-for="event in received" :key="event.id">
          <span class="received-sprig" aria-hidden="true">❧</span>
          <div>
            <p>
              {{ space.name(event.from_user_id) }} 的心意 · {{ treeName(event.tree_type)
              }}{{ actionName(event.action) }} · {{ event.score_before }} →
              {{ event.score_after }}
            </p>
            <small>{{ gardenTime(event.created_at) }}</small>
            <p v-if="event.reason" class="received-reason">{{ event.reason }}</p>
          </div>
        </article>
      </section>
      <section class="garden-section outgoing-section" aria-labelledby="outgoing-title">
        <header class="garden-section-head">
          <div>
            <p class="garden-kicker">TENDED BY YOU</p>
            <h2 id="outgoing-title">我眼中的对方</h2>
            <p>送给 {{ partner?.nickname || '对方' }} 的心意。每次照料，只变化 1 分。</p>
          </div>
          <span class="garden-mobile-role">由我照料 · 每次 ±1</span>
          <span class="garden-soft-label">用一点点行动，认真回应</span>
        </header>
        <div class="garden-pair">
          <GardenTreeCard
            v-for="tree in outgoing"
            :key="tree.id"
            :tree="tree"
            editable
            :busy="busy || !!intent"
            :latest="matchingLatest(tree)"
            :effect="effects[tree.id]"
            @act="start"
            @details="showDetails"
          />
        </div>
      </section>
      <section class="card garden-history" aria-labelledby="garden-history-title">
        <header class="garden-section-head">
          <div>
            <p class="garden-kicker">OUR GARDEN JOURNAL</p>
            <h2 id="garden-history-title">花园动态</h2>
            <p>每一次变化，都留在这里。</p>
          </div>
          <span class="muted">共 {{ count }} 条</span>
        </header>
        <form class="garden-filters" @submit.prevent="applyFilter">
          <label
            >评价者<select v-model="filter.from">
              <option value="">双方</option>
              <option
                v-for="profile in space.profiles"
                :key="profile.user_id"
                :value="profile.user_id"
              >
                {{ profile.nickname }}
              </option>
            </select></label
          ><label
            >树木<select v-model="filter.type">
              <option value="">两种树木</option>
              <option value="heart">心动树</option>
              <option value="mood">小情绪树</option>
            </select></label
          ><label
            >变化<select v-model="filter.delta">
              <option value="">全部变化</option>
              <option value="1">增加 +1</option>
              <option value="-1">减少 −1</option>
            </select></label
          ><label
            >时间顺序<select v-model="filter.ascending">
              <option :value="false">由近到远</option>
              <option :value="true">由远到近</option>
            </select></label
          ><label
            >开始日期<input
              v-model="filter.start"
              type="date"
              :max="filter.end || undefined" /></label
          ><label
            >结束日期<input
              v-model="filter.end"
              type="date"
              :min="filter.start || undefined" /></label
          ><button class="btn secondary" :disabled="historyLoading">筛选</button>
        </form>
        <PageState
          :loading="historyLoading"
          :error="historyError"
          :empty="!events.length"
          title="花园日记还空着"
          text="一次浇水、一阵小雨，都会被认真记下。"
          @retry="loadHistory"
        />
        <div v-if="!historyLoading && !historyError" class="garden-events">
          <article v-for="event in events" :key="event.id">
            <div class="event-symbol" :class="event.tree_type" aria-hidden="true">
              {{ event.delta > 0 ? '+1' : '−1' }}
            </div>
            <div class="event-copy">
              <p>
                <strong>{{ space.name(event.from_user_id) }}</strong
                ><span> 给 </span><strong>{{ space.name(event.to_user_id) }}</strong
                ><span>
                  的{{ treeName(event.tree_type) }} · {{ actionName(event.action) }}
                  {{ event.delta > 0 ? '+1' : '−1' }}</span
                >
              </p>
              <p class="event-values">
                {{ event.tree_type === 'heart' ? '心动值' : '情绪值' }}：{{ event.score_before }} →
                {{ event.score_after }} <span> / 100</span>
              </p>
              <p v-if="event.reason" class="event-reason">{{ event.reason }}</p>
              <small v-else>没有附上文字</small
              ><time :datetime="event.created_at">{{ gardenTime(event.created_at) }}</time>
            </div>
          </article>
        </div>
        <nav v-if="pages > 1" class="garden-pagination" aria-label="花园动态分页">
          <button class="btn secondary" :disabled="page === 0 || historyLoading" @click="turn(-1)">
            上一页</button
          ><span>{{ page + 1 }} / {{ pages }}</span
          ><button
            class="btn secondary"
            :disabled="page + 1 >= pages || historyLoading"
            @click="turn(1)"
          >
            下一页
          </button>
        </nav>
      </section>
    </template>
    <AppModal
      :open="!!detailTree"
      :title="detailTree ? treeName(detailTree.tree_type) : '小树详情'"
      @close="detailId = ''"
    >
      <div v-if="detailTree" class="stack garden-tree-detail">
        <p>
          {{
            detailEditable
              ? `我送给 ${partner?.nickname || '对方'} 的心意`
              : `${partner?.nickname || '对方'} 送给我的心意`
          }}
        </p>
        <p class="detail-score">
          <strong>{{ detailTree.score }}</strong> / 100 · {{ growthStage(detailTree.score).name }}
        </p>
        <progress :value="detailTree.score" max="100" aria-label="成长进度" />
        <p>{{ growthStage(detailTree.score).note }}</p>
        <div v-if="matchingLatest(detailTree)" class="tree-detail-latest">
          <time :datetime="matchingLatest(detailTree)!.created_at">{{
            gardenTime(matchingLatest(detailTree)!.created_at)
          }}</time>
          <p>{{ matchingLatest(detailTree)!.reason || '这次心意，没有附上文字。' }}</p>
        </div>
        <p v-else class="muted">还没有心意记录，等一次用心的照料。</p>
        <div v-if="detailEditable" class="detail-actions">
          <button
            v-for="action in detailActions"
            :key="action"
            type="button"
            class="btn"
            :class="{ secondary: actionDelta(action) < 0 }"
            :disabled="
              busy ||
              !!intent ||
              detailTree.score + actionDelta(action) < 0 ||
              detailTree.score + actionDelta(action) > 100
            "
            @click="actFromDetails(action)"
          >
            {{ actionName(action) }} {{ actionDelta(action) > 0 ? '+1' : '−1' }}
          </button>
        </div>
        <p v-else class="muted">这是对方送给你的心意，只能由对方照料。</p>
      </div>
    </AppModal>
    <AppModal
      :open="!!intent"
      :title="
        intent
          ? `${actionName(intent.action)} ${actionDelta(intent.action) > 0 ? '+1' : '−1'}`
          : '照料小树'
      "
      :busy="busy || uncertain"
      @close="close"
      ><form v-if="intent" class="stack garden-action-form" @submit.prevent="confirm">
        <p>
          送给 {{ partner?.nickname || '对方' }} 的{{ treeName(intent.tree_type) }}，{{
            intent.tree_type === 'heart' ? '心动值' : '情绪值'
          }}{{ actionDelta(intent.action) > 0 ? '增加' : '减少' }} 1 分。
        </p>
        <label class="field"
          >想说的话（可选）<textarea
            v-model="intent.reason"
            maxlength="500"
            rows="3"
            :disabled="busy || uncertain"
            placeholder="可以留下一句话，也可以安静地送出这份心意。"
          /></label
        ><small>仅在你们的网站里显示，不会将原因发送给微信推送服务。</small>
        <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
        <button class="btn" :disabled="busy">
          {{
            busy ? '正在保存…' : uncertain ? '使用原请求重试' : '确认' + actionName(intent.action)
          }}</button
        ><button
          v-if="!uncertain"
          type="button"
          class="btn secondary"
          :disabled="busy"
          @click="close"
        >
          再想一想
        </button>
      </form></AppModal
    >
  </div>
</template>
<style scoped>
.garden-page {
  max-width: 1080px;
  margin: auto;
}
.garden-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 20px 0 36px;
}
.garden-kicker {
  font-size: 0.75rem;
  letter-spacing: 0.15em;
  color: #a07971;
  margin: 0 0 10px;
  font-family: Georgia, serif;
}
.garden-hero h1 {
  font-size: clamp(2.2rem, 4vw, 3.3rem);
  font-weight: 500;
  letter-spacing: 0.06em;
  margin: 0 0 14px;
}
.garden-hero p:not(.garden-kicker) {
  color: var(--muted);
  margin: 0;
  line-height: 1.8;
}
.garden-section {
  margin-bottom: 48px;
}
.incoming-section {
  margin-bottom: 0;
}
.garden-mobile-role {
  display: none;
}
.garden-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 23px;
}
.garden-section-head h2 {
  font-size: 1.8rem;
  font-weight: 500;
  margin: 0 0 10px;
}
.garden-section-head p:not(.garden-kicker) {
  margin: 0;
  color: var(--muted);
  font-size: 0.95rem;
  line-height: 1.8;
}
.garden-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 22px;
}
.garden-person {
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: 40%;
  font-size: 0.9rem;
  overflow-wrap: anywhere;
}
.garden-person .avatar {
  flex: none;
  width: 38px;
  height: 38px;
}
.garden-person > span:last-child {
  min-width: 0;
}
.received-notes {
  padding: 24px 3px 0;
  margin-bottom: 48px;
}
.received-notes h3 {
  font-size: 1rem;
  font-weight: 500;
  margin: 0 0 15px;
}
.received-notes article {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 16px;
}
.received-notes article p {
  margin: 0 0 4px;
  font-size: 0.95rem;
  line-height: 1.7;
}
.received-sprig {
  font-size: 1.6rem;
  color: #b88c8f;
  line-height: 1.4;
}
.received-notes .received-reason {
  margin: 5px 0 0;
  color: var(--muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.garden-soft-label {
  font-size: 0.875rem;
  color: #9a8272;
}
.outgoing-section {
  padding-top: 31px;
  border-top: 1px solid var(--line);
}
.garden-history {
  padding: 28px;
}
.garden-filters {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 24px 0;
}
.garden-filters label {
  font-size: 0.875rem;
  display: grid;
  gap: 7px;
  min-width: 0;
}
.garden-filters input,
.garden-filters select {
  width: 100%;
  min-width: 0;
  font-size: 0.9rem;
  min-height: 44px;
}
.garden-filters .btn {
  align-self: end;
  min-height: 44px;
}
.garden-events article {
  display: flex;
  gap: 16px;
  border-top: 1px solid var(--line);
  padding: 22px 0;
}
.event-symbol {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 41px;
  height: 41px;
  flex: none;
  border-radius: 13px;
  background: #f5e8e8;
  color: #a26a7b;
  font-family: Georgia, serif;
}
.event-symbol.mood {
  background: #e8eef0;
  color: #6d8791;
}
.event-copy {
  min-width: 0;
  flex: 1;
}
.event-copy p {
  margin: 0 0 7px;
  line-height: 1.8;
  font-size: 0.95rem;
  overflow-wrap: anywhere;
}
.event-copy strong {
  font-weight: 500;
}
.event-values {
  color: var(--accent);
}
.event-values span {
  font-size: 0.875rem;
  color: var(--muted);
}
.event-reason {
  white-space: pre-wrap;
}
.event-copy time {
  display: block;
  margin-top: 8px;
  color: var(--muted);
  font-size: 0.875rem;
}
.garden-pagination {
  display: flex;
  gap: 15px;
  align-items: center;
  justify-content: center;
  margin-top: 14px;
  font-size: 0.875rem;
}
.garden-action-form {
  margin-top: 20px;
}
.garden-tree-detail {
  margin-top: 20px;
}
.garden-tree-detail p {
  margin: 0;
  overflow-wrap: anywhere;
}
.detail-score strong {
  font-size: 2rem;
  color: var(--accent);
}
.detail-actions {
  display: flex;
  gap: 12px;
}
.detail-actions .btn {
  flex: 1;
  min-height: 44px;
}
.tree-detail-latest {
  border-top: 1px solid var(--line);
  padding-top: 16px;
}
.tree-detail-latest p {
  white-space: pre-wrap;
  margin-top: 8px;
}
@media (max-width: 700px) {
  .garden-page {
    display: flex;
    flex-direction: column;
  }
  .garden-hero {
    padding: 0 0 8px;
    gap: 12px;
  }
  .garden-hero h1 {
    font-size: 1.6rem;
    margin: 0;
  }
  .garden-hero p {
    display: none;
  }
  .garden-hero .btn {
    padding: 7px 10px;
    min-height: 36px;
    font-size: 0.8rem;
  }
  .garden-section > .garden-section-head {
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
    min-height: 23px;
  }
  .garden-section > .garden-section-head h2 {
    font-size: 1rem;
    margin: 0;
  }
  .garden-section > .garden-section-head p,
  .garden-person {
    display: none;
  }
  .garden-mobile-role {
    display: block;
    font-size: 0.72rem;
    color: var(--muted);
    white-space: nowrap;
  }
  .garden-pair {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .garden-soft-label {
    display: none;
  }
  .garden-section {
    margin-bottom: 8px;
  }
  .incoming-section {
    order: 1;
  }
  .outgoing-section {
    order: 2;
    padding-top: 0;
    border-top: 0;
  }
  .received-notes {
    order: 3;
    padding-top: 16px;
    margin-bottom: 24px;
  }
  .garden-history {
    order: 4;
  }
  .garden-history {
    padding: 21px 18px;
  }
  .garden-filters {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .garden-filters .btn {
    grid-column: 1/-1;
  }
  .garden-events article {
    gap: 11px;
  }
  .event-symbol {
    width: 34px;
    height: 34px;
  }
  .garden-kicker {
    font-size: 0.75rem;
  }
  .garden-pagination .btn {
    padding: 9px 13px;
  }
}
</style>
