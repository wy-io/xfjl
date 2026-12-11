'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clapperboard,
  Eye,
  FileImage,
  Film,
  Image as ImageIcon,
  Layers,
  Package,
  ScrollText,
  Search,
  StickyNote,
} from 'lucide-react';
import type {
  Asset,
  CanvasNodeData,
  CanvasNodeKind,
  Product,
} from '@/lib/types';

export interface NodePaletteMeta {
  type: CanvasNodeKind;
  title: string;
  desc: string;
  group: '输入节点' | '处理节点' | '生成节点' | '展示节点';
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}

export const CANVAS_NODE_PALETTE: NodePaletteMeta[] = [
  {
    type: 'llmFission',
    title: '撰写原创剧本',
    desc: '短剧/漫剧编剧、黄金钩子、口播或种草文案创作',
    group: '处理节点',
    keywords: '剧本 原创 llm 文本 裂变 文案 口播 钩子 话术 script',
    icon: ScrollText,
    accent: 'text-violet-300 bg-violet-500/15 border border-violet-500/25',
  },
  {
    type: 'imageGen',
    title: '生成图片',
    desc: '纯净视觉生图节点，支持参考图、构图预设与多图选帧',
    group: '生成节点',
    keywords: '图片 生图 image flux seedream t2i i2i 封面 角色',
    icon: ImageIcon,
    accent: 'text-sky-300 bg-sky-500/15 border border-sky-500/25',
  },
  {
    type: 'videoGen',
    title: '生成视频',
    desc: '自动承接上游首帧图与分镜，支持镜头运动与成片预览',
    group: '生成节点',
    keywords: '视频 生视频 video wan kling i2v t2v 分镜成片',
    icon: Film,
    accent: 'text-rose-300 bg-rose-500/15 border border-rose-500/25',
  },
  {
    type: 'storyboard',
    title: '漫剧/视频分镜',
    desc: '按导演视角拆解多镜头画面，支持一键裂变为多个图片节点',
    group: '处理节点',
    keywords: '分镜 storyboard 拆解 漫剧 镜头 运镜 toonflow',
    icon: Clapperboard,
    accent: 'text-amber-300 bg-amber-500/15 border border-amber-500/25',
  },
  {
    type: 'textNote',
    title: '自由提示词卡片',
    desc: '记录灵感提示词、角色设定或旁白并传递至下游',
    group: '输入节点',
    keywords: '文本 prompt 提示词 备注 note text 脚本 输入',
    icon: StickyNote,
    accent: 'text-teal-300 bg-teal-500/15 border border-teal-500/25',
  },
  {
    type: 'resultDisplay',
    title: '成果检视节点',
    desc: '汇总展示上游生成的图片、视频或剧本并支持下载归档',
    group: '展示节点',
    keywords: '结果 预览 展示 输出 result preview download',
    icon: Eye,
    accent: 'text-cyan-300 bg-cyan-500/15 border border-cyan-500/25',
  },
  {
    type: 'productInput',
    title: '产品档案节点',
    desc: '关联产品库，自动向下游注入卖点、规格与商品参考图',
    group: '输入节点',
    keywords: '产品 商品 卖点 product',
    icon: Package,
    accent: 'text-indigo-300 bg-indigo-500/15 border border-indigo-500/25',
  },
  {
    type: 'assetInput',
    title: '云端素材节点',
    desc: '引用云端素材库中的参考图、视频或文案资产',
    group: '输入节点',
    keywords: '素材 参考图 参考文案 asset',
    icon: FileImage,
    accent: 'text-emerald-300 bg-emerald-500/15 border border-emerald-500/25',
  },
];

const RECOMMENDED_NEXT: Partial<Record<CanvasNodeKind, CanvasNodeKind[]>> = {
  textNote: ['imageGen', 'videoGen', 'llmFission', 'storyboard'],
  productInput: ['llmFission', 'storyboard', 'imageGen'],
  assetInput: ['imageGen', 'videoGen', 'llmFission'],
  llmFission: ['storyboard', 'imageGen', 'videoGen', 'resultDisplay'],
  storyboard: ['imageGen', 'videoGen', 'resultDisplay'],
  imageGen: ['videoGen', 'imageGen', 'resultDisplay'],
  videoGen: ['resultDisplay'],
  resultDisplay: ['imageGen', 'videoGen'],
};

export interface QuickAddSelection {
  kind: CanvasNodeKind;
  extra?: Partial<CanvasNodeData>;
}

interface QuickAddItem {
  id: string;
  section: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  badge?: string;
  selection: QuickAddSelection;
}

interface QuickAddMenuProps {
  open: boolean;
  screenX: number;
  screenY: number;
  containerWidth: number;
  containerHeight: number;
  connectFromNodeId?: string | null;
  connectFromKind?: CanvasNodeKind | null;
  connectFromLabel?: string | null;
  products: Product[];
  assets: Asset[];
  onSelect: (selection: QuickAddSelection) => void;
  onClose: () => void;
}

