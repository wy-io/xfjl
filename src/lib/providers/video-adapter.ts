import type { ProviderConnectionContext, ProviderTestResult } from './image-adapter';
import { buildKlingAuthToken, formatFetchError } from './kling-auth';

export interface VideoTaskCreateRequest {
  model: string;
  prompt: string;
  negativePrompt?: string | null;
  aspectRatio: string;
  resolution?: string | null;
  durationSec?: number | null;
  fps?: number | null;
  cameraMovement?: string | null;
  referenceImageUrl?: string | null;
  endFrameImageUrl?: string | null;
}

export interface VideoTaskCreateResponse {
  ok: boolean;
  providerTaskId?: string;
  urls?: string[];
  error?: string;
}

export interface VideoTaskPollResponse {
  status: 'pending' | 'processing' | 'succeeded' | 'failed';
  progress?: number;
  urls?: string[];
  error?: string;
}

function normalizePath(p: string, fallback: string): string {
  const clean = (p || fallback).trim();
  return clean.startsWith('/') ? clean : `/${clean}`;
}

export async function testVideoProvider(
  ctx: ProviderConnectionContext
): Promise<ProviderTestResult> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const cleanBase = ctx.baseUrl.replace(/\/+$/, '');

  try {
    // 1. 可灵 AI 开放平台 (HS256 JWT)
    if (ctx.protocol === 'kling') {
      const token = buildKlingAuthToken(ctx.apiKey);
      const res = await fetch(
        `${cleanBase}/v1/videos/text2video?pageNum=1&pageSize=1`,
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
          error: `可灵官方 JWT 鉴权失败 (${res.status})：请确认 Access Key 与 Secret Key 填写正确且未过期`,
        };
      }
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status,
          ttfbMs,
          error: `可灵视频 API 返回 ${res.status}: ${txt.slice(0, 180) || res.statusText}`,
        };
      }
      return {
        ok: true,
        status: res.status,
        ttfbMs,
        message: `可灵官方 AK/SK JWT 鉴权通过，耗时 ${ttfbMs} ms`,
      };
    }

    // 2. 火山方舟 / 即梦 Seedance
    if (ctx.protocol === 'volcengine') {
      const res = await fetch(
        `${cleanBase}/contents/generations/tasks?page_size=1`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${ctx.apiKey}`,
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
          error: `火山方舟 / 即梦鉴权失败 (${res.status})：请检查 Ark API Key`,
        };
      }
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        return {
          ok: false,
          status: res.status,
          ttfbMs,
          error:
            res.status === 404
              ? `接口返回 404（当前地址不支持火山方舟官方路径 /contents/generations/tasks；若使用中转站请改选「OpenAI 兼容 / 中转站协议」）`
              : `火山方舟接口异常 (${res.status}): ${txt.slice(0, 180) || res.statusText}`,
        };
      }
      return {
        ok: true,
        status: res.status,
        ttfbMs,
        message: `火山方舟 / 即梦视频 API 连接正常，耗时 ${ttfbMs} ms`,
      };
    }

    // 3. MiniMax 海螺视频
    if (ctx.protocol === 'minimax') {
      const res = await fetch(`${cleanBase}/query/video_generation?task_id=0`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${ctx.apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });
      const ttfbMs = Date.now() - startedAt;
      clearTimeout(timer);
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: res.status,
          ttfbMs,
          error: `MiniMax 鉴权失败 (${res.status})：请检查 API Key`,
        };
      }
      const json = await res.json().catch(() => ({}));
      if (json?.base_resp?.status_code === 1004) {
        return {
          ok: false,
          status: 401,
          ttfbMs,
          error: `MiniMax API Key 无效或未开通视频权限：${json.base_resp.status_msg || ''}`,
        };
      }
      return {
        ok: true,
        status: res.status,
        ttfbMs,
        message: `MiniMax 海螺视频 API 连接正常，耗时 ${ttfbMs} ms`,
      };
    }

    // 4. Vidu 视频官方
    if (ctx.protocol === 'vidu') {
      const res = await fetch(`${cleanBase}/tasks/0/creations`, {
        method: 'GET',
        headers: {
          Authorization: `Token ${ctx.apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });
      const ttfbMs = Date.now() - startedAt;
      clearTimeout(timer);
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: res.status,
          ttfbMs,
          error: `Vidu API 鉴权失败 (${res.status})：请检查 Vidu API Key`,
        };
      }
      return {
        ok: true,
        status: res.status,
        ttfbMs,
        message: `Vidu 官方视频 API 连通正常，耗时 ${ttfbMs} ms`,
      };
    }

    // 5. SiliconFlow / OpenAI 兼容 / 中转站
    const res = await fetch(`${cleanBase}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${ctx.apiKey}` },
      signal: controller.signal,
    });
    const ttfbMs = Date.now() - startedAt;
    clearTimeout(timer);
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        ttfbMs,
        error: `视频 API 鉴权/连接失败 (${res.status}): ${txt.slice(0, 180) || res.statusText}`,
      };
    }
    return {
      ok: true,
      status: res.status,
      ttfbMs,
      message: `视频 API 连接正常，响应耗时 ${ttfbMs} ms`,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      ttfbMs: Date.now() - startedAt,
      error: formatFetchError('视频 API', err, cleanBase),
    };
  }
}

