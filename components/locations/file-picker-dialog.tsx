'use client';

import { Check, Upload } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormStatus } from '@/components/ui/field-error';
import { defaultFileName } from '@/lib/files';
import type { EditorFile } from '@/lib/types';
import {
  stepLabel,
  UploadError,
  uploadLocationFile,
} from '@/lib/upload-client';

/**
 * Pick one of a location's library images, or upload a new one into the
 * library. Generic over what the pick is for: the caller saves it.
 */
export function FilePickerDialog({
  open,
  onOpenChange,
  locationId,
  files,
  currentId,
  maxUploadBytes,
  uploadBlocked,
  title,
  description,
  confirmLabel,
  onPick,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId: string;
  /** Already filtered to what may be picked. */
  files: EditorFile[];
  currentId: string | null;
  maxUploadBytes: number;
  /** Why "Upload new" can't be used right now (a library limit), or null. */
  uploadBlocked: string | null;
  title: string;
  description: string;
  confirmLabel: string;
  /** Save the pick; resolve to an error message, or null when done. */
  onPick: (file: EditorFile) => Promise<string | null>;
  /** A new upload, already saved as the pick (setAsProfile). */
  onUploaded: (file: EditorFile) => void;
}) {
  const [selected, setSelected] = useState<string | null>(currentId);
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Each opening starts from the current pick.
  useEffect(() => {
    if (!open) return;
    setSelected(currentId);
    setError('');
  }, [open, currentId]);

  function confirm() {
    const file = files.find((f) => f.id === selected);
    if (!file) return;
    setError('');
    startTransition(async () => {
      const err = await onPick(file);
      if (err) setError(err);
      else onOpenChange(false);
    });
  }

  function upload(file: File) {
    setError('');
    startTransition(async () => {
      try {
        const saved = await uploadLocationFile(locationId, file, {
          name: defaultFileName(file.name),
          maxUploadBytes,
          setAsProfile: true,
          onStep: (s) => setStep(stepLabel(s)),
        });
        onUploaded(saved);
        onOpenChange(false);
      } catch (err) {
        setError(
          err instanceof UploadError
            ? err.message
            : 'Upload failed. Try again.',
        );
      } finally {
        setStep('');
        if (inputRef.current) inputRef.current.value = '';
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {files.length === 0 ? (
          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            No images in Files yet. Upload one.
          </p>
        ) : (
          // Native radios: arrow keys move the choice, Space/Enter pick.
          <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <legend className="sr-only">Images in Files</legend>
            {files.map((f) => (
              <label
                key={f.id}
                className="group relative flex cursor-pointer flex-col gap-1 rounded-lg border p-1.5 has-[:checked]:border-foreground has-[:checked]:ring-2 has-[:checked]:ring-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2"
              >
                <input
                  type="radio"
                  name="picked-file"
                  value={f.id}
                  checked={selected === f.id}
                  onChange={() => setSelected(f.id)}
                  className="sr-only"
                />
                <span className="block aspect-[4/3] overflow-hidden rounded-md bg-muted">
                  <img
                    src={f.thumb_url ?? f.url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                  />
                </span>
                <span className="line-clamp-2 break-words px-0.5 text-sm">
                  {f.name}
                  {f.id === currentId && (
                    <span className="text-muted-foreground"> (current)</span>
                  )}
                </span>
                {/* Selected mark: shape, not just the ring color. */}
                <span
                  aria-hidden
                  className="absolute right-2.5 top-2.5 hidden size-6 items-center justify-center rounded-full bg-foreground text-background group-has-[:checked]:flex"
                >
                  <Check className="size-4" />
                </span>
              </label>
            ))}
          </fieldset>
        )}

        <FormStatus tone={error ? 'error' : step ? 'info' : undefined}>
          {error || step}
        </FormStatus>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) upload(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            aria-disabled={uploadBlocked ? true : undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            onClick={() => {
              if (uploadBlocked) setError(uploadBlocked);
              else inputRef.current?.click();
            }}
          >
            <Upload aria-hidden />
            Upload new image
          </Button>
          {files.length > 0 && (
            <Button
              type="button"
              disabled={pending || !selected || selected === currentId}
              onClick={confirm}
            >
              {confirmLabel}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
