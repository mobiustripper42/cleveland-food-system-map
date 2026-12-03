'use client';

import {
  ExternalLink,
  FileText,
  ImageIcon,
  MoreVertical,
  Pencil,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FieldError, FormStatus } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import {
  deleteFile,
  renameFile,
  setProfileFile,
} from '@/app/(site)/locations/file-actions';
import {
  ACCEPT,
  defaultFileName,
  FILE_KIND_LABELS,
  type FileLimits,
  formatBytes,
  NAME_MAX,
} from '@/lib/files';
import type { EditorFile } from '@/lib/types';
import {
  stepLabel,
  UploadError,
  uploadLocationFile,
  type UploadStep,
} from '@/lib/upload-client';

const UPLOAD_BUTTON_ID = 'file-upload-button';
/** Uploads in flight at once; the rest wait their turn. */
const CONCURRENCY = 2;

type QueueItem = {
  id: string;
  name: string;
  file: File;
  state: { step: 'waiting' } | UploadStep | { step: 'error'; message: string };
};

/** A location's file library: upload, rename, set as photo, delete. */
export function LocationFiles({
  locationId,
  files,
  profileFileId,
  limits,
  fileUses = {},
}: {
  locationId: string;
  files: EditorFile[];
  profileFileId: string | null;
  limits: FileLimits;
  /** File id → labels of the content sections that show it. */
  fileUses?: Record<string, string[]>;
}) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [status, setStatus] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const running = useRef(new Set<string>());

  const update = (id: string, state: QueueItem['state']) =>
    setQueue((q) => q.map((i) => (i.id === id ? { ...i, state } : i)));

  // Start waiting uploads while there's room.
  useEffect(() => {
    const free = CONCURRENCY - running.current.size;
    if (free <= 0) return;
    const next = queue
      .filter((i) => i.state.step === 'waiting' && !running.current.has(i.id))
      .slice(0, free);
    for (const item of next) {
      running.current.add(item.id);
      update(item.id, { step: 'scaling' });
      uploadLocationFile(locationId, item.file, {
        name: item.name,
        maxUploadBytes: limits.maxUploadBytes,
        onStep: (s) => update(item.id, s),
      })
        .then((file) => {
          setQueue((q) => q.filter((i) => i.id !== item.id));
          setStatus({ tone: 'success', text: `Uploaded “${file.name}”.` });
        })
        .catch((err) => {
          update(item.id, {
            step: 'error',
            message:
              err instanceof UploadError
                ? err.message
                : 'Upload failed. Try again.',
          });
        })
        .finally(() => {
          running.current.delete(item.id);
          // Re-run the effect to pick up the next waiting item.
          setQueue((q) => [...q]);
        });
    }
  }, [queue, locationId, limits.maxUploadBytes]);

  // Uploads still in flight count against the file limit; failed ones don't.
  const inFlight = queue.filter((i) => i.state.step !== 'error').length;
  const slots = Math.max(0, limits.maxFiles - files.length - inFlight);
  const usedBytes = files.reduce((n, f) => n + f.bytes, 0);
  const full = slots === 0;

  function add(list: FileList | null) {
    if (!list?.length) return;
    const picked = Array.from(list);
    const fits = picked.slice(0, slots);
    const skipped = picked.slice(slots);
    setStatus(
      skipped.length
        ? {
            tone: 'error',
            text: `A location can have ${limits.maxFiles} files. Not uploaded: ${skipped
              .map((f) => f.name)
              .join(', ')}.`,
          }
        : null,
    );
    setQueue((q) => [
      ...q,
      ...fits.map((file) => ({
        id: crypto.randomUUID(),
        name: defaultFileName(file.name),
        file,
        state: { step: 'waiting' as const },
      })),
    ]);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <section aria-labelledby="files-heading" className="flex flex-col gap-6">
      <div>
        <h2 id="files-heading" className="text-lg font-semibold">
          Files
        </h2>
        <p className="text-sm text-muted-foreground">
          Photos and PDFs for this location, like flyers, maps, or forms. Anyone
          with a file&apos;s link can open it.
        </p>
      </div>

      {/* Drop target on desktop; the button is the way in everywhere. */}
      <div
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (full) {
            setStatus({
              tone: 'error',
              text: 'File limit reached. Delete a file to upload another.',
            });
          } else add(e.dataTransfer.files);
        }}
        className={`flex flex-col gap-3 md:items-center md:rounded-lg md:border-2 md:border-dashed md:p-6 md:text-center ${
          dragging ? 'md:border-foreground md:bg-muted' : 'md:border-border'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          onChange={(e) => add(e.currentTarget.files)}
        />
        {/* aria-disabled, not disabled: it stays focusable, so focus can
            land here after a delete and the reason below is reachable. */}
        <Button
          id={UPLOAD_BUTTON_ID}
          type="button"
          className="w-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50 md:w-auto"
          aria-disabled={full || undefined}
          aria-describedby="files-limits"
          onClick={() => {
            if (!full) inputRef.current?.click();
          }}
        >
          <Upload aria-hidden />
          Upload images or PDFs
        </Button>
        <div id="files-limits" className="text-sm text-muted-foreground">
          <p>
            <span className="hidden md:inline">Or drag files here. </span>
            Up to {formatBytes(limits.maxUploadBytes)} each. Images are resized
            to 1600px (GIFs lose animation).
          </p>
          <p className="tabular-nums">
            {files.length} of {limits.maxFiles} files · {formatBytes(usedBytes)}{' '}
            of {formatBytes(limits.maxStorageBytes)} used
          </p>
          {full && (
            <p className="font-semibold text-foreground">
              File limit reached. Delete a file to upload another.
            </p>
          )}
        </div>
      </div>

      <div aria-live="polite" className="flex flex-col gap-2">
        {queue.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Uploads">
            {queue.map((item) => (
              <li
                key={item.id}
                className="flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1 truncate font-medium">
                  {item.name}
                </span>
                {item.state.step === 'error' ? (
                  <>
                    <FieldError className="min-w-0 shrink">
                      {item.state.message}
                    </FieldError>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Dismiss ${item.name}`}
                      onClick={() =>
                        setQueue((q) => q.filter((i) => i.id !== item.id))
                      }
                    >
                      <X aria-hidden />
                    </Button>
                  </>
                ) : (
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {item.state.step === 'waiting'
                      ? 'Waiting…'
                      : stepLabel(item.state)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <FormStatus tone={status?.tone}>{status?.text}</FormStatus>
      </div>

      {files.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          No files yet. Upload a photo to use as this location&apos;s picture,
          or a PDF to share.
        </p>
      ) : (
        <ul
          aria-label="Library"
          className="flex flex-col divide-y md:grid md:grid-cols-3 md:gap-4 md:divide-y-0 lg:grid-cols-4"
        >
          {files.map((f) => (
            <FileItem
              key={f.id}
              locationId={locationId}
              file={f}
              isProfile={f.id === profileFileId}
              usedIn={fileUses[f.id] ?? []}
              onStatus={setStatus}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function FileItem({
  locationId,
  file,
  isProfile,
  usedIn,
  onStatus,
}: {
  locationId: string;
  file: EditorFile;
  isProfile: boolean;
  usedIn: string[];
  onStatus: (s: { tone: 'success' | 'error'; text: string }) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const focusElsewhere = useRef(false);
  const itemRef = useRef<HTMLLIElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isImage = file.kind === 'image';
  const errorId = `rename-error-${file.id}`;

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  function closeRename() {
    setRenaming(false);
    setRenameError('');
    requestAnimationFrame(() => menuRef.current?.focus());
  }

  function saveName(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get('name');
    startTransition(async () => {
      const res = await renameFile(locationId, file.id, String(name ?? ''));
      if (res.status === 'error') {
        setRenameError(res.message);
        inputRef.current?.focus();
      } else if (res.status === 'done') {
        onStatus({ tone: 'success', text: res.message });
        closeRename();
      }
    });
  }

  function makeProfile() {
    startTransition(async () => {
      const res = await setProfileFile(locationId, file.id);
      if (res.status === 'error')
        onStatus({ tone: 'error', text: res.message });
      else if (res.status === 'done') {
        onStatus({ tone: 'success', text: `“${file.name}” is now the photo.` });
      }
    });
  }

  function remove() {
    // Where focus goes once this item is gone: a neighbor, else Upload.
    const li = itemRef.current;
    const neighbor = (
      li?.nextElementSibling ?? li?.previousElementSibling
    )?.querySelector<HTMLElement>('[data-file-menu]');
    startTransition(async () => {
      const res = await deleteFile(locationId, file.id);
      if (res.status === 'error') {
        onStatus({ tone: 'error', text: res.message });
        menuRef.current?.focus();
        return;
      }
      if (res.status === 'done')
        onStatus({ tone: 'success', text: res.message });
      (neighbor ?? document.getElementById(UPLOAD_BUTTON_ID))?.focus();
    });
  }

  const meta = [
    FILE_KIND_LABELS[file.kind],
    formatBytes(file.bytes),
    isImage && file.width && file.height
      ? `${file.width}×${file.height}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li
      ref={itemRef}
      aria-busy={pending}
      className={`relative flex items-center gap-3 py-3 md:flex-col md:items-stretch md:gap-2 md:rounded-lg md:border md:p-2 ${
        pending ? 'opacity-60' : ''
      }`}
    >
      {/* Duplicate of the name link: hidden from AT and tab order. */}
      <a
        href={file.url}
        target="_blank"
        rel="noopener"
        tabIndex={-1}
        aria-hidden
        className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted md:aspect-[4/3] md:size-auto md:w-full"
      >
        {isImage ? (
          <img
            src={file.thumb_url ?? file.url}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : (
          <FileText className="size-6 text-muted-foreground md:size-10" />
        )}
      </a>

      <div className="flex min-w-0 flex-1 flex-col gap-1 md:pr-0">
        {renaming ? (
          <form
            onSubmit={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                closeRename();
              }
            }}
            className="flex flex-col gap-2"
          >
            <label htmlFor={`rename-${file.id}`} className="sr-only">
              Name for {file.name}
            </label>
            <Input
              ref={inputRef}
              id={`rename-${file.id}`}
              name="name"
              defaultValue={file.name}
              maxLength={NAME_MAX}
              required
              aria-invalid={renameError ? true : undefined}
              aria-describedby={renameError ? errorId : undefined}
            />
            <FieldError id={errorId}>{renameError}</FieldError>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={pending}>
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={closeRename}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <>
            <a
              href={file.url}
              target="_blank"
              rel="noopener"
              className="link line-clamp-2 break-words font-medium md:pr-1"
            >
              {file.name}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <p className="text-xs text-muted-foreground">{meta}</p>
            {isProfile && (
              <p className="inline-flex w-fit items-center gap-1 rounded-full bg-foreground px-2 py-0.5 text-xs font-medium text-background">
                <Star aria-hidden className="size-3" />
                Profile photo
              </p>
            )}
          </>
        )}
      </div>

      {!renaming && (
        <div className="flex shrink-0 items-center md:absolute md:right-3 md:top-3">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                ref={menuRef}
                data-file-menu
                type="button"
                variant="outline"
                size="icon"
                disabled={pending}
                aria-label={`Actions for ${file.name}`}
                className="md:bg-background/95"
              >
                <MoreVertical aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              // Rename and Delete move focus themselves.
              onCloseAutoFocus={(e) => {
                if (focusElsewhere.current) {
                  e.preventDefault();
                  focusElsewhere.current = false;
                }
              }}
            >
              <DropdownMenuItem asChild>
                <a href={file.url} target="_blank" rel="noopener">
                  <ExternalLink aria-hidden />
                  Open
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  focusElsewhere.current = true;
                  setRenaming(true);
                }}
              >
                <Pencil aria-hidden />
                Rename
              </DropdownMenuItem>
              {isImage && !isProfile && (
                <DropdownMenuItem onSelect={makeProfile}>
                  <ImageIcon aria-hidden />
                  Use as profile photo
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  focusElsewhere.current = true;
                  setConfirmDelete(true);
                }}
              >
                <Trash2 aria-hidden />
                Delete…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(open) => {
          setConfirmDelete(open);
          if (!open) menuRef.current?.focus();
        }}
        title={`Delete “${file.name}”?`}
        description={[
          isProfile
            ? "It's the profile photo, so it comes off the map too. It's removed from storage and can't be recovered."
            : "It's removed from storage and can't be recovered. Links to it will stop working.",
          usedIn.length > 0 &&
            `It's used in ${usedIn.join(' and ')}, and will disappear from there.`,
        ]
          .filter(Boolean)
          .join(' ')}
        confirmLabel="Delete file"
        cancelLabel="Keep file"
        onConfirm={remove}
      />
    </li>
  );
}
