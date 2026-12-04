import { Eye } from 'lucide-react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { LocationEditorTabs } from '@/components/locations/location-editor-tabs';
import { getLocationForEdit } from '@/lib/db/queries';
import { parseEditorTab } from '@/lib/editor-tabs';
import { getSession } from '@/lib/session';

export const metadata = { title: 'Edit location', robots: { index: false } };

type Params = Promise<{ id: string }>;
type SearchParams = Promise<{ tab?: string | string[] }>;

export default function EditLocationPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-10">
      {/* params + session are request data: resolve them under Suspense so
          the shell stays static. The fallback keeps the way back visible. */}
      <Suspense
        fallback={
          <>
            <EditNav />
            <p className="text-sm">Loading…</p>
          </>
        }
      >
        <Gate params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/**
 * Back to the list, and — once the location is known and published — over
 * to its public page. Drafts and archived locations have no public page.
 */
function EditNav({ viewHref }: { viewHref?: string }) {
  return (
    <nav
      aria-label="Location"
      className="flex flex-wrap items-center gap-x-6 gap-y-1"
    >
      <Link
        href="/locations"
        className="link inline-flex min-h-11 items-center"
      >
        ← All locations
      </Link>
      {viewHref && (
        <Link
          href={viewHref}
          className="link inline-flex min-h-11 items-center gap-1.5"
        >
          <Eye aria-hidden className="size-4 shrink-0" />
          View page
        </Link>
      )}
    </nav>
  );
}

// Editors, or owners of this location (RLS decides inside getLocationForEdit).
async function Gate({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  if (!(await getSession())) redirect('/login');
  const data = await getLocationForEdit(id);
  if (!data) notFound();

  return (
    <>
      <EditNav
        viewHref={
          data.location.status === 'published'
            ? `/locations/${data.location.id}`
            : undefined
        }
      />
      <h1 className="text-2xl font-semibold">Edit {data.location.name}</h1>
      <LocationEditorTabs data={data} initialTab={parseEditorTab(tab)} />
    </>
  );
}
