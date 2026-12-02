/** Contact form field limits, shared by the form and its server action. */
export const CONTACT_LIMITS = { name: 200, email: 254, message: 5000 };

/** The contact page for a location (or the general one). */
export const contactHref = (locationId?: string) =>
  locationId
    ? `/contact?location=${encodeURIComponent(locationId)}`
    : '/contact';
