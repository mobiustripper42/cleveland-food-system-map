/** Contact form field limits, shared by the form and its server action. */
export const CONTACT_LIMITS = { name: 200, email: 254, message: 5000 };

/** A location's Contact tab, or the general contact page. */
export const contactHref = (locationId?: string) =>
  locationId
    ? `/locations/${encodeURIComponent(locationId)}#contact`
    : '/contact';
