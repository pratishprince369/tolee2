import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { verifySuperAdminToken, SUPER_ADMIN_COOKIE } from '@/lib/superAdminAuth';
import {
  auditSocialApiIntegrations,
  computeContentHash,
  computeNextScheduleTime,
  ensureIndianCreatorNetworkProvisioned,
  executeCreatorPublishJob,
  getIndianCreatorPerformanceMetrics,
  runDueCreatorPublishJobs,
} from '@/lib/indianCreatorService';
import { apiRateLimiter, createRateLimitResponse, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function checkSuperAdmin() {
  const token = cookies().get(SUPER_ADMIN_COOKIE)?.value;
  if (!token) return null;
  return verifySuperAdminToken(token);
}

// GET /api/super-admin/creators/distribution
export async function GET() {
  try {
    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const { creators } = await ensureIndianCreatorNetworkProvisioned();
    const [jobs, sources, performance, apiAudit] = await Promise.all([
      prisma.creatorPublishJob.findMany({
        orderBy: { createdAt: 'desc' },
        take: 60,
        include: {
          creatorProfile: { select: { id: true, displayName: true, username: true } },
          source: { select: { id: true, sourcePlatform: true, permissionStatus: true, attributionText: true } },
        },
      }),
      prisma.authorizedContentSource.findMany({
        orderBy: { importedAt: 'desc' },
        take: 60,
      }),
      getIndianCreatorPerformanceMetrics(),
      auditSocialApiIntegrations(),
    ]);

    return NextResponse.json({
      success: true,
      creators,
      jobs,
      sources,
      performance,
      apiAudit,
    });
  } catch (err: any) {
    console.error('[GET /api/super-admin/creators/distribution]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

// POST /api/super-admin/creators/distribution
export async function POST(req: Request) {
  try {
    if (apiRateLimiter.isRateLimited(`sa_creator_dist_${getClientIp()}`)) {
      return createRateLimitResponse(60);
    }

    const admin = checkSuperAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Super Admin unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const action = String(body.action || '');
    const adminEmail = admin.email || 'SUPER_ADMIN';

    if (action === 'UPDATE_CREATOR') {
      const profileId = String(body.creatorProfileId || '');
      const updated = await prisma.managedCreatorProfile.update({
        where: { id: profileId },
        data: {
          ...(body.isPaused !== undefined && { isPaused: Boolean(body.isPaused) }),
          ...(body.scheduleInterval && {
            scheduleInterval: String(body.scheduleInterval),
            nextScheduledAt: computeNextScheduleTime(String(body.scheduleInterval)),
          }),
          ...(body.approvalMode && { approvalMode: String(body.approvalMode) }),
          ...(Array.isArray(body.categories) && { categories: body.categories.map(String) }),
          ...(body.preferredLanguage && { preferredLanguage: String(body.preferredLanguage) }),
        },
      });
      return NextResponse.json({ success: true, creator: updated });
    }

    if (action === 'CREATE_JOB') {
      const creatorProfileId = String(body.creatorProfileId || '');
      const creator = await prisma.managedCreatorProfile.findUnique({ where: { id: creatorProfileId } });
      if (!creator) {
        return NextResponse.json({ success: false, error: 'Creator profile not found' }, { status: 404 });
      }

      let source: any = null;
      if (body.sourceId) {
        source = await prisma.authorizedContentSource.findUnique({ where: { id: String(body.sourceId) } });
        if (!source) {
          return NextResponse.json({ success: false, error: 'Selected content source not found' }, { status: 404 });
        }
        if (!['AUTHORIZED', 'ATTRIBUTION_ONLY'].includes(source.permissionStatus)) {
          return NextResponse.json(
            { success: false, error: 'Blocked by content rights: source must be AUTHORIZED or ATTRIBUTION_ONLY.' },
            { status: 403 }
          );
        }
      }

      const title = String(body.title || source?.title || '').trim();
      const caption = String(body.caption || '').trim();
      const mediaUrl = String(body.mediaUrl || source?.mediaUrl || source?.sourceUrl || '').trim();
      const posterUrl = body.posterUrl ? String(body.posterUrl).trim() : source?.posterUrl || null;
      const category = String(body.category || source?.category || creator.categories[0] || 'Indian Culture').trim();
      const language = String(body.language || source?.language || creator.preferredLanguage || 'hi').trim();
      const attributionText = body.attributionText ? String(body.attributionText).trim() : source?.attributionText || null;

      if (!title || !caption || !mediaUrl) {
        return NextResponse.json({ success: false, error: 'Title, caption, and authorized media URL are required.' }, { status: 400 });
      }

      const contentHash = computeContentHash(mediaUrl, caption);
      const dup = await prisma.creatorPublishJob.findFirst({
        where: { contentHash, status: { in: ['APPROVED', 'SCHEDULED', 'PUBLISHED'] } },
        select: { id: true },
      });
      if (dup) {
        return NextResponse.json({ success: false, error: 'Duplicate video/caption detected.' }, { status: 409 });
      }

      const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
      const autoApproved = creator.approvalMode === 'AUTO_APPROVED_SOURCES' || Boolean(body.approveNow);
      const status = autoApproved ? (scheduledFor ? 'SCHEDULED' : 'APPROVED') : 'PENDING_APPROVAL';

      const job = await prisma.creatorPublishJob.create({
        data: {
          creatorProfileId: creator.id,
          sourceId: source?.id || null,
          postType: body.postType === 'video' ? 'video' : 'reel',
          title,
          caption,
          mediaUrl,
          posterUrl,
          category,
          language,
          attributionText,
          contentHash,
          status,
          scheduledFor,
          ...(autoApproved ? { approvedBy: adminEmail } : {}),
        },
      });

      if (Boolean(body.publishImmediately) && autoApproved && !creator.isPaused) {
        const pub = await executeCreatorPublishJob(job.id);
        return NextResponse.json({ success: true, job, published: pub });
      }

      return NextResponse.json({ success: true, job }, { status: 201 });
    }

    if (action === 'APPROVE_JOB' || action === 'REJECT_JOB' || action === 'RETRY_JOB' || action === 'PUBLISH_NOW') {
      const jobId = String(body.jobId || '');
      if (action === 'REJECT_JOB') {
        await prisma.creatorPublishJob.update({
          where: { id: jobId },
          data: { status: 'REJECTED', approvedBy: adminEmail, errorMessage: body.reason ? String(body.reason) : null },
        });
        return NextResponse.json({ success: true });
      }
      if (action === 'APPROVE_JOB') {
        await prisma.creatorPublishJob.update({
          where: { id: jobId },
          data: { status: 'APPROVED', approvedBy: adminEmail, errorMessage: null },
        });
        return NextResponse.json({ success: true });
      }
      if (action === 'RETRY_JOB' || action === 'PUBLISH_NOW') {
        await prisma.creatorPublishJob.update({
          where: { id: jobId },
          data: { status: 'APPROVED', approvedBy: adminEmail },
        });
        const pub = await executeCreatorPublishJob(jobId);
        return NextResponse.json({ success: pub.success, ...pub });
      }
    }

    if (action === 'RUN_DUE_JOBS') {
      const result = await runDueCreatorPublishJobs();
      return NextResponse.json({ success: true, ...result });
    }

    if (action === 'ADD_SOURCE' || action === 'REVIEW_SOURCE') {
      if (action === 'REVIEW_SOURCE') {
        const sourceId = String(body.sourceId || '');
        const permissionStatus = ['AUTHORIZED', 'ATTRIBUTION_ONLY', 'REJECTED'].includes(body.permissionStatus)
          ? String(body.permissionStatus)
          : 'PENDING';
        const updated = await prisma.authorizedContentSource.update({
          where: { id: sourceId },
          data: {
            permissionStatus,
            ...(body.licenseType && { licenseType: String(body.licenseType) }),
            ...(body.attributionText !== undefined && { attributionText: String(body.attributionText) }),
            approvedByAdmin: adminEmail,
            approvedAt: new Date(),
          },
        });
        return NextResponse.json({ success: true, source: updated });
      }

      const sourcePlatform = String(body.sourcePlatform || 'TOL_ORIGINAL');
      const sourceUrl = String(body.sourceUrl || '').trim();
      const title = String(body.title || '').trim();
      const category = String(body.category || 'Indian Culture').trim();
      if (!sourceUrl || !title) {
        return NextResponse.json({ success: false, error: 'Source URL and title are required.' }, { status: 400 });
      }
      const permissionStatus = ['AUTHORIZED', 'ATTRIBUTION_ONLY', 'PENDING'].includes(body.permissionStatus)
        ? String(body.permissionStatus)
        : 'PENDING';
      const created = await prisma.authorizedContentSource.create({
        data: {
          sourcePlatform,
          sourceUrl,
          originalCreatorHandle: body.originalCreatorHandle ? String(body.originalCreatorHandle).trim() : null,
          title,
          category,
          language: String(body.language || 'hi'),
          permissionStatus,
          licenseType: String(body.licenseType || 'UNVERIFIED'),
          attributionText: body.attributionText ? String(body.attributionText).trim() : null,
          mediaUrl: body.mediaUrl ? String(body.mediaUrl).trim() : null,
          posterUrl: body.posterUrl ? String(body.posterUrl).trim() : null,
          approvedByAdmin: permissionStatus !== 'PENDING' ? adminEmail : null,
          approvedAt: permissionStatus !== 'PENDING' ? new Date() : null,
        },
      });
      return NextResponse.json({ success: true, source: created }, { status: 201 });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/super-admin/creators/distribution]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
