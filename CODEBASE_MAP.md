# AI Creative Studio — 代码架构压缩大纲与快速定位手册

> 本文件用于**压缩上下文与秒级定位代码**。后续排查 Bug、新增模型协议或迭代功能时，先读本文件锁定目标文件，再按需读取具体源码，避免全仓盲搜。

---

## 1. 生产环境与部署拓扑

- **线上访问地址**：`https://ai-content-workbench.thuthao-le1509.workers.dev`
- **GitHub 仓库**：`https://github.com/wy-io/xfjl.git`（分支 `main`）
- **后端数据库 / 鉴权 / 存储**：Supabase（项目 `xfkl`，Ref `whqqvdxgibndhauhfhpd`，无 R2 时自动使用免费 **Supabase Storage** 公开桶 `studio-assets`）
- **云端托管引擎**：Cloudflare Workers（`vinext` + `@cloudflare/vite-plugin` + `cf` CLI，纯免费零绑卡模式：`cdn-cache=none` / `data-cache=none` / `image-optimization=none`）
- **必备 4 个环境变量（切勿提交 `.env.local`）**：
  1. `NEXT_PUBLIC_SUPABASE_URL`（构建 + 运行时）
  2. `NEXT_PUBLIC_SUPABASE_ANON_KEY`（构建 + 运行时）
  3. `SUPABASE_SERVICE_ROLE_KEY`（仅运行时 Secret，用于管理端与 Storage 写入）
  4. `API_KEY_ENCRYPTION_SECRET`（64 位 Hex，仅运行时 Secret，AES-256-GCM 加密存储用户 API Key）
- **常用命令（Windows PowerShell 使用 `npm.cmd` / `npx.cmd`）**：
  - 类型检查：`npx.cmd tsc --noEmit`
  - Cloudflare 生产构建：`npm.cmd run build:vinext`
  - 本地 Cloudflare `workerd` 预览：`npm.cmd run start:vinext`
  - **带密钥部署到 Cloudflare**：`.\node_modules\.bin\cf.cmd deploy --secrets-file <临时JSON>`（**重要**：直接跑无 `--secrets-file` 的 `cf deploy` 不会携带新版本 Secrets，务必通过临时 JSON 注入 4 个 Secret 并在结束后删除临时文件）

---

## 2. 核心架构红线与已踩坑汇总

1. **三层 API 严格隔离**：`image`（图片 API）/ `video`（视频 API）/ `text`（文本 API）在前端筛选、路由校验（`getDecryptedApiConfig`）与默认渠道上彻底隔离，禁止跨类型混用。
2. **文件存储三级自动路由（`src/lib/r2.ts`）**：
   - 优先级：① Cloudflare R2（配了 `R2_*` 时）→ ② **Supabase Storage**（`isSupabaseAdminConfigured()` 时自动创建 `studio-assets` 公开桶，48MB 以上远程视频保留原链避免超 50MB 免费上限）→ ③ 本地磁盘回退（懒加载 `await import('node:fs')`）。
3. **图片生成与多图融合协议（`src/lib/providers/image-adapter.ts`）**：
   - **OpenAI 兼容 / 中转站（如 `gpt-image-1/2`）有参考图时**：必须走 `POST /v1/images/edits` 的 `multipart/form-data`（单图字段 `image`，多图字段 `image[]`），因为 `/images/generations` 会静默丢弃 `image`/`image_urls`；仅在 `/edits` 返回 `404/405/501` 时回退 JSON `/images/generations`。
   - **画质与尺寸**：`gpt-image-*` 自动锁定原生有效尺寸（`1024x1024` / `1536x1024` / `1024x1536`）并附带 `quality: "high"`；`dall-e-3` 附带 `quality: "hd"`；其余模型（Seedream/FLUX 等）支持真实 2K/4K 像素尺寸。
   - **提示词引用规范**：画布 `@图1` / `@图2` 会自动转译为 `第1张输入图(Image 1)` / `第2张输入图(Image 2)`。
