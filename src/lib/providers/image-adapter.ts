import { uploadBufferToStorage } from '@/lib/r2';
import type { ApiExtraConfig, ApiProtocol } from '@/lib/types';
import { buildKlingAuthToken, formatFetchError } from './kling-auth';

export interface ProviderConnectionContext {
  baseUrl: string;
  apiKey: string;
  protocol?: ApiProtocol;
  extraConfig?: ApiExtraConfig;
}

export interface ProviderTestResult {
  ok: boolean;
  status?: number;
  ttfbMs: number;
  message?: string;
  error?: string;
}

export interface ImageGenerateRequest {
  workspaceId: string;
  model: string;
  prompt: string;
  negativePrompt?: string | null;
  aspectRatio: string;
  resolution?: string | null;
  batchCount: number;
  referenceImageUrl?: string | null;
  referenceImageUrls?: string[];
  origin?: string | null;
}

export interface ImageGenerateResponse {
  ok: boolean;
  urls?: string[];
  providerTaskId?: string;
  error?: string;
}

function normalizePath(p: string, fallback: string): string {
  const clean = (p || fallback).trim();
  return clean.startsWith('/') ? clean : `/${clean}`;
}

function resolveSize(aspectRatio: string, resolution?: string | null, model?: string): string {
  const m = (model || '').toLowerCase();

  // OpenAI GPT-Image only supports 1024x1024, 1536x1024, 1024x1536 (or auto)
  if (m.includes('gpt-image')) {
    if (aspectRatio === '16:9' || aspectRatio === '4:3') return '1536x1024';
    if (aspectRatio === '9:16' || aspectRatio === '3:4') return '1024x1536';
    return '1024x1024';
  }

  // DALL-E 3 only supports 1024x1024, 1792x1024, 1024x1792
  if (m.includes('dall-e-3')) {
    if (aspectRatio === '16:9' || aspectRatio === '4:3') return '1792x1024';
    if (aspectRatio === '9:16' || aspectRatio === '3:4') return '1024x1792';
    return '1024x1024';
  }

  const cleanRes = (resolution || '').trim();
  if (/^\d+x\d+$/i.test(cleanRes)) return cleanRes.toLowerCase();

  const tier = cleanRes.toUpperCase();
  if (tier === '4K') {
    switch (aspectRatio) {
      case '16:9':
        return '3840x2160';
      case '1:1':
        return '4096x4096';
      case '3:4':
        return '3072x4096';
      case '4:3':
        return '4096x3072';
      case '9:16':
      default:
        return '2160x3840';
    }
  }
  if (tier === '2K') {
    switch (aspectRatio) {
      case '16:9':
        return '2560x1440';
      case '1:1':
        return '2048x2048';
      case '3:4':
        return '1536x2048';
      case '4:3':
        return '2048x1536';
      case '9:16':
      default:
        return '1440x2560';
    }
  }

  switch (aspectRatio) {
    case '16:9':
      return '1920x1080';
    case '1:1':
      return '1024x1024';
    case '3:4':
      return '1024x1536';
    case '4:3':
      return '1536x1024';
    case '9:16':
    default:
      return '1080x1920';
  }
}

function normalizeFusionPrompt(prompt: string, refCount: number): string {
  if (refCount <= 0) return prompt;
  return prompt.replace(/@图(\d+)/g, (_m, n: string) => `第${n}张输入图(Image ${n})`);
}

function inferImageMimeAndExt(contentType: string | null, url: string): { mime: string; ext: string } {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('jpeg') || ct.includes('jpg')) return { mime: 'image/jpeg', ext: 'jpg' };
  if (ct.includes('webp')) return { mime: 'image/webp', ext: 'webp' };
  if (ct.includes('png')) return { mime: 'image/png', ext: 'png' };

  const cleanUrl = url.split('?')[0].toLowerCase();
  if (cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg')) return { mime: 'image/jpeg', ext: 'jpg' };
  if (cleanUrl.endsWith('.webp')) return { mime: 'image/webp', ext: 'webp' };
  return { mime: 'image/png', ext: 'png' };
}

async function fetchReferenceBlob(
  rawUrl: string,
  index: number,
  origin?: string | null
): Promise<{ blob: Blob; filename: string } | null> {
  try {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith('data:image/')) {
      const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!match) return null;
      const mime = match[1].toLowerCase();
      if (mime.includes('svg')) return null;
      const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
      const { ext } = inferImageMimeAndExt(mime, '');
      return {
        blob: new Blob([bytes], { type: mime }),
        filename: `ref-${index + 1}.${ext}`,
      };
    }

    const absUrl = trimmed.startsWith('/') && origin ? `${origin.replace(/\/+$/, '')}${trimmed}` : trimmed;
    if (!/^https?:\/\//i.test(absUrl)) return null;

    const res = await fetch(absUrl);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type');
    if (ct && ct.toLowerCase().includes('svg')) return null;
    const { mime, ext } = inferImageMimeAndExt(ct, absUrl);
    const buf = await res.arrayBuffer();
    return {
      blob: new Blob([buf], { type: mime }),
      filename: `ref-${index + 1}.${ext}`,
    };
  } catch {
    return null;
  }
}

