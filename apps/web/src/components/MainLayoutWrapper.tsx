'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export const RETAIL_HIDE_SIDEBAR_KEY = 'tolee_retail_hide_sidebar';
export const RETAIL_SIDEBAR_EVENT = 'tolee:retail-sidebar-toggle';

/**
 * Routes where the main top branding header should NOT appear on mobile
 * (Aligned with modern social UI/UX paradigms like Instagram, Messenger & WhatsApp)
 */
export function isStandaloneMicrositeRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === '/expo/krishna-laptops' ||
    pathname.startsWith('/expo/krishna-laptops/') ||
    pathname === '/expo/she-and-he-family-salon' ||
    pathname.startsWith('/expo/she-and-he-family-salon/') ||
    /^\/expo\/[^/]+\/offers\/?$/.test(pathname)
  );
}

export function isMobileHeaderHiddenRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith('/chat') ||
    pathname.startsWith('/u/') ||
    pathname === '/profile' ||
    pathname.startsWith('/reels') ||
    pathname.startsWith('/live/broadcast') ||
    pathname.startsWith('/live/meeting') ||
    pathname === '/' ||
    pathname === '/login'
  );
}

interface MainLayoutWrapperProps {
  children: React.ReactNode;
  sidebar?: React.ReactNode;
  isAuthenticated: boolean;
}

export function MainLayoutWrapper({
  children,
  sidebar,
  isAuthenticated,
}: MainLayoutWrapperProps) {
  const pathname = usePathname();
  const isReels = pathname?.startsWith('/reels') || pathname?.startsWith('/reel');
  const isAIManager = pathname?.startsWith('/ai-manager');
  const isRetailDashboard = pathname?.startsWith('/expo/dashboard');
  const isStandaloneMicrosite = isStandaloneMicrositeRoute(pathname);
  const isWorkspace = isReels || isAIManager;
  const hideMobileHeader = isMobileHeaderHiddenRoute(pathname);

  const [hideRetailSidebar, setHideRetailSidebar] = useState(false);

  useEffect(() => {
    const sync = () => {
      try {
        setHideRetailSidebar(window.localStorage.getItem(RETAIL_HIDE_SIDEBAR_KEY) === '1');
      } catch {
        setHideRetailSidebar(false);
      }
    };
    sync();
    window.addEventListener(RETAIL_SIDEBAR_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(RETAIL_SIDEBAR_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [pathname]);

  const suppressSidebar = isWorkspace || isStandaloneMicrosite || (isRetailDashboard && hideRetailSidebar);
  const isChat = pathname?.startsWith('/chat');

  return (
    <div className={cn(
      "flex flex-1 w-full relative",
      isWorkspace
        ? "p-0 m-0 h-[100dvh] overflow-hidden pt-0"
        : isStandaloneMicrosite
        ? "pt-0 pb-0"
        : cn(
            isChat || !isAuthenticated ? "pb-0" : "pb-16 lg:pb-0",
            hideMobileHeader ? "pt-0 md:pt-16" : "pt-14 sm:pt-16"
          )
    )}>
      {!suppressSidebar && sidebar}
      <div className={cn(
        "flex-grow w-full min-w-0 overflow-x-clip",
        isWorkspace ? "h-full flex flex-col" : (!suppressSidebar && isAuthenticated && "lg:pl-64")
      )}>
        {children}
      </div>
    </div>
  );
}
