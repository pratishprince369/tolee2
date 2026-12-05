import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { normalizeLanguage, toProfileLanguageLabel } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: true, language: 'en', preferredLanguage: 'English (US)' });
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { preferredLanguage: true },
    });
    const language = normalizeLanguage(user?.preferredLanguage);
    return NextResponse.json({
      success: true,
      language,
      preferredLanguage: toProfileLanguageLabel(language),
    });
  } catch {
    return NextResponse.json({ success: true, language: 'en', preferredLanguage: 'English (US)' });
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const body = await req.json();
    const language = normalizeLanguage(body.language || body.preferredLanguage);
    const preferredLanguage = toProfileLanguageLabel(language);
    await prisma.user.update({
      where: { id: userId },
      data: { preferredLanguage },
    });
    return NextResponse.json({ success: true, language, preferredLanguage });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to save language' }, { status: 500 });
  }
}
