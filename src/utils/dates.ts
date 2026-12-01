const DAY = 86_400_000
export function today(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function dateNumber(value: string) {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!)
}
export function daysBetween(from: string, to = today()) {
  return Math.round((dateNumber(to) - dateNumber(from)) / DAY)
}
export function loveDays(start: string | null, now = today()) {
  return start ? Math.max(0, daysBetween(start, now) + 1) : null
}
export function nextAnniversary(date: string, yearly: boolean, now = today()) {
  if (!yearly) return { date, days: daysBetween(now, date) }
  const year = Number(now.slice(0, 4))
  const [, month, day] = date.split('-').map(Number)
  const inYear = (y: number) => {
    const last = new Date(Date.UTC(y, month!, 0)).getUTCDate()
    return `${y}-${String(month).padStart(2, '0')}-${String(Math.min(day!, last)).padStart(2, '0')}`
  }
  let next = inYear(year)
  if (next < now) next = inYear(year + 1)
  return { date: next, days: daysBetween(now, next) }
}
export function formatDate(value: string | null) {
  return value ? value.slice(0, 10).replaceAll('-', '.') : '尚未设置'
}
export function bytes(value: number) {
  return value < 1024 * 1024
    ? `${(value / 1024).toFixed(0)} KB`
    : `${(value / 1024 / 1024).toFixed(1)} MB`
}
