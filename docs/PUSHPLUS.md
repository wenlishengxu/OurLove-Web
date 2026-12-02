# 双人微信通知配置教程

开发与测试没有使用真实 Token，也没有向真实微信发送消息。以下步骤由网站所有者在开发完成后操作。花园不需要你先注册 PushPlus 才能使用。

## 1. 当前官方规则与费用

核对日期：2026-12-02。`wechat` 是 PushPlus 官方服务号渠道，普通实名用户目前有每日 200 次、每分钟 5 次、相同内容每小时 3 条的限额，失败请求也可能计数。渠道可免费使用，但新账号发送前需要实名；官方实名流程可能收取认证服务费，因此不能承诺两位新用户从注册到发送完全零费用。无需购买本网站服务器、域名或绑定自己的公众号。[官方额度](https://www.pushplus.plus/doc/guide/use.html)、[实名认证说明](https://www.pushplus.plus/doc/function/verify.html)、[发送限制](https://www.pushplus.plus/doc/help/limit.html)

本站为每个接收者保守限制为滚动 60 秒最多 4 次、滚动 24 小时最多 180 次实际发送尝试。额度属于 PushPlus 账号，若同一账号还用于其他服务，仍可能触及官方限额。两位用户请使用各自账号的不同 Token；不要把同一个 Token 配给两个 UID。

## 2. 两个人分别绑定微信

两位成员各自在自己的微信中完成一次：

1. 打开 [PushPlus 官网](https://www.pushplus.plus/)，用本人的微信扫码登录。
2. 按官网提示关注官方服务号「pushplus 推送加」，允许接收消息，并在微信服务号设置中确认通知开启。
3. 按当前账号提示完成实名认证。先查看费用和规则，再自行决定是否办理；这不影响先使用网页花园。
4. 在官网「发送消息 → 一对一消息」查看 Token。建议到 Token 管理创建一个只用于 OurLove 的**消息 Token**，以便单独撤销；不要将它发到聊天、粘到网页输入框或公开仓库。
5. 把本人的 Token 由网站所有者保存到对应 Auth UID 的后端 Secret。A 的 UID 对应 A 自己的微信 Token，B 的 UID 对应 B 自己的 Token。

消息 Token 用于发送通知，用户 Token 用于更多账号功能，两者不同。本实现只需要消息 Token，不要求 SecretKey、AccessKey、微信 OpenID 或小程序。[一对一消息](https://www.pushplus.plus/push1.html)、[Token 区别](https://www.pushplus.plus/doc/help/token.html)

这套映射的含义：A 照料「我眼中的 B」时，后端使用 B 的 Token；B 照料「我眼中的 A」时，使用 A 的 Token。设置页的主动测试则只使用当前登录者自己的 Token。

## 3. 在 Supabase 保存 Secrets

打开原 Supabase 项目的 **Edge Functions → Secrets**，新增或更新以下值。实际值只保存在这里，不放入 Vue 的 `.env.local`、GitHub Actions 的 VITE 变量或数据库表。

| 参数名 | 内容 |
| --- | --- |
| `PUSHPLUS_TOKENS` | 一个 JSON 对象，键为真实 Auth UID，值为该成员的消息 Token |
| `GARDEN_CALLBACK_SECRET` | 至少 32 字符的独立随机密钥，用于结果回调 HMAC |
| `GARDEN_WORKER_SECRET` | 另一份至少 32 字符的独立随机密钥，用于定时队列 |

`PUSHPLUS_TOKENS` 的结构如下，仅替换占位符：

```json
{"A的完整Auth-UID":"A自己的消息Token","B的完整Auth-UID":"B自己的消息Token"}
```

UID 从 **Authentication → Users → User UID** 复制，并与 allowed_users 核对。昵称、用户名、邮箱都不是这里的键。务必保留 JSON 的双引号，不要将这个对象复制到前端。

你可以在自己的终端运行下面的命令生成一份随机密钥，分别生成两次并保存到两个不同 Secret：

```powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
```

Supabase URL 和服务端项目凭据由原有 Edge 环境提供，支持平台的新式 key 映射及旧式 anon/service_role 变量。本次不需要把服务端项目密钥交给网页。现有 `ALLOWED_ORIGINS` 继续沿用；若显式配置了它，应包含 `https://wenlishengxu.github.io`，本地调试时再加入本地源。

若偏好 CLI，可在**工程目录外**保存临时 env 文件，再由自己执行：

```powershell
npx supabase secrets set --env-file 'C:\Users\RN\ourlove-garden-secrets.env' --project-ref YOUR_PROJECT_REF
npx supabase functions deploy garden --project-ref YOUR_PROJECT_REF --no-verify-jwt
```

env 文件每行一个 `参数名=实际值`，JSON 值可用一对单引号包住。此文件不要加入 Git。部署命令只新增 garden，不改已有用户名、照片函数。

## 4. 配置定时队列，支持关掉网页后发送

普通操作会在保存成功后立即触发后台队列。免打扰、发送预算和临时拒绝可能使通知延后；直接调用合法数据库 RPC 也会产生待办。因此还需要 Supabase Cron 定期唤醒队列，才能在双方都关闭网页时继续处理。

1. 在 Supabase Dashboard 的 Integrations/Database Extensions 中启用 **Cron / pg_cron** 和 **pg_net**。
2. 在 **Vault** 中新增 `ourlove_garden_function_url`，值为 `https://YOUR_PROJECT_REF.supabase.co/functions/v1/garden`。
3. 再新增 Vault Secret `ourlove_garden_worker_secret`，值与 Edge Secret `GARDEN_WORKER_SECRET` 完全相同。不要把 PushPlus Token 放进 Vault；它只留在 Edge Secrets。
4. 核对后在 SQL Editor 执行 [garden-worker.sql](garden-worker.sql)。此示例独立于 007，需要你配置 Vault 后手动执行，不会由本地开发自动运行。
5. 在 Cron 后台确认 `ourlove-garden-outbox` 每分钟运行。SQL 会先检查到期待办或过期发送租约；队列为空时不调用 Edge Function。
6. 需要停用定时发送时，可在 Cron 后台禁用该任务。关闭通知开关也会让还未发送的普通心意按偏好跳过。

工作密钥仅允许处理已有且有权限的队列条目，不能任意指定微信接收者或内容。它与 Supabase service_role 密钥分开，定时任务不携带项目管理密钥。[Supabase Cron、pg_net 和 Vault 示例](https://supabase.com/docs/guides/functions/schedule-functions)

## 5. 各自设置自己的接收偏好

登录网站 **设置 → 微信通知**，两人分别设置：

- 总开关：是否接收微信通知，初始关闭。
- 心动树变化、小情绪树变化：可以分别开启。
- 免打扰：使用北京时间（UTC+8），可设跨夜，例如 22:00–08:00。开始和结束应不同。处于免打扰的普通通知会延后，并在发送前重新检查偏好。
- 发送测试通知：需要明确点击并确认，只发给本人，不受免打扰限制，每人最多 3 次/小时。反复重试同一个测试请求不会新增通知。
- 最近的通知状态：只显示本人收到的通知与测试，支持分页和手动刷新。

## 6. 真实微信验证方法

以下动作留到你们完成真实绑定后，开发阶段没有代执行：

1. A 登录设置页，确认显示「已配置接收通道」，点击「发送测试通知 → 确认发送测试」。查看状态先变为「推送服务已受理」，再根据签名回执显示「服务商已发送」。A 在自己的微信中人工核对是否真的收到。
2. B 用自己的账号重复一次，确认消息发到 B 自己的微信。
3. B 开启接收和两个树种通知，暂时关闭免打扰。A 对自己的「我眼中的对方」分别做四种操作，B 核对收到的动作、±1 和链接；然后交换账号验证。
4. 连续点击确认或刷新重试，核对每个有效操作只有一条历史及一份通知。0 分减分、100 分加分应不能新增历史或通知。
5. B 关闭心动树通知，A 的下一次心动操作仍保存，但 B 不应收到该类微信消息；重新开启后也不会补发已跳过的旧记录。
6. B 设置覆盖当前时间的免打扰，A 操作后应看到数值已保存、待办延后。双方关闭网页，等免打扰结束及下一次 Cron，B 再核对微信与通知状态。

## 7. 状态、失败与微信限制

| 网站状态 | 含义 |
| --- | --- |
| 等待发送 | 等待队列、免打扰结束、预算恢复或可安全重试 |
| 正在请求推送服务 | 已领取发送租约，尚未确认结果 |
| 推送服务已受理 | `/send` 返回 code 200；不等于手机已收到 |
| 服务商已发送 | 签名回调且流水号匹配，服务商回报发送成功；不代表微信已读 |
| 推送失败 | 明确拒绝或失败回执，已保存的花园操作不受影响 |
| 发送结果未确认 | 网络超时或进程中断；为了避免重复消息不自动重发 |
| 微信推送尚未配置 | 对应 UID 没有有效的后端 Token；不会撤销数值或记录 |
| 已按通知设置跳过 | 接收方关闭了通知/树种，或成员已退出白名单 |

官方 `POST https://www.pushplus.plus/send` 在单渠道成功时返回 `{code:200,data:"流水号"}`。本站只发送固定动作、前后数值、北京时间和网站链接，不发送原因、昵称或日记。发送结果使用 `callbackUrl`，回调事件名按官方拼写为 `message_complate`。回调附带逐通知 HMAC，收到真实 `/send` 流水号后比对，处理回调先于发送响应的情况。没有回执就保留受理状态，不猜测已送达。[发送接口](https://www.pushplus.plus/doc/guide/api.html)、[结果回调](https://www.pushplus.plus/doc/guide/callback.html)

PushPlus 未公开发送幂等键。数据库请求编号、事件与接收者唯一键及发送租约防止本系统重复提交；遇到跨服务网络结果不明时，宁可保留「未确认」而不盲目重发。明确的系统异常 code 500 最多尝试 3 次；900 会暂停该接收账号的自动请求 24 小时并等待人工核对；903/905 等配置问题记录失败。不要反复点击测试冲击账号额度。[错误码](https://www.pushplus.plus/doc/guide/code.html)

微信服务号的模板通知通常需要点击查看正文。官方关于“激活消息”后的客服消息正文展示窗口有 24/48 小时两种说明，且有条数限制；这不等于普通模板通知必须每天激活。请保持关注和消息接收，展示形式以账号实际状态为准。[激活说明](https://www.pushplus.plus/doc/help/activation.html)、[正文展示](https://www.pushplus.plus/doc/help/showmessage.html)、[接收排查](https://www.pushplus.plus/doc/help/message.html)

只有消息 Token 不能直接使用开放接口查询结果，后者还要求额外账号配置和 AccessKey。本实现使用签名回调，不需要再开启开放接口或配置固定出口 IP。[开放接口](https://www.pushplus.plus/doc/guide/openApi.html)
