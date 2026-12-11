'use client';

import React, { useState } from 'react';
import {
  ArrowUp,
  Clapperboard,
  Film,
  ImagePlus,
  MousePointerClick,
  ScrollText,
  Sparkles,
} from 'lucide-react';

export type LaunchpadActionType =
  | 'script'
  | 'image'
  | 'video'
  | 'storyboard_flow';

interface EmptyCanvasLaunchpadProps {
  onQuickAction: (action: LaunchpadActionType) => void;
  onDirectorSubmit: (prompt: string) => void;
}

const LAUNCH_CARDS: Array<{
  key: LaunchpadActionType;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: 'script',
    label: '撰写原创剧本',
    sub: '短剧/漫剧/口播脚本',
    icon: ScrollText,
  },
  {
    key: 'image',
    label: '生成图片',
    sub: '角色设定与分镜画面',
    icon: ImagePlus,
  },
  {
    key: 'video',
    label: '生成视频',
    sub: '首帧图生视频与成片',
    icon: Film,
  },
  {
    key: 'storyboard_flow',
    label: '漫剧分镜工作流',
    sub: 'Toonflow 全链路拆解',
    icon: Clapperboard,
  },
];

export function EmptyCanvasLaunchpad({
  onQuickAction,
  onDirectorSubmit,
}: EmptyCanvasLaunchpadProps) {
  const [directorPrompt, setDirectorPrompt] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = directorPrompt.trim();
    if (!trimmed) return;
    onDirectorSubmit(trimmed);
    setDirectorPrompt('');
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center px-4 select-none">
      {/* Header Hint — Exact Match to Image 2 */}
      <div className="mb-8 flex items-center gap-2 text-lg font-medium tracking-wide text-zinc-200">
        <span>双击画布</span>
        <MousePointerClick className="h-5 w-5 text-zinc-400" />
        <span>创建节点</span>
      </div>

      {/* 4 Frosted Dark Cards — Exact Match to Image 2 */}
      <div className="pointer-events-auto grid w-full max-w-[780px] grid-cols-2 gap-3.5 sm:grid-cols-4">
        {LAUNCH_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => onQuickAction(card.key)}
              className="group flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-[#1b1b21]/90 px-4 py-7 text-center shadow-[0_12px_36px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-white/25 hover:bg-[#23232b]"
            >
              <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.04] text-zinc-300 group-hover:text-white transition-colors">
                <Icon className="h-5 w-5 stroke-[1.75]" />
                <Sparkles className="absolute -right-1 -top-1 h-3 w-3 text-sky-400 opacity-75 group-hover:opacity-100" />
              </div>
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-zinc-100">
                  {card.label}
                </div>
                <div className="text-[11px] text-zinc-500 group-hover:text-zinc-400">
                  {card.sub}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Bottom Pill AI Director Bar — Exact Match to Image 2 + Toonflow Agent */}
      <form
        onSubmit={handleSubmit}
        className="pointer-events-auto mt-7 flex w-full max-w-[540px] items-center gap-3 rounded-full border border-white/12 bg-[#1a1a20]/95 pl-3 pr-2 py-2 shadow-[0_18px_50px_rgba(0,0,0,0.65)] backdrop-blur-xl focus-within:border-white/30 transition-colors"
      >
        <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-cyan-400 via-sky-500 to-indigo-500 shadow-[0_0_16px_rgba(56,189,248,0.55)]">
          <div className="h-2.5 w-2.5 rounded-full bg-white/80 blur-[1px]" />
        </div>

        <input
          type="text"
          value={directorPrompt}
          onChange={(e) => setDirectorPrompt(e.target.value)}
          placeholder="告诉我你的创作诉求，我来帮你做（自动编排剧本→分镜→生图→视频）"
          className="w-full bg-transparent text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
        />

        <button
          type="submit"
          disabled={!directorPrompt.trim()}
          title="自动搭建工作流"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-zinc-200 transition-all hover:bg-white hover:text-black disabled:opacity-35"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
