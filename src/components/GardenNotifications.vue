<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import {
  gardenRequest,
  notificationHistory,
  notificationPreferences,
  saveNotificationPreferences,
} from '@/api/garden'
import { gardenTime } from '@/utils/garden'
import { errorText, success } from '@/lib/feedback'
import AppModal from './AppModal.vue'
import type {
  GardenNotification,
  NotificationPreferences,
  NotificationStatus,
} from '@/types/garden'
const auth = useAuthStore()
const form = reactive({
  enabled: false,
  heart_enabled: true,
  mood_enabled: true,
  diary_enabled: false,
  album_enabled: false,
  travel_enabled: false,
  message_enabled: false,
  milestone_enabled: false,
  wish_enabled: false,
  quiet: false,
  start: '22:00',
  end: '08:00',
})
const loading = ref(true),
  saving = ref(false),
  testing = ref(false),
  confirmTest = ref(false),
  error = ref(''),
  historyError = ref(''),
  configError = ref('')
const config = ref<{ configured: boolean; callbacks: boolean } | null>(null),
  rows = ref<GardenNotification[]>([]),
  count = ref(0),
  page = ref(0)
const pages = computed(() => Math.max(1, Math.ceil(count.value / 10)))
const additionalCategories = [
  { key: 'diary_enabled', label: '日记通知' },
  { key: 'album_enabled', label: '相册通知' },
  { key: 'travel_enabled', label: '旅行通知' },
  { key: 'message_enabled', label: '留言通知' },
  { key: 'milestone_enabled', label: '纪念日及时间轴通知' },
  { key: 'wish_enabled', label: '心愿通知' },
] as const
const categoryLabels: Record<string, string> = {
  heart: '心动树',
  mood: '小情绪树',
  diary: '日记',
  album: '相册',
  travel: '旅行',
  message: '留言',
  milestone: '纪念日及时间轴',
  wish: '心愿',
}
const statusLabels: Record<NotificationStatus, string> = {
  pending: '等待发送',
  sending: '正在请求推送服务',
  accepted: '推送服务已受理',
  delivered: '服务商已发送',
  failed: '推送失败',
  unknown: '发送结果未确认',
  unconfigured: '微信推送尚未配置',
  skipped: '已按通知设置跳过',
}
let testRequestId: string | null = null
async function history() {
  historyError.value = ''
  try {
    const data = await notificationHistory(page.value)
    rows.value = data.rows
    count.value = data.count
  } catch (e) {
    historyError.value = errorText(e)
  }
}
async function loadConfig() {
  configError.value = ''
  try {
    config.value = await gardenRequest({ operation: 'config' })
  } catch (e) {
    configError.value = errorText(e)
  }
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    const prefs = await notificationPreferences(auth.user!.id)
    if (prefs)
      Object.assign(form, {
        enabled: prefs.enabled,
        heart_enabled: prefs.heart_enabled,
        mood_enabled: prefs.mood_enabled,
        diary_enabled: prefs.diary_enabled ?? false,
        album_enabled: prefs.album_enabled ?? false,
        travel_enabled: prefs.travel_enabled ?? false,
        message_enabled: prefs.message_enabled ?? false,
        milestone_enabled: prefs.milestone_enabled ?? false,
        wish_enabled: prefs.wish_enabled ?? false,
        quiet: !!prefs.quiet_hours_start,
        start: prefs.quiet_hours_start?.slice(0, 5) || '22:00',
        end: prefs.quiet_hours_end?.slice(0, 5) || '08:00',
      })
  } catch (e) {
    error.value = errorText(e)
  }
  await Promise.all([loadConfig(), history()])
  loading.value = false
}
async function save() {
  if (saving.value || testing.value) return
  if (form.quiet && (!form.start || !form.end || form.start === form.end)) {
    error.value = '请填写不同的免打扰开始和结束时间。'
    return
  }
  saving.value = true
  error.value = ''
  try {
    await saveNotificationPreferences({
      user_id: auth.user!.id,
      enabled: form.enabled,
      heart_enabled: form.heart_enabled,
      mood_enabled: form.mood_enabled,
      diary_enabled: form.diary_enabled,
      album_enabled: form.album_enabled,
      travel_enabled: form.travel_enabled,
      message_enabled: form.message_enabled,
      milestone_enabled: form.milestone_enabled,
      wish_enabled: form.wish_enabled,
      quiet_hours_start: form.quiet ? form.start : null,
      quiet_hours_end: form.quiet ? form.end : null,
      updated_at: '',
    } satisfies NotificationPreferences)
    success('你的微信通知偏好已保存。')
  } catch (e) {
    error.value = errorText(e)
  } finally {
    saving.value = false
  }
}
async function test() {
  if (testing.value) return
  testing.value = true
  error.value = ''
  testRequestId ||= crypto.randomUUID()
  try {
    await gardenRequest({ operation: 'test', request_id: testRequestId })
    testRequestId = null
    confirmTest.value = false
    success('测试请求已记录，请查看下方发送状态。')
    page.value = 0
    await history()
  } catch (e) {
    error.value = errorText(e)
  } finally {
    testing.value = false
  }
}
function turn(step: number) {
  page.value += step
  void history()
}
onMounted(load)
</script>
<template>
  <section class="card garden-notifications" aria-labelledby="wechat-notifications">
    <header>
      <div>
        <h2 id="wechat-notifications">微信通知</h2>
        <p class="muted">接住对方的小小心意。这里的设置，只影响你自己收到的通知。</p>
      </div>
      <span class="channel-state">{{
        config?.configured ? '已配置接收通道' : '接收通道待配置'
      }}</span>
    </header>
    <p v-if="config && !config.configured" class="notice">
      还未绑定微信推送。花园的照料、数值和动态仍可正常使用，配置后再开启接收即可。
    </p>
    <p v-if="configError" class="notice">
      {{ configError }} <button type="button" class="link-btn" @click="loadConfig">重新检查</button>
    </p>
    <p v-if="loading" role="status">正在读取你的通知偏好…</p>
    <form v-else class="stack" @submit.prevent="save">
      <div class="notification-toggles">
        <label
          ><input
            v-model="form.enabled"
            type="checkbox"
            :disabled="saving || testing"
          />接收微信通知</label
        ><label
          ><input
            v-model="form.heart_enabled"
            type="checkbox"
            :disabled="saving || testing"
          />心动树变化</label
        ><label
          ><input
            v-model="form.mood_enabled"
            type="checkbox"
            :disabled="saving || testing"
          />小情绪树变化</label
        ><label v-for="category in additionalCategories" :key="category.key"
          ><input v-model="form[category.key]" type="checkbox" :disabled="saving || testing" />{{
            category.label
          }}</label
        ><label
          ><input
            v-model="form.quiet"
            type="checkbox"
            :disabled="saving || testing"
          />开启免打扰</label
        >
      </div>
      <div v-if="form.quiet" class="quiet-hours">
        <label class="field"
          >免打扰开始<input
            v-model="form.start"
            type="time"
            required
            :disabled="saving || testing" /></label
        ><label class="field"
          >免打扰结束<input v-model="form.end" type="time" required :disabled="saving || testing"
        /></label>
      </div>
      <small v-if="form.quiet"
        >使用北京时间（UTC+8），支持跨夜。免打扰中的心意通知会延后发送。</small
      ><small
        >通知不包含日记正文、照片地址或评价原因。旅行通知包含标题、地点和日期；新增分类需分别开启。</small
      >
      <p v-if="error" class="notice error" role="alert">
        {{ error }}
        <button v-if="!testing" type="button" class="link-btn" @click="load">重新读取</button>
      </p>
      <div class="notification-buttons">
        <button class="btn secondary" :disabled="saving || testing">
          {{ saving ? '正在保存…' : '保存通知设置' }}</button
        ><button
          type="button"
          class="btn secondary"
          :disabled="saving || testing || !config?.configured"
          @click="confirmTest = true"
        >
          发送测试通知
        </button>
      </div>
    </form>
    <div class="notification-log">
      <div class="notification-log-head">
        <h3>最近的通知状态</h3>
        <button type="button" class="link-btn" @click="history">刷新状态</button>
      </div>
      <p class="muted status-explanation">
        “已受理”表示推送服务接受了请求；“服务商已发送”来自服务回执，不代表微信已读。
      </p>
      <p v-if="config && !config.callbacks" class="muted">
        发送结果回执尚未配置，目前最多能确认服务已受理。
      </p>
      <p v-if="historyError" class="notice error">{{ historyError }}</p>
      <p v-else-if="!rows.length" class="muted">还没有通知记录。</p>
      <article v-for="row in rows" :key="row.id">
        <div>
          <span class="notification-state" :class="row.status">{{ statusLabels[row.status] }}</span
          ><small
            >{{
              row.kind === 'test'
                ? '本账号测试通知'
                : (categoryLabels[row.category || ''] || '花园') + '通知'
            }}
            · {{ gardenTime(row.created_at) }}</small
          >
        </div>
        <p v-if="row.error_message">{{ row.error_message }}</p>
        <small
          v-if="row.status === 'pending' && new Date(row.next_attempt_at).getTime() > Date.now()"
          >下次尝试：{{ gardenTime(row.next_attempt_at) }}</small
        ><small v-if="row.provider_message_id">服务流水号 {{ row.provider_message_id }}</small>
      </article>
      <nav v-if="pages > 1" class="notification-buttons" aria-label="通知记录分页">
        <button type="button" class="btn secondary" :disabled="page === 0" @click="turn(-1)">
          上一页</button
        ><small>{{ page + 1 }} / {{ pages }}</small
        ><button type="button" class="btn secondary" :disabled="page + 1 >= pages" @click="turn(1)">
          下一页
        </button>
      </nav>
    </div>
    <AppModal
      :open="confirmTest"
      title="发送微信测试通知"
      :busy="testing"
      @close="confirmTest = false"
      ><div class="stack test-dialog">
        <p>将向本账号配置的微信发送一条测试消息。测试不受免打扰设置影响，不会改变花园数值。</p>
        <p v-if="error" class="notice error" role="alert">{{ error }}</p>
        <button type="button" class="btn" :disabled="testing" @click="test">
          {{ testing ? '正在请求…' : testRequestId ? '重试原测试请求' : '确认发送测试' }}</button
        ><button
          type="button"
          class="btn secondary"
          :disabled="testing"
          @click="confirmTest = false"
        >
          取消
        </button>
      </div></AppModal
    >
  </section>
