import { supabase } from '@/lib/supabase'
import type { TravelVisit } from '@/utils/travel'

export async function allTravelLocations() {
  const visits: TravelVisit[] = []
  const seen = new Set<string>()
  // Fetch every page of minimal map data, independently of the travel list's page.
  for (let page = 0; ; page++) {
    const { data, error, count } = await supabase
      .from('travels')
      .select('id,event_date,city_id,city_name,city_region,country_code,latitude,longitude', {
        count: 'exact',
      })
      .order('id')
      .range(page * 500, (page + 1) * 500 - 1)
    if (error) throw error
    for (const row of data as TravelVisit[])
      if (!seen.has(row.id)) {
        visits.push(row)
        seen.add(row.id)
      }
    if (!data.length || (page + 1) * 500 >= (count || 0)) break
  }
  return visits
}
