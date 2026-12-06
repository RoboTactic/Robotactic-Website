/*
  Is this a preview of the site rather than the live site?

  True in development and in any build made with VITE_PREVIEW_MODE=true (a hosted preview or
  staging build). False in a normal production build, so a "preview: this content is illustrative"
  notice can never appear beside real content by accident. It is decided when the site is built,
  never by the address or by anything a visitor can change.
*/
export const previewModeFrom = (env = {}) => env.DEV === true || env.VITE_PREVIEW_MODE === 'true';

// Read property by property so the build can settle it at build time.
export const isPreviewMode = () => previewModeFrom({ DEV: import.meta.env?.DEV, VITE_PREVIEW_MODE: import.meta.env?.VITE_PREVIEW_MODE });
