# 心意花园：功能与增量更新

本地工程：`C:\Users\RN\Desktop\ourlove\OurLove-Web`。本次保留 Vue、Supabase、GitHub Pages 及原有照片、日记、旅行和用户名登录。未修改生产数据库、配置真实 Token、发送真实微信消息或上传 Git。

## 使用方式

首页卡片及电脑导航均有「心意花园」。手机仍使用首页、相册、日记和「更多」导航，花园入口在「更多」里。

页面先展示「对方眼中的我」，包含对方头像、昵称、两棵收到的树、数值、阶段、进度、最近变化和原因、最近三条收到的心意。这部分始终只读。之后展示「我眼中的对方」，这里才有浇水、落叶、下雨和放晴按钮。昵称从 profiles 获取。

每个人收到一棵心动树和一棵小情绪树，两位成员共四棵。两种值分别计算，不相抵，也没有总分。新树为 0，整数范围 0–100，每次有效操作严格 ±1；0 分不能减少、100 分不能增加。操作弹窗可以写最多 500 字的原因，也可以留空。

花园动态展示双方、树种、动作、前后值、原因及时间。支持评价者、树种、增加/减少、起止日期及时间顺序筛选，每页 20 条，历史不截断。回到页面或可见页面每 30 秒会刷新；也可点「刷新花园」。

## 树木与成长

| 数值 | 阶段 | 外观 |
| --- | --- | --- |
| 0–10 | 初生 | 细小的弯曲幼茎与两片嫩叶 |
| 11–25 | 幼苗 | 顶端开始分枝、抽叶 |
| 26–45 | 小树 | 枝干舒展、上方树冠形成 |
| 46–65 | 成长 | 主枝及细枝增加，树冠扩大 |
| 66–85 | 茂盛 | 叶片重叠形成完整树冠 |
| 86–100 | 繁盛 | 饱满大树，花朵与环境细节丰富 |

SVG 为本工程自行绘制的矢量图形，没有采用需额外购买的插画。树干有弯曲、由下向上的粗细变化及明暗纹理，分枝和单片叶形独立绘制。固定树 ID 的哈希决定枝叶细节，未使用每次刷新变化的随机数。35→36 这类同阶段变化也会调整生长比例、枝条和花叶。根部固定在同一位置。

心动树使用暖棕、绿叶和粉白花朵；小情绪树使用灰棕、蓝绿与浅紫叶色，数值越高云雨越明显。减少情绪时有短暂散云和阳光效果。只有数据库成功确认的新操作会触发浇水、落叶、下雨或放晴动画；失败不提前改分，重复请求回放也不会重复播放。支持系统「减少动态效果」。

六阶段实际页面截图见 [成长预览](GARDEN-PREVIEW.md)。截图只使用模拟账号与数据。

## 双向权限

| 评价方向 | A 登录 | B 登录 |
| --- | --- | --- |
| A → B 的心动树和小情绪树 | 可操作 ±1 | 只读 |
| B → A 的心动树和小情绪树 | 只读 | 可操作 ±1 |

数据库 `garden_act` 只接受请求 UUID、树种、合法动作和原因，评价者固定为 `auth.uid()`，被评价者由另一位白名单成员确定。客户端没有指定评价者、接收者或分数的入口。白名单必须恰好有两位；人数不明确时拒绝初始化与计分。

花园表全部开启 RLS。共享树木及历史仅参与其中的白名单用户可读；通知偏好和通知状态仅本人可读。authenticated 没有直接写树木、历史、通知或内部队列表的权限，只能调用受约束的业务 RPC。服务端领取队列、完成通知、记录回执及限流函数不能由普通用户执行。

同一事务中锁定评价者及树木，计算 ±1，写入历史、通知待办和请求结果。相同用户的相同请求 ID 回放原结果；换动作或原因复用 ID 会被拒绝。边界结果也会保存请求回执，防止它在数值变化后被重放成新操作。前端还会保留结果未确认的原请求，刷新后可继续确认。

本地操作预算为每位成员 30 次/分钟、500 次/日；这限制的是请求频率，历史数量没有上限。通知有独立的发送预算和测试频率限制。

## 数据库迁移及兼容

