# GitHub 照片 Token 配置

1. 打开 [OurLove-Photos](https://github.com/wenlishengxu/OurLove-Photos)，确认仓库可见性为 **Private**，默认分支已有一次提交。空仓库可以先创建 `README.md`。
2. 进入 GitHub 头像菜单 **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**。
3. **Resource owner** 选择照片仓库所属的账号。**Repository access** 选择 **Only select repositories**，勾选 **OurLove-Photos**。
4. 在 **Repository permissions** 将 **Contents** 设置为 **Read and write**。**Metadata** 为 GitHub 要求的 **Read-only**。选用合适的有效期，生成后复制 Token。到期时可在同一位置创建替换 Token。[GitHub Token 权限和创建步骤](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
5. 在 Supabase **Edge Functions → Secrets** 填 `GITHUB_TOKEN`。网站公开仓库、项目文件、本地预览变量和网页部署变量都无需填这个 Token。