export function QuickAddMenu({
  open,
  screenX,
  screenY,
  containerWidth,
  containerHeight,
  connectFromNodeId,
  connectFromKind,
  connectFromLabel,
  products,
  assets,
  onSelect,
  onClose,
}: QuickAddMenuProps) {
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlightIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open, screenX, screenY]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [open, onClose]);

  const items = useMemo<QuickAddItem[]>(() => {
    const kw = query.trim().toLowerCase();
    const list: QuickAddItem[] = [];

    const recommendedKinds = connectFromKind
      ? RECOMMENDED_NEXT[connectFromKind] || []
      : [];

    const paletteCandidates = connectFromNodeId
      ? connectFromKind === 'videoGen'
        ? CANVAS_NODE_PALETTE.filter((n) => n.type === 'resultDisplay')
        : CANVAS_NODE_PALETTE.filter(
            (n) =>
              n.type !== 'productInput' &&
              n.type !== 'assetInput' &&
              n.type !== 'textNote'
          )
      : CANVAS_NODE_PALETTE;

    const sortedPalette = [...paletteCandidates].sort((a, b) => {
      const ia = recommendedKinds.indexOf(a.type);
      const ib = recommendedKinds.indexOf(b.type);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return 0;
    });

    for (const meta of sortedPalette) {
      if (
        kw &&
        !`${meta.title} ${meta.desc} ${meta.keywords}`.toLowerCase().includes(kw)
      ) {
        continue;
      }
      const isRec = recommendedKinds.includes(meta.type);
      list.push({
        id: `node-${meta.type}`,
        section: isRec && connectFromNodeId ? '推荐衔接节点' : '创建节点',
        title: meta.title,
        subtitle: meta.desc,
        icon: meta.icon,
        accent: meta.accent,
        badge: isRec && connectFromNodeId ? '推荐' : undefined,
        selection: { kind: meta.type },
      });
    }

    if (!connectFromNodeId) {
      for (const p of products) {
        if (kw && !`${p.name} ${p.selling_points}`.toLowerCase().includes(kw)) {
          continue;
        }
        list.push({
          id: `prod-${p.id}`,
          section: '引入产品档案',
          title: p.name,
          subtitle: p.selling_points || '产品卖点档案',
          icon: Package,
          accent: 'text-indigo-300 bg-indigo-500/15 border border-indigo-500/25',
          badge: '产品',
          selection: {
            kind: 'productInput',
            extra: {
              label: `产品 · ${p.name.slice(0, 12)}`,
              productId: p.id,
              status: 'done',
            },
          },
        });
      }

      for (const a of assets.slice(0, 10)) {
        if (kw && !`${a.title} ${a.tags.join(' ')}`.toLowerCase().includes(kw)) {
          continue;
        }
        const isMedia = a.asset_type === 'image' || a.asset_type === 'video';
        list.push({
          id: `asset-${a.id}`,
          section: '引入云端素材',
          title: a.title,
          subtitle: a.content ? a.content.slice(0, 48) : '云端媒体资产',
          icon: isMedia ? FileImage : Layers,
          accent: 'text-emerald-300 bg-emerald-500/15 border border-emerald-500/25',
          badge: a.asset_type,
          selection: {
            kind: 'assetInput',
            extra: {
              label: `素材 · ${a.title.slice(0, 12)}`,
              assetId: a.id,
              assetTitle: a.title,
              assetType: a.asset_type,
              assetContent: a.content || '',
              assetFileUrl: a.file_url || '',
              status: 'done',
            },
          },
        });
      }
    }

    return list;
  }, [query, connectFromNodeId, connectFromKind, products, assets]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [items.length]);

  if (!open) return null;

  const menuWidth = 340;
  const menuMaxHeight = 420;
  const left = Math.max(
    12,
    Math.min(screenX, Math.max(12, containerWidth - menuWidth - 12))
  );
  const top = Math.max(
    12,
    Math.min(screenY, Math.max(12, containerHeight - menuMaxHeight - 12))
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) =>
        items.length ? (i - 1 + items.length) % items.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[highlightIndex];
      if (target) {
        onSelect(target.selection);
      }
    }
  };

  let lastSection = '';

  return (
    <div
      ref={menuRef}
      style={{ left, top, width: menuWidth }}
      onKeyDown={handleKeyDown}
      className="absolute z-40 overflow-hidden rounded-3xl border border-white/12 bg-[#1c1c22]/98 text-zinc-100 shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-100"
    >
      {connectFromNodeId && (
        <div className="flex items-center gap-1.5 border-b border-white/10 bg-sky-500/10 px-3.5 py-2 text-[11px] font-medium text-sky-300">
          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            承接「{connectFromLabel || '上游节点'}」继续添加下游
          </span>
        </div>
      )}

      <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2.5">
        <Search className="h-4 w-4 shrink-0 text-zinc-500" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索节点或素材... (↑↓ 选择 / Enter 创建)"
          className="w-full bg-transparent text-xs text-zinc-100 outline-none placeholder:text-zinc-500"
        />
        <kbd className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-400">
          ESC
        </kbd>
      </div>

      <div className="max-h-[330px] space-y-0.5 overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500">
            未找到匹配的节点或资产
          </div>
        ) : (
          items.map((item, idx) => {
            const Icon = item.icon;
            const showHeader = item.section !== lastSection;
            lastSection = item.section;
            const isHighlighted = idx === highlightIndex;

            return (
              <React.Fragment key={item.id}>
                {showHeader && (
                  <div className="px-2.5 pt-2 pb-1 text-[10px] font-medium tracking-wider text-zinc-500">
                    {item.section}
                  </div>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setHighlightIndex(idx)}
                  onClick={() => onSelect(item.selection)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors ${
                    isHighlighted
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${item.accent}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">
                        {item.title}
                      </span>
                      {item.badge && (
                        <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] text-zinc-300">
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                      {item.subtitle}
                    </p>
                  </div>
                </button>
              </React.Fragment>
            );
          })
        )}
      </div>
    </div>
  );
}
