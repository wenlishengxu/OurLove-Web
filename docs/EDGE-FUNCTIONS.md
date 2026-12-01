# Edge Function 部署

照片服务入口在 `supabase/functions/photos/index.ts`。部署前执行[数据库迁移](SETUP.md)并[创建照片 Token](GITHUB-TOKEN.md)。

用户名登录服务入口在 `supabase/functions/username-login/index.ts`，配置步骤见[用户名登录更新说明](USERNAME-LOGIN.md)。

## 配置 Secrets

在 **Supabase Dashboard → Edge Functions → Secrets → Add new secret** 添加下表的值。Supabase 的项目 URL、公开 API key 和服务端 key 由函数运行环境提供。

| 名称                       | 值                                                                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GITHUB_TOKEN`             | 仅允许读写私有照片仓库内容的 Fine-grained PAT                                                                                                                   |
| `GITHUB_OWNER`             | `wenlishengxu`                                                                                                                                                  |
| `GITHUB_REPO`              | `OurLove-Photos`                                                                                                                                                |
| `GITHUB_IMPORT_OWNER_UUID` | 手动 Git 导入照片的所有者。从两个白名单成员里选一个 UID。仅在使用手动 Git 导入时必填。                                                                          |
| `ALLOWED_ORIGINS`          | 可选。逗号分隔的页面 Origin，不含路径。默认允许 `https://wenlishengxu.github.io` 及本机 `localhost`、`127.0.0.1` 的 HTTP 页面。自填时须同时列出仍需访问的地址。 |

## 部署

从工程根目录在终端运行下面命令。把 `YOUR_PROJECT_REF` 替换成 Supabase 项目引用 ID。可以在 **Project Settings → General** 查看 Reference ID，也就是 `.supabase.co` 前的项目子域。

```sh
npx supabase login
npx supabase functions deploy photos --project-ref YOUR_PROJECT_REF --use-api --no-verify-jwt
npx supabase functions deploy username-login --project-ref YOUR_PROJECT_REF --use-api --no-verify-jwt
```

登录步骤在你自己的浏览器里完成。部署命令无需数据库密码。CLI 云端打包可在无 Docker 的电脑上使用。缩略图依赖使用内联 WebAssembly，不要求随函数上传单独的静态资源。[Supabase 部署指南](https://supabase.com/docs/guides/functions/deploy)

`verify_jwt = false` 配置关闭网关的旧 JWT 验证路径。函数内部的每个照片操作都会调用 Supabase Auth 验证用户，再用该用户凭据查询 `allowed_users`。函数只代理同一个私有照片仓库，照片返回 `private, no-store` 字节响应，不把 GitHub 下载链接转发给浏览器。[Edge 函数认证](https://supabase.com/docs/guides/functions/auth) · [函数 Secrets](https://supabase.com/docs/guides/functions/secrets)

## 导入、删除和失败处理

- 网站上传使用 UUID 文件名，保留原图默认开关打开。支持 JPG、PNG、WebP，单张 10 MiB，单边 16,000 像素，最多 4,000 万像素。网页先生成缩略图，后端检查图片格式、路径、尺寸和所有权。
- 手动把文件提交到私有仓库默认分支的 `photos/`。建议 `photos/YYYY/MM/`。网站打开相册时会尝试同步，成功后同一浏览器标签页间隔约十分钟再自动检查。可点「同步仓库」立即检查。函数按批导入，并为不超过 600 万像素的图生成缩略图。更大的手动导入图由照片所有者首次打开时补缩略图。目录里的超限文件、符号链接及其他格式不予导入。
- 原图写入后如缩略图或数据库状态未确认，在上传列表用原文件重试。本次上传页面关闭后，可以在相册「处理未完成」中清理该条记录，再上传。删除中断也可在该处重试。Git 普通删除仍可能把原文件留在历史提交里。
- 网页上传文件请优先从网页维护。手动替换已由网页管理的文件会触发 SHA 冲突。仓库中直接删除的手动照片会停止提供文件，目录记录需要所有者在网站删除。重新导入手动替换的原图时可先点「同步仓库」。
- 后台可在 **Edge Functions → photos → Invocations / Logs** 查看状态码，在组织的 **Usage** 查用量。遇到持续限流先等待额度恢复。照片占用大的情况下建议分批上传和备份。Free 运行时上限为 256 MB 内存、2 秒 CPU 和 150 秒墙钟/请求空闲时限。[Edge Functions 运行限制](https://supabase.com/docs/guides/functions/limits)
