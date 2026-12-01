import { photoBlob } from './photos'

interface Entry {
  references: number
  controller: AbortController
  ready: Promise<string>
  url?: string
}
const entries = new Map<string, Entry>()
function dispose(entry: Entry) {
  entry.controller.abort()
  if (entry.url) URL.revokeObjectURL(entry.url)
}
window.addEventListener('ourlove:clear', () => {
  for (const entry of entries.values()) dispose(entry)
  entries.clear()
})
// Keep one authenticated fetch and one object URL while the same image is visible.
export function acquireImage(id: string, original: boolean) {
  const key = (original ? 'original:' : 'thumbnail:') + id
  let entry = entries.get(key)
  if (!entry) {
    const controller = new AbortController()
    const created: Entry = { references: 0, controller, ready: Promise.resolve('') }
    created.ready = photoBlob(id, original, controller.signal).then((blob) => {
      controller.signal.throwIfAborted()
      created.url = URL.createObjectURL(blob)
      return created.url
    })
    entries.set(key, created)
    entry = created
  }
  const held = entry
  held.references++
  let released = false
  return {
    ready: held.ready,
    release() {
      if (released) return
      released = true
      if (--held.references === 0) {
        dispose(held)
        if (entries.get(key) === held) entries.delete(key)
      }
    },
  }
}
