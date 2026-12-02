export type Claim = {
  id: string
  lease_token: string
  recipient_user_id: string
  kind: 'event' | 'test' | 'record'
  tree_type: 'heart' | 'mood' | null
  action: string | null
  score_before: number | null
  score_after: number | null
  event_time: string
  category?: string
  event_type?: string
  entity_id?: string
  payload?: unknown
  retry_count: number
}
const site = 'https://wenlishengxu.github.io/OurLove-Web/#/garden'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  )
}
function notificationTime(value: string) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value))
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}:${part('second')}`
}
function notificationCard(
  title: string,
  message: string,
  details: string,
  when: string,
  accent: string,
  tint: string,
  link = site,
  entry = '进入心意花园',
  module = '心意花园',
  actor = '对方',
) {
  // Keep both links as ordinary anchors: styles are optional, navigation is not.
  return `<div style="max-width:560px;margin:0 auto;padding:24px 20px;border:1px solid #e8e0e3;border-radius:18px;background:#fffdfd;color:#40353b;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;line-height:1.7;">
<p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;color:${accent};">OUR LOVE · ${escapeHtml(module)}</p>
<h2 style="margin:0 0 8px;font-size:21px;line-height:1.5;font-weight:600;color:#40353b;">${escapeHtml(title)}</h2>
<p style="margin:0 0 20px;font-size:13px;color:#8a7d85;">${escapeHtml(when)}（北京时间）</p>
<p style="margin:0 0 12px;font-size:13px;color:#8a7d85;">操作者：${escapeHtml(actor)}</p>
<p style="margin:0 0 16px;font-size:15px;">${escapeHtml(message)}</p>
<div style="padding:18px 16px;border-radius:14px;background:${tint};">${details}</div>
<p style="margin:18px 0 14px;font-size:13px;color:#8a7d85;">每一点心意，都被好好记下。</p>
<a href="${escapeHtml(link)}" referrerpolicy="no-referrer" style="display:block;padding:13px 16px;border-radius:12px;background:${accent};color:#ffffff;text-align:center;text-decoration:none;font-size:16px;font-weight:600;">${escapeHtml(entry)}</a>
<p style="margin:16px 0 0;font-size:13px;color:#8a7d85;">备用入口：<a href="${escapeHtml(link)}" referrerpolicy="no-referrer" style="color:${accent};text-decoration:underline;">${escapeHtml(entry)}（文字链接）</a></p>
</div>`
}
export function pushContent(job: Claim) {
  const when = notificationTime(job.event_time)
  if (job.kind === 'record') return recordContent(job, when)
  if (job.kind === 'test') {
    const title = '心意花园 · 微信通知测试'
    return {
      title,
      content: notificationCard(
        title,
        '这是一条由你主动请求的测试通知。若能看到它，说明推送通道可以使用。',
        '<p style="margin:0 0 6px;font-size:15px;color:#77617f;">微信通道 · 测试通知</p><p style="margin:0;font-size:14px;">本次测试不会改变树木数值。点击下方按钮，就能打开你们的心意花园。</p>',
        when,
        '#89718f',
        '#f3eef6',
        site,
        '进入心意花园',
        '心意花园',
        '你（测试通知）',
      ),
    }
  }
  const messages: Record<
    string,
    { type: 'heart' | 'mood'; title: string; message: string; action: string; delta: 1 | -1 }
  > = {
    water: {
      type: 'heart',
      title: '你的心动树又长大了一点',
      message: '对方给你的心动树浇了一次水，心动值 +1。',
      action: '浇水',
      delta: 1,
    },
    leaf: {
      type: 'heart',
      title: '心动树落下了一片叶子',
      message: '对方修剪了你的心动树，心动值 -1。',
      action: '落叶（修剪）',
      delta: -1,
    },
    rain: {
      type: 'mood',
      title: '小情绪树下起了雨',
      message: '对方有一份小情绪想让你知道，情绪值 +1。',
      action: '下雨',
      delta: 1,
    },
    sun: {
      type: 'mood',
      title: '小情绪树放晴啦',
      message: '对方的小情绪减少了一点，情绪值 -1。',
      action: '放晴',
      delta: -1,
    },
  }
  const message = job.action ? messages[job.action] : undefined
  if (
    job.kind !== 'event' ||
    !message ||
    job.tree_type !== message.type ||
    typeof job.score_before !== 'number' ||
    typeof job.score_after !== 'number' ||
    !Number.isInteger(job.score_before) ||
    !Number.isInteger(job.score_after) ||
    job.score_before < 0 ||
    job.score_before > 100 ||
    job.score_after < 0 ||
    job.score_after > 100 ||
    job.score_after - job.score_before !== message.delta
  )
    throw Error('Invalid stored garden event')
  const heart = message.type === 'heart',
    accent = heart ? '#b35878' : '#7275aa',
    tint = heart ? '#faeef2' : '#eef0fa'
  const tree = heart ? '心动树' : '小情绪树',
    score = heart ? '心动值' : '情绪值',
    delta = message.delta > 0 ? '+1' : '-1'
  const details = `<p style="margin:0 0 10px;text-align:center;font-size:14px;color:${accent};">${tree} · ${message.action}</p>
