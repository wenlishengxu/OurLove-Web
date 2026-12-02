# OurLove Web

给两个人使用的纪念册。Vue 前端由 GitHub Pages 托管，Supabase 管理登录和共享记录，照片原图及缩略图保存在独立的私有 GitHub 仓库。前端部署包只含网站代码、字体回退配置和公共装饰图。

登录页使用用户名和原有密码。已部署旧版时，按[本次更新说明](docs/USERNAME-LOGIN.md)执行新增迁移和部署登录函数，即可使用当前昵称作为初始用户名。

旅行记录可选择地图城市，在中国或世界地图中点亮去过的地方。已部署网站升级时执行 006 迁移，具体操作见[旅行足迹地图](docs/TRAVEL-MAP.md)。

心意花园有四棵独立成长的树，先展示对方对自己的评价；只能对自己发出的评价操作，每次固定 ±1。执行新增 007 迁移并部署 garden 函数即可使用，无需先配置微信 Token。见[花园更新说明](docs/GARDEN.md)、[六阶段截图](docs/GARDEN-PREVIEW.md)和[双人 PushPlus 教程](docs/PUSHPLUS.md)。

已有花园升级全站微信通知和手机四树同屏时，使用新增 008 迁移，更新原 garden、photos 函数，再发布前端。原 Secrets、Cron 和接收偏好继续使用，六个新分类默认关闭。见[升级与部署说明](docs/SITE-NOTIFICATIONS.md)及[本地测试报告](docs/SITE-NOTIFICATIONS-TEST-REPORT.md)。

## 本地启动

1. 安装 Node.js 24。进入 `OurLove-Web` 工程目录，运行 `npm ci`。
2. 已有 `.env.local` 时继续使用。新环境复制 `.env.example` 为 `.env.local`，填入 Supabase 项目 URL 和 Publishable Key。两个值都应来自同一个项目。
3. 执行 `npm run dev`，打开终端打印的地址，通常是 [本地纪念册](http://localhost:5173/OurLove-Web/)。
4. 先完成数据库和照片服务的部署，再用自己的两个账号登录。没有数据时，网站会显示空状态。到「设置」填写昵称、生日和恋爱开始日期。

若只想检查页面和构建，不填环境变量也可以执行构建。登录页会提示配置，业务数据需要实际后端。

## 部署顺序

1. 在 Supabase 保留现有用户及 UUID 白名单，按编号执行数据库迁移。[数据库配置](docs/SETUP.md)
2. 为私有照片仓库生成受限的 Fine-grained PAT，通过 Supabase 后台保存。[GitHub Token 配置](docs/GITHUB-TOKEN.md)
3. 部署 `photos`、`username-login` 和 `garden` Edge Function，在本地用两位成员做验收。[照片及登录函数](docs/EDGE-FUNCTIONS.md) · [花园函数](docs/GARDEN.md)
4. 在公开仓库的 **Settings → Secrets and variables → Actions → Variables** 核对 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。在 **Settings → Pages → Build and deployment** 选择 **GitHub Actions**。
5. 审阅本地改动之后提交并上传到 `main`。在 **Actions → Deploy OurLove Website** 查看结果，再打开 [OurLove Pages](https://wenlishengxu.github.io/OurLove-Web/) 分别登录。

## 检查

```sh
npm run type-check
npm run lint
npm test
npm run check:edge
npm run build
```

`npm test` 使用本地 PostgreSQL（PGlite）和模拟服务，不需要账号、Docker 或生产凭据。首次运行需要下载 Edge 函数依赖。测试范围及云端验收项目见[功能测试报告](docs/TEST-REPORT.md)，改动一览见[变更记录](CHANGELOG.md)。

## 照片、备份和手机安装

- 网页支持批量上传 JPG、PNG 和 WebP。保留原图是默认选项。启用上传前压缩时，日后下载的是实际存入仓库的压缩版本。
- 手动 Git 导入请把文件放在私有仓库默认分支的 `photos/` 内。打开相册会检查更新，点「同步仓库」可以立即检查。照片设置和上传入口见[照片服务说明](docs/EDGE-FUNCTIONS.md)。
- 「设置 → 数据与备份」可导出登录账号可见的日记（含自己的草稿），也可保存照片 ZIP。照片多时会分卷。用电脑备份大相册时也可以通过 Git 在自己的设备上克隆私有仓库。
- 手机可从浏览器菜单选择「安装应用」或「添加到主屏幕」。iPhone 可在 Safari 的分享菜单操作。私人内容需要登录并联网，站点不会通过 Service Worker 保存照片或日记。[浏览器安装条件](https://web.dev/articles/install-criteria)

## 免费额度

截至 2026-12-01，Supabase Free 公布的额度包括 500 MB 数据库、每月 5 GB 普通出站、5 GB 缓存出站、50 万次 Edge Function 调用及 1 GB Supabase Storage。本站的照片在 GitHub 私有仓库保存，图片经函数回传主要消耗普通出站。Free 项目一周无活动可能暂停。[Supabase Free 额度](https://supabase.com/pricing)

GitHub Pages 公布的网站大小上限为 1 GB，月带宽软上限为 100 GB。GitHub REST API 经 PAT 认证通常共享每小时 5,000 次主限额，并另有写入速率限制。照片上限 10 MiB 是本站的设定，目的是给免费函数和移动端留出空间。照片量增长时可启用压缩、分批备份和上传。Git 历史中的文件版本也会累积空间。[Pages 限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [GitHub API 限流](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) · [GitHub 大文件限制](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)