</template>
<style scoped>
.garden-notifications {
  margin-top: 24px;
  padding: 28px;
}
.garden-notifications > header {
  display: flex;
  gap: 20px;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 22px;
}
.garden-notifications h2 {
  margin: 0 0 12px;
}
.garden-notifications header p {
  font-size: 0.95rem;
  line-height: 1.8;
  margin: 0;
}
.channel-state {
  font-size: 0.875rem;
  color: var(--muted);
  padding: 7px 12px;
  border: 1px solid var(--line);
  border-radius: 18px;
  white-space: nowrap;
}
.notification-toggles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.notification-toggles label {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 30px;
  font-size: 0.95rem;
}
.notification-toggles input {
  width: 19px;
  height: 19px;
  min-height: 0;
  flex: none;
  padding: 0;
}
.quiet-hours {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  max-width: 450px;
}
.quiet-hours input {
  width: 100%;
  min-width: 0;
}
.notification-buttons {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.notification-log {
  margin-top: 28px;
  border-top: 1px solid var(--line);
  padding-top: 24px;
}
.notification-log-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: center;
}
.notification-log h3 {
  font-size: 1.1rem;
  font-weight: 500;
  margin: 0;
}
.status-explanation {
  font-size: 0.875rem;
  line-height: 1.8;
}
.notification-log article {
  padding: 16px 0;
  border-bottom: 1px solid var(--line);
}
.notification-log article > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.notification-log article p {
  font-size: 0.875rem;
  line-height: 1.8;
  margin: 9px 0;
  color: var(--muted);
}
.notification-log article > small {
  display: block;
  margin-top: 7px;
  overflow-wrap: anywhere;
}
.notification-state {
  font-size: 0.9rem;
  color: #796b5f;
}
.notification-state.delivered {
  color: #4e7259;
}
.notification-state.failed,
.notification-state.unknown {
  color: var(--accent);
}
.notification-buttons[aria-label] {
  justify-content: center;
  margin-top: 18px;
}
.test-dialog {
  margin-top: 20px;
}
@media (max-width: 600px) {
  .garden-notifications {
    padding: 22px 19px;
  }
  .garden-notifications > header {
    flex-direction: column;
    gap: 12px;
  }
  .notification-toggles {
    grid-template-columns: 1fr;
  }
  .quiet-hours {
    gap: 12px;
  }
  .notification-buttons > .btn {
    flex: 1;
  }
  .notification-log article > div {
    gap: 7px;
  }
}
</style>
