import type { Travel, TravelLocation } from '../types/models'

export type TravelVisit = Pick<
  Travel,
  | 'id'
  | 'event_date'
  | 'city_id'
  | 'city_name'
  | 'city_region'
  | 'country_code'
  | 'latitude'
  | 'longitude'
>
export interface CityFootprint {
  key: string
  location: TravelLocation
  visits: number
  latest: string
}

export function travelLocation(row: Partial<TravelVisit>): TravelLocation | null {
  if (
    !row.city_name?.trim() ||
    typeof row.latitude !== 'number' ||
    typeof row.longitude !== 'number'
  )
    return null
  if (
    !Number.isFinite(row.latitude) ||
    !Number.isFinite(row.longitude) ||
    Math.abs(row.latitude) > 90 ||
    Math.abs(row.longitude) > 180
  )
    return null
  return {
    city_id: row.city_id || null,
    city_name: row.city_name.trim(),
    city_region: row.city_region || null,
    country_code: row.country_code || null,
    latitude: row.latitude,
    longitude: row.longitude,
  }
}

export function locationKey(location: TravelLocation) {
  return (
    location.city_id || JSON.stringify([location.city_name, location.latitude, location.longitude])
  )
}

export function locationFields(location: TravelLocation | null) {
  if (location) return { ...location }
  return {
    city_id: null,
    city_name: null,
    city_region: null,
    country_code: null,
    latitude: null,
    longitude: null,
  }
}

export function cityFootprints(visits: TravelVisit[], currentDate: string): CityFootprint[] {
  const groups = new Map<string, CityFootprint>()
  for (const visit of visits) {
    // A scheduled trip becomes a visited city on its recorded travel date.
    if (visit.event_date > currentDate) continue
    const location = travelLocation(visit)
    if (!location) continue
    const key = locationKey(location)
    const point = groups.get(key)
    if (point) {
      point.visits++
      if (visit.event_date > point.latest) point.latest = visit.event_date
    } else groups.set(key, { key, location, visits: 1, latest: visit.event_date })
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.latest.localeCompare(a.latest) ||
      a.location.city_name.localeCompare(b.location.city_name, 'zh-CN'),
  )
}

export function countryName(code: string | null) {
  if (!code || code === 'ZZ') return ''
  return new Intl.DisplayNames(['zh-CN'], { type: 'region' }).of(code) || code
}

export function locationDescription(location: TravelLocation) {
  return [
    ...new Set(
      [location.city_name, location.city_region, countryName(location.country_code)].filter(
        Boolean,
      ),
    ),
  ].join(' · ')
}

export interface CityOption extends TravelLocation {
  aliases: string
}
let cityCatalog: Promise<CityOption[]> | undefined
export function loadCityCatalog() {
  cityCatalog ??= fetch(new URL('../assets/maps/cities.json', import.meta.url).href, {
    cache: 'force-cache',
  })
    .then((response) => {
      if (!response.ok) throw new Error('City catalog unavailable')
      return response.json()
    })
    .then((data) => {
      const tuples = data as [string, string, string, string, number, number, string][]
      return tuples.map(
        ([city_id, city_name, city_region, country_code, latitude, longitude, aliases]) => ({
          city_id,
          city_name,
          city_region,
          country_code,
          latitude,
          longitude,
          aliases,
        }),
      )
    })
    .catch((error) => {
      cityCatalog = undefined
      throw error
    })
  return cityCatalog
}
function normalize(value: string) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, '')
    .replace(/市$/, '')
}
export function searchCities(cities: CityOption[], query: string, limit = 12) {
  const term = normalize(query.trim())
  if (!term) return []
  return cities
    .map((city) => {
      const name = normalize(city.city_name)
      const aliases = normalize(city.aliases)
      const region = normalize(city.city_region || '')
      let score = 0
      if (name === term) score = 5
      else if (city.aliases.split(/[,\s]+/).some((alias) => normalize(alias) === term)) score = 4
      else if (name.startsWith(term)) score = 3
      else if (aliases.includes(term)) score = 2
      else if ((name + region).includes(term) || (region + name).includes(term)) score = 1
      return { city, score }
    })
    .filter((item) => item.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.city)
}
