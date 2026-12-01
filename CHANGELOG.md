# 变更记录

## 2026-12-01 · 用户名与日记预览

- 登录页改用用户名及原密码，新增 `username-login` Edge Function 和 005 SQL 迁移。当前昵称自动初始化为用户名，可在设置中单独修改。
- 首页生日提醒和纪念日生日区域显示对方的生日，设置中可填写自己的生日并查看对方生日。
- 首页最新日记改为按创建时间排序，展示首张配图及数量。日记列表显示最多三张配图预览。
- 日记搜索和筛选区改为紧凑布局，手机端按可用空间换行。
- 新增及修改文件包括 `src/api/login.ts`、`src/components/DiaryPhotoPreview.vue`、登录状态与登录页、首页、日记列表、纪念日、设置页、`supabase/functions/username-login/`、005 迁移及对应测试。
- 本次更新部署步骤见 [USERNAME-LOGIN.md](docs/USERNAME-LOGIN.md)。

## 2026-12-01 · 私密纪念册

- 登录验证 Supabase 会话和成员 UUID，支持本机持久会话、自动刷新、过期回到登录页、退出及密码修改。
- 首页显示双人资料、在一起的天数、纪念日倒计时、最新照片、日记和回忆。支持桌面导航与手机底部导航。
- 相册接入私有 GitHub 仓库。支持分组、日期筛选、分页、预览和批量上传、进度、失败重试、缩略图、全屏切换、原图下载以及所有者编辑和删除。Git 手动上传可以同步。
- 日记支持 Markdown、配图、双设备草稿、日历、正文搜索、编辑和删除。已发布日记共享，草稿仅作者可见。
- 新增纪念日、时间轴、旅行地点、心愿、留言，以及个人资料、主题、背景图、音乐、导出和备份。
- 增加 SQL 迁移、RLS、照片函数、自动测试和部署说明。手机浏览器可将站点添加到桌面。

| 类型 | 主要路径                                                                                                                                              |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 修改 | `src/App.vue`、`src/main.ts`、`src/router/index.ts`、`src/stores/auth.ts`、`src/lib/supabase.ts`、`src/views/LoginView.vue`、`src/views/HomeView.vue` |
| 修改 | `index.html`、`vite.config.ts`、`package.json`、`package-lock.json`、`.gitignore`、`README.md`                                                        |
| 新增 | `src/views/` 下的相册、日记、纪念日与旅行及心愿、时间轴、留言和设置，及其 API、组件、样式、布局和类型                                                 |
| 新增 | `supabase/migrations/`、`supabase/functions/photos/`、`supabase/config.toml`、`tests/`、`docs/`                                                       |
| 新增 | `.env.example`、`public/manifest.webmanifest`、`public/icons/` 和公开装饰封面                                                                         |
