import { prisma } from '@/lib/prisma';
import { normalizeLanguage, SupportedLanguage } from './index';

export async function getUserPreferredLanguage(userId?: string | null): Promise<SupportedLanguage> {
  if (!userId) return 'en';
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { preferredLanguage: true },
    });
    return normalizeLanguage(user?.preferredLanguage);
  } catch {
    return 'en';
  }
}
