'use client';

import { ImageIcon } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { FormStatus } from '@/components/ui/field-error';
import { setProfileFile } from '@/app/(site)/locations/file-actions';
import type { FileLimits } from '@/lib/files';
import type { EditorFile } from '@/lib/types';
import { FilePickerDialog } from './file-picker-dialog';

/**
 * The location's photo: a link to one of its library images. Saved as soon
 * as it's picked, independent of the details form's Save.
 */
export function ProfilePhotoField({
  locationId,
  locationName,
  files,
  profileFileId,
  limits,
}: {
  locationId: string;
  locationName: string;
  files: EditorFile[];
  profileFileId: string | null;
  limits: FileLimits;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const images = files.filter((f) => f.kind === 'image');
  const current = images.find((f) => f.id === profileFileId) ?? null;

  function remove() {
    setMessage(null);
    startTransition(async () => {
      const res = await setProfileFile(locationId, null);
      if (res.status === 'error')
        setMessage({ tone: 'error', text: res.message });
      else if (res.status === 'done') {
        setMessage({ tone: 'success', text: res.message });
      }
    });
  }

  return (
    <section aria-labelledby="photo-heading" className="flex flex-col gap-3">
      <div>
        <h2 id="photo-heading" className="text-lg font-semibold">
          Photo
        </h2>
        <p className="text-sm text-muted-foreground">
          Shown on the map and the location&apos;s page. Picked from Files, or
          uploaded there.
        </p>
      </div>

      {/* The 4/3 box is always there, so adding a first photo doesn't shift the page. */}
      <div className="relative aspect-[4/3] w-full max-w-sm overflow-hidden rounded-md border border-border bg-muted">
        {current ? (
          <img
            src={current.url}
            alt={`Current photo of ${locationName}`}
            width={current.width ?? undefined}
            height={current.height ?? undefined}
            className="size-full object-cover"
          />
        ) : (
          <p className="flex size-full items-center justify-center p-4 text-center text-sm text-muted-foreground">
            No photo yet
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            setMessage(null);
            setOpen(true);
          }}
        >
          <ImageIcon aria-hidden />
          {current ? 'Change photo' : 'Add a photo'}
        </Button>
        {current && (
          <ConfirmButton
            disabled={pending}
            title={`Remove the photo for ${locationName}?`}
            description={`It comes off the map and the location's page. “${current.name}” stays in Files.`}
            confirmLabel="Remove photo"
            cancelLabel="Keep photo"
            onConfirm={remove}
          >
            Remove photo
          </ConfirmButton>
        )}
      </div>
      <FormStatus tone={message?.tone}>{message?.text}</FormStatus>

      <FilePickerDialog
        open={open}
        onOpenChange={setOpen}
        locationId={locationId}
        files={images}
        currentId={profileFileId}
        setAsProfile
        maxUploadBytes={limits.maxUploadBytes}
        uploadBlocked={
          files.length >= limits.maxFiles
            ? `This location has ${limits.maxFiles} files, the limit. Delete one in Files to upload another.`
            : null
        }
        title="Choose a photo"
        description="Pick an image from Files, or upload a new one. New uploads are added to Files."
        confirmLabel="Use this photo"
        onPick={async (f) => {
          const res = await setProfileFile(locationId, f.id);
          if (res.status === 'error') return res.message;
          setMessage({
            tone: 'success',
            text: `“${f.name}” is now the photo.`,
          });
          return null;
        }}
        onUploaded={(f) =>
          setMessage({
            tone: 'success',
            text: `Uploaded “${f.name}” as the photo.`,
          })
        }
      />
    </section>
  );
}
