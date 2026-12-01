import { functionsBaseUrl, publicKey, supabase } from '@/lib/supabase'

export async function signInWithUsername(username: string, password: string) {
  let response: Response
  try {
    response = await fetch(functionsBaseUrl + '/username-login', {
      method: 'POST',
      headers: { apikey: publicKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.trim(), password }),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(60000),
    })
  } catch {
    throw new Error('提示：无法连接登录服务，请检查网络。')
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('提示：用户名或密码不正确，或账号没有访问权限。')
    }
    if (response.status === 429) throw new Error('提示：登录尝试较多，请稍后再试。')
    if (response.status === 404)
      throw new Error('提示：用户名登录服务尚未部署，请先完成本次更新配置。')
    throw new Error('提示：登录服务暂不可用，请检查网络和后台配置。')
  }
  const session = await response.json()
  if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string') {
    throw new Error('提示：登录未完成，请重试。')
  }
  return { access_token: session.access_token, refresh_token: session.refresh_token }
}

export async function myLoginUsername(userId: string) {
  const { data, error } = await supabase
    .from('login_usernames')
    .select('username')
    .eq('user_id', userId)
    .single()
  if (error) throw error
  return data.username as string
}

export async function setLoginUsername(username: string) {
  const { data, error } = await supabase.rpc('set_login_username', { desired: username })
  if (error?.code === '23505') throw new Error('提示：此用户名已被使用，请换一个。')
  if (error?.code === '22023')
    throw new Error(
      '提示：用户名需为 1–40 位中文、英文、数字、下划线、短横线或点，开头不能是点或短横线。',
    )
  if (error) throw error
  return data as string
}
