'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Cpu,
  FileText,
  Film,
  ImagePlus,
  Link2,
  Loader2,
  Maximize2,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  ApiConfigPublic,
  CanvasNodeData,
  LlmFissionMode,
  Product,
} from '@/lib/types';
import type { WorkflowNode } from './custom-nodes';

export interface CanvasReferenceItem {
  id: string;
  sourceNodeId?: string;
  label: string;
  url: string;
  kind?: 'image' | 'video' | 'text';
  isLocal?: boolean;
}

interface ModelOptionItem {
  id: string;
  configId: string;
  model: string;
  title: string;
  subtitle: string;
  badge: string;
  badgeStyle: string;
  eta: string;
}

const IMAGE_SHOWCASE_MODELS: Omit<ModelOptionItem, 'id'>[] = [
  {
    configId: '',
    model: 'Seedream-3.0-Demo',
    title: 'Seedream 3.0 电影质感',
    subtitle: '真实质感生图，擅长多图融合、角色一致性与光影（内置演示）',
    badge: '内置体验',
    badgeStyle: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
    eta: '15s',
  },
  {
    configId: '',
    model: 'FLUX.1-Pro-Demo',
    title: 'FLUX.1 Pro 商业视觉',
    subtitle: '高细节构图与多参考图合成渲染（内置演示）',
    badge: '内置体验',
    badgeStyle: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
    eta: '20s',
  },
  {
    configId: '',
    model: 'Kolors-Anime-Demo',
    title: 'Kolors 漫剧二次元',
    subtitle: '国风漫剧、赛璐璐动漫分镜生图（内置演示）',
    badge: '内置体验',
    badgeStyle: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
    eta: '12s',
  },
];

const VIDEO_SHOWCASE_MODELS: Omit<ModelOptionItem, 'id'>[] = [
  {
    configId: '',
    model: 'Wan2.1-I2V-Demo',
    title: 'Wan 2.1 图生视频 Pro',
    subtitle: '流畅角色动作与首尾帧电影级运镜（内置演示）',
    badge: '内置体验',
    badgeStyle: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
    eta: '25s',
  },
  {
    configId: '',
    model: 'Kling-1.6-Demo',
    title: 'Kling Video 1.6 灵动成片',
    subtitle: '大幅度动态演进与首帧高保真还原（内置演示）',
    badge: '内置体验',
    badgeStyle: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    eta: '30s',
  },
];

const TEXT_SHOWCASE_MODELS: Omit<ModelOptionItem, 'id'>[] = [
  {
    configId: '',
    model: 'DeepSeek-Script-Demo',
    title: '内置编剧导演引擎',
    subtitle: '支持原创短剧剧本、分镜拆解与带货口播（内置演示）',
    badge: '内置体验',
    badgeStyle: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
    eta: '5s',
  },
];

const IMAGE_COMPOSITION_CHIPS = [
  '电影级特写构图',
  '黄金分割中景',
  '中心对称大远景',
  '赛博霓虹逆光',
  '国风漫剧厚涂感',
  '柔光高级商业棚拍',
];

const VIDEO_CAMERA_CHIPS = [
  { key: 'push_in', label: '镜头推进', prompt: '镜头缓慢向前推进聚焦主体' },
  { key: 'orbit', label: '环绕运镜', prompt: '360度平滑环绕主体运镜' },
  { key: 'pan_right', label: '横向平移', prompt: '电影感平滑横向摇镜' },
  { key: 'static', label: '固定微动', prompt: '固定机位，光影与发丝自然飘动' },
  { key: 'pull_out', label: '拉远揭示', prompt: '从局部特写平稳拉远展现全景' },
];