async function extractGeneratedUrls(
  json: Record<string, unknown>,
  workspaceId: string
): Promise<string[]> {
  const rawItems = Array.isArray(json.data)
    ? json.data
    : Array.isArray(json.images)
      ? json.images
      : [];
  const savedUrls: string[] = [];

  for (let idx = 0; idx < rawItems.length; idx++) {
    const item = rawItems[idx] as { url?: string; b64_json?: string } | undefined;
    if (item?.url) {
      savedUrls.push(String(item.url));
    } else if (item?.b64_json) {
      const buf = Buffer.from(String(item.b64_json), 'base64');
      const uploaded = await uploadBufferToStorage({
        workspaceId,
        folder: 'studio-generated',
        filename: `img-${idx + 1}.png`,
        contentType: 'image/png',
        buffer: buf,
      });
      savedUrls.push(uploaded.url);
    }
  }
  return savedUrls;
}

function resolveQualityParam(model: string): string | undefined {
  const m = (model || '').toLowerCase();
  if (m.includes('dall-e-3')) return 'hd';
  if (m.includes('gpt-image')) return 'high';
  return undefined;
}

export async function testImageProvider(
  ctx: ProviderConnectionContext
): Promise<ProviderTestResult> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const cleanBase = ctx.baseUrl.replace(/\/+$/, '');

  try {
    if (ctx.protocol === 'kling') {
      const token = buildKlingAuthToken(ctx.apiKey);
      const res = await fetch(
        `${cleanBase}/v1/images/generations?pageNum=1&pageSize=1`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
        }
      );
      const ttfbMs = Date.now() - startedAt;
      clearTimeout(timer);
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: res.status,
          ttfbMs,
          error: `可灵图片 API 鉴权失败 (${res.status})：请检查 Access Key 与 Secret Key 是否正确`,
        };
      }
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status,
          ttfbMs,
          error: `可灵图片 API 连接异常 (${res.status}): ${txt.slice(0, 180) || res.statusText}`,
        };
      }
      return {
        ok: true,
        status: res.status,
        ttfbMs,
        message: `可灵官方图片 API JWT 鉴权通过，耗时 ${ttfbMs} ms`,
      };
    }

    const res = await fetch(`${cleanBase}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${ctx.apiKey}` },
      signal: controller.signal,
    });
    const ttfbMs = Date.now() - startedAt;
    clearTimeout(timer);

    if (ctx.protocol === 'volcengine' && res.status === 404) {
      return {
        ok: true,
        status: 200,
        ttfbMs,
        message: `火山方舟 / 即梦图片网关可达（耗时 ${ttfbMs} ms）`,
      };
    }

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        ttfbMs,
        error: `图片 API 鉴权/连接失败 (${res.status}): ${txt.slice(0, 180) || res.statusText}`,
      };
    }
    return {
      ok: true,
      status: res.status,
      ttfbMs,
      message: `图片 API 连接正常，响应耗时 ${ttfbMs} ms`,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      ttfbMs: Date.now() - startedAt,
      error: formatFetchError('图片 API', err, cleanBase),
    };
  }
}

