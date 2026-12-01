import { supabase } from '@/lib/supabase'
import type { Diary, Memory } from '@/types/models'

export async function diaryPage(options: {
  page: number
  search: string
  status: string
  ascending: boolean
  date?: string
  month?: string
}) {
  const { page, search, status, ascending, month, date } = options
  let q = search
    ? supabase
        .rpc('journal_search', { term: search }, { count: 'exact' })
        .select(
          'id,user_id,title,content,diary_date,mood,weather,photos,status,created_at,updated_at',
        )
    : supabase.from('diaries').select('*', { count: 'exact' })
  if (status) q = q.eq('status', status)
  if (date) q = q.eq('diary_date', date)
  else if (month) {
    const start = new Date(month + '-01T00:00:00Z')
    start.setUTCMonth(start.getUTCMonth() + 1)
    q = q.gte('diary_date', month + '-01').lt('diary_date', start.toISOString().slice(0, 10))
  }
  const { data, count, error } = await q
    .order('diary_date', { ascending })
    .order('created_at', { ascending })
    .order('id')
    .range(page * 12, page * 12 + 11)
  if (error) throw error
  return { rows: (data ?? []) as Diary[], count: count ?? 0 }
}
export async function diaryDays(month: string, search: string, status: string) {
  const { data, error } = await supabase.rpc('journal_days', {
    month_start: month + '-01',
    term: search,
    visibility: status,
  })
  if (error) throw error
  return Object.fromEntries(
    (data as { entry_date: string; entries: number }[]).map((day) => [day.entry_date, day.entries]),
  ) as Record<string, number>
}
export type TimelineEntry = Memory & {
  kind: 'memory' | 'travel' | 'photo' | 'diary' | 'anniversary'
}
export async function timelinePage(page: number, kind: string, ascending: boolean) {
  let q = supabase.from('timeline_entries').select('*', { count: 'exact' })
  if (kind) q = q.eq('kind', kind)
  const { data, count, error } = await q
    .order('event_date', { ascending })
    .order('created_at', { ascending })
    .order('kind')
    .order('id')
    .range(page * 20, page * 20 + 19)
  if (error) throw error
  return { rows: data as TimelineEntry[], count: count ?? 0 }
}
export async function linkOptions(table: 'albums' | 'diaries', term: string, page: number) {
  const column = table === 'albums' ? 'name' : 'title'
  let query = supabase
    .from(table)
    .select('id,label:' + column, { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id')
  if (table === 'diaries') query = query.eq('status', 'published')
  if (term) query = query.ilike(column, '%' + term.replace(/[\\%_]/g, '\\$&') + '%')
  const { data, count, error } = await query.range(page * 25, page * 25 + 24)
  if (error) throw error
  return { rows: data as unknown as { id: string; label: string }[], count: count ?? 0 }
}
