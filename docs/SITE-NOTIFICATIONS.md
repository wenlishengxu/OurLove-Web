# 全站微信通知与手机心意花园增量升级

本次只修改本地工程。数据库迁移、函数部署、微信实测及 Git 上传由网站所有者决定并执行。保留现有 Auth UID、用户名登录、照片、日记、地图、花园评价方向及历史数据。

## 通知范围

| 分类开关 | 会生成通知的操作 | 通知中的入口 |
| --- | --- | --- |
| 心动树、小情绪树 | 四种合法 ±1；边界和失败不生成 | 心意花园 |
| 日记 | 首次发布、共享日记修改、删除或收回为草稿 | 对应日记；移除通知进入日记列表 |
| 相册 | 新建、删除共享相册；一轮照片上传成功汇总；删除曾经共享的照片 | 对应相册；已删除内容进入全部照片 |
| 旅行 | 新增、重要内容修改、删除 | 旅行足迹 |
| 留言 | 新留言、删除自己的共享留言 | 留言板 |
| 纪念日及时间轴 | 新增、修改、删除现有纪念日／手动回忆 | 纪念日或时间轴 |
| 心愿 | 新增、修改、完成、重新打开、删除现有心愿 | 心愿清单 |

草稿保存／编辑／删除、页面浏览、刷新、个人设置、Git 自动收录与照片补缩略图不推送。只变更 `updated_at` 的保存、关联内容删除引起的外键清理不产生额外通知。已不共享的日记，其等待中的发布／更新通知会被跳过。

每个人配置自己的接收偏好：总开关、八个分类开关、北京时间免打扰。已有总开关、心动树、小情绪树及免打扰值原样保留；**六个新增开关默认关闭**，两位成员可自行开启。关闭单个类别不影响其他类别；关闭总开关会跳过普通通知。主动确认的测试通知仍只发给当前账号，并沿用原来的测试频率限制。

## 统一事件机制与权限

普通业务记录通过数据库触发器在写入事务中生成 `notification_events`，再进入原来的 `garden_notifications` 队列。通知发送在事务提交后由现有 garden 函数执行；网页保存成功后发起轻量唤醒，网络失败则留给原 Cron。没有建立第二个推送队列或新增 Edge Function。

数据库从当前 JWT 获取操作者，从两人白名单确定另一位接收者。客户端不传接收人、Token 或评价者。事件和队列只有受限读取权限，普通用户不能自行插入或派发事件。照片由原 photos 函数鉴权后调用 service-only RPC，原因是照片文件写入本来使用服务端身份，不能依赖普通记录的 JWT 触发器来猜测操作者。

新建记录使用稳定 UUID；响应丢失后的重试确认同一条记录，不重复创建事件。同值更新和重复删除不产生第二条变化。花园继续使用原请求 ID、行锁、0～100 约束与 ±1 RPC，只允许修改自己发给伴侣的评价。

沿用每个接收者滚动 60 秒最多 4 次、24 小时最多 180 次发送尝试。各类别共用额度、免打扰、租约、失败状态和签名回执。照片批次声明额外限制为每人每分钟 20 个新批次，每批 1～100 个固定照片 UUID；重复声明同一批次不会重复入队。

### 批量照片与失败恢复

开始上传前声明本轮固定照片列表，服务端记录每张照片真正进入 `ready` 的成功凭据。最后一次性封存成功数量，一轮只产生一个 `photos_added` 事件。部分失败的照片不计数；再次点击重试是新一轮，已成功照片的 UUID 不会重复统计。

上传未结束的批次不会发送。正常结束后立即可派发；页面意外关闭时，最后活动超过 5 分钟后由原 worker 封存已成功的部分。慢速连续上传会续期，避免第一张完成后就提前发送不完整汇总。通知不复制图片地址。曾共享照片的成功凭据在删除后保留，用于防重与区分未完成上传清理；Git 自动收录本身保持静默。

原图和缩略图已保存、数据库已提交而响应丢失时，不再把 `ready` 误降为失败。推送服务不可用、Token 未配置或请求结果不确定，均不回滚已经保存的照片／日记／数值。无法确定是否已发出的消息不盲目重发。