最新新增文件是 `supabase/migrations/202612020007_garden.sql`，没有覆盖 001–006。

1. 在自己的 Supabase 后台先核对当前迁移情况及两位 Auth UID、allowed_users。保留原用户和资料。
2. 已完成 001–006 的网站，仅在 **SQL Editor → New query** 粘贴 007 的完整内容，执行一次。初次安装按 001 至 007 顺序执行。
3. 确认事务成功。`garden_trees` 应有四条 0 分记录；默认通知关闭。
4. 若曾手动建立其他同名花园表，请先对照其结构。当前仓库 001–006 没有旧花园数据，007 遇到已有同名表会整笔回滚，避免覆盖未知数据；不要直接删除旧表强行运行。

007 新增 garden_trees、garden_events、notification_preferences、garden_notifications，以及内部的 garden_requests、garden_rate_limits、garden_push_budgets。不会删除或重写照片、日记、旅行等已有记录。初始化使用唯一键与 ON CONFLICT DO NOTHING，重复打开花园不会重置已经保存的值。移除白名单不会通过级联删除花园历史。

若生产环境确实另有本仓库未包含的旧花园，先备份并确认旧树代表「谁评价谁」，再另做映射迁移；旧值超过 100 时应保留原值审计副本、说明映射后再引入约束。不要在未知归属时自动截断或把旧树重建为 0。

## Edge Function 部署

在工程目录由你手动执行，替换项目引用名：

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy garden --project-ref YOUR_PROJECT_REF --no-verify-jwt
```

`supabase/config.toml` 也已声明 `functions.garden.verify_jwt=false`，因为同一入口还接收结果回调和定时队列。用户请求仍逐次调用 Supabase Auth `/user` 验证 JWT 和 allowed_users，操作 RPC 使用原用户 JWT；回调使用逐通知 HMAC，队列使用单独的工作密钥。不要移除这些应用内验证。[Supabase 函数认证说明](https://supabase.com/docs/guides/functions/auth)

没有 PushPlus 配置时也可以先部署函数、使用花园。开启通知但接收方未配置 Token 时，只会记录「尚未配置」，数值和历史保留。微信、Secrets 和定时队列的完整设置见 [PushPlus 双人配置教程](PUSHPLUS.md)。已有 photos、username-login 函数无需为本次花园更新重新部署。

## 正式网站更新顺序

1. 审阅本地改动，按上面的说明由你执行 007。
2. 部署 garden。可以暂时不配置任何 PushPlus Secret。
3. 在本地执行 `npm ci`，再执行 TypeScript、Lint、`npm test`、Edge 检查和 `npm run build`。
4. 由你提交并上传网页仓库，等待 GitHub Actions 构建完成。前端仍使用原来的 Supabase URL、公开 Key、`/OurLove-Web/` 基路径和 Hash 路由。
5. 从两个账号分别进入花园：先确认收到的树只读，再对自己的「我眼中的对方」操作一次，刷新及换账号核对前后值和原因。
6. 准备接入微信时，再按 PushPlus 教程分别绑定两人、配置 Secrets 和 Cron、各自开启通知并主动测试。没有这些配置也不影响其他功能。
7. 手机仍停留在旧页时，使用「设置 → 刷新到最新页面」，或新开带版本参数的网址。

## 文件清单

新增：`src/views/GardenView.vue`；`src/components/GardenTreeArt.vue`、`GardenTreeCard.vue`、`GardenNotifications.vue`；`src/api/garden.ts`；`src/types/garden.ts`；`src/utils/garden.ts`、`gardenArt.ts`；`supabase/functions/garden/{index.ts,handler.ts,deno.json}`；007 SQL；`tests/garden.test.mjs`、`tests/garden-edge.test.ts`、`tests/helpers/garden-db.mjs`；本说明及 PushPlus、预览、测试报告、定时任务 SQL 示例和阶段截图。

修改：`src/router/index.ts`、`src/layouts/SpaceLayout.vue`、`src/components/AppIcon.vue`、`src/views/HomeView.vue`、`src/views/SettingsView.vue`、`supabase/config.toml`、`package.json`、README、CHANGELOG、数据库设置和测试报告。此前手机页面版本更新的本地修改也保留在交付包中。
