'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera,
  Check,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  UserCog,
} from 'lucide-react';
import { toast } from 'sonner';
import { useWorkspace } from '@/components/providers/workspace-provider';
import { useTheme, type ThemeMode } from '@/components/providers/theme-provider';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';

function makeSvgAvatar(bg1: string, bg2: string, emoji: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="160" height="160" rx="80" fill="url(#g)"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="68">${emoji}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const PRESET_AVATARS = [
  { id: 'cyber', label: '赛博导演', url: makeSvgAvatar('#6366f1', '#06b6d4', '🎬') },
  { id: 'spark', label: '灵感星辰', url: makeSvgAvatar('#8b5cf6', '#ec4899', '✨') },
  { id: 'cat', label: '创意喵', url: makeSvgAvatar('#f59e0b', '#ef4444', '🐱') },
  { id: 'fox', label: '极光狐', url: makeSvgAvatar('#0ea5e9', '#6366f1', '🦊') },
  { id: 'robot', label: 'AI 搭档', url: makeSvgAvatar('#14b8a6', '#3b82f6', '🤖') },
  { id: 'art', label: '视觉画师', url: makeSvgAvatar('#ec4899', '#f97316', '🎨') },
  { id: 'rocket', label: '爆款推手', url: makeSvgAvatar('#10b981', '#06b6d4', '🚀') },
  { id: 'moon', label: '暗夜骑士', url: makeSvgAvatar('#334155', '#0f172a', '🌙') },
];

async function compressImageToAvatarDataUrl(file: File): Promise<string> {
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片读取失败'));
      el.src = imgUrl;
    });
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持画布处理');

    // Center-crop square
    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export default function ProfileSettingsPage() {
  const { user, activeWorkspaceId, r2Configured, supabaseConfigured, updateUserProfile } =
    useWorkspace();
  const { theme, resolvedTheme, setTheme } = useTheme();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bio, setBio] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName || '');
      setAvatarUrl(user.avatarUrl || '');
      setBio(user.bio || '');
    }
  }, [user]);

  const handleUploadAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择 PNG、JPG 或 WEBP 格式的图片');
      return;
    }

    setUploadingAvatar(true);
    try {
      let nextUrl = '';
      if (r2Configured && activeWorkspaceId) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('workspaceId', activeWorkspaceId);
        fd.append('folder', 'avatars');
        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        const data = await res.json();
        if (res.ok && data.url) {
          nextUrl = data.url;
        }
      }
      // Fallback / direct cross-device sync: compress to crisp 256x256 JPEG data URL (~10KB)
      if (!nextUrl) {
        nextUrl = await compressImageToAvatarDataUrl(file);
      }

      setAvatarUrl(nextUrl);
      await updateUserProfile({ avatarUrl: nextUrl });
      toast.success('头像已更新并立即生效');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '头像上传失败');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSelectPresetAvatar = async (url: string) => {
    setAvatarUrl(url);
    try {
      await updateUserProfile({ avatarUrl: url });
      toast.success('已更换头像');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更换头像失败');
    }
  };

  const handleResetAvatar = async () => {
    setAvatarUrl('');
    try {
      await updateUserProfile({ avatarUrl: '' });
      toast.success('已恢复默认首字母头像');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '重置头像失败');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateUserProfile({
        displayName,
        avatarUrl,
        bio,
      });
      toast.success('个人设置已保存');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const fallbackInitial = (displayName || user?.email || 'U')
    .slice(0, 1)
    .toUpperCase();

  const THEME_OPTIONS: Array<{
    key: ThemeMode;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    previewClass: string;
  }> = [
    {
      key: 'light',
      title: '浅色模式',
      desc: '清爽明亮，适合日间办公与文案编辑',
      icon: Sun,
      previewClass: 'bg-slate-50 border-slate-200 text-slate-800',
    },
    {
      key: 'dark',
      title: '深色模式',
      desc: '沉浸暗黑，与无限画布和生图视觉无缝统一',
      icon: Moon,
      previewClass: 'bg-[#141418] border-zinc-700 text-zinc-100',
    },
    {
      key: 'system',
      title: '跟随系统',
      desc: '自动匹配 Windows / macOS 系统深浅主题',
      icon: Monitor,
      previewClass:
        'bg-gradient-to-r from-slate-50 via-slate-100 to-[#141418] border-slate-400 text-slate-700',
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <UserCog className="h-6 w-6 text-primary" />
            个人设置
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            管理你的个人头像、显示名称、外观主题（深色/浅色切换）与账号偏好。
          </p>
        </div>

        <Button variant="outline" asChild>
          <Link href="/settings/api">
            <KeyRound className="h-4 w-4" />
            前往 API 统一管理
          </Link>
        </Button>
      </div>

      {/* 1. 头像管理卡片 */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">个人头像</CardTitle>
          <CardDescription>
            上传自定义照片（自动居中裁剪为高清头像）或一键挑选内置创意头像，右上角导航栏实时同步显示。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={handleUploadAvatar}
          />

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="group relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-primary/30 bg-primary/10 shadow-sm transition-transform hover:scale-105"
              title="点击上传新头像"
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt="个人头像"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-3xl font-bold text-primary">
                  {fallbackInitial}
                </span>
              )}
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100">
                {uploadingAvatar ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Camera className="h-5 w-5" />
                )}
              </div>
            </button>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadingAvatar ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  上传本地图片
                </Button>

                {avatarUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleResetAvatar}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    恢复默认首字母
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                支持 JPG / PNG / WEBP，系统将自动优化压缩并同步至当前账号。
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t">
            <Label className="text-xs text-muted-foreground">
              或直接选用精选预设头像
            </Label>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
              {PRESET_AVATARS.map((preset) => {
                const isSelected = avatarUrl === preset.url;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPresetAvatar(preset.url)}
                    className={`group relative flex flex-col items-center gap-1 rounded-xl border p-2 transition-all hover:border-primary/60 ${
                      isSelected
                        ? 'border-primary bg-primary/10 ring-2 ring-primary/25'
                        : 'border-border bg-muted/30'
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={preset.url}
                      alt={preset.label}
                      className="h-11 w-11 rounded-full object-cover shadow-xs"
                    />
                    <span className="text-[10px] text-muted-foreground truncate max-w-full">
                      {preset.label}
                    </span>
                    {isSelected && (
                      <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. 外观与深色模式卡片 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">外观主题（深色 / 浅色模式）</CardTitle>
              <CardDescription>
                随时在浅色办公模式与深色沉浸模式间自由切换，顶部导航栏右上角也提供一键快捷开关。
              </CardDescription>
            </div>
            <Badge variant="secondary" className="shrink-0">
              当前：{resolvedTheme === 'dark' ? '深色模式' : '浅色模式'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-3">
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setTheme(opt.key);
                    toast.success(`已切换为「${opt.title}」`);
                  }}
                  className={`flex flex-col items-start gap-2.5 rounded-xl border p-4 text-left transition-all ${
                    active
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/25'
                      : 'border-border hover:border-primary/40 hover:bg-muted/40'
                  }`}
                >
                  <div
                    className={`flex h-10 w-full items-center justify-between rounded-lg border px-3 ${opt.previewClass}`}
                  >
                    <Icon className="h-4 w-4" />
                    <div className="flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-current opacity-40" />
                      <span className="h-2 w-6 rounded-full bg-current opacity-25" />
                    </div>
                  </div>
                  <div className="flex w-full items-center justify-between">
                    <span className="text-sm font-semibold">{opt.title}</span>
                    {active && <Check className="h-4 w-4 text-primary" />}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 3. 基本资料表单 */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">基本资料</CardTitle>
          <CardDescription>
            设置工作台显示的个人昵称与创作签名。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="profile-name">显示昵称</Label>
                <Input
                  id="profile-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="例如：阿风导演 / 视觉主理人"
                  maxLength={40}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="profile-email">登录邮箱</Label>
                <div className="relative">
                  <Input
                    id="profile-email"
                    value={user?.email || ''}
                    disabled
                    className="pr-24 bg-muted/50"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {supabaseConfigured ? '云端认证' : '本地演示'}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-bio">创作签名 / 备注</Label>
              <Textarea
                id="profile-bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="例如：专注 AI 漫剧分镜、电商爆款视觉与直播脚本创作"
                maxLength={160}
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                {supabaseConfigured
                  ? '资料自动同步至 Supabase 账号元数据'
                  : '资料保存于本地工作台存储'}
              </div>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                保存个人设置
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
