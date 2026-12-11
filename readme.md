# 前端本地运行

```bash
cd frontend
npm ci
npm run dev
```

Vite 默认监听 `http://localhost:5173`。主站首页为 `http://localhost:5173/workspace/artist/library`。家长展示页使用发布时后端签发的真实 token，形式为 `/#/share/student/{lessonId}/{studentId}?token={token}`；旧文档中的演示 token 不是可用的公开凭证。

工作台使用 history 路由。生产环境的 Nginx/Caddy 需要将非 `/api` 的未知路径回退到 `index.html`，否则直接刷新 `/workspace/...` 页面会被静态服务器判定为 404；现有 `#/share/...` 家长分享链接继续使用 hash 路由。

常用工作区地址：
- 首页：`/workspace/artist/library`
- 今日课后：`/workspace/after-class/tasks`
- 课次工作区：`/workspace/after-class/tasks/:lessonId?source=today|schedule`

## 部署地址配置

前端通过 `VITE_API_BASE_URL` 指向后端 API，生产环境应包含 `/api/v1` 前缀；本地开发时可以继续使用 Vite 代理。

```bash
VITE_API_BASE_URL=https://api.example.com/api/v1
VITE_UPLOAD_DIRECT_ORIGIN=https://up.example.com
VITE_UPLOAD_RELAY_ORIGIN=https://up-relay.example.com
VITE_COURSEWARE_PREVIEW_RELAY_ORIGIN=https://up-relay.example.com
VITE_API_PROXY_TARGET=http://localhost:8080
```

生产环境配置了上传地址后，文件分片按以下顺序尝试：`VITE_UPLOAD_DIRECT_ORIGIN`（IPv6 直传）→ `VITE_UPLOAD_RELAY_ORIGIN`（公网 IPv4 中转）→ `VITE_API_BASE_URL`（主站 Tunnel）。直传或中转过程中发生网络错误、超时或 5xx 时，会保留当前上传会话并切换下一条链路；4xx 业务错误不会被吞掉。上传会话创建、完成校验和其他业务请求仍使用主 API 地址。

课件内容预览默认先请求主 API；如果主 API 网络失败、超时或返回 5xx，再尝试 `VITE_COURSEWARE_PREVIEW_RELAY_ORIGIN`。未配置该变量时会复用 `VITE_UPLOAD_RELAY_ORIGIN`。中转域名需要允许 `Authorization`、`Range` 请求头，并暴露 `Accept-Ranges`、`Content-Length`、`Content-Range`、`ETag` 等响应头。

## OSS 图片预览缓存

OSS 图片预览会使用 800px WebP，并在浏览器 Cache Storage 中按账号、校区和文件 ID 缓存。为了启用跨页面的持久化缓存，OSS Bucket 的 CORS 需要允许当前前端 Tunnel 域名发起 `GET`、`HEAD`、`PUT`，允许请求头 `Content-Type`、`x-oss-meta-sha256`，并暴露 `Content-Type`、`Content-Length`、`Cache-Control`、`ETag` 响应头。未配置 CORS 时会自动退回签名 URL，图片仍可显示，但只能使用页面内缓存。

百度 OAuth 使用的前端回跳地址和后端公开地址在系统设置的【网盘配置】中维护，不通过百度相关环境变量配置。前端构建只需要通过 `VITE_API_BASE_URL` 指向当前后端 API。

第五步逐学生微信图文复制与发送确认的使用规则见[家长交付现状与图文复制改造](../docs/家长交付现状与图文复制改造.md)。
