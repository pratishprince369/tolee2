import cloudinary from '@/lib/cloudinary';
import { prisma } from '@/lib/prisma';

const FINAL_SHOOT_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

function parseCloudinaryUploadAsset(url: string): { publicId: string; resourceType: 'image' | 'video' | 'raw' } | null {
  const trimmed = String(url || '').trim();
  if (!trimmed || !trimmed.includes('res.cloudinary.com/') || !trimmed.includes('/tolee_uploads/')) {
    return null;
  }
  const typeMatch = trimmed.match(/\/(image|video|raw)\/upload\/(?:v\d+\/)?(.+?)(?:\?.*)?$/i);
  if (!typeMatch) return null;

  const resourceType = typeMatch[1].toLowerCase() as 'image' | 'video' | 'raw';
  const rawPath = decodeURIComponent(typeMatch[2]);
  // Cloudinary raw assets keep their extension in public_id; image/video strip extension.
  const publicId = resourceType === 'raw' ? rawPath : rawPath.replace(/\.[^/.]+$/, '');
  if (!publicId.startsWith('tolee_uploads/')) return null;

  return { publicId, resourceType };
}

/**
 * Deletes temporary WhatsApp Shoot attachments from Cloudinary and clears DB URLs
 * ONLY once the shoot has reached a final state with zero pending messages.
 * Never touches GST bills, invoices, quotations, or permanent catalog media.
 */
export async function cleanupShootAttachment(shootId: string): Promise<{ filesDeleted: number; skipped?: string }> {
  if (!shootId) return { filesDeleted: 0, skipped: 'missing_shoot_id' };

  const shoot = await prisma.whatsAppShoot.findUnique({
    where: { id: shootId },
    select: { id: true, status: true, pendingCount: true, mediaUrl: true, mediaType: true },
  });
  if (!shoot) return { filesDeleted: 0, skipped: 'not_found' };
  if (!FINAL_SHOOT_STATUSES.has(shoot.status) || shoot.pendingCount > 0) {
    return { filesDeleted: 0, skipped: 'not_final' };
  }
  if (!shoot.mediaUrl) {
    return { filesDeleted: 0, skipped: 'no_media' };
  }

  let filesDeleted = 0;
  const asset = parseCloudinaryUploadAsset(shoot.mediaUrl);
  if (asset && process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
    try {
      const res = await cloudinary.uploader.destroy(asset.publicId, {
        resource_type: asset.resourceType,
        invalidate: true,
      });
      if (res?.result === 'ok' || res?.result === 'not found') {
        filesDeleted = res?.result === 'ok' ? 1 : 0;
      }
    } catch (err: any) {
      console.warn(`[SHOOT_MEDIA_CLEANUP] Cloudinary destroy warning for shootId=${shootId}:`, err?.message || err);
    }
  }

  await prisma.whatsAppShoot.update({
    where: { id: shootId },
    data: {
      mediaUrl: null,
      mediaType: 'DELETED',
    },
  });

  console.info(`[SHOOT_MEDIA_CLEANUP] shootId=${shootId} filesDeleted=${filesDeleted}`);
  return { filesDeleted };
}
