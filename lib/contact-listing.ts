/**
 * What a location's listing of a contact makes public. Pure; shared by the
 * People tab's form and its server actions.
 */
export type Exposure = 'name' | 'email' | 'phone';

export type ExposureFlags = {
  public_name: string | null;
  show_name: boolean;
  show_email: boolean;
  show_phone: boolean;
};

/** The contact's own details a listing shows. A "Show as" name isn't theirs. */
export function exposed(l: ExposureFlags): Exposure[] {
  const out: Exposure[] = [];
  if (l.show_name && !l.public_name?.trim()) out.push('name');
  if (l.show_email) out.push('email');
  if (l.show_phone) out.push('phone');
  return out;
}

/** Details `after` shows that `before` (null: not listed yet) didn't. */
export function newlyExposed(
  before: ExposureFlags | null,
  after: ExposureFlags,
): Exposure[] {
  const already = before ? exposed(before) : [];
  return exposed(after).filter((x) => !already.includes(x));
}
