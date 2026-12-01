// Inline WebAssembly keeps compatibility with hosted Edge runtimes that predate Deno's
// direct Wasm-module imports and avoids separate static files at deployment.
import { PhotonImage, resize, SamplingFilter } from 'npm:@cf-wasm/photon@0.4.0/node'
import { Database, Git, type TreeEntry, type PhotoRow, type Env } from './services.ts'
import {
  gitSha,
  hex,
  inspect,
  integer,
  MAX_FILE,
  Problem,
  requireValue,
  uuid,
} from './validation.ts'

export function makeThumbnail(data: Uint8Array) {
  const { width, height } = inspect(data)
  // Bound working memory in the free Edge isolate; original remains available for large Git imports.
  if (width * height > 6_000_000) return null
  let image: PhotonImage | undefined
  let small: PhotonImage | undefined
  try {
    image = PhotonImage.new_from_byteslice(data)
    if (image.get_width() !== width || image.get_height() !== height) throw new Error()
    const scale = Math.min(1, 480 / Math.max(width, height))
    small = resize(
      image,
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
      SamplingFilter.Nearest,
    )
    return new Uint8Array(small.get_bytes_jpeg(78))
  } catch {
    throw new Problem(415, '无法解码此照片，请转换后重新上传。')
  } finally {
    small?.free()
    image?.free()
  }
}
export async function syncBatch(git: Git, db: Database, env: Env, input: Record<string, unknown>) {
  const tree = await git.tree()
  // Exclude thumbnail commits from the paging signature; never import historical client-supplied refs.
  const head = hex(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(tree.map((t) => [t.path, t.sha]))),
    ),
  )
  const cursor = integer(input.cursor, 0, 0, tree.length)
  requireValue(cursor === 0 || head === input.head, 409, '仓库正在更新，请从头重新同步。')
  let imported = 0,
    skipped = 0,
    processed = 0
  let owner = ''
  async function ownerForGit() {
    if (owner) return owner
    const assigned = env('GITHUB_IMPORT_OWNER_UUID')
    requireValue(assigned, 503, '导入手动照片需要在函数 Secrets 设置 GITHUB_IMPORT_OWNER_UUID。')
    const id = uuid(assigned)
    const member = await db.rows<{ user_id: string }>('allowed_users', {
      user_id: 'eq.' + id,
      select: 'user_id',
      limit: '1',
    })
    requireValue(member[0]?.user_id === id, 503, '手动照片的默认所有者必须在白名单中。')
    owner = id
    return owner
  }
  async function importOne(entry: TreeEntry, existing?: PhotoRow) {
    if (
      existing &&
      (existing.source === 'web' ||
        existing.status === 'deleting' ||
        (existing.status === 'ready' && existing.original_sha === entry.sha))
    )
      return false
    // Generate an ID from the path for synchronized first imports on concurrent devices.
    const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(entry.path)))
    const id =
      existing?.id ??
      [
        hash.slice(0, 8),
        hash.slice(8, 12),
        '5' + hash.slice(13, 16),
        'a' + hash.slice(17, 20),
        hash.slice(20, 32),
      ].join('-')
    const user_id = existing?.user_id ?? (await ownerForGit())
    return await db.locked(id, async () => {
      const known = await db.byPath(entry.path)
      if (
        known &&
        (known.source === 'web' ||
          known.status === 'deleting' ||
          (known.status === 'ready' && known.original_sha === entry.sha))
      )
        return false
      const bytes = await git.blob(entry.sha, MAX_FILE),
        info = inspect(bytes)
      const extension = entry.path.split('.').pop()!.toLowerCase().replace('jpeg', 'jpg')
      requireValue(extension === info.ext, 415, '扩展名与照片内容不一致。')
      const thumb = makeThumbnail(bytes)
      const thumbnail_path = thumb ? 'thumbnails/' + id + '.jpg' : null
      const thumbnail_sha = thumb ? await gitSha(thumb) : null
      if (thumb && thumbnail_path && thumbnail_sha)
        await git.write(thumbnail_path, thumb, thumbnail_sha, known?.thumbnail_sha)
      if (!thumb && known?.thumbnail_path)
        await git.remove(known.thumbnail_path, known.thumbnail_sha)
      const folder = entry.path.match(/^photos\/([1-9]\d{3})\/(0[1-9]|1[0-2])\//)
      const fresh = known
        ? {}
        : {
            id,
            user_id,
            source: 'git' as const,
            path: entry.path,
            taken_at: folder
              ? folder[1] + '-' + folder[2] + '-01'
              : new Date().toISOString().slice(0, 10),
          }
      await db.save(
        {
          ...fresh,
          original_sha: entry.sha,
          thumbnail_sha,
          thumbnail_path,
          size: bytes.length,
          width: info.width,
          height: info.height,
          mime_type: info.mime_type,
          status: 'ready',
        },
        known?.id,
      )
      return true
    })
  }
  // Bound the encoded query length even for long Unicode filenames. The path whitelist
  // excludes quotes and backslashes, making quoted PostgREST scalar values unambiguous.
  const batch: TreeEntry[] = []
  let queryBytes = 0
  for (const entry of tree.slice(cursor, cursor + 50)) {
    const added = encodeURIComponent(entry.path).length + 12
    if (batch.length && queryBytes + added > 5500) break
    batch.push(entry)
    queryBytes += added
  }
  const matches = batch.length
    ? await db.rows<PhotoRow>('photos', {
        path: 'in.(' + batch.map((x) => '"' + x.path + '"').join(',') + ')',
        select: 'id,user_id,path,source,status,original_sha,thumbnail_sha,thumbnail_path',
      })
    : []
  const known = new Map(matches.map((row) => [row.path, row]))
  for (const entry of batch) {
    processed++
    if (entry.size > MAX_FILE || entry.size < 20) {
      skipped++
      continue
    }
    try {
      if (await importOne(entry, known.get(entry.path))) {
        imported++
        break
      }
    } catch (e) {
      if (e instanceof Problem && [413, 415].includes(e.status)) {
        skipped++
        break
      }
      throw e
    }
  }
  return {
    next: cursor + processed < tree.length ? cursor + processed : null,
    head,
    imported,
    skipped,
  }
}
