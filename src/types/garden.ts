export type TreeType = 'heart' | 'mood'
export type GardenAction = 'water' | 'leaf' | 'rain' | 'sun'
export interface GardenTree {
  id: string
  from_user_id: string
  to_user_id: string
  tree_type: TreeType
  score: number
  created_at: string
  updated_at: string
}
export interface GardenEvent {
  id: string
  sequence: number
  request_id: string
  from_user_id: string
  to_user_id: string
  tree_type: TreeType
  action: GardenAction
  delta: 1 | -1
  score_before: number
  score_after: number
  reason: string
  created_at: string
}
export interface GardenIntent {
  request_id: string
  tree_type: TreeType
  action: GardenAction
  reason: string
}
export interface GardenResult {
  changed: boolean
  tree: GardenTree
  event?: GardenEvent
  notification_id?: string
  replayed: boolean
}
export interface NotificationPreferences {
  user_id: string
  enabled: boolean
  heart_enabled: boolean
  mood_enabled: boolean
  diary_enabled: boolean
  album_enabled: boolean
  travel_enabled: boolean
  message_enabled: boolean
  milestone_enabled: boolean
  wish_enabled: boolean
  quiet_hours_start: string | null
  quiet_hours_end: string | null
  updated_at: string
}
export type NotificationStatus =
  | 'pending'
  | 'sending'
  | 'accepted'
  | 'delivered'
  | 'failed'
  | 'unknown'
  | 'unconfigured'
  | 'skipped'
export interface GardenNotification {
  id: string
  event_id: string | null
  recipient_user_id: string
  kind: 'event' | 'test' | 'record'
  site_event_id?: string | null
  category?: string
  status: NotificationStatus
  retry_count: number
  provider_message_id: string | null
  error_message: string | null
  next_attempt_at: string
  created_at: string
  updated_at: string
}
