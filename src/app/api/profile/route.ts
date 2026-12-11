import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthContext,
  updateUserProfileRecord,
} from '@/lib/store/server-store';

export async function GET() {
  try {
    const ctx = await getAuthContext();
    if (!ctx) {
      return NextResponse.json({ error: '未登录，请先登录账号' }, { status: 401 });
    }
    return NextResponse.json({
      profile: {
        id: ctx.userId,
        email: ctx.email,
        displayName: ctx.displayName || '',
        avatarUrl: ctx.avatarUrl || '',
        bio: ctx.bio || '',
        isDemo: ctx.isDemo,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '加载个人资料失败' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await getAuthContext();
    if (!ctx) {
      return NextResponse.json({ error: '未登录，请先登录账号' }, { status: 401 });
    }

    const body = await request.json();
    const avatarUrl =
      typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : undefined;

    // Basic safety validation for avatar URL (allow http(s), relative /uploads/, or small data:image/ URI)
    if (
      avatarUrl &&
      !avatarUrl.startsWith('http://') &&
      !avatarUrl.startsWith('https://') &&
      !avatarUrl.startsWith('/') &&
      !avatarUrl.startsWith('data:image/')
    ) {
      return NextResponse.json(
        { error: '头像地址格式无效，请重新上传图片或选择内置头像' },
        { status: 400 }
      );
    }

    if (avatarUrl && avatarUrl.length > 300_000) {
      return NextResponse.json(
        { error: '头像图片体积过大，请选择更小的图片重新上传' },
        { status: 400 }
      );
    }

    const profile = await updateUserProfileRecord(ctx, {
      displayName:
        typeof body.displayName === 'string' ? body.displayName : undefined,
      avatarUrl,
      bio: typeof body.bio === 'string' ? body.bio : undefined,
    });

    return NextResponse.json({ profile });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '保存个人设置失败' },
      { status: 400 }
    );
  }
}
