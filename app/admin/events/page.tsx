import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { EventManager } from '@/components/events/event-manager';
import { getSiteEventsForEdit } from '@/lib/db/queries';
import { getSession } from '@/lib/session';

export const metadata = { title: 'Citywide events' };

export default function AdminEventsPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 md:p-10">
      <div>
        <Link href="/admin" className="link inline-flex min-h-11 items-center">
          ← Admin
        </Link>
      </div>
      <h1 className="text-2xl font-semibold">Citywide events</h1>
      <p className="text-sm">
        A location’s own events are on its edit page (Events tab).
      </p>
      <Suspense fallback={<p className="text-sm">Loading…</p>}>
        <SiteEvents />
      </Suspense>
    </div>
  );
}

// Editors only (getSiteEventsForEdit returns null otherwise).
async function SiteEvents() {
  if (!(await getSession())) redirect('/login');
  const events = await getSiteEventsForEdit();
  if (!events) notFound();
  return (
    <EventManager
      locationId={null}
      events={events}
      now={new Date().toISOString()}
    />
  );
}