4. **视频多平台原生协议（`src/lib/providers/video-adapter.ts` + `kling-auth.ts`）**：
   - `kling`：支持 `AK:SK` 零依赖 HS256 JWT 动态签发（30 分钟有效），走 `/v1/videos/text2video` & `/v1/videos/image2video`。
   - `volcengine`（即梦/火山方舟）：`https://ark.cn-beijing.volces.com/api/v3`，`/contents/generations/tasks`。
   - `minimax`（海螺）：`/video_generation` + `/query/video_generation` + `/files/retrieve`。
   - `vidu`：`Authorization: Token`，`/text2video` / `/img2video` / `/start-end2video` + `/tasks/{id}/creations`。
   - `siliconflow` / `openai` / `custom`：异步提交 + 轮询路径模板 `{taskId}`。
5. **Cloudflare Workers（`vinext`）兼容约束**：
   - `cloudflare.config.ts` 必须保留 `compatibilityFlags: ["nodejs_compat"]` 与 `observability` 日志/追踪；
   - `src/` 下所有 Node 内置模块使用 `node:*` 前缀，且 `node:fs` 严禁在运行时顶层触发写盘；
   - `package.json` 含 `"type": "module"`，因此 `tailwind.config.ts` 等配置必须使用 ESM `import`（禁用 `require`）；
   - `tsconfig.json` 排除 `.cloudflare`（防止 `@cloudflare/workers-types` 把全局 `Response.json()` 覆盖为 `unknown` 引发全仓 TS 报错）；
   - 若本机用 `registry.npmmirror.com` 装过包，推送 GitHub 前将 `package-lock.json` 中镜像地址还原为 `https://registry.npmjs.org/`。

---

## 3. 代码目录分类大纲

### A. 工程与部署配置（根目录）
| 文件 | 核心职责 |
| :--- | :--- |
| `package.json` | 依赖与脚本（`dev`/`build` 为 Next，`dev:vinext`/`build:vinext`/`start:vinext`/`deploy:vinext` 为 Cloudflare Workers） |
| `cloudflare.config.ts` | Cloudflare Worker 名称 `ai-content-workbench`、`nodejs_compat`、`assets` 路由与可观测性配置 |
| `vite.config.ts` | `vinext()` + `@cloudflare/vite-plugin`（RSC/SSR 多环境构建） |
| `next.config.mjs` | `images.unoptimized: true` 与远程图片通配 |
| `tailwind.config.ts` | 深浅色 `class` 模式、CSS 变量颜色系统、ESM `tailwindcss-animate` |
| `src/middleware.ts` | 调用 `updateSession` 校验登录态（已放行 `_next/static`、`uploads/`、`api/uploads/`） |

### B. 页面路由（`src/app/`）
- **全局外壳**：
  - `src/app/layout.tsx`：根布局、防闪烁主题初始化内联脚本（`ai_studio_theme`）、`ThemeProvider`
  - `src/app/globals.css`：浅色/暗色 `.dark` CSS 变量、滚动条与基础样式
  - `src/app/page.tsx`：首页入口重定向至 `/workbench`
  - `src/app/(dashboard)/layout.tsx`：主应用外壳（`WorkspaceProvider` + `Sidebar` + `Topbar` + `Toaster`）
- **认证页（`src/app/(auth)/`）**：`login/page.tsx`（登录）、`register/page.tsx`（注册）、`invite/page.tsx`（团队邀请码加入）
- **视觉创作核心页（`src/app/(dashboard)/`）**：
  - `workbench/page.tsx`：总览工作台（快捷入口、最近任务与数据卡片）
  - `image-gen/page.tsx`：图片生成页（文生图/图生图、1K/1080P/2K/4K 分辨率与比例联动、产品库联动、入库）
  - `video-gen/page.tsx`：视频生成页（文生视频/图生视频/首尾帧、运镜、异步轮询、入库）
  - `canvas/page.tsx`：**暗黑无限画布核心引擎**（React Flow `ConnectionMode.Loose`、四边磁吸连线、`pickBestHandles` 自动选边、任意节点互联/跨引用、两素材自动融合、Shift 多选融合栏、上游多图/文本递归收集、全链路/单节点执行与持久化）
  - `studio/page.tsx`：双轨创作室入口/兼容页
- **历史与资产页**：
  - `history/page.tsx`：生成历史任务列表与复用
  - `assets/page.tsx`：云端素材库（文案/话术/图片/视频筛选、上传、星标、详情抽屉）
  - `products/page.tsx`：**产品库**（商品卖点、受众痛点、价格规格、违禁词、参考图）
