import { boundedBody, gitSha, isSha, photoPath, Problem, requireValue, uuid } from './validation.ts'

export type Env = (key: string) => string | undefined
export type Fetch = typeof fetch
export interface PhotoRow {
  id: string
  user_id: string
  path: string
  thumbnail_path: string | null
  original_sha: string | null
  thumbnail_sha: string | null
  fingerprint: string | null
  source: 'git' | 'web'
  status: 'uploading' | 'ready' | 'deleting' | 'error'
  size: number
  width: number
  height: number
  mime_type: string
  caption: string
  taken_at: string | null
  album_id: string | null
  notification_batch_id?: string | null
  created_at?: string
}
export interface TreeEntry {
  path: string
  type: string
  mode: string
  sha: string
  size: number
}
function config(env: Env, key: string) {
  const value = env(key)
  requireValue(value, 503, '照片服务尚未配置，请检查函数 Secrets。')
  return value
}
function projectKey(env: Env, modern: string, legacy: string) {
  const map = env(modern)
  if (map) {
    try {
      const value = JSON.parse(map).default
      if (typeof value === 'string' && value) return value
    } catch {
      /* try legacy */
    }
  }
  return config(env, legacy)
}
export class Database {
  constructor(
    readonly base: string,
    readonly key: string,
    readonly bearer: string | undefined,
    readonly run: Fetch,
  ) {}
  async call(path: string, options: RequestInit = {}, params?: URLSearchParams) {
    const url = new URL(this.base + '/rest/v1/' + path)
    if (params) url.search = params.toString()
    const headers = new Headers(options.headers)
    headers.set('apikey', this.key)
    if (this.bearer) headers.set('Authorization', 'Bearer ' + this.bearer)
    headers.set('Content-Type', 'application/json')
    const res = await this.run(url, {
      ...options,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) {
      if (res.status === 409) throw new Problem(409, '记录或相册已发生变化，请刷新后重试。')
      if (res.status === 401 || res.status === 403) throw new Problem(403, '没有权限访问照片。')
      throw new Problem(502, '照片数据库暂不可用，请确认已执行迁移后重试。')
    }
    return res
  }
  async rows<T>(table: string, filter: Record<string, string>, options: RequestInit = {}) {
    const response = await this.call(table, options, new URLSearchParams(filter))
    return (await response.json()) as T[]
  }
  async photo(id: string) {
    return (await this.rows<PhotoRow>('photos', { id: 'eq.' + uuid(id), limit: '1' }))[0]
  }
  async byPath(path: string) {
    return (await this.rows<PhotoRow>('photos', { path: 'eq.' + path, limit: '1' }))[0]
  }
  async save(row: Partial<PhotoRow>, id?: string) {
    const response = await this.rows<PhotoRow>('photos', id ? { id: 'eq.' + uuid(id) } : {}, {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify(row),
      headers: { Prefer: 'return=representation' },
    })
    requireValue(response[0], 409, '记录已发生变化，请刷新后重试。')
    return response[0]
  }
  async notificationRpc(name: string, args: object) {
    await this.call('rpc/' + name, { method: 'POST', body: JSON.stringify(args) })
  }
  beginBatch(actor: string, batch: string, photos: string[]) {
    return this.notificationRpc('notification_begin_photo_batch', {
      p_actor: actor,
      p_batch: batch,
      p_photos: photos,
    })
  }
  startUpload(actor: string, batch: string, photo: string) {
    return this.notificationRpc('notification_start_photo_upload', {
      p_actor: actor,
      p_batch: batch,
      p_photo: photo,
    })
  }
  finishBatch(actor: string, batch: string) {
    return this.notificationRpc('notification_finish_photo_batch', {
      p_actor: actor,
      p_batch: batch,
    })
  }
  async markUploadError(id: string) {
    await this.call(
      'photos',
      { method: 'PATCH', body: JSON.stringify({ status: 'error' }) },
      new URLSearchParams({ id: 'eq.' + uuid(id), status: 'neq.ready' }),
    )
  }
  async locked<T>(id: string, fn: () => Promise<T>) {
    const token = crypto.randomUUID()
    const body = JSON.stringify({ p_id: uuid(id), p_token: token })
    const grant = await this.call('rpc/acquire_photo_lock', { method: 'POST', body })
    requireValue((await grant.json()) === true, 409, '照片正在处理中，请稍后重试。')
    try {
      return await fn()
    } finally {
      // If the network is unavailable, the database expires the lease automatically.
      await this.call('rpc/release_photo_lock', { method: 'POST', body }).catch(() => undefined)
    }
  }
}
export async function authorize(req: Request, env: Env, run: Fetch) {
  const auth = req.headers.get('Authorization') ?? ''
  requireValue(/^Bearer [A-Za-z0-9_.-]{12,8192}$/.test(auth), 401, '请先登录。')
  const base = config(env, 'SUPABASE_URL').replace(/\/$/, '')
  const key = projectKey(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
  const userResponse = await run(base + '/auth/v1/user', {
    headers: { apikey: key, Authorization: auth },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (userResponse.status >= 500) throw new Problem(503, '暂时无法验证登录状态。')
  requireValue(userResponse.ok, 401, '登录已失效，请重新登录。')
  const user = await userResponse.json()
  requireValue(user.id && !user.is_anonymous, 403, '此账号没有访问权限。')
  const uid = uuid(user.id)
  const reader = new Database(base, key, auth.slice(7), run)
  const members = await reader.rows<{ user_id: string }>('allowed_users', {
    user_id: 'eq.' + uid,
    select: 'user_id',
    limit: '1',
  })
  requireValue(members[0]?.user_id === uid, 403, '此账号没有访问权限。')
  return {
    uid,
    reader,
    admin() {
      const secret = projectKey(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
      return new Database(base, secret, secret.startsWith('sb_secret_') ? undefined : secret, run)
    },
  }
}
export class Git {
  readonly url: string
  readonly key: string
  readonly run: Fetch
  branch = ''
  constructor(env: Env, run: Fetch) {
    const owner = config(env, 'GITHUB_OWNER'),
      repo = config(env, 'GITHUB_REPO')
    requireValue(
      /^[a-zA-Z0-9-]+$/.test(owner) &&
        /^[a-zA-Z0-9_.-]+$/.test(repo) &&
        repo !== '.' &&
        repo !== '..',
      503,
      '照片仓库配置无效。',
    )
    this.url = 'https://api.github.com/repos/' + owner + '/' + repo
    this.key = config(env, 'GITHUB_TOKEN')
    this.run = run
  }
  async api(
    path: string,
    options: RequestInit = {},
    accept = 'application/vnd.github+json',
    missing = false,
  ) {
    const result = await this.run(this.url + path, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        Authorization: 'Bearer ' + this.key,
        Accept: accept,
        'User-Agent': 'OurLove-Photos',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
    })
    if (missing && result.status === 404) return result
    if (
      result.status === 429 ||
      (result.status === 403 &&
        (result.headers.has('retry-after') || result.headers.get('x-ratelimit-remaining') === '0'))
    ) {
      throw new Problem(429, '照片仓库请求过于频繁，请稍后重试。')
    }
    if ([401, 403, 404].includes(result.status))
      throw new Problem(
        result.status === 404 ? 404 : 503,
        '照片资源不可用，请检查文件、仓库与 Token 权限。',
      )
    if (result.status === 409 || result.status === 422)
      throw new Problem(409, '仓库文件已变化，请同步后重试。')
    requireValue(result.ok, 502, '照片仓库暂不可用，请稍后重试。')
    return result
  }
  async open() {
    const repo = await (await this.api('')).json()
    requireValue(
      repo.private === true && typeof repo.default_branch === 'string',
      503,
      '照片仓库必须设为 Private 并包含初始提交。',
    )
    this.branch = repo.default_branch
    return this
  }
  private contents(path: string) {
    requireValue(
      photoPath(path) || /^thumbnails\/[0-9a-f-]{36}\.jpg$/.test(path),
      400,
      '照片路径无效。',
    )
    return '/contents/' + path.split('/').map(encodeURIComponent).join('/')
  }
  async current(path: string) {
    const res = await this.api(
      this.contents(path) + '?ref=' + encodeURIComponent(this.branch),
      {},
      'application/vnd.github.object+json',
      true,
    )
    if (res.status === 404) return null
    const meta = await res.json()
    requireValue(
      meta.type === 'file' && !meta.submodule_git_url && isSha(meta.sha),
      409,
      '仓库文件类型已变化。',
    )
    return meta.sha as string
  }
  async blob(sha: string, limit: number) {
    requireValue(isSha(sha), 409, '照片索引已变化，请重新同步。')
    return await boundedBody(
      await this.api('/git/blobs/' + sha, {}, 'application/vnd.github.raw+json'),
      limit,
    )
  }
  async readCurrent(path: string, sha: string, limit: number) {
    const url = this.contents(path) + '?ref=' + encodeURIComponent(this.branch)
    const bytes = await boundedBody(
      await this.api(url, {}, 'application/vnd.github.raw+json'),
      limit,
    )
    requireValue((await gitSha(bytes)) === sha, 409, '照片已在仓库中更改，请重新同步。')
    return bytes
  }
  async write(path: string, data: Uint8Array, sha: string, replace?: string | null) {
    const current = await this.current(path)
    if (current === sha) return
    requireValue(!current || current === replace, 409, '同名文件已变化，已保留原文件。')
    // Convert in short chunks to avoid exceeding the JS argument/stack limit.
    let binary = ''
    for (let i = 0; i < data.length; i += 8192)
      binary += String.fromCharCode(...data.subarray(i, i + 8192))
    const body = JSON.stringify({
      message: 'Store memory image',
      branch: this.branch,
      content: btoa(binary),
      ...(current ? { sha: current } : {}),
    })
    const written = await (await this.api(this.contents(path), { method: 'PUT', body })).json()
    requireValue(written.content?.sha === sha, 502, '文件写入结果待确认，可使用同一张照片重试。')
  }
  async remove(path: string, sha: string | null) {
    const current = await this.current(path)
    if (!current) return
    requireValue(sha === current, 409, '仓库中的文件已改变，已保留原文件。')
    await this.api(this.contents(path), {
      method: 'DELETE',
      body: JSON.stringify({ message: 'Remove memory image', sha, branch: this.branch }),
    })
  }
  async tree() {
    const tree = await (
      await this.api('/git/trees/' + encodeURIComponent(this.branch) + '?recursive=1')
    ).json()
    requireValue(
      !tree.truncated && Array.isArray(tree.tree),
      422,
      '仓库目录过大，无法完整同步。请先归档较早照片。',
    )
    return (tree.tree as TreeEntry[])
      .filter(
        (x) =>
          x.type === 'blob' &&
          ['100644', '100755'].includes(x.mode) &&
          photoPath(x.path) &&
          isSha(x.sha),
      )
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  }
}
