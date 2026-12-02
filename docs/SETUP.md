# Supabase 数据库配置

## 1. 核对账号和公开访问设置

1. 在项目的 **Authentication → Users** 确认两个邮箱账号都存在，并复制两条对应的 User UID 供自己核对。
2. 打开 **Table Editor → allowed_users**。确认每个 `user_id` 与对应的 Auth UID 相同，并保留自己设置的昵称。业务页面按 UUID 授权，用户名登录沿用这两个 Auth 账号。
3. 在 **Authentication → General Configuration** 或 **Sign In / Up** 找到 **Allow new users to sign up** 和 **Allow anonymous sign-ins**，两项均关闭。保留 Email 登录提供商。如果将来更换账号，请通过 **Authentication → Users → Add user** 创建，再由管理员更新白名单。这个页面无需开放公众注册。[Auth 配置说明](https://supabase.com/docs/guides/auth/general-configuration)

## 2. 执行迁移

在 **SQL Editor → New query** 将以下文件的内容依次粘贴，每次点 **Run**，确认成功后再执行下一个。初次上线选用这一种方式即可。用 SQL Editor 执行后，同批脚本无需再用 `supabase db push` 执行。每个文件在事务里运行，第一次迁移会保留原先的 `allowed_users`，并据此初始化个人资料。

1. `supabase/migrations/202612010001_ourlove.sql` 建资料、空间设置、照片、日记和共同记录，开启相应 RLS。
2. `supabase/migrations/202612010002_photo_paths.sql` 允许导入带普通 Unicode 文件名的照片。
3. `supabase/migrations/202612010003_journal_views.sql` 添加时间轴、搜索、日历计数和配图清理。
4. `supabase/migrations/202612010004_journal_links.sql` 约束共同回忆和旅行只关联已发布日记。
5. `supabase/migrations/202612010005_username_login.sql` 初始化登录用户名及权限，并添加登录频率限制。
6. `supabase/migrations/202612010006_travel_locations.sql` 增加旅行地图城市及坐标字段，并延续原有作者权限。
7. `supabase/migrations/202612020007_garden.sql` 增加心意花园、只允许本人评价对方的原子操作，以及私有通知偏好和队列。

在 **Table Editor → profiles** 应看到两个成员资料。**site_settings** 应有一条默认记录。昵称、实际生日和纪念日由你们在网站填写。

已经完成旧版部署时，仅需按[本次更新说明](USERNAME-LOGIN.md)执行 005 并部署新增登录函数。

已经完成用户名登录更新时，地图功能只需执行 006，然后上传前端。步骤见[旅行地图说明](TRAVEL-MAP.md)。

已经完成 001–006 时，花园只新增 007 和 garden 函数。Token 可以以后再配置，步骤见[心意花园说明](GARDEN.md)。

## 3. 核对前端配置

打开 Supabase 项目的 **Connect** 或 **Project Settings → API Keys**。项目 URL 使用项目的 HTTPS 地址。浏览器密钥使用 **Publishable API key**，旧项目可用角色为 `anon` 的 Legacy API key。复制给本地 `.env.local` 和网页仓库的 GitHub Actions Variables。照片 Token、数据库密码、Supabase Secret Key 和 `service_role` 均只在服务端或后台使用。[Supabase API Keys](https://supabase.com/docs/guides/api/api-keys)

仅从 `allowed_users` 移除 UID 即可停止其访问。已发布的共同记录将留存给另一位成员。归属关系关联 Auth 用户，永久删除用户前需要先处理其历史记录。调整或中止成员权限请用管理员后台。
