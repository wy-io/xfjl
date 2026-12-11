'use client';

import React, { useRef, useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  Eye,
  FileImage,
  FileText,
  Film,
  FolderPlus,
  GitBranch,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Mountain,
  Package,
  PauseCircle,
  Play,
  Plus,
  ScrollText,
  Sparkles,
  StickyNote,
  Sun,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCanvasActions } from './canvas-context';
import type { CanvasNodeData, CanvasNodeStatus } from '@/lib/types';
import { copyToClipboard } from '@/lib/utils';

export type WorkflowNode = Node<CanvasNodeData>;

const STATUS_DOT: Record<
  CanvasNodeStatus,
  { label: string; badgeClass: string; icon?: React.ComponentType<{ className?: string }> }
> = {
  idle: {
    label: '',
    badgeClass: 'text-zinc-500',
  },
  running: {
    label: '生成中',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    icon: Loader2,
  },
  done: {
    label: '已就绪',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: CheckCircle2,
  },
  stale: {
    label: '待同步',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    icon: AlertCircle,
  },
  paused: {
    label: '已暂停',
    badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    icon: PauseCircle,
  },
  error: {
    label: '失败',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: AlertCircle,
  },
};

function getFrameWidthClass(aspectRatio?: string): string {
  if (aspectRatio === '9:16' || aspectRatio === '3:4') return 'w-[270px]';
  if (aspectRatio === '1:1') return 'w-[310px]';
  return 'w-[380px]';
}

function getAspectStageClass(aspectRatio?: string): string {
  if (aspectRatio === '9:16') return 'aspect-[9/15]';
  if (aspectRatio === '3:4') return 'aspect-[3/4]';
  if (aspectRatio === '1:1') return 'aspect-square';
  if (aspectRatio === '4:3') return 'aspect-[4/3]';
  return 'aspect-video';
}

