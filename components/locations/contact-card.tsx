import { detailClasses } from '@/components/locations/location-details';
import { formatPhone } from '@/lib/format';

export type ContactCardData = {
  name: string | null;
  email: string | null;
  phone: string | null;
};

/**
 * One contact: name with its optional label (role) in parentheses, call and
 * email links. No hooks —
 * shared by the public details (map panel, /locations/<id>), the private
 * contacts box, and the edit page's preview.
 */
export function ContactCard({
  contact,
  label,
  note,
  as: Tag = 'li',
}: {
  contact: ContactCardData;
  label?: string;
  /** Small print under the name. */
  note?: string;
  as?: 'li' | 'div';
}) {
  return (
    <Tag className="mb-2.5 last:mb-0">
      {contact.name ? (
        <div className="text-base font-semibold text-foreground md:text-sm">
          {contact.name}
          {label && (
            <span className="font-normal text-muted-foreground">
              {' '}
              ({label})
            </span>
          )}
        </div>
      ) : (
        // No shared name: the role alone heads the card.
        label && (
          <div className="text-base text-muted-foreground md:text-sm">
            {label}
          </div>
        )
      )}
      {note && <div className="text-sm text-muted-foreground">{note}</div>}
      {contact.phone && (
        <div className={detailClasses.field}>
          <a
            href={`tel:${contact.phone.split(' x')[0]}`}
            className={detailClasses.link}
          >
            {formatPhone(contact.phone)}
          </a>
        </div>
      )}
      {contact.email && (
        <div className={detailClasses.field}>
          <a
            href={`mailto:${contact.email}`}
            className={`${detailClasses.link} [overflow-wrap:anywhere]`}
          >
            {contact.email}
          </a>
        </div>
      )}
    </Tag>
  );
}
