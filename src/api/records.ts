import { supabase } from '@/lib/supabase'
import { wakeNotifications } from '@/lib/notifications'
import type { BaseRecord, TableMap, TravelLocation } from '@/types/models'
type Table = keyof TableMap
const creations = new Map<string, string>()
async function creationIntent(table: Table, fields: object) {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) throw new Error('请先登录。')
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, item]) => [key, canonical(item)]),
          )
        : value
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(canonical(fields))),
  )
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  const key = `ourlove:record-intent:${session.user.id}:${table}:${hash}`
  let id = creations.get(key)
  try {
    id ||= sessionStorage.getItem(key) || undefined
  } catch {
    /* Private mode may restrict storage. */
  }
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) id = crypto.randomUUID()
  creations.set(key, id)
  try {
    sessionStorage.setItem(key, id)
  } catch {
    /* In-memory retry still works. */
  }
  return { id, key, user: session.user.id }
}
function acknowledgeCreation(key: string) {
  creations.delete(key)
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* unavailable storage */
  }
}
export async function list<T extends Table>(
  table: T,
  options: {
    page?: number
    size?: number
    order?: string
    ascending?: boolean
    search?: string
    date?: string
    status?: string
    month?: string
    location?: TravelLocation
  } = {},
) {
  const { page = 0, size = 20, order = 'created_at', ascending = false } = options
  let query = supabase
    .from(table)
    .select('*', { count: 'exact' })
    .order(order, { ascending })
    .order('id')
    .range(page * size, (page + 1) * size - 1)
  if (options.search)
    query = query.ilike(
      table === 'messages' ? 'content' : 'title',
      `%${options.search.replace(/[\\%_]/g, '\\$&')}%`,
    )
  if (options.date) query = query.eq('diary_date', options.date)
  if (options.status) query = query.eq('status', options.status)
  if (table === 'travels' && options.location) {
    const location = options.location
    query = location.city_id
      ? query.eq('city_id', location.city_id)
      : query
          .is('city_id', null)
          .eq('city_name', location.city_name)
          .eq('latitude', location.latitude)
          .eq('longitude', location.longitude)
  }
  if (options.month) {
    const [y, m] = options.month.split('-').map(Number)
    query = query
      .gte('diary_date', `${options.month}-01`)
      .lt(
        'diary_date',
        `${m === 12 ? y! + 1 : y}-${String(m === 12 ? 1 : m! + 1).padStart(2, '0')}-01`,
      )
  }
  const { data, error, count } = await query
  if (error) throw error
  return { rows: data as unknown as TableMap[T][], count: count ?? 0 }
}
export async function get<T extends Table>(table: T, id: string) {
  const { data, error } = await supabase.from(table).select('*').eq('id', id).single()
  if (error) throw error
  return data as unknown as TableMap[T]
}
export async function save<T extends Table>(
  table: T,
  fields: Partial<Omit<TableMap[T], keyof BaseRecord>>,
  id?: string,
) {
  const payload: Record<string, unknown> = { ...fields }
  const intent = id ? null : await creationIntent(table, payload)
  if (intent) payload.id = intent.id
  const query = id
    ? supabase.from(table).update(payload).eq('id', id)
    : supabase.from(table).insert(payload)
  const { data, error } = await query.select().single()
  if (error) {
    if (intent && error.code === '23505') {
      const existing = await get(table, intent.id)
      if (
        existing.user_id === intent.user &&
        Object.entries(fields).every(
          ([key, value]) =>
            value === undefined ||
            JSON.stringify((existing as unknown as Record<string, unknown>)[key]) ===
              JSON.stringify(value),
        )
      ) {
        acknowledgeCreation(intent.key)
        wakeNotifications()
        return existing
      }
    }
    throw error
  }
  if (intent) acknowledgeCreation(intent.key)
  wakeNotifications()
  return data as unknown as TableMap[T]
}
export async function remove(table: Table, id: string) {
  const { data, error } = await supabase.from(table).delete().eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('提示：记录已变化或没有删除权限，请刷新页面。')
  wakeNotifications()
}