const SCRIPT_INSPIRATIONS = [
  '现代都市反转爽剧：女主在高端拍卖会亮出隐藏设计师身份，3个高张力镜头，台词紧凑有反转',
  '古风奇幻漫剧：竹林夜雨中黑衣侠客拔剑迎敌，刀光映亮竹叶水珠，电影感分镜脚本',
  '高颜值夏日防晒衣创意大片：海边逆光慢跑+冰感面料微距水珠测试+高转化口播钩子',
];

interface FloatingNodeComposerProps {
  node: WorkflowNode | null;
  workspaceId: string;
  apiConfigs: ApiConfigPublic[];
  products: Product[];
  upstreamReferences: CanvasReferenceItem[];
  allCanvasNodes: WorkflowNode[];
  isRunningAll: boolean;
  onUpdateData: (
    nodeId: string,
    patch: Partial<CanvasNodeData>,
    markDownstreamStale?: boolean
  ) => void;
  onRunNode: (nodeId: string) => void;
  onFanOutShots: (nodeId: string) => void;
  onConnectNode: (sourceNodeId: string, targetNodeId: string) => void;
  onDisconnectNode: (sourceNodeId: string, targetNodeId: string) => void;
  onOpenInspector: () => void;
}

export function FloatingNodeComposer({
  node,
  workspaceId,
  apiConfigs,
  products,
  upstreamReferences,
  allCanvasNodes,
  isRunningAll,
  onUpdateData,
  onRunNode,
  onFanOutShots,
  onConnectNode,
  onDisconnectNode,
  onOpenInspector,
}: FloatingNodeComposerProps) {
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [specPopoverOpen, setSpecPopoverOpen] = useState(false);
  const [compOpen, setCompOpen] = useState(false);
  const [refPickerOpen, setRefPickerOpen] = useState(false);
  const [uploadingRef, setUploadingRef] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setModelPopoverOpen(false);
    setSpecPopoverOpen(false);
    setCompOpen(false);
    setRefPickerOpen(false);
  }, [node?.id]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setModelPopoverOpen(false);
        setSpecPopoverOpen(false);
        setCompOpen(false);
        setRefPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, []);

  const kind = node?.type || '';
  const data = node?.data;

  // Strict category-isolated model list
  const modelOptions = useMemo<ModelOptionItem[]>(() => {
    if (!kind) return [];
    const list: ModelOptionItem[] = [];

    if (kind === 'imageGen') {
      const cfgs = apiConfigs.filter(
        (c) => c.is_active && c.api_type === 'image' && (c.image_models || []).length > 0
      );
      for (const c of cfgs) {
        for (const m of c.image_models) {
          list.push({
            id: `${c.id}::${m}`,
            configId: c.id,
            model: m,
            title: m,
            subtitle: `${c.display_name} · 已接入专属图片 API`,
            badge: c.is_default ? '默认' : '已接入',
            badgeStyle: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
            eta: '15s',
          });
        }
      }
      for (const demo of IMAGE_SHOWCASE_MODELS) {
        list.push({ id: `demo::${demo.model}`, ...demo });
      }
    } else if (kind === 'videoGen') {
      const cfgs = apiConfigs.filter(
        (c) => c.is_active && c.api_type === 'video' && (c.video_models || []).length > 0
      );
      for (const c of cfgs) {
        for (const m of c.video_models) {
          list.push({
            id: `${c.id}::${m}`,
            configId: c.id,
            model: m,
            title: m,
            subtitle: `${c.display_name} · 已接入专属视频 API`,
            badge: c.is_default ? '默认' : '已接入',
            badgeStyle: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
            eta: '30s',
          });
        }
      }
      for (const demo of VIDEO_SHOWCASE_MODELS) {
        list.push({ id: `demo::${demo.model}`, ...demo });
      }
    } else if (kind === 'llmFission' || kind === 'storyboard') {
      const cfgs = apiConfigs.filter(
        (c) => c.is_active && c.api_type === 'text' && (c.models || []).length > 0
      );
      for (const c of cfgs) {
        for (const m of c.models) {
          list.push({
            id: `${c.id}::${m}`,
            configId: c.id,
            model: m,
            title: m,
            subtitle: `${c.display_name} · 已接入文本大模型`,
            badge: c.is_default ? '默认' : '已接入',
            badgeStyle: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
            eta: '5s',
          });
        }
      }
      for (const demo of TEXT_SHOWCASE_MODELS) {
        list.push({ id: `demo::${demo.model}`, ...demo });
      }
    }
    return list;
  }, [kind, apiConfigs]);

  // Combine upstream wired references + local uploaded references
  const combinedRefs = useMemo<CanvasReferenceItem[]>(() => {
    const out: CanvasReferenceItem[] = [...upstreamReferences];
    const seenUrls = new Set(upstreamReferences.map((r) => r.url).filter(Boolean));
    const localUrls = Array.from(
      new Set(
        [
          ...(data?.referenceImageUrls || []),
          ...(data?.referenceImageUrl ? [data.referenceImageUrl] : []),
        ].filter(Boolean)
      )
    );
    localUrls.forEach((url, idx) => {
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        out.push({
          id: `local-ref-${idx}-${url.slice(-10)}`,
          label: `本地图 ${idx + 1}`,
          url,
          kind: 'image',
          isLocal: true,
        });
      }
    });
    return out;
  }, [upstreamReferences, data?.referenceImageUrls, data?.referenceImageUrl]);

  const connectedSourceIds = useMemo(
    () =>
      new Set(
        upstreamReferences
          .map((r) => r.sourceNodeId)
          .filter((x): x is string => Boolean(x))
      ),
    [upstreamReferences]
  );

  const linkableCanvasNodes = useMemo(() => {
    if (!node) return [];
    return allCanvasNodes.filter(
      (n) => n.id !== node.id && !connectedSourceIds.has(n.id)
    );
  }, [allCanvasNodes, node, connectedSourceIds]);

  if (!node || !data) return null;

  const isGenerative =
    kind === 'imageGen' ||
    kind === 'videoGen' ||
    kind === 'llmFission' ||
    kind === 'storyboard' ||
    kind === 'textNote';

  if (!isGenerative) return null;

  const activeModelOption =
    modelOptions.find(
      (o) =>
        (data.configId && o.configId === data.configId && o.model === data.model) ||
        (!data.configId && o.model === data.model)
    ) || modelOptions[0];

  const promptValue =
    kind === 'imageGen' || kind === 'videoGen'
      ? data.promptOverride || ''
      : kind === 'textNote'
        ? data.noteText || ''
        : data.instruction || '';

  const handlePromptChange = (val: string) => {
    if (kind === 'imageGen' || kind === 'videoGen') {
      onUpdateData(node.id, { promptOverride: val });
    } else if (kind === 'textNote') {
      onUpdateData(node.id, { noteText: val, status: 'done' }, true);
    } else {
      onUpdateData(node.id, { instruction: val });
    }
  };

  const handleUploadReference = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingRef(true);
    try {
      const existing = Array.from(
        new Set(
          [
            ...(data.referenceImageUrls || []),
            ...(data.referenceImageUrl ? [data.referenceImageUrl] : []),
          ].filter(Boolean)
        )
      );

      const added: string[] = [];
      for (const file of files.slice(0, 6 - existing.length)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('workspaceId', workspaceId);
        fd.append('folder', 'canvas-ref');
        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        const d = await res.json();
        if (res.ok && d.url) {
          added.push(d.url);
        }
      }

      if (added.length === 0) {
        toast.error('上传参考图失败');
        return;
      }

      const nextList = [...existing, ...added].slice(0, 6);
      onUpdateData(node.id, {
        referenceImageUrls: nextList,
        referenceImageUrl: nextList[0] || '',
        mediaMode:
          kind === 'videoGen'
            ? nextList.length + upstreamReferences.length >= 2
              ? 'first_last_frame'
              : 'i2v'
            : 'i2i',
      });
      toast.success(`已添加 ${added.length} 张参考图（当前共 ${nextList.length} 张本地图）`);
    } catch {
      toast.error('参考图上传失败');
    } finally {
      setUploadingRef(false);
      e.target.value = '';
    }
  };

  const handleRemoveRef = (ref: CanvasReferenceItem) => {
    if (ref.sourceNodeId) {
      onDisconnectNode(ref.sourceNodeId, node.id);
      toast.info(`已取消引用「${ref.label}」`);
    } else if (ref.isLocal) {
      const nextList = (data.referenceImageUrls || []).filter((u) => u !== ref.url);
      const nextSingle =
        data.referenceImageUrl === ref.url
          ? nextList[0] || ''
          : data.referenceImageUrl || '';
      onUpdateData(node.id, {
        referenceImageUrls: nextList,
        referenceImageUrl: nextSingle,
      });
    }
  };

  const handleInsertRefMention = (tag: string) => {
    const next = promptValue ? `${promptValue.trimEnd()} ${tag} ` : `${tag} `;
    handlePromptChange(next);
  };

  const mediaRefCount = combinedRefs.filter((r) => Boolean(r.url)).length;
  const aspectRatio = data.aspectRatio || '16:9';
  const resLabel =
    data.resolution === '1920x1080' ||
    data.resolution === '1080x1920' ||
    data.resolution === '1080p'
      ? '2K'
      : '1K';

  const settingsHref =
    kind === 'imageGen'
      ? '/settings/api?tab=image'
      : kind === 'videoGen'
        ? '/settings/api?tab=video'
        : '/settings/api?tab=text';

  return (
    <div
      ref={wrapperRef}
      className="pointer-events-auto absolute bottom-8 left-1/2 z-30 w-[720px] max-w-[calc(100%-28px)] -translate-x-1/2 animate-in fade-in slide-in-from-bottom-3 duration-150"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleUploadReference}
      />

      {/* Top Multi-Reference & Action Chips Row */}
      <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
        {/* Render all wired & local reference chips */}
        {combinedRefs.map((ref, idx) => {
          const mediaRefs = combinedRefs.filter((r) => Boolean(r.url));
          const mediaIdx = ref.url ? mediaRefs.findIndex((r) => r.id === ref.id) : -1;
          const tagLabel =
            kind === 'videoGen' && ref.url && mediaRefs.length >= 2
              ? mediaIdx === 0
                ? '首帧'
                : mediaIdx === 1
                  ? '尾帧'
                  : `参考${mediaIdx + 1}`
              : ref.url
                ? `图${mediaIdx + 1}`
                : `文本${idx + 1}`;
          const mentionToken = ref.url ? `@图${mediaIdx + 1}` : `@${ref.label}`;

          return (
            <div
              key={ref.id}
              className="group/chip inline-flex items-center gap-1.5 rounded-2xl border border-sky-400/30 bg-[#1e1e26]/95 pl-1.5 pr-2 py-1 text-xs text-zinc-100 shadow-lg backdrop-blur"
            >
              <button
                type="button"
                onClick={() => handleInsertRefMention(mentionToken)}
                title={`点击将 ${mentionToken} 插入提示词中引用`}
                className="inline-flex items-center gap-1.5 hover:text-sky-300 transition-colors"
              >
                {ref.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={ref.url}
                    alt={ref.label}
                    className="h-6 w-6 rounded-lg object-cover border border-white/15 shrink-0"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300 shrink-0">
                    <FileText className="h-3.5 w-3.5" />
                  </span>
                )}
                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                  {tagLabel}
                </span>
                <span className="max-w-[96px] truncate text-[11px] text-zinc-200">
                  {ref.label}
                </span>
              </button>

              {(ref.sourceNodeId || ref.isLocal) && (
                <button
                  type="button"
                  onClick={() => handleRemoveRef(ref)}
                  title="移除此引用"
                  className="rounded-full p-0.5 text-zinc-400 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        {/* Upload local reference images (supports multiple!) */}
        {(kind === 'imageGen' || kind === 'videoGen') && (
          <button
            type="button"
            disabled={uploadingRef}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-white/12 bg-[#1e1e24]/90 px-3 py-1.5 text-xs text-zinc-300 shadow-lg backdrop-blur hover:border-white/25 hover:text-white transition-colors"
          >
            {uploadingRef ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5 text-sky-400" />
            )}
            <span>{combinedRefs.length > 0 ? '+ 加参考图' : '添加参考图'}</span>
          </button>
        )}

        {/* 1-Click Reference Any Other Node on Canvas (Draws wire + adds ref chip!) */}
        {kind !== 'textNote' && linkableCanvasNodes.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setRefPickerOpen((v) => !v);
              setModelPopoverOpen(false);
              setSpecPopoverOpen(false);
              setCompOpen(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs shadow-lg backdrop-blur transition-colors ${
              refPickerOpen
                ? 'border-sky-400/60 bg-sky-500/20 text-white'
                : 'border-white/12 bg-[#1e1e24]/90 text-zinc-300 hover:border-white/25 hover:text-white'
            }`}
          >
            <Link2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>引用画布节点</span>
          </button>
        )}

        {(kind === 'imageGen' || kind === 'videoGen') && (
          <button
            type="button"
            onClick={() => {
              setCompOpen((v) => !v);
              setModelPopoverOpen(false);
              setSpecPopoverOpen(false);
              setRefPickerOpen(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs shadow-lg backdrop-blur transition-colors ${
              compOpen
                ? 'border-indigo-400/60 bg-indigo-500/20 text-white'
                : 'border-white/12 bg-[#1e1e24]/90 text-zinc-300 hover:border-white/25 hover:text-white'
            }`}
          >
            <Camera className="h-3.5 w-3.5 text-indigo-400" />
            <span>{kind === 'videoGen' ? '镜头运动' : '构图光影'}</span>
          </button>
        )}

        {kind === 'llmFission' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['original_script', '原创漫剧剧本'],
                ['short_video', '短视频口播'],
                ['hooks', '黄金3秒钩子'],
                ['seeding_post', '种草图文'],
                ['live_script', '直播话术'],
              ] as [LlmFissionMode, string][]
            ).map(([mKey, mLabel]) => {
              const active = (data.fissionMode || 'original_script') === mKey;
              return (
                <button
                  key={mKey}
                  type="button"
                  onClick={() => onUpdateData(node.id, { fissionMode: mKey })}
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition-all ${
                    active
                      ? 'border-violet-400/60 bg-violet-500/25 text-white font-medium'
                      : 'border-white/10 bg-[#1e1e24]/90 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {mLabel}
                </button>
              );
            })}
          </div>
        )}

        {kind === 'storyboard' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {[2, 3, 4, 6].map((cnt) => {
              const active = (data.shotCount || 3) === cnt;
              return (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => onUpdateData(node.id, { shotCount: cnt })}
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition-all ${
                    active
                      ? 'border-amber-400/60 bg-amber-500/25 text-amber-100 font-medium'
                      : 'border-white/10 bg-[#1e1e24]/90 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {cnt} 镜
                </button>
              );
            })}
            {(data.shots?.length || 0) > 0 && (
              <button
                type="button"
                onClick={() => onFanOutShots(node.id)}
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/20 px-3 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/30"
              >
                <Zap className="h-3 w-3" />
                展开为图片节点
              </button>
            )}
          </div>
        )}
      </div>

      {/* Canvas Node Reference Picker Popover */}
      {refPickerOpen && linkableCanvasNodes.length > 0 && (
        <div className="mb-2 max-h-[260px] w-[360px] max-w-full overflow-y-auto rounded-3xl border border-white/12 bg-[#1d1d23]/98 p-2 shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl space-y-1">
          <div className="px-3 py-1.5 text-[11px] font-medium text-zinc-400">
            选择画布上的其他节点建立连线并引用：
          </div>
          {linkableCanvasNodes.map((cand) => {
            const thumb =
              cand.data.assetFileUrl ||
              cand.data.resultUrls?.[cand.data.selectedResultIndex ?? 0] ||
              cand.data.resultUrl ||
              '';
            return (
              <button
                key={cand.id}
                type="button"
                onClick={() => {
                  onConnectNode(cand.id, node.id);
                  setRefPickerOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/[0.08] transition-colors"
              >
                {thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumb}
                    alt={cand.data.label}
                    className="h-8 w-8 rounded-lg object-cover border border-white/15 shrink-0"
                  />
                ) : (
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.07] text-zinc-400 shrink-0">
                    <Link2 className="h-3.5 w-3.5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-zinc-100">
                    {cand.data.label}
                  </div>
                  <div className="truncate text-[10px] text-zinc-500">
                    {thumb ? '包含图片/视频素材' : cand.type}
                  </div>
                </div>
                <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] text-sky-300">
                  + 引用
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Composition / Camera Preset Strip Popover */}
      {compOpen && (kind === 'imageGen' || kind === 'videoGen') && (
        <div className="mb-2 flex flex-wrap gap-1.5 rounded-2xl border border-white/12 bg-[#1f1f26]/98 p-2.5 shadow-2xl backdrop-blur-xl">
          {kind === 'imageGen'
            ? IMAGE_COMPOSITION_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    const next = promptValue.includes(chip)
                      ? promptValue
                      : promptValue
                        ? `${promptValue}，${chip}`
                        : chip;
                    handlePromptChange(next);
                    setCompOpen(false);
                  }}
                  className="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/12"
                >
                  + {chip}
                </button>
              ))
            : VIDEO_CAMERA_CHIPS.map((cam) => (
                <button
                  key={cam.key}
                  type="button"
                  onClick={() => {
                    const next = promptValue
                      ? `${promptValue}，${cam.prompt}`
                      : cam.prompt;
                    onUpdateData(node.id, {
                      cameraMovement: cam.key,
                      promptOverride: next,
                    });
                    setCompOpen(false);
                  }}
                  className={`rounded-xl border px-2.5 py-1 text-xs transition-colors ${
                    data.cameraMovement === cam.key
                      ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                      : 'border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/12'
                  }`}
                >
                  🎥 {cam.label}
                </button>
              ))}
        </div>
      )}

      {/* Rich Dark Model Selector Popover */}
      {modelPopoverOpen && modelOptions.length > 0 && (
        <div className="mb-2 max-h-[340px] w-[360px] max-w-full overflow-y-auto rounded-3xl border border-white/12 bg-[#1d1d23]/98 p-2 shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl space-y-1">
          {modelOptions.map((opt) => {
            const isSelected = activeModelOption?.id === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  onUpdateData(node.id, {
                    configId: opt.configId,
                    model: opt.model,
                  });
                  setModelPopoverOpen(false);
                }}
                className={`flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors ${
                  isSelected
                    ? 'bg-white/[0.11] text-white'
                    : 'text-zinc-200 hover:bg-white/[0.06]'
                }`}
              >
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-zinc-200">
                  {kind === 'videoGen' ? (
                    <Film className="h-4 w-4" />
                  ) : kind === 'imageGen' ? (
                    <Sparkles className="h-4 w-4" />
                  ) : (
                    <Cpu className="h-4 w-4" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-xs font-semibold">
                        {opt.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-md border px-1.5 py-0.2 text-[10px] font-medium ${opt.badgeStyle}`}
                      >
                        {opt.badge}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-zinc-400">
                      {opt.eta}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-400">
                    {opt.subtitle}
                  </p>
                </div>

                {isSelected && (
                  <Check className="mt-2 h-4 w-4 shrink-0 text-emerald-400" />
                )}
              </button>
            );
          })}

          <div className="border-t border-white/10 pt-1.5 px-2 pb-1 flex items-center justify-between">
            <span className="text-[11px] text-zinc-500">支持接入任意兼容模型</span>
            <Link
              href={settingsHref}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
            >
              <Plus className="h-3 w-3" />
              去配置专属 API
            </Link>
          </div>
        </div>
      )}

      {/* Compact Specs Popover */}
      {specPopoverOpen &&
        (kind === 'imageGen' || kind === 'videoGen' || kind === 'storyboard') && (
          <div className="mb-2 w-[340px] max-w-full rounded-3xl border border-white/12 bg-[#1d1d23]/98 p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl space-y-3.5 text-xs">
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-zinc-400">画面比例</div>
              <div className="grid grid-cols-5 gap-1.5">
                {['16:9', '9:16', '1:1', '3:4', '4:3'].map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => onUpdateData(node.id, { aspectRatio: ratio }, true)}
                    className={`rounded-xl border py-1.5 text-[11px] font-medium transition-colors ${
                      aspectRatio === ratio
                        ? 'border-white bg-white text-black'
                        : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            {kind === 'imageGen' && (
              <>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-400">
                    画质清晰度
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { label: '标准 1K', val: '1024x1024' },
                      { label: '高清 2K', val: '1920x1080' },
                    ].map((r) => (
                      <button
                        key={r.val}
                        type="button"
                        onClick={() => onUpdateData(node.id, { resolution: r.val })}
                        className={`rounded-xl border py-1.5 text-[11px] font-medium ${
                          (data.resolution || '1024x1024') === r.val
                            ? 'border-white bg-white text-black'
                            : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-400">
                    生成张数
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => onUpdateData(node.id, { batchCount: cnt })}
                        className={`rounded-xl border py-1.5 text-[11px] font-medium ${
                          (data.batchCount || 1) === cnt
                            ? 'border-white bg-white text-black'
                            : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {cnt}张
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {kind === 'videoGen' && (
              <>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-400">
                    生成模式
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { label: '图生视频', val: 'i2v' as const },
                      { label: '首尾帧', val: 'first_last_frame' as const },
                      { label: '文生视频', val: 't2v' as const },
                    ].map((m) => (
                      <button
                        key={m.val}
                        type="button"
                        onClick={() => onUpdateData(node.id, { mediaMode: m.val })}
                        className={`rounded-xl border py-1.5 text-[11px] font-medium ${
                          (data.mediaMode || 'i2v') === m.val
                            ? 'border-white bg-white text-black'
                            : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-400">
                    视频时长
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[5, 8, 10].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onUpdateData(node.id, { durationSec: sec })}
                        className={`rounded-xl border py-1.5 text-[11px] font-medium ${
                          (data.durationSec || 5) === sec
                            ? 'border-white bg-white text-black'
                            : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {sec} 秒
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

      {/* Main Dark Floating Prompt Box */}
      <div className="rounded-[26px] border border-white/12 bg-[#1c1c22]/95 p-3.5 shadow-[0_24px_80px_rgba(0,0,0,0.85)] backdrop-blur-2xl">
        <div className="flex items-start gap-2">
          <textarea
            rows={3}
            value={promptValue}
            onChange={(e) => handlePromptChange(e.target.value)}
            onKeyDown={(e) => {
              if (
                (e.ctrlKey || e.metaKey) &&
                e.key === 'Enter' &&
                kind !== 'textNote'
              ) {
                e.preventDefault();
                onRunNode(node.id);
              }
            }}
            placeholder={
              kind === 'imageGen'
                ? mediaRefCount >= 2
                  ? '已引用多个素材！输入融合指令（点击上方 图1/图2 标签可插入 @图1、@图2）...'
                  : '描述画面主体、场景、构图与光影细节（留空可自动继承上游内容）...'
                : kind === 'videoGen'
                  ? mediaRefCount >= 2
                    ? '已引用首尾帧两张参考图！描述从 @图1 到 @图2 的运镜过渡效果...'
                    : '描述主体动作与镜头运动方式（自动结合上游参考图生成视频）...'
                  : kind === 'storyboard'
                    ? '补充导演拆解要求（如：国风动漫风格、强情绪特写切换）...'
                    : kind === 'textNote'
                      ? '输入自由提示词或剧情备注...'
                      : '输入故事世界观、人物冲突或产品核心卖点，按 Ctrl+Enter 生成原创剧本...'
            }
            className="w-full resize-none bg-transparent px-1 py-0.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 outline-none"
          />

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const sample =
                  SCRIPT_INSPIRATIONS[
                    Math.floor(Math.random() * SCRIPT_INSPIRATIONS.length)
                  ];
                handlePromptChange(sample);
                toast.info('已填入一条创作灵感提示词');
              }}
              title="随机填入创作灵感词"
              className="flex h-7 w-7 items-center justify-center rounded-xl bg-white/[0.06] text-zinc-400 hover:bg-white/12 hover:text-white transition-colors"
            >
              <Clapperboard className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenInspector}
              title="展开完整节点参数面板"
              className="flex h-7 w-7 items-center justify-center rounded-xl bg-white/[0.06] text-zinc-400 hover:bg-white/12 hover:text-white transition-colors"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Bottom Control Bar */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {modelOptions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setModelPopoverOpen((v) => !v);
                  setSpecPopoverOpen(false);
                  setCompOpen(false);
                  setRefPickerOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.11] transition-colors"
              >
                <Wand2 className="h-3.5 w-3.5 text-sky-400" />
                <span className="max-w-[160px] truncate">
                  {activeModelOption?.title || '选择模型'}
                </span>
                {modelPopoverOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            )}

            {(kind === 'imageGen' ||
              kind === 'videoGen' ||
              kind === 'storyboard') && (
              <button
                type="button"
                onClick={() => {
                  setSpecPopoverOpen((v) => !v);
                  setModelPopoverOpen(false);
                  setCompOpen(false);
                  setRefPickerOpen(false);
                }}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.09] hover:text-white transition-colors"
              >
                <span>{aspectRatio}</span>
                {kind === 'imageGen' && (
                  <>
                    <span className="text-zinc-600">|</span>
                    <span>{resLabel}</span>
                    <span className="text-zinc-600">|</span>
                    <span>{data.batchCount || 1}张</span>
                  </>
                )}
                {kind === 'videoGen' && (
                  <>
                    <span className="text-zinc-600">|</span>
                    <span>{data.durationSec || 5}秒</span>
                  </>
                )}
                <ChevronDown className="h-3 w-3 text-zinc-500" />
              </button>
            )}

            {kind === 'llmFission' && products.length > 0 && (
              <select
                value={data.productId || ''}
                onChange={(e) => onUpdateData(node.id, { productId: e.target.value })}
                className="rounded-full border border-white/10 bg-[#25252d] px-3 py-1.5 text-xs text-zinc-300 outline-none"
              >
                <option value="">不关联产品（纯原创剧情）</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    关联产品：{p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenInspector}
              title="高级参数设置"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/[0.08] hover:text-white transition-colors"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            {kind !== 'textNote' && (
              <button
                type="button"
                disabled={isRunningAll || data.status === 'running'}
                onClick={() => onRunNode(node.id)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-black shadow-lg hover:bg-zinc-200 disabled:opacity-40 transition-all"
              >
                {data.status === 'running' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    生成中
                  </>
                ) : (
                  <>
                    <Zap className="h-3.5 w-3.5 fill-current" />
                    {mediaRefCount >= 2 ? '融合生成' : '生成'}
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
