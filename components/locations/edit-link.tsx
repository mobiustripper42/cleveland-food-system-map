'use client';

import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { Suspense, use } from 'react';
import type { EditAccess } from '@/lib/types';

function Inner({
  access,
  id,
  className,
  style,
  icon,
}: {
  access: EditAccess;
  id: string;
  className?: string;
  style?: React.CSSProperties;
  icon?: boolean;
}) {
  const ids = use(access);
  if (ids !== 'all' && !ids.includes(id)) return null;
  return (
    <Link
      href={`/locations/${id}/edit`}
      className={className ? `link ${className}` : 'link'}
      style={style}
    >
      {icon && <Pencil aria-hidden className="size-4 shrink-0" />}
      Edit
    </Link>
  );
}

/**
 * "Edit" for editors and this location's owners; nothing for everyone else.
 * Suspends on the streamed access promise so cached pages render first.
 * Hiding it is UX — the edit page and updateLocation check again.
 */
export default function EditLink(props: {
  access: EditAccess;
  id: string;
  className?: string;
  style?: React.CSSProperties;
  /** Leading pencil glyph (set the gap in className). */
  icon?: boolean;
}) {
  return (
    <Suspense fallback={null}>
      <Inner {...props} />
    </Suspense>
  );
}
