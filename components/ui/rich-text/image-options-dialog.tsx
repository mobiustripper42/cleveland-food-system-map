'use client';

import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  canWrap,
  type FileImageProps,
  IMAGE_ALIGN_LABELS,
  IMAGE_ALIGNS,
  IMAGE_SIZE_LABELS,
  IMAGE_SIZES,
  type ImageAlign,
  type ImageSize,
} from './file-image-node';

export type ImageOptions = Pick<
  FileImageProps,
  'alt' | 'align' | 'size' | 'wrap'
>;

/**
 * Position, size, text wrap and alt text for one content image. Edits a
 * copy; OK applies it all at once, Cancel leaves the image as it was.
 */
export function ImageOptionsDialog({
  open,
  onOpenChange,
  image,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The image as it is now (null while closed). */
  image: (ImageOptions & { src: string }) | null;
  onApply: (options: ImageOptions) => void;
}) {
  const [draft, setDraft] = useState<ImageOptions | null>(null);
  const altId = useId();

  // Each opening starts from the image's current settings — only on
  // opening, so editor updates behind the dialog don't reset the draft.
  useEffect(() => {
    if (open && image) {
      setDraft({
        alt: image.alt,
        align: image.align,
        size: image.size,
        wrap: image.wrap,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (patch: Partial<ImageOptions>) =>
    setDraft((d) => (d ? { ...d, ...patch } : d));
  const wrappable = draft ? canWrap(draft.align, draft.size) : false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Image options</DialogTitle>
          <DialogDescription>
            How the image sits on the page. Phones always show it on its own
            line.
          </DialogDescription>
        </DialogHeader>

        {draft && image && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              // Inside the editor's form: don't submit that one.
              e.preventDefault();
              e.stopPropagation();
              onApply(draft);
              onOpenChange(false);
            }}
          >
            <img
              src={image.src}
              alt=""
              className="max-h-40 w-auto self-start rounded-sm border"
            />

            <RadioRow<ImageAlign>
              legend="Position"
              name="image-align"
              options={IMAGE_ALIGNS.map((a) => [a, IMAGE_ALIGN_LABELS[a]])}
              value={draft.align}
              onChange={(align) => set({ align })}
            />
            <RadioRow<ImageSize>
              legend="Size"
              name="image-size"
              options={IMAGE_SIZES.map((s) => [s, IMAGE_SIZE_LABELS[s]])}
              value={draft.size}
              onChange={(size) => set({ size })}
            />

            <div className="flex flex-col gap-1">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                <input
                  type="checkbox"
                  checked={draft.wrap && wrappable}
                  disabled={!wrappable}
                  onChange={(e) => set({ wrap: e.target.checked })}
                  className="size-5 accent-foreground"
                />
                Wrap text around the image
              </label>
              <p className="text-sm text-muted-foreground">
                {wrappable
                  ? 'Note: Place the image FIRST in the editor and text following it to wrap correctly'
                  : 'Pick Left or Right, and a size smaller than full width, to wrap text.'}
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor={altId}>Description (alt text)</Label>
              <Input
                id={altId}
                value={draft.alt}
                onChange={(e) => set({ alt: e.target.value })}
                aria-describedby={`${altId}-help`}
              />
              <p id={`${altId}-help`} className="text-sm text-muted-foreground">
                What the picture shows, for people who can&apos;t see it.
                {!draft.alt.trim() && ' Leave empty only if it’s decoration.'}
              </p>
            </div>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit">OK</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Native radios as a row of buttons: arrow keys move, the pick is filled. */
function RadioRow<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
}: {
  legend: string;
  name: string;
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <label
            key={v}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-input px-3 text-sm has-[:checked]:border-foreground has-[:checked]:bg-foreground has-[:checked]:text-background has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 md:min-h-9"
          >
            <input
              type="radio"
              name={name}
              value={v}
              checked={v === value}
              onChange={() => onChange(v)}
              className="sr-only"
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
