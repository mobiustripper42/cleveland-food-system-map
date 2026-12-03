'use client';

import { FileText, Images, Users } from 'lucide-react';
import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EDITOR_TABS, type EditorTab } from '@/lib/editor-tabs';
import type { EditableLocation } from '@/lib/types';
import { LocationEditForm } from './location-edit-form';
import { LocationFiles } from './location-files';
import { LocationPeople } from './location-people';
import { ProfilePhotoField } from './profile-photo-field';

const ICONS = { details: FileText, files: Images, people: Users };

/**
 * The location editor, one tab per concern. Panels stay mounted while hidden,
 * so unsaved Details input survives a trip to another tab. `?tab=` deep-links.
 */
export function LocationEditorTabs({
  data,
  initialTab,
}: {
  data: EditableLocation;
  initialTab: EditorTab;
}) {
  const { location, files, profileFileId, fileLimits, editor, people } = data;
  const [tab, setTab] = useState<EditorTab>(initialTab);
  const [detailsDirty, setDetailsDirty] = useState(false);

  function select(value: string) {
    const next = value as EditorTab;
    setTab(next);
    const qs = next === 'details' ? '' : `?tab=${next}`;
    if (qs !== window.location.search) {
      window.history.replaceState(null, '', window.location.pathname + qs);
    }
  }

  const labels: Record<EditorTab, string> = {
    details: 'Details',
    files: 'Files',
    people: editor ? 'People' : 'Contacts',
  };
  const counts: Partial<Record<EditorTab, number>> = {
    files: files.length,
    people: people.length,
  };

  return (
    <Tabs value={tab} onValueChange={select} className="flex flex-col gap-6">
      {/* Sticky so switching is one tap away from anywhere in a long form. */}
      <TabsList
        aria-label="Edit sections"
        className="sticky top-0 z-10 grid grid-cols-3 bg-background md:flex"
      >
        {EDITOR_TABS.map((t) => {
          const Icon = ICONS[t];
          return (
            <TabsTrigger
              key={t}
              value={t}
              className="gap-1 px-1 md:gap-1.5 md:px-4"
            >
              <Icon
                aria-hidden
                className="hidden size-4 shrink-0 min-[360px]:block"
              />
              {labels[t]}
              {counts[t] !== undefined && (
                <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                  {counts[t]}
                </span>
              )}
              {t === 'details' && detailsDirty && (
                <>
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full bg-foreground"
                  />
                  <span className="sr-only">(unsaved changes)</span>
                </>
              )}
            </TabsTrigger>
          );
        })}
      </TabsList>

      <TabsContent value="details" forceMount className="max-w-3xl">
        <div className="flex flex-col gap-8">
          <ProfilePhotoField
            locationId={location.id}
            locationName={location.name}
            files={files}
            profileFileId={profileFileId}
            limits={fileLimits}
          />
          <LocationEditForm
            location={location}
            editor={editor}
            onDirtyChange={setDetailsDirty}
          />
        </div>
      </TabsContent>

      <TabsContent value="files" forceMount>
        <LocationFiles
          locationId={location.id}
          files={files}
          profileFileId={profileFileId}
          limits={fileLimits}
        />
      </TabsContent>

      <TabsContent value="people" forceMount className="max-w-3xl">
        <LocationPeople
          locationId={location.id}
          category={location.category}
          people={people}
          editor={editor}
        />
      </TabsContent>
    </Tabs>
  );
}