- **文案与直播页**：
  - `chat/page.tsx`：AI 流式对话工作台（支持 DeepSeek-R1 思考折叠、会话管理、关联产品）
  - `copywriting/page.tsx`：爆款文案多版本流式写作工坊
  - `live-script/page.tsx`：**主播话术**（5 段式结构化话术、违禁词实时标红替换、全屏提词器）
- **系统与设置页**：
  - `settings/api/page.tsx`：**API 统一管理**（图片/视频/文本三标签隔离、官方预设自动填 URL、可灵 AK+SK 独立输入框、测试连通性、一键拉取上游模型、默认路由）
  - `settings/profile/page.tsx`：**个人设置**（头像本地压缩上传 + 8 款内置 SVG 头像、昵称/简介、浅色/深色/跟随系统主题切换）

### C. 后端 API 路由（`src/app/api/`，共 19 个）
- **AI 调用与探测**：
  - `api/ai/chat/route.ts`：流式文本对话、爆款文案、主播话术、画布分镜/原创剧本生成（SSE）
  - `api/ai/media/route.ts`：提交图片/视频任务（校验三层 API 隔离、传递 `reference_image_urls` 与 `origin`）
  - `api/ai/task/[id]/route.ts`：轮询异步图片/视频任务状态并写回结果
  - `api/ai/test/route.ts`：测试文本/图片/视频 API 连通性与 TTFB 耗时
  - `api/ai/models/route.ts`：一键获取上游模型列表（对无 `/models` 的可灵/MiniMax/Vidu 返回官方内置列表）
- **文件上传与媒体服务**：
  - `api/upload/route.ts`：multipart 直传、`presign` 预签名（R2/Supabase）、`transfer` 远程归档转存
  - `api/uploads/[filename]/route.ts`：本地回退模式动态媒体文件读取（安全防穿越）
- **业务数据 CRUD**：
  - `api/workspaces/route.ts`：工作空间列表/新建/邀请/成员、当前用户资料聚合返回
  - `api/profile/route.ts`：更新用户昵称、头像 URL 与简介（写入 Supabase `user_metadata`）
  - `api/api-configs/route.ts` & `[id]/route.ts`：API 渠道增删改查（后端加密、前端掩码）
  - `api/products/route.ts` & `[id]/route.ts`：产品库 CRUD
  - `api/assets/route.ts` & `[id]/route.ts`：素材库 CRUD
  - `api/chat/sessions/route.ts` & `[id]/route.ts`：对话会话与消息历史 CRUD
  - `api/canvas/workflows/route.ts` & `[id]/route.ts`：画布工作流保存与加载

### D. 核心逻辑与适配器（`src/lib/`）
| 模块分类 | 文件 | 关键职责 |
| :--- | :--- | :--- |
| **类型与常量** | `types.ts`, `constants.ts` | 全站 TypeScript 模型定义；官方厂商 URL/路径预设、`IMAGE_RESOLUTIONS`（1K~4K）、模型自动分类正则 |
| **多模态适配** | `providers/image-adapter.ts` | 生图 & 多图融合（`/images/edits` multipart、`image[]`、Volcengine 数组、Kling 轮询、尺寸与画质映射） |
| | `providers/video-adapter.ts` | 视频任务创建与轮询（Kling / Volcengine / MiniMax / Vidu / SiliconFlow / OpenAI / Custom） |
| | `providers/kling-auth.ts` | 零依赖可灵 `AK:SK` HS256 JWT 签名 + `ECONNRESET` 友好网络报错提示 |
| | `providers/text-adapter.ts` | 文本 LLM 流式对话与连通性测试（OpenAI 兼容） |
| **数据与存储** | `store/server-store.ts` | 核心数据访问层（Supabase 优先 + 本地回退，含 RLS 鉴权上下文、API Key 加解密） |
| | `store/local-store.ts` | 离线/无 Supabase 时的 JSON 演示存储（带 `APP_DATA_DIR` 与无盘防御） |
| | `r2.ts`, `upload-client.ts` | R2 → Supabase Storage → 本地磁盘三级上传；前端先签名直传、失败自动回退 multipart |
| | `crypto.ts` | `node:crypto` AES-256-GCM 密钥加解密与掩码显示 |
| **Supabase** | `supabase/client.ts`, `server.ts`, `middleware.ts`, `config.ts` | 浏览器端、SSR 服务端、Admin 客户端、Session 刷新中间件与环境检测 |
| **业务工具** | `canvas-templates.ts`, `ai-stream.ts`, `banned-words.ts`, `utils.ts` | 漫剧/电商画布预设模板、前端 SSE 流解析、直播违禁词检测库、通用工具 |

