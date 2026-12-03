'use client';

import Link from 'next/link';
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { FormStatus } from '@/components/ui/field-error';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import {
  type ContentPreview,
  previewLocationContent,
  saveLocationContent,
  type SaveContentState,
} from '@/app/(site)/locations/content-actions';
import {
  CONTENT_SECTION_HELP,
  CONTENT_SECTION_LABELS,
  type ContentSection,
} from '@/lib/content-sections';
import type { FileLimits } from '@/lib/files';
import type { EditorFile } from '@/lib/types';

type View = 'edit' | 'preview' | 'html';

/**
 * One rich-text content section (About; History later) with its own Save.
 * Images and PDF links come from the location's Files. Edit shows images as
 * placeholder cards; Preview renders the unsaved text as the page will, and
 * HTML shows what will be stored — both from the server's own sanitizer.
 */
export function LocationContentForm({
  locationId,
  section,
  html,
  files,
  limits,
  onDirtyChange,
}: {
  locationId: string;
  section: ContentSection;
  /** Rendered HTML (file references resolved), or null when empty. */
  html: string | null;
  files: EditorFile[];
  limits: FileLimits;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [state, formAction, pending] = useActionState<
    SaveContentState,
    FormData
  >(saveLocationContent.bind(null, locationId, section), { status: 'idle' });
  const [dirty, setDirty] = useState(false);
  // Loaded once: a save's refresh() brings new props, and reloading the
  // editor then would drop the caret (or anything typed meanwhile).
  const [initialHtml] = useState(html);
  const formRef = useRef<HTMLFormElement>(null);
  useUnsavedChangesGuard(dirty);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    if (state.status === 'saved') setDirty(false);
  }, [state]);

  const [view, setView] = useState<View>('edit');
  const [preview, setPreview] = useState<ContentPreview | null>(null);
  const [previewing, startPreview] = useTransition();

  /** The editor's current HTML (its hidden input). */
  function currentHtml() {
    const input = formRef.current?.elements.namedItem('html');
    return input instanceof HTMLInputElement ? input.value : '';
  }

  function show(next: string) {
    const v = next as View;
    setView(v);
    if (v === 'edit') return;
    startPreview(async () => {
      setPreview(await previewLocationContent(locationId, currentHtml()));
    });
  }

  const label = CONTENT_SECTION_LABELS[section];
  const id = `content-${section}`;

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        // Manual submit: a plain `action` resets the form afterwards.
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-label`} className="text-lg font-semibold">
          {label}
        </h2>
        <p id={`${id}-help`} className="text-sm text-muted-foreground">
          {CONTENT_SECTION_HELP[section]}
        </p>
      </div>
      <Tabs value={view} onValueChange={show} className="flex flex-col gap-3">
        <TabsList aria-label={`${label} view`}>
          <TabsTrigger value="edit">Edit</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger value="html">HTML</TabsTrigger>
        </TabsList>
        {/* Stays mounted: the editor keeps its state while previewing. */}
        <TabsContent
          value="edit"
          forceMount
          className="data-[state=inactive]:hidden"
        >
          <RichTextEditor
            id={id}
            name="html"
            defaultValue={initialHtml}
            labelledBy={`${id}-label`}
            describedBy={`${id}-help`}
            onChange={() => setDirty(true)}
            content={{ locationId, files, limits }}
          />
        </TabsContent>
        <TabsContent value="preview">
          <PreviewPane pending={previewing} preview={preview}>
            {(p) =>
              p.rendered ? (
                // Same classes as the location page's About section.
                <div className="max-w-2xl rounded-md border border-border p-4">
                  <div
                    className="rich-text rich-content text-base leading-normal text-foreground [overflow-wrap:anywhere]"
                    // From sanitizeContent 'render' on the server.
                    dangerouslySetInnerHTML={{ __html: p.rendered }}
                  />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nothing to show yet — {label} is empty.
                </p>
              )
            }
          </PreviewPane>
        </TabsContent>
        <TabsContent value="html">
          <PreviewPane pending={previewing} preview={preview}>
            {(p) => (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground">
                  What Save will store (read-only). Images and PDF links are
                  kept by file id; the page fills in their addresses.
                </p>
                <pre className="max-h-[60dvh] overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-muted/50 p-3 font-mono text-sm">
                  {formatHtml(p.stored) || '(empty)'}
                </pre>
              </div>
            )}
          </PreviewPane>
        </TabsContent>
      </Tabs>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : `Save ${label}`}
        </Button>
        <FormStatus
          tone={state.status === 'saved' ? 'success' : 'error'}
          className="flex-1"
        >
          {!dirty && state.status === 'saved' && (
            <>
              {state.message}{' '}
              <Link href={`/locations/${locationId}`} className="link">
                View
              </Link>
            </>
          )}
          {state.status === 'error' && state.message}
        </FormStatus>
      </div>
    </form>
  );
}

function PreviewPane({
  pending,
  preview,
  children,
}: {
  pending: boolean;
  preview: ContentPreview | null;
  children: (p: Extract<ContentPreview, { status: 'ok' }>) => React.ReactNode;
}) {
  if (pending || !preview) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading…
      </p>
    );
  }
  if (preview.status === 'error') {
    return <FormStatus tone="error">{preview.message}</FormStatus>;
  }
  return children(preview);
}

/** One block element per line, so the stored HTML is readable. */
function formatHtml(html: string) {
  return html
    .replace(/(<\/(?:p|ul|ol|li)>|<hr \/>|<img [^>]*>)/g, '$1\n')
    .replace(/(<(?:ul|ol)>)/g, '$1\n')
    .trim();
}
