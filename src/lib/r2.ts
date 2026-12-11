import crypto from 'node:crypto';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isR2Configured, isSupabaseAdminConfigured } from '@/lib/supabase/config';
import { createSupabaseAdminClient } from '@/lib/supabase/server';

export type StorageBackend = 'r2' | 'supabase' | 'local';

let r2Client: S3Client | null = null;

function getR2Client(): S3Client {
  if (!r2Client) {
    const accountId = process.env.R2_ACCOUNT_ID!;
    r2Client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID!,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
      },
    });
  }
  return r2Client;
}

function getSupabaseStorageBucket(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'studio-assets').trim() || 'studio-assets';
}

function isBucketMissingError(err: { message?: string; statusCode?: string | number } | null | undefined): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('bucket not found') || msg.includes('not found') || String(err.statusCode) === '404';
}

async function ensureSupabaseBucket(admin: SupabaseClient, bucket: string): Promise<void> {
  const { error } = await admin.storage.createBucket(bucket, {
    public: true,
    fileSizeLimit: 52428800, // 50MB (Supabase free plan max object size)
  });
  if (error) {
    const msg = String(error.message || '').toLowerCase();
    if (!msg.includes('already exists') && !msg.includes('duplicate')) {
      throw new Error(`创建 Supabase Storage 存储桶 (${bucket}) 失败: ${error.message}`);
    }
  }
}

function sanitizeExt(filename: string, mimeType?: string): string {
  const extFromName = path.extname(filename || '').toLowerCase();
  if (extFromName && /^\.[a-z0-9]{1,8}$/.test(extFromName)) {
    return extFromName;
  }
  if (mimeType) {
    if (mimeType.includes('png')) return '.png';
    if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return '.jpg';
    if (mimeType.includes('webp')) return '.webp';
    if (mimeType.includes('gif')) return '.gif';
    if (mimeType.includes('svg')) return '.svg';
    if (mimeType.includes('mp4')) return '.mp4';
    if (mimeType.includes('webm')) return '.webm';
  }
  return '.bin';
}

export function buildObjectKey(
  workspaceId: string,
  folder: string,
  filename: string,
  mimeType?: string
): string {
  const ext = sanitizeExt(filename, mimeType);
  const datePart = new Date().toISOString().slice(0, 10);
  const unique = crypto.randomBytes(6).toString('hex');
  return `${workspaceId}/${folder}/${datePart}/${unique}${ext}`;
}

export function buildR2PublicUrl(objectKey: string): string {
  const domain = (process.env.R2_PUBLIC_DOMAIN || '').trim().replace(/\/+$/, '');
  if (domain) {
    return `${domain}/${objectKey}`;
  }
  const accountId = process.env.R2_ACCOUNT_ID || '';
  const bucket = process.env.R2_BUCKET_NAME || 'ai-workbench-assets';
  return `https://${bucket}.${accountId}.r2.dev/${objectKey}`;
}

export function getLocalUploadsDir(): string {
  const appDataDir = process.env.APP_DATA_DIR?.trim();
  if (appDataDir) {
    return path.join(appDataDir, 'uploads');
  }
  return path.join(process.cwd(), 'public', 'uploads');
}

function getLocalPublicUrlPrefix(): string {
  return process.env.APP_DATA_DIR?.trim() ? '/api/uploads' : '/uploads';
}

export async function createPresignedUpload(params: {
  workspaceId: string;
  folder?: string;
  filename: string;
  contentType: string;
}): Promise<{
  mode: StorageBackend;
  uploadUrl: string;
  publicUrl: string;
  objectKey: string;
}> {
  const objectKey = buildObjectKey(
    params.workspaceId,
    params.folder || 'uploads',
    params.filename,
    params.contentType
  );

  // 1. Prefer Cloudflare R2 if configured
  if (isR2Configured()) {
    const client = getR2Client();
    const bucket = process.env.R2_BUCKET_NAME!;
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ContentType: params.contentType || 'application/octet-stream',
    });

    const uploadUrl = await getSignedUrl(client, command, { expiresIn: 600 });
    return {
      mode: 'r2',
      uploadUrl,
      publicUrl: buildR2PublicUrl(objectKey),
      objectKey,
    };
  }

  // 2. Fallback to Supabase Storage (free 1GB, zero credit card required)
  if (isSupabaseAdminConfigured()) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const bucket = getSupabaseStorageBucket();
      let signed = await admin.storage.from(bucket).createSignedUploadUrl(objectKey);
      if (signed.error && isBucketMissingError(signed.error)) {
        await ensureSupabaseBucket(admin, bucket);
        signed = await admin.storage.from(bucket).createSignedUploadUrl(objectKey);
      }
      if (!signed.error && signed.data?.signedUrl) {
        const { data: pub } = admin.storage.from(bucket).getPublicUrl(objectKey);
        return {
          mode: 'supabase',
          uploadUrl: signed.data.signedUrl,
          publicUrl: pub.publicUrl,
          objectKey,
        };
      }
    }
  }

  // 3. Local dev disk fallback
  return {
    mode: 'local',
    uploadUrl: '/api/upload',
    publicUrl: `${getLocalPublicUrlPrefix()}/${path.basename(objectKey)}`,
    objectKey,
  };
}

export async function uploadBufferToStorage(params: {
  workspaceId: string;
  folder?: string;
  filename: string;
  contentType: string;
  buffer: Buffer;
}): Promise<{ url: string; storage: StorageBackend; objectKey: string }> {
  const objectKey = buildObjectKey(
    params.workspaceId,
    params.folder || 'uploads',
    params.filename,
    params.contentType
  );

  // 1. Cloudflare R2
  if (isR2Configured()) {
    const client = getR2Client();
    await client.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME!,
        Key: objectKey,
        Body: params.buffer,
        ContentType: params.contentType || 'application/octet-stream',
      })
    );
    return {
      url: buildR2PublicUrl(objectKey),
      storage: 'r2',
      objectKey,
    };
  }

  // 2. Supabase Storage
  if (isSupabaseAdminConfigured()) {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const bucket = getSupabaseStorageBucket();
      const uploadOpts = {
        contentType: params.contentType || 'application/octet-stream',
        upsert: true,
      };
      let res = await admin.storage.from(bucket).upload(objectKey, params.buffer, uploadOpts);
      if (res.error && isBucketMissingError(res.error)) {
        await ensureSupabaseBucket(admin, bucket);
        res = await admin.storage.from(bucket).upload(objectKey, params.buffer, uploadOpts);
      }
      if (res.error) {
        throw new Error(`上传至 Supabase Storage 失败: ${res.error.message}`);
      }
      const { data: pub } = admin.storage.from(bucket).getPublicUrl(objectKey);
      return {
        url: pub.publicUrl,
        storage: 'supabase',
        objectKey,
      };
    }
  }

  // 3. Local dev disk fallback (lazy-import node:fs so edge/Workers runtime never crashes on startup)
  const fs = await import('node:fs');
  const localDir = getLocalUploadsDir();
  if (!fs.existsSync(localDir)) {
    fs.mkdirSync(localDir, { recursive: true });
  }
  const safeBasename = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${sanitizeExt(
    params.filename,
    params.contentType
  )}`;
  const dest = path.join(localDir, safeBasename);
  fs.writeFileSync(dest, params.buffer);

  return {
    url: `${getLocalPublicUrlPrefix()}/${safeBasename}`,
    storage: 'local',
    objectKey: safeBasename,
  };
}
