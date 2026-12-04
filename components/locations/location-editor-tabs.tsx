'use client';

import { BookOpen, FileText, History, Images, Users } from 'lucide-react';
import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  CONTENT_SECTION_LABELS,
  CONTENT_SECTIONS,
  type ContentSection,
} from '@/lib/content-sections';
import { EDITOR_TABS, type EditorTab } from '@/lib/editor-tabs';
import type { EditableLocation } from '@/lib/types';
import { LocationContentForm } from './location-content-form';
import { LocationEditForm } from './location-edit-form';
import { LocationFiles } from './location-files';
import { LocationPeople } from './location-people';
import { ProfilePhotoField } from './profile-photo-field';

const ICONS: Record<EditorTab, typeof FileText> = {
  details: FileText,
  about: BookOpen,
  history: History,
  files: Images,
  people: Users,
};

/**
 * The location editor, one tab per concern (each content section is its own
 * tab). Panels stay mounted while hidden, so unsaved input survives a trip to
 * another tab. `?tab=` deep-links.
 */
export function LocationEditorTabs({
  data,
  initialTab,
}: {
  data: EditableLocation;
  initialTab: EditorTab;
}) {
  const {
    location,
    content,
    files,
    fileUses,
    profileFileId,
    fileLimits,
    editor,
    people,
  } = data;
  const [tab, setTab] = useState<EditorTab>(initialTab);
  const [dirty, setDirty] = useState<Partial<Record<EditorTab, boolean>>>({});
  // Stable per tab, so the forms' effects don't re-run every render.
  const [markDirty] = useState(() => {
    const make = (t: EditorTab) => (d: boolean) =>
      setDirty((cur) => (cur[t] === d ? cur : { ...cur, [t]: d }));
    return Object.fromEntries(EDITOR_TABS.map((t) => [t, make(t)])) as Record<
      EditorTab,
      (d: boolean) => void
    >;
  });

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
    ...CONTENT_SECTION_LABELS,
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
        className="sticky top-0 z-10 grid grid-cols-5 bg-background md:flex"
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
                <span className="hidden rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground min-[400px]:inline">
                  {counts[t]}
                </span>
              )}
              {dirty[t] && (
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
            onDirtyChange={markDirty.details}
          />
        </div>
      </TabsContent>

      {CONTENT_SECTIONS.map((section: ContentSection) => (
        <TabsContent
          key={section}
          value={section}
          forceMount
          className="max-w-3xl"
        >
          <LocationContentForm
            locationId={location.id}
            section={section}
            html={content[section]}
            files={files}
            limits={fileLimits}
            onDirtyChange={markDirty[section]}
          />
        </TabsContent>
      ))}

      <TabsContent value="files" forceMount>
        <LocationFiles
          locationId={location.id}
          files={files}
          profileFileId={profileFileId}
          limits={fileLimits}
          fileUses={fileUses}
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
