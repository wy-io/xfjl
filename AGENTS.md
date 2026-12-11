# Project Agent Guide (AI Creative Studio)

开始阅读代码或修改功能前，**务必先阅读根目录的 `CODEBASE_MAP.md`**，通过其中的「目录分类大纲」与「高频问题秒级定位索引」直接定位目标文件，避免全仓扫描浪费上下文。

## 核心规则
1. **三层 API 严格隔离**：`image` / `video` / `text` 渠道在前后端独立隔离，禁止混用。
2. **文件存储**：默认无 Cloudflare R2，线上自动走免费 **Supabase Storage**（`studio-assets` 桶）；保持 `src/lib/r2.ts` 的三级降级与 `node:fs` 懒加载。
3. **Cloudflare Workers（`vinext`）兼容**：
   - 保持 `cloudflare.config.ts` 中的 `compatibilityFlags: ["nodejs_compat"]` 与 `observability`；
   - Node 内置模块统一使用 `node:*` 前缀，禁止在 Workers 启动路径执行顶层 `fs` 写盘；
   - `tsconfig.json` 保持排除 `.cloudflare`，避免 Workers 类型覆盖全局 `Response.json()`。
4. **安全与部署**：
   - 严禁提交 `.env.local`、`.local-data/`、`.cloudflare/`、`dist/`；
   - 修改代码后先跑 `npx.cmd tsc --noEmit`，再同步推送 GitHub（`main`）；
   - 使用 `cf deploy` 发布 Cloudflare Workers 时，**必须通过 `--secrets-file` 传入 4 个必要环境变量**（`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`API_KEY_ENCRYPTION_SECRET`），并在部署完毕后立即删除临时密钥文件。
5. **文档同步**：新增页面、API 路由或 Provider 协议时，顺手更新 `CODEBASE_MAP.md` 对应条目（保持全文精简在 260 行以内）。