## HTML 卡片与隐私

复用 `https://www.pushplus.plus/send` 的 `template: 'html'`、`channel: 'wechat'`。使用内联 CSS、标准 `<a href>` 主按钮及备用文字链接，无脚本、外部样式或外链图片。链接固定本站正式地址，再拼接 Hash 路由及经过验证、编码的资源 ID。[PushPlus 官方消息接口](https://www.pushplus.plus/doc/guide/api.html)

花园卡片显示树种、操作、±1、前后分数、进度和北京时间。所有类别显示模块、操作及北京时间。操作者在第三方卡片中标为“对方”，在网站中查看具体账号，避免把可能是真实姓名的昵称发出。测试通知明确标为本人测试。

只发送固定事件描述；日记标题和正文、留言正文、私人照片地址、花园评价原因、账号实名、密码和密钥不会进入卡片。旅行按需求额外发送标题、地点和日期，感想与精确坐标不发送。所有可变文本转义，旅行文字中的 HTTP 地址也会省略。

设置页区分“等待发送”“推送服务已受理”“服务商已发送”“失败”“结果未确认”等状态。“已受理”不等于实际微信送达，服务回执也不等于已读。

## 手机四树布局

700px 以下使用两列，第一行是收到的评价，只能查看；第二行是自己发出的评价，可以照料。卡片约 180px，树木绘制区域 88px，保留树名、数值、阶段和进度。详情及最近原因通过点按卡片查看；自己的卡片展开浇水／落叶／下雨／放晴入口，继续经过原原因填写与确认流程。

最近动态和完整筛选历史排在四树后方。电脑端保留两棵树并排的大插画、评价原因及完整操作区。截图与测试范围见 [本地测试报告](SITE-NOTIFICATIONS-TEST-REPORT.md)。

## 新增迁移与生产更新顺序

新增文件是 [202612020008_site_notifications.sql](../supabase/migrations/202612020008_site_notifications.sql)。001～007 未修改。008 只增量扩展偏好和原队列，新增事件及照片成功凭据表／RPC／触发器，替换队列领取逻辑。既有树分数、偏好和通知状态不重置；不会给历史内容补发通知。

以下命令和 SQL **均未自动执行到生产环境**。沿用现有项目及 Secrets，不用重新创建数据库或重新绑定微信。

1. 审阅改动，确认原 001～007 已执行。选择方便验收的时间，升级期间先暂停网页写入操作。
2. 在工程根目录先部署兼容旧 007 队列的新版 garden，避免旧发送器遇到新类别：

   ```powershell
   npx supabase@latest login
   npx supabase@latest functions deploy garden --remote=YOUR_PROJECT_REF --no-verify-jwt --use-api
   ```

3. 打开原项目 **SQL Editor**，只执行完整的 `202612020008_site_notifications.sql` 一次。保留文件中的事务；不用重跑 001～007，也不要执行 reset。若使用 CLI 迁移历史管理，请按原项目方式登记／应用这一个新迁移，不同时混用重复执行。
4. 紧接着部署原 photos 函数，启用批量边界和照片删除事件：

   ```powershell
   npx supabase@latest functions deploy photos --remote=YOUR_PROJECT_REF --no-verify-jwt --use-api
   ```

5. 本地执行检查，确认已移除浏览器测试时临时设置的 VITE 环境变量：

   ```powershell
   npm ci
   npm run type-check
   npm run lint
   npm test
   npm run check:edge
   npm run build
   ```

6. 自行上传 GitHub，等待原 Pages 工作流完成。手机刷新网页；两人分别在设置开启希望收到的新分类。原 Token、Cron、Vault 均不用改。

`YOUR_PROJECT_REF` 是原 Supabase 项目引用 ID。新版 CLI 使用 `--remote=<ref>`；`--use-api` 由服务端打包，不要求本机 Docker。两函数仍在应用层校验 JWT、白名单；garden worker／回调继续使用各自密钥。[Supabase 官方部署参数](https://supabase.com/docs/reference/cli/supabase-functions-deploy)

### Secrets、Cron、Vault

**本次没有新增或修改任何 Secrets。** 继续使用已有 `PUSHPLUS_TOKENS`、`GARDEN_CALLBACK_SECRET`、`GARDEN_WORKER_SECRET` 和照片服务的 GitHub 配置。两位 UID 对应各自的 PushPlus Token，代码和前端不包含真实值。

原 `ourlove-garden-outbox` Cron 和 Vault 中的 `ourlove_garden_function_url`、`ourlove_garden_worker_secret` 继续处理同一个队列。不要为全站通知另建重复 Cron。新装项目的双人绑定说明仍见 [PushPlus 教程](PUSHPLUS.md)，已经正常收发的项目无需重新配置。

## 所有者部署后的真实微信验收

开发阶段没有发送真实消息，因此 **微信服务端 HTML 过滤、域名拦截和真机跳转仍待验证**。本地 WebKit 点击测试不能代替这一项。

1. A、B 分别登录并打开自己的通知设置，确认账号接收通道已配置。两人各自主动确认一次测试通知，检查只到自己的微信。
2. 开启想验收的分类及总开关，选在免打扰外；先由 A 发一条普通留言，确认 B 收到，再交换账号。不要同时密集测试，等待额度和队列。
3. 在微信“查看详情”中点卡片主入口，确认直接打开对应功能；退出后点备用文字链接再测一次。若目标需要登录，应登录后仍返回对应 Hash 路由，而不是停留首页。
4. 依次验收四种花园动作、共享日记新增／修改／删除、批量三张照片、旅行新增／修改／删除、留言、纪念日和手动回忆。检查旅行字段、北京时间、相册批次成功数量和双方接收方向。
5. 分别关闭一个分类与总开关，确认只跳过应关闭的普通通知；设置当前时段的免打扰，确认先等待，结束后派发。草稿保存和刷新页面应保持静默。
6. 在“最近的通知状态”对照记录：先可能显示已受理，后有有效签名回执才显示服务商已发送。若 WeChat 拦截站点或 PushPlus 改写 HTML，保留截图及对应事件 ID 排查，不在聊天或前端粘贴 Token。

## 主要文件清单

逐项文件与截图清单见 [完整文件清单](SITE-NOTIFICATIONS-FILES.md)。

| 文件 | 用途 |
| --- | --- |
| `supabase/migrations/202612020008_site_notifications.sql` | 统一事件、原队列扩展、偏好、批次、权限与领取策略 |
| `supabase/functions/garden/notifications.ts`（新增） | 所有通知 HTML 与深链接；handler 保留发送／回调逻辑 |
| `supabase/functions/garden/handler.ts` | 使用统一模板，原 Token、worker、回调和发送逻辑复用 |
| `supabase/functions/photos/handler.ts`、`services.ts` | 上传批次、删除事件、成功响应丢失恢复 |
| `src/lib/notifications.ts`（新增） | 业务成功后的队列唤醒 |
| `src/api/records.ts`、`photos.ts`、`garden.ts`、`src/types/garden.ts` | 稳定新建 ID、批次 API、分类设置和状态读取 |
| `src/views/GardenView.vue`、`src/components/GardenTreeCard.vue` | 手机四树、详情和照料弹窗 |
| `src/components/GardenNotifications.vue`、`PhotoUpload.vue`、`src/views/DiaryEditView.vue` | 分类偏好、批次界定、日记更新成功后唤醒 |
| `tests/notifications.test.mjs`、`tests/helpers/garden-db.mjs` | 真实 SQL／RLS／007 升级兼容和全站事件测试 |
| `tests/garden-edge.test.ts`、`tests/photos.test.ts` | 模板、双向派发、防重、照片恢复测试 |
| `tests/browser/`（新增） | 可重复执行的离线浏览器验证与通知预览 |
| `package.json`、`.gitignore` | 纳入通知测试；忽略本地浏览器产物 |
| `README.md`、`CHANGELOG.md`、本说明及测试报告 | 更新、部署和验收文档 |
