# 全站通知与手机花园浏览器验证

这些测试使用本地 PGlite 数据库、真实迁移和 garden Handler。PushPlus 全部模拟；照片浏览器适配器模拟 Git 文件存储，真实照片 Handler 的 Git/失败恢复分支另由 `npm run test:edge` 验证。不会访问生产 Supabase、GitHub 照片仓库或真实推送接口。

Windows PowerShell，从工程根目录执行：

```powershell
npm ci
Push-Location tests/browser
npm ci
Pop-Location
node tests/browser/node_modules/playwright-core/cli.js install webkit
$env:VITE_SUPABASE_URL='http://localhost:5184'
$env:VITE_SUPABASE_PUBLISHABLE_KEY='sb_publishable_local_preview_only'
npm run build-only
node --experimental-transform-types tests/browser/site-upgrade-qa.mjs
node --experimental-transform-types tests/browser/site-notification-preview.mjs
Remove-Item Env:VITE_SUPABASE_URL,Env:VITE_SUPABASE_PUBLISHABLE_KEY
npm run build
```

桌面测试使用本机 Edge；手机使用 WebKit 和触摸视口。脚本自行启动和关闭 5184 端口上的测试服务器；端口被占用时会报错，不会停止其他进程。结果与截图写入被 Git 忽略的 `artifacts/site-upgrade/`。测试构建仅用于这个本地服务器，最后重新构建可恢复原有 `.env.local` 配置。

`site-notification-preview.mjs` 检查 26 种通知卡片，共实际点击 52 次主按钮和无样式备用链接。正式地址的导航请求被浏览器拦截，返回本地占位页面。它不代表 PushPlus 或微信已经保留 HTML、放行域名或成功送达。真实微信验证步骤见 [部署与验收说明](../../docs/SITE-NOTIFICATIONS.md)。