export async function createVideoTaskWithProvider(
  ctx: ProviderConnectionContext,
  req: VideoTaskCreateRequest
): Promise<VideoTaskCreateResponse> {
  const cleanBase = ctx.baseUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);

  try {
    // 1. 可灵 AI 开放平台
    if (ctx.protocol === 'kling') {
      const isI2V = Boolean(req.referenceImageUrl);
      const endpointPath = isI2V
        ? '/v1/videos/image2video'
        : normalizePath(
            ctx.extraConfig?.videoSubmitPath || '',
            '/v1/videos/text2video'
          );
      const token = buildKlingAuthToken(ctx.apiKey);

      const upstream = await fetch(`${cleanBase}${endpointPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          model_name: req.model || 'kling-v1-6',
          prompt: req.prompt,
          ...(req.negativePrompt ? { negative_prompt: req.negativePrompt } : {}),
          aspect_ratio: req.aspectRatio || '16:9',
          duration: String(req.durationSec || 5),
          mode: 'std',
          ...(req.referenceImageUrl ? { image: req.referenceImageUrl } : {}),
          ...(req.endFrameImageUrl ? { image_tail: req.endFrameImageUrl } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        const errTxt = await upstream.text().catch(() => '');
        return {
          ok: false,
          error: `可灵视频返回 ${upstream.status}: ${errTxt.slice(0, 220) || upstream.statusText}`,
        };
      }
      const json = await upstream.json();
      const rawId = json.data?.task_id || json.task_id;
      if (!rawId) {
        return {
          ok: false,
          error: json.message || '可灵视频接口未返回有效的 task_id',
        };
      }
      return {
        ok: true,
        providerTaskId: `${isI2V ? 'i2v' : 't2v'}::${String(rawId)}`,
      };
    }

    // 2. 火山方舟 / 即梦 Seedance
    if (ctx.protocol === 'volcengine') {
      const submitPath = normalizePath(
        ctx.extraConfig?.videoSubmitPath || '',
        '/contents/generations/tasks'
      );
      const contentItems: Array<Record<string, unknown>> = [
        {
          type: 'text',
          text: `${req.prompt} --ratio ${req.aspectRatio || '16:9'} --duration ${req.durationSec || 5}`,
        },
      ];
      if (req.referenceImageUrl) {
        contentItems.push({
          type: 'image_url',
          image_url: { url: req.referenceImageUrl },
          ...(req.endFrameImageUrl ? { role: 'first_frame' } : {}),
        });
      }
      if (req.endFrameImageUrl) {
        contentItems.push({
          type: 'image_url',
          image_url: { url: req.endFrameImageUrl },
          role: 'last_frame',
        });
      }

      const upstream = await fetch(`${cleanBase}${submitPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ctx.apiKey}`,
        },
        body: JSON.stringify({
          model: req.model || 'doubao-seedance-1-0-pro-250528',
          content: contentItems,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        const errTxt = await upstream.text().catch(() => '');
        return {
          ok: false,
          error: `即梦 / 火山方舟返回 ${upstream.status}: ${errTxt.slice(0, 220) || upstream.statusText}`,
        };
      }
      const json = await upstream.json();
      const taskId = json.id || json.data?.id || json.task_id;
      if (!taskId) {
        return { ok: false, error: '即梦视频接口未返回有效的任务 ID' };
      }
      return { ok: true, providerTaskId: String(taskId) };
    }

    // 3. MiniMax 海螺视频
    if (ctx.protocol === 'minimax') {
      const submitPath = normalizePath(
        ctx.extraConfig?.videoSubmitPath || '',
        '/video_generation'
      );
      const upstream = await fetch(`${cleanBase}${submitPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ctx.apiKey}`,
        },
        body: JSON.stringify({
          model: req.model || 'MiniMax-Hailuo-02',
          prompt: req.prompt,
          duration: req.durationSec || 6,
          ...(req.referenceImageUrl
            ? { first_frame_image: req.referenceImageUrl }
            : {}),
          ...(req.endFrameImageUrl
            ? { last_frame_image: req.endFrameImageUrl }
            : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        const errTxt = await upstream.text().catch(() => '');
        return {
          ok: false,
          error: `MiniMax 视频返回 ${upstream.status}: ${errTxt.slice(0, 220) || upstream.statusText}`,
        };
      }
      const json = await upstream.json();
      if (json.task_id) {
        return { ok: true, providerTaskId: String(json.task_id) };
      }
      return {
        ok: false,
        error: json.base_resp?.status_msg || 'MiniMax 未返回 task_id',
      };
    }

    // 4. Vidu 视频官方
    if (ctx.protocol === 'vidu') {
      const path =
        req.referenceImageUrl && req.endFrameImageUrl
          ? '/start-end2video'
          : req.referenceImageUrl
            ? '/img2video'
            : normalizePath(ctx.extraConfig?.videoSubmitPath || '', '/text2video');
      const images = req.referenceImageUrl
        ? req.endFrameImageUrl
          ? [req.referenceImageUrl, req.endFrameImageUrl]
          : [req.referenceImageUrl]
        : undefined;

      const upstream = await fetch(`${cleanBase}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Token ${ctx.apiKey}`,
        },
        body: JSON.stringify({
          model: req.model || 'viduq1',
          prompt: req.prompt,
          duration: req.durationSec || 5,
          aspect_ratio: req.aspectRatio || '16:9',
          ...(images ? { images } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        const errTxt = await upstream.text().catch(() => '');
        return {
          ok: false,
          error: `Vidu 视频返回 ${upstream.status}: ${errTxt.slice(0, 220) || upstream.statusText}`,
        };
      }
      const json = await upstream.json();
      const taskId = json.task_id || json.id;
      if (!taskId) {
        return { ok: false, error: 'Vidu 接口未返回有效的 task_id' };
      }
      return { ok: true, providerTaskId: String(taskId) };
    }

    // 5. SiliconFlow / OpenAI 兼容 / 中转站通用协议（含多格式 400 自动适配）
    const submitPath = normalizePath(
      ctx.extraConfig?.videoSubmitPath || '',
      ctx.protocol === 'openai' ? '/videos/generations' : '/video/submit'
    );
    const hasCustomCamera = Boolean(
      req.cameraMovement && req.cameraMovement !== 'auto' && req.cameraMovement !== 'static'
    );
    const imageFields = {
      ...(req.referenceImageUrl ? { image: req.referenceImageUrl } : {}),
      ...(req.endFrameImageUrl ? { tail_image: req.endFrameImageUrl } : {}),
    };
    const imageUrlFields = {
      ...(req.referenceImageUrl ? { image_url: req.referenceImageUrl } : {}),
      ...(req.endFrameImageUrl ? { end_image_url: req.endFrameImageUrl } : {}),
    };

    const payloadCandidates: Array<Record<string, unknown>> = [
      // 格式 1：标准 OpenAI / SiliconFlow 精简字段（去除易触发 400 的默认 fps / auto camera_movement）
      {
        model: req.model,
        prompt: req.prompt,
        ...(req.negativePrompt ? { negative_prompt: req.negativePrompt } : {}),
        ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        ...(req.resolution ? { resolution: req.resolution } : {}),
        ...(req.durationSec ? { duration: req.durationSec } : {}),
        ...(hasCustomCamera ? { camera_movement: req.cameraMovement } : {}),
        ...imageFields,
      },
      // 格式 2：Sub2API / Seedance 中转站常用字段（ratio + duration + resolution + image_url）
      {
        model: req.model,
        prompt: req.prompt,
        ...(req.aspectRatio ? { ratio: req.aspectRatio } : {}),
        ...(req.resolution ? { resolution: req.resolution } : {}),
        ...(req.durationSec ? { duration: req.durationSec } : {}),
        ...imageUrlFields,
      },
      // 格式 3：部分网关在 /v1/video/generations 仍接收火山方舟 content 数组格式
      {
        model: req.model,
        content: [
          { type: 'text', text: req.prompt },
          ...(req.referenceImageUrl
            ? [
                {
                  type: 'image_url',
                  image_url: { url: req.referenceImageUrl },
                  ...(req.endFrameImageUrl ? { role: 'first_frame' } : {}),
                },
              ]
            : []),
          ...(req.endFrameImageUrl
            ? [
                {
                  type: 'image_url',
                  image_url: { url: req.endFrameImageUrl },
                  role: 'last_frame',
                },
              ]
            : []),
        ],
        ...(req.aspectRatio ? { ratio: req.aspectRatio } : {}),
        ...(req.resolution ? { resolution: req.resolution } : {}),
        ...(req.durationSec ? { duration: req.durationSec } : {}),
      },
      // 格式 4：最小必填字段（避免任何可选字段被严格网关拦截）
      {
        model: req.model,
        prompt: req.prompt,
        ...imageFields,
      },
    ];

    let upstream: Response | null = null;
    let lastErrTxt = '';
    for (let i = 0; i < payloadCandidates.length; i++) {
      const candidate = payloadCandidates[i];
      const res = await fetch(`${cleanBase}${submitPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ctx.apiKey}`,
        },
        body: JSON.stringify(candidate),
        signal: controller.signal,
      });
      upstream = res;
      if (res.ok) break;
      lastErrTxt = await res.text().catch(() => '');
      // 仅在 400/422 参数校验失败时尝试下一种主流参数结构；401/403/404/429/5xx 直接停止
      if (res.status !== 400 && res.status !== 422) {
        break;
      }
    }
    clearTimeout(timer);

    if (!upstream || !upstream.ok) {
      return {
        ok: false,
        error: `视频供应商返回 ${upstream?.status || 500}: ${lastErrTxt.slice(0, 220) || upstream?.statusText || '请求失败'}`,
      };
    }

    const json = await upstream.json();
    const taskId =
      json.requestId ||
      json.task_id ||
      json.data?.task_id ||
      json.data?.id ||
      json.id;
    if (taskId) {
      return { ok: true, providerTaskId: String(taskId) };
    }
    const directUrl =
      json.video_url ||
      json.url ||
      json.result_urls?.[0] ||
      json.data?.[0]?.url ||
      json.results?.videos?.[0]?.url;
    if (directUrl) {
      return { ok: true, urls: [String(directUrl)] };
    }
    return { ok: false, error: '视频接口未返回有效的任务 ID 或视频地址' };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      error: formatFetchError('调用视频 API', err, cleanBase),
    };
  }
}

export async function pollVideoTaskWithProvider(
  ctx: ProviderConnectionContext,
  providerTaskId: string
): Promise<VideoTaskPollResponse> {
  const cleanBase = ctx.baseUrl.replace(/\/+$/, '');

  try {
    // 1. 可灵 AI 开放平台
    if (ctx.protocol === 'kling') {
      const hasPrefix = providerTaskId.includes('::');
      const [modePrefix, realId] = hasPrefix
        ? providerTaskId.split('::')
        : ['t2v', providerTaskId];
      const routeSegment = modePrefix === 'i2v' ? 'image2video' : 'text2video';
      const token = buildKlingAuthToken(ctx.apiKey);

      const res = await fetch(
        `${cleanBase}/v1/videos/${routeSegment}/${encodeURIComponent(realId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }
      );
      if (!res.ok) return { status: 'processing', progress: 45 };
      const json = await res.json();
      const st = String(json.data?.task_status || '').toLowerCase();
      if (st === 'succeed') {
        const videoUrl = json.data?.task_result?.videos?.[0]?.url;
        return {
          status: 'succeeded',
          progress: 100,
          urls: videoUrl ? [String(videoUrl)] : [],
        };
      }
      if (st === 'failed') {
        return {
          status: 'failed',
          progress: 0,
          error: String(json.data?.task_status_msg || '可灵视频生成失败'),
        };
      }
      return { status: 'processing', progress: st === 'processing' ? 65 : 35 };
    }

    // 2. 火山方舟 / 即梦 Seedance
    if (ctx.protocol === 'volcengine') {
      const res = await fetch(
        `${cleanBase}/contents/generations/tasks/${encodeURIComponent(providerTaskId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${ctx.apiKey}`,
            'Content-Type': 'application/json',
          },
        }
      );
      if (!res.ok) return { status: 'processing', progress: 45 };
      const json = await res.json();
      const st = String(json.status || '').toLowerCase();
      if (st === 'succeeded') {
        const videoUrl = json.content?.video_url;
        return {
          status: 'succeeded',
          progress: 100,
          urls: videoUrl ? [String(videoUrl)] : [],
        };
      }
      if (st === 'failed' || st === 'cancelled') {
        return {
          status: 'failed',
          progress: 0,
          error: String(json.error?.message || '即梦视频生成失败'),
        };
      }
      return { status: 'processing', progress: st === 'running' ? 65 : 35 };
    }

    // 3. MiniMax 海螺视频
    if (ctx.protocol === 'minimax') {
      const res = await fetch(
        `${cleanBase}/query/video_generation?task_id=${encodeURIComponent(providerTaskId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${ctx.apiKey}`,
            'Content-Type': 'application/json',
          },
        }
      );
      if (!res.ok) return { status: 'processing', progress: 45 };
      const json = await res.json();
      const st = String(json.status || '').toLowerCase();
      if (st === 'success') {
        let videoUrl = json.video_url || '';
        if (!videoUrl && json.file_id) {
          const fileRes = await fetch(
            `${cleanBase}/files/retrieve?file_id=${encodeURIComponent(String(json.file_id))}`,
            {
              method: 'GET',
              headers: { Authorization: `Bearer ${ctx.apiKey}` },
            }
          );
          if (fileRes.ok) {
            const fj = await fileRes.json();
            videoUrl = fj.file?.download_url || '';
          }
        }
        return {
          status: 'succeeded',
          progress: 100,
          urls: videoUrl ? [String(videoUrl)] : [],
        };
      }
      if (st === 'fail' || st === 'failed') {
        return {
          status: 'failed',
          progress: 0,
          error: String(json.base_resp?.status_msg || 'MiniMax 视频生成失败'),
        };
      }
      return { status: 'processing', progress: 55 };
    }

    // 4. Vidu 视频官方
    if (ctx.protocol === 'vidu') {
      const res = await fetch(
        `${cleanBase}/tasks/${encodeURIComponent(providerTaskId)}/creations`,
        {
          method: 'GET',
          headers: {
            Authorization: `Token ${ctx.apiKey}`,
            'Content-Type': 'application/json',
          },
        }
      );
      if (!res.ok) return { status: 'processing', progress: 45 };
      const json = await res.json();
      const st = String(json.state || json.status || '').toLowerCase();
      if (st === 'success' || st === 'succeeded') {
        const videoUrl = json.creations?.[0]?.url || json.video_url;
        return {
          status: 'succeeded',
          progress: 100,
          urls: videoUrl ? [String(videoUrl)] : [],
        };
      }
      if (st === 'failed') {
        return { status: 'failed', progress: 0, error: 'Vidu 视频生成失败' };
      }
      return { status: 'processing', progress: 55 };
    }

    // 5. Generic poller (SiliconFlow / OpenAI / Custom)
    const statusTemplate = normalizePath(
      ctx.extraConfig?.videoStatusPath || '',
      ctx.protocol === 'openai' ? '/videos/generations/{taskId}' : '/video/status'
    );
    const isGetById = statusTemplate.includes('{taskId}');
    const finalPath = statusTemplate.replace(
      '{taskId}',
      encodeURIComponent(providerTaskId)
    );
    const url = `${cleanBase}${finalPath}`;

    const res = await fetch(url, {
      method: isGetById ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.apiKey}`,
      },
      ...(isGetById
        ? {}
        : {
            body: JSON.stringify({
              requestId: providerTaskId,
              task_id: providerTaskId,
            }),
          }),
    });

    if (!res.ok) {
      return { status: 'processing', progress: 45 };
    }

    const json = await res.json();
    const rawStatus = String(
      json.status || json.data?.status || json.data?.task_status || ''
    ).toLowerCase();

    if (
      rawStatus === 'succeed' ||
      rawStatus === 'succeeded' ||
      rawStatus === 'success' ||
      rawStatus === 'completed' ||
      rawStatus === 'done' ||
      rawStatus === 'finished'
    ) {
      const urls: string[] = [];
      const foundUrl =
        json.results?.videos?.[0]?.url ||
        json.result_urls?.[0] ||
        json.video_url ||
        json.url ||
        json.output?.video_url ||
        json.output?.url ||
        json.result?.video_url ||
        json.data?.video_url ||
        json.data?.url ||
        json.data?.output?.video_url ||
        json.data?.[0]?.url ||
        json.content?.video_url ||
        json.data?.task_result?.videos?.[0]?.url;
      if (foundUrl) urls.push(String(foundUrl));
      return { status: 'succeeded', progress: 100, urls };
    }

    if (
      rawStatus === 'failed' ||
      rawStatus === 'fail' ||
      rawStatus === 'error' ||
      rawStatus === 'cancelled' ||
      rawStatus === 'canceled'
    ) {
      return {
        status: 'failed',
        progress: 0,
        error: String(
          json.reason ||
            (typeof json.error === 'string' ? json.error : json.error?.message) ||
            json.message ||
            '上游视频渲染失败'
        ),
      };
    }

    return {
      status: 'processing',
      progress: Number(json.progress || 55),
    };
  } catch {
    return { status: 'processing', progress: 50 };
  }
}