function StudioNodeShell({
  id,
  data,
  selected,
  widthClass = 'w-[350px]',
  icon: Icon,
  canRun = true,
  canArchive = false,
  children,
}: {
  id: string;
  data: CanvasNodeData;
  selected?: boolean;
  widthClass?: string;
  icon: React.ComponentType<{ className?: string }>;
  canRun?: boolean;
  canArchive?: boolean;
  children: React.ReactNode;
}) {
  const {
    runSingleNode,
    deleteNode,
    duplicateNode,
    openQuickAddFromNode,
    archiveSingleNode,
    isRunningAll,
  } = useCanvasActions();

  const status = data.status || 'idle';
  const statusMeta = STATUS_DOT[status];
  const StatusIcon = statusMeta.icon;

  return (
    <div className={`group relative ${widthClass} select-none`}>
      {/* Floating Top Header Outside Frame */}
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span className="truncate text-xs font-medium text-zinc-300">
            {data.label}
          </span>
          {status !== 'idle' && statusMeta.label && (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${statusMeta.badgeClass}`}
            >
              {StatusIcon && (
                <StatusIcon
                  className={`h-2.5 w-2.5 ${
                    status === 'running' ? 'animate-spin' : ''
                  }`}
                />
              )}
              {status === 'running' && data.progress
                ? `${data.progress}%`
                : statusMeta.label}
            </span>
          )}
        </div>

        {/* Hover / Selected Micro Toolbar */}
        <div
          className={`nodrag flex items-center gap-0.5 rounded-full border border-white/10 bg-[#1c1c22]/95 px-1 py-0.5 backdrop-blur transition-opacity ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {canRun && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                runSingleNode(id);
              }}
              disabled={isRunningAll || status === 'running'}
              title="运行节点"
              className="rounded-full p-1 text-zinc-300 hover:bg-white/10 hover:text-white disabled:opacity-40"
            >
              <Play className="h-3 w-3 fill-current" />
            </button>
          )}

          {canArchive && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                archiveSingleNode(id);
              }}
              title="存入云端素材库"
              className="rounded-full p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <FolderPlus className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              duplicateNode(id);
            }}
            title="复制节点"
            className="rounded-full p-1 text-zinc-300 hover:bg-white/10 hover:text-white"
          >
            <Copy className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteNode(id);
            }}
            disabled={isRunningAll}
            title="删除节点"
            className="rounded-full p-1 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-400 disabled:opacity-40"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Main Dark Studio Visual Card */}
      <div
        className={`relative overflow-hidden rounded-[22px] border bg-[#18181d] text-zinc-100 transition-all duration-200 ${
          selected
            ? 'border-white/85 shadow-[0_0_0_1px_rgba(255,255,255,0.28),0_24px_64px_rgba(0,0,0,0.75)]'
            : 'border-white/12 shadow-[0_14px_40px_rgba(0,0,0,0.55)] hover:border-white/30'
        }`}
      >
        {children}

        {data.errorMessage && (
          <div className="border-t border-rose-500/25 bg-rose-950/60 px-3 py-2 text-[11px] text-rose-200 leading-relaxed">
            {data.errorMessage}
          </div>
        )}
      </div>

      {/* 4-Side Universal Glowing Magnetic Ports (Loose Connection Mode: drag ANY port to ANY node!) */}
      <Handle
        type="target"
        id="left"
        position={Position.Left}
        title="拖出或拖入连线（左端口）"
        className="!-left-2.5 !top-[54%] !h-4 !w-4 !rounded-full !border-2 !border-sky-300/85 !bg-[#18181d] !shadow-[0_0_12px_rgba(56,189,248,0.45)] transition-all hover:!scale-125 hover:!border-white hover:!bg-sky-400 cursor-crosshair"
      />
      <Handle
        type="source"
        id="right"
        position={Position.Right}
        title="按住拖出连线，直接拖到目标节点卡片上即可自动吸附"
        className="!-right-2.5 !top-[54%] !h-4 !w-4 !rounded-full !border-2 !border-sky-300/85 !bg-[#18181d] !shadow-[0_0_12px_rgba(56,189,248,0.45)] transition-all hover:!scale-125 hover:!border-white hover:!bg-sky-400 cursor-crosshair"
      />
      <Handle
        type="target"
        id="top"
        position={Position.Top}
        title="上下节点竖向连线端口（上）"
        className="!top-5 !left-1/2 !-translate-x-1/2 !h-3.5 !w-3.5 !rounded-full !border-2 !border-sky-300/75 !bg-[#18181d] !opacity-0 group-hover:!opacity-100 !shadow-[0_0_10px_rgba(56,189,248,0.45)] transition-all hover:!scale-125 hover:!opacity-100 hover:!border-white hover:!bg-sky-400 cursor-crosshair"
      />
      <Handle
        type="source"
        id="bottom"
        position={Position.Bottom}
        title="上下节点竖向连线端口（下）"
        className="!-bottom-2 !left-1/2 !-translate-x-1/2 !h-3.5 !w-3.5 !rounded-full !border-2 !border-sky-300/75 !bg-[#18181d] !opacity-0 group-hover:!opacity-100 !shadow-[0_0_10px_rgba(56,189,248,0.45)] transition-all hover:!scale-125 hover:!opacity-100 hover:!border-white hover:!bg-sky-400 cursor-crosshair"
      />

      {/* Offset (+) Quick-Add Button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          openQuickAddFromNode(id);
        }}
        title="点击快捷添加下游节点（拖蓝白圆点可自由连线）"
        className={`nodrag absolute -right-12 top-[54%] -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full border border-white/25 bg-[#1b1b22] text-zinc-200 shadow-lg transition-all hover:scale-110 hover:border-white hover:bg-white hover:text-black ${
          selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

// 0. 自由提示词 / 创意便签节点
export function TextNoteNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const { updateNodeData } = useCanvasActions();
  const text = data.noteText || '';

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass="w-[310px]"
      icon={StickyNote}
      canRun={false}
    >
      <div className="p-4 space-y-2">
        <textarea
          rows={5}
          value={text}
          onChange={(e) =>
            updateNodeData(
              id,
              { noteText: e.target.value, status: 'done' },
              true
            )
          }
          placeholder="输入灵感提示词、角色设定或旁白文案，连线到任意节点即可传递..."
          className="nodrag nowheel w-full resize-none bg-transparent text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-500 outline-none"
        />
        <div className="flex items-center justify-between border-t border-white/8 pt-2 text-[10px] text-zinc-500">
          <span>文本灵感卡片</span>
          {text && (
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                await copyToClipboard(text);
                toast.success('已复制文本内容');
              }}
              className="nodrag text-zinc-400 hover:text-white"
            >
              复制文本
            </button>
          )}
        </div>
      </div>
    </StudioNodeShell>
  );
}

// 1. 产品档案输入节点
export function ProductInputNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const { products, updateNodeData } = useCanvasActions();
  const product = products.find((p) => p.id === data.productId);

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass="w-[310px]"
      icon={Package}
      canRun={false}
    >
      <div className="p-4 space-y-3">
        <select
          value={data.productId || ''}
          onChange={(e) =>
            updateNodeData(
              id,
              { productId: e.target.value, status: 'done' },
              true
            )
          }
          className="nodrag w-full rounded-xl border border-white/12 bg-[#222229] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-white/40"
        >
          <option value="">-- 选择关联产品档案 --</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        {product ? (
          <div className="rounded-xl bg-white/[0.04] p-3 space-y-1.5">
            <div className="flex items-center gap-2">
              {product.reference_images?.[0] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.reference_images[0]}
                  alt={product.name}
                  className="h-10 w-10 rounded-lg object-cover border border-white/10 shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-zinc-100">
                  {product.name}
                </div>
                <div className="truncate text-[10px] text-zinc-400">
                  {product.specs_and_price || '已关联卖点与受众画像'}
                </div>
              </div>
            </div>
            <p className="line-clamp-2 text-[11px] text-zinc-400 leading-relaxed">
              {product.selling_points}
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-white/10 py-5 text-center text-[11px] text-zinc-500">
            选择产品后自动向下游注入卖点与参考图
          </div>
        )}
      </div>
    </StudioNodeShell>
  );
}

// 2. 云端/本地素材输入节点（支持卡内直传本地图片与云端选取）
export function AssetInputNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const { workspaceId, assets, updateNodeData } = useCanvasActions();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const selectedAsset = assets.find((a) => a.id === data.assetId);
  const displayUrl = data.assetFileUrl || selectedAsset?.file_url || '';
  const displayContent = data.assetContent || selectedAsset?.content || '';
  const displayType = data.assetType || selectedAsset?.asset_type || 'image';

  const handleUploadLocal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('workspaceId', workspaceId);
      fd.append('folder', 'canvas-assets');
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const d = await res.json();
      if (!res.ok || !d.url) {
        toast.error(d.error || '上传素材失败');
        return;
      }
      const cleanTitle =
        file.name.replace(/\.[^.]+$/, '').slice(0, 16) || '本地参考图';
      updateNodeData(
        id,
        {
          label: cleanTitle,
          assetTitle: cleanTitle,
          assetType: file.type.startsWith('video/') ? 'video' : 'image',
          assetFileUrl: d.url,
          status: 'done',
        },
        true
      );
      toast.success(`已上传素材「${cleanTitle}」`);
    } catch {
      toast.error('素材上传失败');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass="w-[300px]"
      icon={displayType === 'image' || displayType === 'video' ? FileImage : FileText}
      canRun={false}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
        className="hidden"
        onChange={handleUploadLocal}
      />

      {displayUrl && (displayType === 'image' || displayType === 'video') ? (
        <div className="group/asset relative aspect-video w-full bg-[#121216]">
          {displayType === 'video' ? (
            <video
              src={displayUrl}
              controls
              className="nodrag h-full w-full object-cover"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={displayUrl}
              alt={data.assetTitle || '参考素材'}
              className="h-full w-full object-cover"
            />
          )}
          <div className="absolute bottom-2 left-2 rounded-full bg-black/70 px-2.5 py-0.5 text-[10px] text-zinc-200 backdrop-blur max-w-[170px] truncate">
            {data.assetTitle || selectedAsset?.title || '参考素材'}
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={(e) => {
              e.stopPropagation();
              fileRef.current?.click();
            }}
            className="nodrag absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-medium text-zinc-100 opacity-0 group-hover/asset:opacity-100 backdrop-blur hover:bg-black transition-opacity"
          >
            {uploading ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Upload className="h-3 w-3" />
            )}
            更换图片
          </button>
        </div>
      ) : displayContent ? (
        <div className="p-4 space-y-2">
          <div className="text-xs font-medium text-zinc-200 truncate">
            {data.assetTitle || selectedAsset?.title || '文本素材'}
          </div>
          <div className="nowheel max-h-28 overflow-y-auto text-[11px] text-zinc-400 whitespace-pre-wrap leading-relaxed">
            {displayContent}
          </div>
        </div>
      ) : (
        <div className="p-4 space-y-3">
          <button
            type="button"
            disabled={uploading}
            onClick={(e) => {
              e.stopPropagation();
              fileRef.current?.click();
            }}
            className="nodrag flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] py-6 text-zinc-400 hover:border-sky-400/50 hover:bg-sky-500/5 hover:text-zinc-200 transition-colors"
          >
            {uploading ? (
              <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
            ) : (
              <ImagePlus className="h-6 w-6 text-sky-400/80" />
            )}
            <span className="text-xs font-medium">
              {uploading ? '上传中...' : '点击上传本地图片素材'}
            </span>
            <span className="text-[10px] text-zinc-500">
              拖圆点相连两个素材，自动合成新图片
            </span>
          </button>

          {assets.length > 0 && (
            <select
              value={data.assetId || ''}
              onChange={(e) => {
                const found = assets.find((a) => a.id === e.target.value);
                if (!found) return;
                updateNodeData(
                  id,
                  {
                    label: found.title.slice(0, 14),
                    assetId: found.id,
                    assetTitle: found.title,
                    assetType: found.asset_type,
                    assetContent: found.content || '',
                    assetFileUrl: found.file_url || '',
                    status: 'done',
                  },
                  true
                );
              }}
              className="nodrag w-full rounded-xl border border-white/12 bg-[#222229] px-2.5 py-1.5 text-[11px] text-zinc-200 outline-none focus:border-white/40"
            >
              <option value="">或从云端素材库选取 ({assets.length})...</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.asset_type}] {a.title}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </StudioNodeShell>
  );
}

// 3. 原创剧本 / LLM 创作节点
export function LlmFissionNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const modeLabel: Record<string, string> = {
    original_script: '原创短剧/漫剧剧本',
    hooks: '黄金前3秒钩子',
    short_video: '短视频口播脚本',
    seeding_post: '种草图文文案',
    live_script: '直播带货话术',
    custom: '自由创意文本',
  };

  const hasOutput = Boolean(data.outputText?.trim());

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass="w-[360px]"
      icon={ScrollText}
      canArchive={hasOutput}
    >
      <div className="relative min-h-[200px] p-4 flex flex-col justify-between bg-gradient-to-b from-[#1b1b22] to-[#15151a]">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[10px] font-medium text-violet-300">
            <Sparkles className="h-2.5 w-2.5" />
            {modeLabel[data.fissionMode || 'original_script'] || '原创剧本'}
          </span>
          {data.model && (
            <span className="truncate max-w-[140px] font-mono text-[10px] text-zinc-500">
              {data.model}
            </span>
          )}
        </div>

        {data.status === 'running' && !hasOutput ? (
          <div className="flex flex-1 flex-col items-center justify-center py-10 text-zinc-400 gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
            <span className="text-xs">正在推演剧情与台词...</span>
          </div>
        ) : hasOutput ? (
          <div className="nowheel max-h-[240px] flex-1 overflow-y-auto rounded-xl bg-black/25 p-3 text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap border border-white/5">
            {data.outputText}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
            <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.04] text-zinc-500">
              <ScrollText className="h-5 w-5" />
            </div>
            <p className="max-w-[240px] text-xs text-zinc-400 leading-relaxed">
              {data.instruction
                ? `诉求：${data.instruction}`
                : '选中此节点，在下方输入故事梗概、角色设定或脚本需求'}
            </p>
          </div>
        )}

        {hasOutput && (
          <div className="mt-2.5 flex items-center justify-between text-[10px] text-zinc-500">
            <span>{data.outputText?.length || 0} 字 · 可连线至分镜或生图节点</span>
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                await copyToClipboard(data.outputText || '');
                toast.success('已复制剧本/文案');
              }}
              className="nodrag text-zinc-300 hover:text-white"
            >
              复制全文
            </button>
          </div>
        )}
      </div>
    </StudioNodeShell>
  );
}

// 4. Toonflow 智能分镜拆解节点
export function StoryboardNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const { updateNodeData, fanOutStoryboardShots } = useCanvasActions();
  const shots = data.shots || [];
  const selectedIdx = data.selectedShotIndex ?? 0;
  const activeShot = shots[selectedIdx];

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass="w-[370px]"
      icon={GitBranch}
      canArchive={shots.length > 0}
    >
      <div className="min-h-[205px] p-4 flex flex-col justify-between bg-gradient-to-b from-[#1b1b22] to-[#15151a]">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
            <Clapperboard className="h-2.5 w-2.5" />
            智能分镜 · {data.shotCount || 3} 镜 · {data.aspectRatio || '16:9'}
          </span>

          {shots.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fanOutStoryboardShots(id);
              }}
              className="nodrag inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/30 px-2.5 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/30 transition-colors"
              title="Toonflow 批量出片：将每个镜头自动展开为独立生图节点"
            >
              <Zap className="h-2.5 w-2.5" />
              展开为图片节点
            </button>
          )}
        </div>

        {data.status === 'running' ? (
          <div className="flex flex-1 flex-col items-center justify-center py-10 text-zinc-400 gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
            <span className="text-xs">正在按导演视角拆解景别与运镜...</span>
          </div>
        ) : shots.length > 0 ? (
          <div className="space-y-2.5">
            <div className="nodrag flex flex-wrap gap-1.5">
              {shots.map((s, idx) => (
                <button
                  key={s.shot_number}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateNodeData(id, { selectedShotIndex: idx }, true);
                  }}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium transition-all ${
                    idx === selectedIdx
                      ? 'bg-amber-400 text-black shadow'
                      : 'bg-white/[0.06] text-zinc-300 hover:bg-white/12'
                  }`}
                >
                  镜头 {s.shot_number}
                </button>
              ))}
            </div>

            {activeShot && (
              <div className="nowheel max-h-36 overflow-y-auto rounded-xl border border-white/8 bg-black/30 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-[11px] font-medium text-amber-300">
                  <span>
                    {activeShot.shot_type} · {activeShot.camera_movement}
                  </span>
                  <span className="text-zinc-500">{activeShot.duration}</span>
                </div>
                <p className="text-zinc-200 leading-relaxed text-[11px]">
                  {activeShot.visual_zh}
                </p>
                <p className="line-clamp-2 font-mono text-[10px] text-zinc-500">
                  {activeShot.prompt_en}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
            <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.04] text-zinc-500">
              <Clapperboard className="h-5 w-5" />
            </div>
            <p className="max-w-[240px] text-xs text-zinc-400 leading-relaxed">
              连接上游剧本或在底部输入剧情，自动拆解多镜头画面与英文绘画提示词
            </p>
          </div>
        )}
      </div>
    </StudioNodeShell>
  );
}

// 5. 纯视觉图片节点（支持多图引用角标预览）
export function ImageGenNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const { updateNodeData, archiveSingleNode } = useCanvasActions();

  const resultUrls =
    data.resultUrls && data.resultUrls.length > 0
      ? data.resultUrls
      : data.resultUrl
        ? [data.resultUrl]
        : [];
  const selectedIdx = data.selectedResultIndex ?? 0;
  const aspectRatio = data.aspectRatio || '16:9';

  const localRefList = Array.from(
    new Set(
      [
        ...(data.referenceImageUrls || []),
        ...(data.referenceImageUrl ? [data.referenceImageUrl] : []),
      ].filter(Boolean)
    )
  );

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass={getFrameWidthClass(aspectRatio)}
      icon={ImageIcon}
      canArchive={resultUrls.length > 0}
    >
      <div
        className={`relative w-full overflow-hidden bg-[#151519] ${getAspectStageClass(
          aspectRatio
        )}`}
      >
        {data.status === 'running' ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#191922] via-[#201f2d] to-[#151519]">
            <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
              <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
            </div>
            <div className="text-center space-y-1">
              <div className="text-xs font-medium text-zinc-200">
                画面渲染中 {data.progress || 20}%
              </div>
              <div className="h-1 w-32 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-sky-400 to-indigo-400 transition-all duration-300"
                  style={{ width: `${data.progress || 20}%` }}
                />
              </div>
            </div>
          </div>
        ) : resultUrls.length > 1 ? (
          <div className="grid h-full w-full grid-cols-2 gap-1 bg-[#111114] p-1">
            {resultUrls.map((url, idx) => {
              const isChosen = idx === selectedIdx;
              return (
                <button
                  key={`${id}-img-${idx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateNodeData(
                      id,
                      { selectedResultIndex: idx, resultUrl: url },
                      true
                    );
                  }}
                  className={`nodrag relative h-full w-full overflow-hidden rounded-xl border transition-all ${
                    isChosen
                      ? 'border-white ring-2 ring-white/40'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={`生图结果 ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                  {isChosen && (
                    <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white border border-white/30">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : resultUrls.length === 1 ? (
          <div className="group/media relative h-full w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resultUrls[0]}
              alt={data.label}
              className="h-full w-full object-cover"
            />
            <div className="nodrag absolute bottom-2.5 right-2.5 flex items-center gap-1.5 opacity-0 group-hover/media:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  archiveSingleNode(id);
                }}
                className="rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur hover:bg-black"
              >
                入库
              </button>
              <a
                href={resultUrls[0]}
                download
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur hover:bg-black"
                title="下载原图"
              >
                <Download className="h-3 w-3" />
              </a>
            </div>
          </div>
        ) : (
          <div className="relative flex h-full w-full flex-col items-center justify-center p-4">
            <div className="relative flex items-center justify-center text-zinc-600/55">
              <Mountain className="h-14 w-14 stroke-[1.5]" />
              <Sun className="absolute -right-1 -top-1 h-5 w-5 fill-current stroke-[1.5]" />
            </div>

            {data.promptOverride && (
              <p className="mt-3 max-w-[85%] line-clamp-2 text-center text-[11px] text-zinc-400">
                {data.promptOverride}
              </p>
            )}

            <div className="absolute bottom-2.5 left-3 flex items-center gap-1.5 text-[10px] text-zinc-500">
              <span>{aspectRatio}</span>
              <span>·</span>
              <span>{data.batchCount || 1}张</span>
              {data.model && (
                <>
                  <span>·</span>
                  <span className="max-w-[130px] truncate">{data.model}</span>
                </>
              )}
            </div>

            {localRefList.length > 0 && (
              <div className="absolute bottom-2.5 right-2.5 flex items-center -space-x-2">
                {localRefList.slice(0, 3).map((url, idx) => (
                  <div
                    key={`${id}-ref-${idx}`}
                    className="h-8 w-8 overflow-hidden rounded-lg border border-white/30 bg-black shadow"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`参考图 ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
                {localRefList.length > 3 && (
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/25 bg-black/80 text-[10px] font-semibold text-zinc-200">
                    +{localRefList.length - 3}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </StudioNodeShell>
  );
}

// 6. 纯视觉视频节点（支持双图首尾帧角标）
export function VideoGenNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const aspectRatio = data.aspectRatio || '16:9';
  const hasResult = Boolean(data.resultUrl);

  const localRefList = Array.from(
    new Set(
      [
        ...(data.referenceImageUrls || []),
        ...(data.referenceImageUrl ? [data.referenceImageUrl] : []),
      ].filter(Boolean)
    )
  );

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass={getFrameWidthClass(aspectRatio)}
      icon={Film}
      canArchive={hasResult}
    >
      <div
        className={`relative w-full overflow-hidden bg-[#151519] ${getAspectStageClass(
          aspectRatio
        )}`}
      >
        {data.status === 'running' ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#1f1722] via-[#1b1929] to-[#141418]">
            <Loader2 className="h-7 w-7 animate-spin text-rose-400" />
            <div className="text-center space-y-1">
              <div className="text-xs font-medium text-zinc-200">
                视频生成中 {data.progress || 20}%
              </div>
              <div className="h-1 w-32 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-rose-400 to-amber-400 transition-all duration-300"
                  style={{ width: `${data.progress || 20}%` }}
                />
              </div>
            </div>
          </div>
        ) : hasResult && data.resultUrl ? (
          <div className="group/vid relative h-full w-full bg-black">
            {/\.(mp4|webm|mov)(\?|$)/i.test(data.resultUrl) ? (
              <video
                src={data.resultUrl}
                controls
                className="nodrag h-full w-full object-cover"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.resultUrl}
                alt="视频成片预览"
                className="h-full w-full object-cover"
              />
            )}
            <a
              href={data.resultUrl}
              download
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="nodrag absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white opacity-0 group-hover/vid:opacity-100 backdrop-blur transition-opacity"
              title="下载视频"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : (
          <div className="relative flex h-full w-full flex-col items-center justify-center p-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.03] text-zinc-600/65">
              <Film className="h-10 w-10 stroke-[1.5]" />
            </div>

            {data.promptOverride && (
              <p className="mt-3 max-w-[85%] line-clamp-2 text-center text-[11px] text-zinc-400">
                {data.promptOverride}
              </p>
            )}

            <div className="absolute bottom-2.5 left-3 flex items-center gap-1.5 text-[10px] text-zinc-500">
              <span>
                {data.mediaMode === 'first_last_frame'
                  ? '首尾帧视频'
                  : data.mediaMode === 't2v'
                    ? '文生视频'
                    : '图生视频'}
              </span>
              <span>·</span>
              <span>{aspectRatio}</span>
              <span>·</span>
              <span>{data.durationSec || 5}s</span>
            </div>

            {localRefList.length > 0 && (
              <div className="absolute bottom-2.5 right-2.5 flex items-center -space-x-2">
                {localRefList.slice(0, 2).map((url, idx) => (
                  <div
                    key={`${id}-vref-${idx}`}
                    className="h-8 w-8 overflow-hidden rounded-lg border border-white/30 bg-black shadow"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={idx === 0 ? '首帧参考' : '尾帧参考'}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </StudioNodeShell>
  );
}

// 7. 成果检视节点
export function ResultDisplayNode({ id, data, selected }: NodeProps<WorkflowNode>) {
  const url = data.resultUrl || '';
  const text = data.outputText || '';
  const isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(url);

  return (
    <StudioNodeShell
      id={id}
      data={data}
      selected={selected}
      widthClass="w-[350px]"
      icon={Eye}
      canArchive={Boolean(url || text)}
    >
      {!url && !text ? (
        <div className="flex min-h-[180px] flex-col items-center justify-center p-6 text-center text-xs text-zinc-500">
          <Eye className="mb-2 h-7 w-7 text-zinc-600" />
          连接上游节点并运行，在此汇总检视与下载最终成片
        </div>
      ) : (
        <div className="space-y-2 p-3">
          {url && (
            <div className="overflow-hidden rounded-xl bg-black">
              {isVideo ? (
                <video
                  src={url}
                  controls
                  className="nodrag max-h-56 w-full object-contain"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={url}
                  alt="最终成果预览"
                  className="max-h-56 w-full object-contain"
                />
              )}
            </div>
          )}
          {text && (
            <div className="nowheel max-h-32 overflow-y-auto rounded-xl bg-white/[0.04] p-2.5 text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
              {text}
            </div>
          )}
        </div>
      )}
    </StudioNodeShell>
  );
}
