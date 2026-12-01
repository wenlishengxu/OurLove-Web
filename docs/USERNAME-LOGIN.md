# 本次更新与用户名登录

本次将登录页改为用户名和密码，首页只提醒对方资料中的生日。首页「最新日记」按创建时间显示最近三篇，有配图时显示封面预览。日记列表展示最多三张配图并提示剩余数量，搜索和筛选区已缩小。

## 已部署旧版时的更新步骤

1. 在 Supabase **SQL Editor → New query** 中打开并执行 `supabase/migrations/202612010005_username_login.sql`。此前已成功执行的 001–004 脚本无需重复执行。
2. 初始用户名取执行迁移时 `profiles` 里的昵称。用户名相同或昵称含不支持的字符时，会生成以 `user_` 开头的默认用户名。在 SQL Editor 执行下面的查询，可以查看实际分配结果。

   ```sql
   select p.nickname, u.username
   from public.login_usernames u
   join public.profiles p on p.user_id = u.user_id
   order by p.nickname;
   ```

3. 在本地工程目录打开终端，部署新增的登录函数。将 `YOUR_PROJECT_REF` 替换成现有 Supabase 项目 ID。

   ```sh
   npx supabase login
   npx supabase functions deploy username-login --project-ref YOUR_PROJECT_REF --use-api --no-verify-jwt
   ```

4. 完成这两项后台更新后，上传前端代码，等 GitHub Pages 的 Actions 构建成功。使用自己的初始用户名及原密码登录。在「设置 → 登录用户名」可以修改用户名，修改昵称时登录用户名会继续保留。

现有账号的 UUID、密码以及日记、照片归属继续沿用。用户在登录页只输入用户名，后端会验证原有 Supabase Auth 密码及白名单，成功后浏览器保存标准登录会话。账号对应关系由服务端解析，匿名客户端无法查询用户名列表。新增函数使用 Supabase 内置的服务端环境变量，沿用项目已有的 `ALLOWED_ORIGINS` 配置。[Supabase 会话设置](https://supabase.com/docs/reference/javascript/auth-setsession) · [Edge Function 环境变量](https://supabase.com/docs/guides/functions/secrets)

## 生日和预览规则

- 在「设置 → 我的生日」填写自己的生日，对方登录后会在首页倒计时和「纪念日 → 对方的生日」中看到提醒。设置页也能看到对方已填写的生日。
- 首页使用日记创建时间排序，补写较早日期的日记也会出现在最新位置。已发布日记会共享，草稿继续由作者自己查看。
- 日记配图使用私密照片接口的缩略图，点击整条日记进入阅读页。列表滚动到照片附近时开始加载预览。
- 登录端点对每个用户名限制为每 15 分钟 10 次尝试，对来源 IP 和全站也有限制。超过限制后稍候再试。Supabase Auth 自身的限制同时生效。

本地已验证用户名登录、修改用户名后再次登录、双方生日提醒切换、日记排序和图片预览，以及手机和桌面布局。真实 Supabase 账号需在你部署新函数后验证。
