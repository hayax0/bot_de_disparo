'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { startEngagementTracking, trackPageview } from '@/lib/analytics';

/** Coleta first-party do site público (ver src/lib/analytics.ts). Não renderiza nada. */
export function SiteAnalytics() {
  const pathname = usePathname();

  useEffect(() => startEngagementTracking(), []);
  useEffect(() => { if (pathname) trackPageview(pathname); }, [pathname]);

  return null;
}
