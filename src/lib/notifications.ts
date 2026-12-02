import { gardenRequest } from '@/api/garden'

// Events already exist in the transaction's outbox. This only shortens the wait
// for the existing Cron worker; a failed wake-up must never fail a saved record.
export function wakeNotifications() {
  void gardenRequest({ operation: 'flush' }).catch(() => undefined)
}
