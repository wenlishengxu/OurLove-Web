import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  cityFootprints,
  locationFields,
  searchCities,
  travelLocation,
} from '../src/utils/travel.ts'

const city = {
  city_id: 'ne:1159151605',
  city_name: '上海',
  city_region: '上海',
  country_code: 'CN',
  latitude: 31.2184,
  longitude: 121.43456,
}
test('map locations preserve zero coordinates and reject partial or invalid positions', () => {
  assert.equal(travelLocation({ city_name: '旧地点' }), null)
  assert.equal(travelLocation({ ...city, latitude: NaN }), null)
  assert.equal(travelLocation({ ...city, longitude: 181 }), null)
  assert.equal(travelLocation({ ...city, city_name: ' ' }), null)
  assert.equal(travelLocation({ ...city, latitude: 0, longitude: 0 }).latitude, 0)
  assert.deepEqual(Object.values(locationFields(null)), [null, null, null, null, null, null])
})
test('visited cities merge repeat trips and reflect edits, deletes and the travel date', () => {
  const one = { ...city, id: 'one', event_date: '2026-11-30' }
  const two = { ...city, id: 'two', event_date: '2026-12-01' }
  const future = { ...city, city_id: 'ne:other', id: 'future', event_date: '2026-12-02' }
  const unlocated = {
    id: 'old',
    event_date: '2026-11-01',
    city_name: null,
    latitude: null,
    longitude: null,
  }
  const result = cityFootprints([one, two, future, unlocated], '2026-12-01')
  assert.equal(result.length, 1)
  assert.equal(result[0].visits, 2)
  assert.equal(result[0].latest, '2026-12-01')
  assert.equal(cityFootprints([one], '2026-12-01')[0].visits, 1)
  assert.equal(cityFootprints([], '2026-12-01').length, 0)
  assert.equal(cityFootprints([one, two, future], '2026-12-02').length, 2)
})
test('the bundled city catalog supports Chinese and pinyin search and distinguishes same-pinyin cities', async () => {
  const data = JSON.parse(
    await readFile(new URL('../src/assets/maps/cities.json', import.meta.url), 'utf8'),
  )
  const cities = data.map(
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
  assert.equal(new Set(cities.map((c) => c.city_id)).size, cities.length)
  assert.equal(searchCities(cities, '上海市')[0].city_id, city.city_id)
  assert.equal(searchCities(cities, 'SHANGHAI')[0].city_name, '上海')
  assert.equal(searchCities(cities, '江苏苏州')[0].city_name, '苏州')
  assert(searchCities(cities, 'suzhou').some((c) => c.city_name === '宿州'))
  assert(searchCities(cities, '巴黎').some((c) => c.country_code === 'FR'))
  for (const row of cities) assert(travelLocation(row), row.city_id)
})
