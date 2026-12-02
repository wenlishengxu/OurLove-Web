import { functionsBaseUrl, publicKey, supabase } from '@/lib/supabase'
import type {
  GardenEvent,
  GardenIntent,
  GardenNotification,
  GardenResult,
  GardenTree,
  NotificationPreferences,
} from '@/types/garden'
export class GardenRequestError extends Error {
  constructor(
    message: string,
    readonly uncertain = false,
  ) {
    super(message)
  }
}
function readError(error: { code?: string; message?: string }) {
  if (['42883', '42P01', 'PGRST202', 'PGRST205'].includes(error.code || ''))
    return new Error('请先执行 007 心意花园迁移，并部署 garden 函数。')
  if (error.code === '22023') return new Error('心意花园需要白名单中恰好有两位成员。')
  return error
}
export async function gardenRequest<T>(input: object): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session) throw new GardenRequestError('请先登录。')
  let response: Response
  try {
    response = await fetch(functionsBaseUrl + '/garden', {
      method: 'POST',
      headers: {
        apikey: publicKey,
        Authorization: 'Bearer ' + session.access_token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(30000),
    })
  } catch {
    throw new GardenRequestError('暂时无法确认操作结果，请使用原请求重试。', true)
  }
  let data
  try {
    data = await response.json()
  } catch {
    throw new GardenRequestError('无法确认操作结果，请使用原请求重试。', true)
  }
  if (!response.ok)
    throw new GardenRequestError(
      response.status === 404 ? '请先部署 garden 函数。' : data.error || '花园操作失败，请重试。',
      response.status >= 500,
    )
  return data as T
}
export async function gardenTrees() {
  const { data, error } = await supabase.rpc('garden_initialize')
  if (error) throw readError(error)
  return data as GardenTree[]
}
export const actGarden = (intent: GardenIntent) =>
  gardenRequest<GardenResult>({ operation: 'act', ...intent })
export interface GardenFilter {
  from?: string
  type?: string
  delta?: string
  start?: string
  end?: string
  ascending?: boolean
  page?: number
}
export async function gardenEvents(filter: GardenFilter = {}) {
  let query = supabase
    .from('garden_events')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: !!filter.ascending })
    .order('sequence', { ascending: !!filter.ascending })
  if (filter.from) query = query.eq('from_user_id', filter.from)
  if (filter.type) query = query.eq('tree_type', filter.type)
  if (filter.delta) query = query.eq('delta', Number(filter.delta))
  if (filter.start)
    query = query.gte('created_at', new Date(filter.start + 'T00:00:00').toISOString())
  if (filter.end) {
    const end = new Date(filter.end + 'T00:00:00')
    end.setDate(end.getDate() + 1)
    query = query.lt('created_at', end.toISOString())
  }
  const first = (filter.page || 0) * 20
  const { data, count, error } = await query.range(first, first + 19)
  if (error) throw readError(error)
  return { rows: data as GardenEvent[], count: count || 0 }
}
export async function recentGardenEvents(toUser: string) {
  const { data, error } = await supabase
    .from('garden_events')
    .select('*')
    .eq('to_user_id', toUser)
    .order('created_at', { ascending: false })
    .order('sequence', { ascending: false })
    .limit(3)
  if (error) throw readError(error)
  return data as GardenEvent[]
}
export async function latestTreeEvents(trees: GardenTree[]) {
  return (
    await Promise.all(
      trees.map(async (tree) => {
        const { data, error } = await supabase
          .from('garden_events')
          .select('*')
          .eq('from_user_id', tree.from_user_id)
          .eq('to_user_id', tree.to_user_id)
          .eq('tree_type', tree.tree_type)
          .order('sequence', { ascending: false })
          .limit(1)
        if (error) throw readError(error)
        return data as GardenEvent[]
      }),
    )
  ).flat()
}
export async function notificationPreferences(userId: string) {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw readError(error)
  return data as NotificationPreferences | null
}
export async function saveNotificationPreferences(value: NotificationPreferences) {
  const { data, error } = await supabase.rpc('notification_save_preferences', {
    p_enabled: value.enabled,
    p_heart: value.heart_enabled,
    p_mood: value.mood_enabled,
    p_diary: value.diary_enabled,
    p_album: value.album_enabled,
    p_travel: value.travel_enabled,
    p_message: value.message_enabled,
    p_milestone: value.milestone_enabled,
    p_wish: value.wish_enabled,
    p_quiet_start: value.quiet_hours_start || null,
    p_quiet_end: value.quiet_hours_end || null,
  })
  if (error) {
    if (['42883', 'PGRST202'].includes(error.code)) throw new Error('请先执行 008 全站通知迁移。')
    throw readError(error)
  }
  return data as NotificationPreferences
}
export async function notificationHistory(page = 0) {
  const { data, count, error } = await supabase
    .from('garden_notifications')
    .select(
      'id,event_id,site_event_id,category,recipient_user_id,kind,status,retry_count,provider_message_id,error_message,next_attempt_at,created_at,updated_at',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page * 10, page * 10 + 9)
  if (error) throw readError(error)
  return { rows: data as GardenNotification[], count: count || 0 }
}