### E. 前端核心组件（`src/components/`）
- **画布模块（`canvas/`）**：
  - `custom-nodes.tsx`：暗黑节点外壳 `StudioNodeShell`、四边磁吸端口、素材上传节点、分镜拆解按钮、多参考图角标堆叠
  - `floating-node-composer.tsx`：底部悬浮提示词/模型操作栏（`@图1`/`@图2` 芯片、`+ 加参考图`、`+ 引用画布节点`、比例/分辨率/数量选择）
  - `empty-canvas-launchpad.tsx`：空画布 AI 导演快捷启动面板
  - `canvas-context.tsx`：画布节点回调上下文（运行、连线/断线、分镜扇出）
  - `quick-add-menu.tsx` & `node-inspector.tsx`：右键/加号快捷建节点菜单、右侧高级参数检查器
- **全局框架与上下文（`layout/` & `providers/`）**：
  - `sidebar.tsx`（左侧导航：产品库、主播话术、API 统一管理、个人设置、底部主题切换）
  - `topbar.tsx`（顶部工作空间切换、真实头像显示、主题切换、个人菜单）
  - `workspace-provider.tsx`（全局用户信息、空间、API 配置、产品库状态管理）
  - `theme-provider.tsx`（`light` / `dark` / `system` 全局切换与持久化）
- **业务复用组件**：`product-selector/`、`asset-save-dialog/`、`teleprompter/`、`ui/`（shadcn/ui 基础控件）

### F. 数据库脚本（`supabase/`）
- `supabase/schema.sql`：8 张核心表（`workspaces`, `workspace_members`, `api_configs`, `products`, `assets`, `chat_sessions`, `media_tasks`, `canvas_workflows`）+ RLS 策略 + 注册触发器
- `supabase/migrations/002_api_isolation_and_canvas_v2.sql`：三层 API 隔离字段与画布 V2 迁移脚本（配套 `002_rollback.sql`）

---

## 4. 高频问题秒级定位索引

| 遇到什么问题 / 想改什么功能 | 直接打开这 1~3 个文件 |
| :--- | :--- |
| **图片生成报错、清晰度/尺寸不对、中转站多图融合不生效** | `src/lib/providers/image-adapter.ts`、`src/lib/constants.ts`、`src/app/(dashboard)/image-gen/page.tsx` |
| **视频生成失败、轮询卡住、可灵/即梦/MiniMax/Vidu 鉴权问题** | `src/lib/providers/video-adapter.ts`、`src/lib/providers/kling-auth.ts`、`src/app/api/ai/task/[id]/route.ts` |
| **画布连线手感、跨节点引用、`@图1` 融合提示词、悬浮输入栏** | `src/app/(dashboard)/canvas/page.tsx`、`src/components/canvas/custom-nodes.tsx`、`src/components/canvas/floating-node-composer.tsx` |
| **图片/视频/头像上传失败、Supabase Storage 存储桶或大小限制** | `src/lib/r2.ts`、`src/lib/upload-client.ts`、`src/app/api/upload/route.ts` |
| **API 管理页预设 URL、测试连接、一键获取模型、AK/SK 表单** | `src/app/(dashboard)/settings/api/page.tsx`、`src/app/api/ai/test/route.ts`、`src/app/api/ai/models/route.ts` |
| **登录跳转、团队空间权限、数据库读写、API Key 加解密** | `src/lib/store/server-store.ts`、`src/lib/supabase/middleware.ts`、`src/lib/crypto.ts` |
| **侧边栏名称、个人头像/昵称、深浅色主题切换** | `src/components/layout/sidebar.tsx`、`src/app/(dashboard)/settings/profile/page.tsx`、`src/components/providers/theme-provider.tsx` |
| **Cloudflare Workers 构建或线上运行报错** | `cloudflare.config.ts`、`vite.config.ts`、`package.json` |
