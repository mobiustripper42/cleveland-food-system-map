'use client';

import { type ReactNode, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { fieldClass, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { parseEventbriteOrganizer } from '@/lib/events';
import { cn } from '@/lib/utils';
import {
  CATEGORY_LABELS,
  LOCATION_LIMITS,
  type LocationField,
  type LocationInput,
  PLOT_LABELS,
  SPROUT_LABEL,
  STATUS_LABELS,
  takesPrograms,
} from '@/lib/locations';
import { ProgramFields } from './program-fields';
import {
  findCoordinates,
  type FindCoordinatesResult,
} from '@/app/(site)/locations/actions';

export type LocationDefaults = Partial<
  { [K in LocationField]: LocationInput[K] | null } & {
    /** Stored ward (edit form); derived from the coordinates on save. */
    ward: number | null;
  }
>;

/** One bordered group of the form: heading, one-line help, fields. */
function FormSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="flex flex-col gap-4 rounded-lg border border-border p-4 md:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-heading`} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/**
 * The location inputs (uncontrolled), shared by the create and edit forms,
 * (benefits too, for markets and farms) in groups: Basics, Photo (edit only), Location, Online.
 * Remount (change `key`) to reset them. `editor` adds the editor-only
 * fields (status, Sprout). `locationId` lets an owner use the
 * address lookup for their own location. `photo` is the edit form's photo
 * picker, which saves on its own. `onRichChange` reports edits in
 * the rich-text field, which the form's own onChange doesn't see.
 */
export function LocationFields({
  defaults = {},
  errors,
  editor,
  locationId,
  photo,
  onRichChange,
}: {
  defaults?: LocationDefaults;
  errors: Partial<Record<LocationField, string>>;
  editor: boolean;
  locationId?: string;
  photo?: ReactNode;
  onRichChange?: () => void;
}) {
  const [lookup, setLookup] = useState<FindCoordinatesResult | null>(null);
  const [looking, startLookup] = useTransition();
  // Plots and Sprout apply to gardens only: follow the (uncontrolled) category select.
  const [category, setCategory] = useState<string>(defaults.category ?? '');
  function lookUp(e: React.MouseEvent<HTMLButtonElement>) {
    const form = e.currentTarget.form!;
    const data = new FormData(form);
    const get = (k: string) => (data.get(k) as string | null) ?? null;
    startLookup(async () => {
      const result = await findCoordinates(
        {
          street: get('street'),
          city: get('city'),
          state: get('state'),
          zip: get('zip'),
        },
        locationId,
      );
      if (result.status === 'found') {
        // Uncontrolled inputs: write straight to the DOM so typed values in
        // other fields are untouched.
        (form.elements.namedItem('lat') as HTMLInputElement).value = String(
          result.lat,
        );
        (form.elements.namedItem('lng') as HTMLInputElement).value = String(
          result.lng,
        );
      }
      setLookup(result);
    });
  }

  const field = (name: LocationField) => ({
    id: `loc-${name}`,
    name,
    defaultValue: defaults[name] == null ? undefined : String(defaults[name]),
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `loc-${name}-error` : undefined,
  });
  const error = (name: LocationField) => (
    <FieldError id={`loc-${name}-error`}>{errors[name]}</FieldError>
  );

  return (
    <>
      <FormSection
        id="loc-basics"
        title="Basics"
        description={
          <>
            Fields marked <span aria-hidden>*</span>
            <span className="sr-only">with an asterisk</span> are required.
          </>
        }
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="loc-name">Name *</Label>
          <Input {...field('name')} required maxLength={LOCATION_LIMITS.name} />
          {error('name')}
        </div>

        <div className="flex flex-col gap-4 sm:flex-row">
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor="loc-category">Category *</Label>
            <select
              {...field('category')}
              defaultValue={defaults.category ?? ''}
              onChange={(e) => setCategory(e.target.value)}
              required
              className={fieldClass}
            >
              <option value="" disabled>
                Choose…
              </option>
              {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {error('category')}
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor="loc-established">Established</Label>
            <Input
              {...field('established')}
              aria-describedby={cn(
                'loc-established-help',
                errors.established && 'loc-established-error',
              )}
              placeholder="e.g. 1998 or 1998-05"
              maxLength={10}
              autoComplete="off"
            />
            <p
              id="loc-established-help"
              className="text-sm text-muted-foreground"
            >
              Year, month, or full date (YYYY-MM-DD).
            </p>
            {error('established')}
          </div>
          {editor && (
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="loc-status">Status</Label>
              <select
                {...field('status')}
                defaultValue={defaults.status ?? 'draft'}
                className={fieldClass}
              >
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {error('status')}
            </div>
          )}
        </div>

        {category === 'garden' && (
          <div className="flex flex-col gap-1 sm:max-w-xs">
            <Label htmlFor="loc-plots">Plots available</Label>
            <select
              {...field('plots')}
              defaultValue={defaults.plots ?? ''}
              aria-describedby={cn(
                'loc-plots-help',
                errors.plots && 'loc-plots-error',
              )}
              className={fieldClass}
            >
              <option value="">Not specified</option>
              {Object.entries(PLOT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <p id="loc-plots-help" className="text-sm text-muted-foreground">
              Shown on the public page and map.
            </p>
            {error('plots')}
          </div>
        )}

        {takesPrograms(category) && (
          <ProgramFields
            programs={defaults.payment_programs ?? []}
            verifiedOn={defaults.programs_verified_on ?? null}
            errors={errors}
            onChange={onRichChange}
          />
        )}

        {editor && category === 'garden' && (
          <div className="flex flex-col gap-1">
            <div className="flex min-h-11 items-center gap-3">
              <input
                id="loc-sprout"
                name="sprout"
                type="checkbox"
                defaultChecked={!!defaults.sprout}
                aria-describedby="loc-sprout-help"
                className="size-5 accent-brand"
              />
              <Label htmlFor="loc-sprout">{SPROUT_LABEL}</Label>
            </div>
            <p id="loc-sprout-help" className="text-sm text-muted-foreground">
              This garden is in the Sprout program. Shown on its public page.
              Only editors can change it.
            </p>
          </div>
        )}
      </FormSection>

      {photo && (
        <FormSection
          id="loc-photo"
          title="Photo"
          description="Shown on the map and the location’s page. Saves as soon as you pick it — separate from Save changes."
        >
          {/* The picker's inputs (in a portal) would bubble onChange to the
              form and mark Details unsaved; the photo saves on its own. */}
          <div onChange={(e) => e.stopPropagation()}>{photo}</div>
        </FormSection>
      )}

      <FormSection
        id="loc-location"
        title="Location"
        description="Where it is. The address sets the map pin and the ward."
      >
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium">Address</legend>
          <div className="flex flex-col gap-1">
            <Label htmlFor="loc-street">Street</Label>
            <Input
              {...field('street')}
              maxLength={LOCATION_LIMITS.street}
              autoComplete="off"
              placeholder="1200 Starkweather Ave"
            />
            {error('street')}
          </div>
          <div className="grid grid-cols-[1fr_4.5rem] gap-3 sm:grid-cols-[1fr_4.5rem_7rem]">
            <div className="flex flex-col gap-1">
              <Label htmlFor="loc-city">City</Label>
              <Input {...field('city')} maxLength={LOCATION_LIMITS.city} />
              {error('city')}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="loc-state">State</Label>
              <Input
                {...field('state')}
                maxLength={2}
                autoCapitalize="characters"
              />
              {error('state')}
            </div>
            <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
              <Label htmlFor="loc-zip">ZIP</Label>
              <Input
                {...field('zip')}
                // Not inputMode="numeric": ZIP+4 needs the hyphen.
                autoComplete="postal-code"
                maxLength={10}
                placeholder="44113"
              />
              {error('zip')}
            </div>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Coordinates</legend>
          <div className="flex flex-col gap-1">
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={lookUp}
                disabled={looking}
              >
                {looking ? 'Looking up…' : 'Find coordinates from address'}
              </Button>
            </div>
            <p role="status" className="text-sm">
              {lookup?.status === 'error' && lookup.message}
              {lookup?.status === 'found' && (
                <>
                  Matched {lookup.matched}.{' '}
                  {lookup.outside &&
                    'That’s outside Cleveland — double-check. '}
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${lookup.lat}&mlon=${lookup.lng}#map=18/${lookup.lat}/${lookup.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="link"
                  >
                    Check the pin
                  </a>
                </>
              )}
            </p>
            <p className="text-sm text-muted-foreground">
              Left blank, they&apos;re looked up from the address on save.
              Without coordinates the location won&apos;t show on the map.
            </p>
          </div>
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="loc-lat">Latitude</Label>
              <Input
                {...field('lat')}
                type="number"
                inputMode="decimal"
                step="any"
                min={-90}
                max={90}
                placeholder="41.4993"
              />
              {error('lat')}
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="loc-lng">Longitude</Label>
              <Input
                {...field('lng')}
                type="number"
                inputMode="decimal"
                step="any"
                min={-180}
                max={180}
                placeholder="-81.6944"
              />
              {error('lng')}
            </div>
          </div>
        </fieldset>

        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">Ward</span>
          <p className="text-sm">
            {defaults.ward != null
              ? `Ward ${defaults.ward}`
              : defaults.lat != null
                ? 'Outside Cleveland’s wards'
                : 'None yet'}
            <span className="text-muted-foreground">
              {' '}
              — set from the coordinates on save.
            </span>
          </p>
        </div>
      </FormSection>

      <FormSection
        id="loc-online"
        title="Online"
        description="Website, events calendar, and social media, shown on the location’s page."
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="loc-website">Website</Label>
          <Input
            {...field('website')}
            type="url"
            maxLength={LOCATION_LIMITS.website}
            placeholder="https://"
          />
          {error('website')}
        </div>

        <EventsUrlField
          inputProps={field('events_url')}
          invalid={!!errors.events_url}
        >
          {error('events_url')}
        </EventsUrlField>

        <div className="flex flex-col gap-1">
          {/* Not htmlFor: the editor is a contenteditable, labelled by id. */}
          <Label id="loc-social_links-label">Social media</Label>
          <p
            id="loc-social_links-help"
            className="text-sm text-muted-foreground"
          >
            Paste links to Facebook, Instagram, and so on — they become links on
            their own. Links open in a new tab.
          </p>
          <RichTextEditor
            id="loc-social_links"
            name="social_links"
            defaultValue={defaults.social_links}
            labelledBy="loc-social_links-label"
            describedBy={
              errors.social_links
                ? 'loc-social_links-help loc-social_links-error'
                : 'loc-social_links-help'
            }
            invalid={!!errors.social_links}
            onChange={onRichChange}
          />
          {error('social_links')}
        </div>
      </FormSection>
    </>
  );
}

/**
 * The external events calendar link. Hints, as it's typed, whether the
 * link's events will be imported (an Eventbrite organizer page) or only
 * linked.
 */
function EventsUrlField({
  inputProps,
  invalid,
  children,
}: {
  inputProps: React.ComponentProps<typeof Input>;
  invalid: boolean;
  /** The field's error message. */
  children: ReactNode;
}) {
  const [value, setValue] = useState(String(inputProps.defaultValue ?? ''));
  const trimmed = value.trim();
  const hint = trimmed && !invalid;
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor="loc-events_url">Events calendar</Label>
      <p id="loc-events_url-help" className="text-sm text-muted-foreground">
        A link to where this location lists its events, shown on its Events tab.
        An Eventbrite organizer page (eventbrite.com/o/…) also brings its
        upcoming events in here, kept up to date automatically.
      </p>
      <Input
        {...inputProps}
        type="url"
        maxLength={LOCATION_LIMITS.events_url}
        placeholder="https://"
        aria-describedby={[
          'loc-events_url-help',
          hint && 'loc-events_url-hint',
          inputProps['aria-describedby'],
        ]
          .filter(Boolean)
          .join(' ')}
        onChange={(e) => {
          setValue(e.target.value);
          inputProps.onChange?.(e);
        }}
      />
      {hint && (
        <p id="loc-events_url-hint" className="text-sm">
          {parseEventbriteOrganizer(trimmed)
            ? 'Eventbrite organizer page: its upcoming events are imported when you save.'
            : 'Shown as a link only. Events are imported from Eventbrite organizer pages only.'}
        </p>
      )}
      {children}
    </div>
  );
}
