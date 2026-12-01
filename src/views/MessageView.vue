<script setup lang="ts">
import { ref } from 'vue'
import { list, remove, save } from '@/api/records'
import { useAuthStore } from '@/stores/auth'
import { useSpaceStore } from '@/stores/space'
import { usePage } from '@/composables/usePage'
import type { Message } from '@/types/models'
import { confirmDelete, errorText, notifyError, success } from '@/lib/feedback'
import PaginationBar from '@/components/PaginationBar.vue'
import PageState from '@/components/PageState.vue'
import AppIcon from '@/components/AppIcon.vue'
const auth = useAuthStore(),
  space = useSpaceStore()
const rows = ref<Message[]>([]),
  page = ref(0),
  count = ref(0),
  content = ref('')
const busy = ref(false),
  formError = ref('')
const formatter = Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
const { loading, error, reload } = usePage(async () => {
  const result = await list('messages', { page: page.value })
  rows.value = result.rows
  count.value = result.count
})
function changePage(next: number) {
  page.value = next
  void reload()
}
async function send() {
  const text = content.value.trim()
  if (!text || busy.value) return
  busy.value = true
  formError.value = ''
  try {
    await save('messages', { content: text })
    content.value = ''
    page.value = 0
    success('留言已发送')
    await reload()
  } catch (e) {
    formError.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function drop(row: Message) {
  if (busy.value || !(await confirmDelete('确定删除这条留言吗？'))) return
  busy.value = true
  try {
    await remove('messages', row.id)
    if (rows.value.length === 1 && page.value) page.value--
    await reload()
  } catch (e) {
    notifyError(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="stack">
    <header class="page-head">
      <h1>双人留言板</h1>
      <button class="btn secondary" :disabled="loading || busy" @click="changePage(0)">
        <AppIcon name="refresh" />刷新留言
      </button>
    </header>
    <form class="card stack" @submit.prevent="send">
      <label class="field"
        >给对方的话<textarea
          v-model="content"
          rows="3"
          maxlength="2000"
          required
          :disabled="busy"
          placeholder="今天想对你说…"
        ></textarea>
      </label>
      <p v-if="formError" class="notice error" role="alert">{{ formError }}</p>
      <div class="toolbar">
        <button class="btn" :disabled="!content.trim() || busy">发送留言</button
        ><small>{{ content.length }} / 2000</small>
      </div>
    </form>
    <PageState
      :loading="loading"
      :error="error"
      :empty="!rows.length"
      title="还没有留言"
      text="给对方留句话吧。"
      @retry="reload"
    />
    <ol v-if="!loading && !error" class="message-list">
      <li
        v-for="row in rows"
        :key="row.id"
        class="card message-card"
        :class="{ mine: row.user_id === auth.user?.id }"
      >
        <div class="toolbar">
          <strong>{{ space.name(row.user_id) }}</strong
          ><time class="meta" :datetime="row.created_at">{{
            formatter.format(new Date(row.created_at))
          }}</time>
        </div>
        <p>{{ row.content }}</p>
        <button
          v-if="row.user_id === auth.user?.id"
          class="link-btn danger"
          :disabled="busy"
          @click="drop(row)"
        >
          删除留言
        </button>
      </li>
    </ol>
    <PaginationBar :page="page" :total="count" :disabled="loading" @change="changePage" />
  </section>
</template>
<style scoped>
.message-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 12px;
}
.message-card {
  display: grid;
  gap: 8px;
  width: min(88%, 700px);
  border-start-start-radius: 3px;
}
.message-card.mine {
  justify-self: end;
  background: var(--tint);
  border-start-start-radius: 18px;
  border-start-end-radius: 3px;
}
.message-card p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.message-card .link-btn {
  justify-self: start;
}
@media (max-width: 500px) {
  .message-card {
    width: 95%;
  }
}
</style>
