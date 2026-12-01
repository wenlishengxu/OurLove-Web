export interface Profile {
  user_id: string
  nickname: string
  birthday: string | null
  avatar_photo_id: string | null
}
export interface Settings {
  id: boolean
  title: string
  tagline: string
  start_date: string | null
  theme: 'rose' | 'sage' | 'sand'
  background_photo_id: string | null
  music_url: string | null
}
export interface BaseRecord {
  id: string
  user_id: string
  created_at: string
  updated_at: string
}
export interface Album extends BaseRecord {
  name: string
  description: string
}
export interface Photo extends BaseRecord {
  path: string
  thumbnail_path: string | null
  caption: string
  album_id: string | null
  taken_at: string | null
  size: number
  width: number
  height: number
  mime_type: string
  status: 'uploading' | 'ready' | 'error' | 'deleting'
  source: 'web' | 'git'
}
export interface Diary extends BaseRecord {
  title: string
  content: string
  diary_date: string
  mood: string
  weather: string
  photos: string[]
  status: 'draft' | 'published'
}
export interface Anniversary extends BaseRecord {
  title: string
  event_date: string
  yearly: boolean
  notes: string
}
export interface Memory extends BaseRecord {
  title: string
  event_date: string
  notes: string
  album_id: string | null
  diary_id: string | null
}
export interface TravelLocation {
  city_id: string | null
  city_name: string
  city_region: string | null
  country_code: string | null
  latitude: number
  longitude: number
}
export interface Travel extends BaseRecord {
  title: string
  place: string
  event_date: string
  notes: string
  album_id: string | null
  diary_id: string | null
  city_id: string | null
  city_name: string | null
  city_region: string | null
  country_code: string | null
  latitude: number | null
  longitude: number | null
}
export interface Wish extends BaseRecord {
  title: string
  target_date: string | null
  completed_at: string | null
  notes: string
  photo_id: string | null
}
export interface Message extends BaseRecord {
  content: string
}
export interface TableMap {
  albums: Album
  diaries: Diary
  anniversaries: Anniversary
  memories: Memory
  travels: Travel
  wishes: Wish
  messages: Message
}