<p style="margin:0;text-align:center;font-size:13px;color:${accent};">当前${score}</p>
<p style="margin:4px 0 14px;text-align:center;font-size:16px;color:${accent};"><span style="font-size:22px;color:#a598a2;">${job.score_before}</span> → <strong style="font-size:30px;">${job.score_after}</strong> / 100</p>
<div role="progressbar" aria-label="当前成长进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${job.score_after}" style="height:6px;background:#e4dfe8;border-radius:6px;overflow:hidden;"><div style="width:${job.score_after}%;height:6px;background:${accent};border-radius:6px;"></div></div>
<p style="margin:10px 0 0;text-align:center;font-size:13px;color:${accent};">成长进度：${job.score_after}% · ${score} ${delta}</p>`
  return {
    title: message.title,
    content: notificationCard(message.title, message.message, details, when, accent, tint),
  }
}

function featureUrl(path: string, query?: Record<string, string>) {
  const url = new URL('https://wenlishengxu.github.io/OurLove-Web/')
  url.hash = path + (query ? '?' + new URLSearchParams(query).toString() : '')
  return url.href
}
function recordContent(job: Claim, when: string) {
  if (!job.entity_id || !uuid.test(job.entity_id)) throw Error('Invalid notification entity')
  const data =
    job.payload && typeof job.payload === 'object' && !Array.isArray(job.payload)
      ? (job.payload as Record<string, unknown>)
      : {}
  const messages: Record<string, [string, string, string]> = {
    diary_published: [
      'diary',
      '有一篇新日记想与你分享',
      '对方发布了一篇日记。文字里的日常，等你来翻开。',
    ],
    diary_updated: ['diary', '你们的日记有了新补充', '对方更新了一篇已经共享的日记。'],
    diary_removed: ['diary', '一篇共享日记已移除', '对方删除或收回了一篇共享日记。'],
    album_created: ['album', '你们有了一个新相册', '对方创建了一个共享相册。'],
    album_removed: ['album', '一个共享相册已移除', '对方删除了一个共享相册。'],
    photos_added: ['album', '相册里有了新照片', '对方为你们的相册添上了新的瞬间。'],
    photo_removed: ['album', '一张共享照片已移除', '对方删除了一张已经共享的照片。'],
    travel_created: ['travel', '又多了一段旅行回忆', '对方添加了一条旅行记录。'],
    travel_updated: ['travel', '旅行记录有了新变化', '对方更新了旅行的重要信息。'],
    travel_removed: ['travel', '一条旅行记录已移除', '对方删除了一条旅行记录。'],
    message_created: ['message', '收到一条新留言', '对方给你留了一条消息，去看看吧。'],
    message_removed: ['message', '一条留言已移除', '对方删除了一条共享留言。'],
    milestone_created: ['milestone', '一个值得记住的日子', '对方添加了一条新的纪念记录。'],
    milestone_updated: ['milestone', '纪念记录有了新变化', '对方更新了一条纪念记录。'],
    milestone_removed: ['milestone', '一条纪念记录已移除', '对方删除了一条纪念记录。'],
    wish_created: ['wish', '一起许下一个小心愿', '对方添加了一个新的心愿。'],
    wish_updated: ['wish', '你们的心愿有了新补充', '对方更新了一个共享心愿。'],
    wish_completed: ['wish', '一个小心愿实现啦', '对方将一个心愿标记为已完成。'],
    wish_reopened: ['wish', '心愿重新出发', '对方重新打开了一个心愿。'],
    wish_removed: ['wish', '一个共享心愿已移除', '对方删除了一个心愿。'],
  }
  const message = job.event_type ? messages[job.event_type] : undefined
  if (!message || message[0] !== job.category) throw Error('Invalid notification category')
  let module = '',
    entry = '',
    link = '',
    details = '打开网站，查看你们共享的最新动态。'
  if (job.category === 'diary') {
    module = '恋爱日记'
    entry = '进入日记'
    link = featureUrl(
      job.event_type === 'diary_removed'
        ? '/diaries'
        : '/diaries/' + encodeURIComponent(job.entity_id),
    )
    details = '日记正文和配图只在登录后的网站中查看，不会出现在这条通知里。'
  } else if (job.category === 'album') {
    module = '共同相册'
    entry = '进入相册'
    const album =
      job.event_type === 'album_created'
        ? job.entity_id
        : job.event_type === 'photos_added' &&
            typeof data.album_id === 'string' &&
            uuid.test(data.album_id)
          ? data.album_id
          : null
    link = featureUrl('/photos', album ? { album } : undefined)
    if (job.event_type === 'photos_added') {
      if (!Number.isInteger(data.count) || Number(data.count) < 1 || Number(data.count) > 100)
        throw Error('Invalid photo count')
      details = `本次成功共享 ${data.count} 张照片。私密照片及其地址只在网站中查看。`
    } else details = '相册内容只在你们登录后的网站中查看。'
  } else if (job.category === 'travel') {
    module = '旅行足迹'
    entry = '进入旅行足迹'
    link = featureUrl('/travels')
    // Only the three explicitly requested travel fields may leave the database.
    const text = (value: unknown, max: number) => {
      if (typeof value !== 'string' || value.length > max) throw Error('Invalid travel metadata')
      return escapeHtml(value.replace(/https?:\/\/\S+/gi, '[链接已省略]'))
    }
    const title = text(data.title, 100),
      place = text(data.place, 200),
      date = text(data.event_date, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('Invalid travel date')
    details = `旅行：${title}<br>地点：${place}<br>日期：${date}`
  } else if (job.category === 'message') {
    module = '彼此留言'
    entry = '查看留言'
    link = featureUrl('/messages')
    details = '留言内容仅在登录后的网站中展示。'
  } else if (job.category === 'milestone') {
    if (!['anniversary', 'memory'].includes(String(data.kind)))
      throw Error('Invalid milestone kind')
    const anniversary = data.kind === 'anniversary'
    module = anniversary ? '纪念日' : '共同时间轴'
    entry = anniversary ? '查看纪念日' : '进入时间轴'
    link = featureUrl(anniversary ? '/anniversaries' : '/timeline')
  } else if (job.category === 'wish') {
    module = '共同心愿'
    entry = '查看心愿'
    link = featureUrl('/wishes')
  }
  const blue = ['travel', 'wish'].includes(job.category || '')
  return {
    title: message[1],
    content: notificationCard(
      message[1],
      message[2],
      `<p style="margin:0;font-size:14px;line-height:1.8;">${details}</p>`,
      when,
      blue ? '#7275aa' : '#b35878',
      blue ? '#eef0fa' : '#faeef2',
      link,
      entry,
      module,
    ),
  }
}
