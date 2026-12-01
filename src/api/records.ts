import { supabase } from '@/lib/supabase'
import type { BaseRecord, TableMap, TravelLocation } from '@/types/models'
type Table = keyof TableMap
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
  const query = id
    ? supabase.from(table).update(payload).eq('id', id)
    : supabase.from(table).insert(payload)
  const { data, error } = await query.select().single()
  if (error) throw error
  return data as unknown as TableMap[T]
}
export async function remove(table: Table, id: string) {
  const { data, error } = await supabase.from(table).delete().eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('提示：记录已变化或没有删除权限，请刷新页面。')
}
