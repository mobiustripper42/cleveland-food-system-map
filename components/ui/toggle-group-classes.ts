/**
 * Segmented toggle buttons (status, layout, plots filters).
 * No overflow-hidden on the group: it would clip the buttons' focus rings.
 * The end buttons round their own corners instead.
 */
export const TOGGLE_GROUP =
  'inline-flex rounded-md border border-input text-sm';

export const toggleClass = (on: boolean) =>
  `inline-flex min-h-11 cursor-pointer items-center px-3 first:rounded-l-md last:rounded-r-md focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
    on
      ? 'bg-foreground text-background'
      : 'bg-background text-foreground hover:bg-muted'
  }`;
