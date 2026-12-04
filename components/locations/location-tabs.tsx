'use client';

import { BookOpen, History, Mail } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CONTENT_SECTION_LABELS } from '@/lib/content-sections';
import {
  LOCATION_TABS,
  type LocationTab,
  parseLocationTab,
} from '@/lib/location-tabs';

const ICONS: Record<LocationTab, typeof Mail> = {
  about: BookOpen,
  history: History,
  contact: Mail,
};

const LABELS: Record<LocationTab, string> = {
  ...CONTENT_SECTION_LABELS,
  contact: 'Contact',
};

/**
 * The public location page's tabs. A tab shows only if it has a panel; the
 * first one is the default. `#<tab>` deep-links (a hash, not `?tab=`, so the
 * page stays prerendered). Panels stay mounted: hidden ones are still in the
 * HTML for crawlers, and a half-typed message survives a tab switch.
 */
export function LocationTabs({
  panels,
}: {
  panels: Partial<Record<LocationTab, ReactNode>>;
}) {
  const tabs = LOCATION_TABS.filter((t) => panels[t] != null);
  const first = tabs[0];
  const [tab, setTab] = useState<LocationTab>(first);

  // The hash is client-only: read it after hydration, and on back/forward.
  useEffect(() => {
    const sync = () => {
      const t = parseLocationTab(window.location.hash.slice(1));
      setTab(t && panels[t] != null ? t : first);
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
    // `panels` changes identity every render; which tabs exist is `tabs`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs.join(), first]);

  function select(value: string) {
    const next = value as LocationTab;
    setTab(next);
    const hash = next === first ? '' : `#${next}`;
    if (hash !== window.location.hash) {
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search + hash,
      );
    }
  }

  return (
    <Tabs value={tab} onValueChange={select} className="flex flex-col gap-4">
      <TabsList aria-label="Location sections">
        {tabs.map((t) => {
          const Icon = ICONS[t];
          return (
            <TabsTrigger key={t} value={t}>
              <Icon aria-hidden className="size-4 shrink-0" />
              {LABELS[t]}
            </TabsTrigger>
          );
        })}
      </TabsList>
      {tabs.map((t) => (
        <TabsContent key={t} value={t} forceMount>
          {panels[t]}
        </TabsContent>
      ))}
    </Tabs>
  );
}
