import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { getLocalUploadsDir } from '@/lib/r2';

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await context.params;
    if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return NextResponse.json({ error: '非法文件名' }, { status: 400 });
    }

    const fs = await import('node:fs');
    if (typeof fs.existsSync !== 'function') {
      return NextResponse.json({ error: '文件不存在' }, { status: 404 });
    }

    const safeName = path.basename(filename);
    const candidateDirs = [
      getLocalUploadsDir(),
      path.join(process.cwd(), 'public', 'uploads'),
    ];

    let targetPath: string | null = null;
    for (const dir of candidateDirs) {
      const resolvedDir = path.resolve(dir);
      const resolvedFile = path.resolve(resolvedDir, safeName);
      if (!resolvedFile.startsWith(resolvedDir + path.sep)) continue;
      if (fs.existsSync(resolvedFile) && fs.statSync(resolvedFile).isFile()) {
        targetPath = resolvedFile;
        break;
      }
    }

    if (!targetPath) {
      return NextResponse.json({ error: '文件不存在' }, { status: 404 });
    }

    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_MAP[ext] || 'application/octet-stream';
    const buffer = fs.readFileSync(targetPath);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(buffer.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '读取文件失败' },
      { status: 500 }
    );
  }
}