export async function generateImageWithProvider(
  ctx: ProviderConnectionContext,
  req: ImageGenerateRequest
): Promise<ImageGenerateResponse> {
  const cleanBase = ctx.baseUrl.replace(/\/+$/, '');
  const endpointPath = normalizePath(
    ctx.extraConfig?.imageEndpointPath || '',
    ctx.protocol === 'kling' ? '/v1/images/generations' : '/images/generations'
  );
  const url = `${cleanBase}${endpointPath}`;
  const size = resolveSize(req.aspectRatio, req.resolution, req.model);
  const refs = Array.from(
    new Set(
      [
        ...(req.referenceImageUrls || []),
        ...(req.referenceImageUrl ? [req.referenceImageUrl] : []),
      ]
        .map((u) => String(u || '').trim())
        .filter(Boolean)
    )
  ).slice(0, 16);
  const finalPrompt = normalizeFusionPrompt(req.prompt, refs.length);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);

  try {
    // Kling official image generation protocol (AK/SK HS256 JWT + async task_id poll)
    if (ctx.protocol === 'kling') {
      const token = buildKlingAuthToken(ctx.apiKey);
      const upstream = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          model_name: req.model || 'kling-v1-5',
          prompt: finalPrompt,
          ...(req.negativePrompt ? { negative_prompt: req.negativePrompt } : {}),
          aspect_ratio: req.aspectRatio || '1:1',
          n: req.batchCount,
          ...(refs[0] ? { image: refs[0] } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        const errTxt = await upstream.text().catch(() => '');
        return {
          ok: false,
          error: `可灵图片接口返回 ${upstream.status}: ${errTxt.slice(0, 220) || upstream.statusText}`,
        };
      }

      const json = await upstream.json();
      const immediateImgs = json.data?.task_result?.images;
      if (Array.isArray(immediateImgs) && immediateImgs.length > 0) {
        return {
          ok: true,
          urls: immediateImgs
            .map((item: { url?: string }) => String(item?.url || ''))
            .filter(Boolean),
        };
      }

      const taskId = json.data?.task_id || json.task_id;
      if (!taskId) {
        return { ok: false, error: json.message || '可灵图片接口未返回任务 ID' };
      }

      // Poll Kling image task up to 25 times (~50s)
      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const pollRes = await fetch(
          `${cleanBase}/v1/images/generations/${encodeURIComponent(String(taskId))}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${buildKlingAuthToken(ctx.apiKey)}`,
            },
          }
        );
        if (!pollRes.ok) continue;
        const pollJson = await pollRes.json();
        const st = String(pollJson.data?.task_status || '').toLowerCase();
        if (st === 'succeed') {
          const imgs = pollJson.data?.task_result?.images || [];
          const urls = imgs
            .map((item: { url?: string }) => String(item?.url || ''))
            .filter(Boolean);
          if (urls.length > 0) return { ok: true, urls };
          return { ok: false, error: '可灵图片生成完成但未返回图片 URL' };
        }
        if (st === 'failed') {
          return {
            ok: false,
            error: String(pollJson.data?.task_status_msg || '可灵图片生成失败'),
          };
        }
      }
      return { ok: false, error: '可灵图片生成超时，请稍后重试' };
    }

    const quality = resolveQualityParam(req.model);

    // For OpenAI-compatible & relay image-to-image / multi-image fusion (e.g. gpt-image-1/2),
    // /v1/images/generations ignores image fields, so we must submit multipart/form-data to /v1/images/edits.
    if (
      ctx.protocol !== 'volcengine' &&
      ctx.protocol !== 'siliconflow' &&
      refs.length > 0
    ) {
      const editPath = endpointPath.endsWith('/generations')
        ? endpointPath.replace(/\/generations$/, '/edits')
        : '/images/edits';
      const editUrl = `${cleanBase}${editPath}`;
      const fetchedBlobs = (
        await Promise.all(refs.map((refUrl, idx) => fetchReferenceBlob(refUrl, idx, req.origin)))
      ).filter((item): item is { blob: Blob; filename: string } => Boolean(item));

      if (fetchedBlobs.length > 0) {
        const form = new FormData();
        form.append('model', req.model);
        form.append('prompt', finalPrompt);
        form.append('n', String(req.batchCount));
        form.append('size', size);
        if (quality) {
          form.append('quality', quality);
        }

        const fieldName = fetchedBlobs.length > 1 ? 'image[]' : 'image';
        for (const item of fetchedBlobs) {
          form.append(fieldName, item.blob, item.filename);
        }

        const editRes = await fetch(editUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ctx.apiKey}`,
          },
          body: form,
          signal: controller.signal,
        });

        if (editRes.ok) {
          clearTimeout(timer);
          const editJson = (await editRes.json()) as Record<string, unknown>;
          const savedUrls = await extractGeneratedUrls(editJson, req.workspaceId);
          if (savedUrls.length === 0) {
            return { ok: false, error: '上游图生图融合接口未返回有效图片地址' };
          }
          return { ok: true, urls: savedUrls };
        }

        // Only fall back to JSON /images/generations if /edits endpoint is unsupported by this relay/model
        if (![404, 405, 501].includes(editRes.status)) {
          clearTimeout(timer);
          const errTxt = await editRes.text().catch(() => '');
          return {
            ok: false,
            error: `图片融合接口返回 ${editRes.status}: ${errTxt.slice(0, 220) || editRes.statusText}`,
          };
        }
      }
    }

    const imageField =
      ctx.protocol === 'volcengine' && refs.length > 1
        ? refs
        : refs[0] || undefined;

    const upstream = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.apiKey}`,
      },
      body: JSON.stringify({
        model: req.model,
        prompt: finalPrompt,
        ...(req.negativePrompt ? { negative_prompt: req.negativePrompt } : {}),
        n: req.batchCount,
        size,
        ...(quality ? { quality } : {}),
        ...(imageField ? { image: imageField } : {}),
        ...(refs.length > 1 ? { image_urls: refs } : {}),
      }),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!upstream.ok) {
      const errTxt = await upstream.text().catch(() => '');
      return {
        ok: false,
        error: `图片供应商返回 ${upstream.status}: ${errTxt.slice(0, 220) || upstream.statusText}`,
      };
    }

    const json = (await upstream.json()) as Record<string, unknown>;
    const savedUrls = await extractGeneratedUrls(json, req.workspaceId);

    if (savedUrls.length === 0) {
      return { ok: false, error: '上游图片接口未返回有效图片地址' };
    }

    return { ok: true, urls: savedUrls };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      error: formatFetchError('图片 API', err, cleanBase),
    };
  }
}
