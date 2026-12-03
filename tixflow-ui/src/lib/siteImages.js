import { apiUrl } from './api';
import { useCatalogSync } from './syncEngine';

/** Built-in images, used until an admin uploads replacements. */
export const DEFAULT_IMAGES = {
  hero: '/hero-bg.jpg',
  logo: '/logo.jpg',
};

/** Image URLs for a catalog: admin uploads (served by the API) or the defaults. */
export function siteImagesFor(catalog) {
  const media = catalog?.media || {};
  return {
    hero: media.hero ? apiUrl(media.hero) : DEFAULT_IMAGES.hero,
    logo: media.logo ? apiUrl(media.logo) : DEFAULT_IMAGES.logo,
  };
}

/** React hook: current site images, updated live when an admin changes them. */
export function useSiteImages() {
  const { catalog } = useCatalogSync();
  return siteImagesFor(catalog);
}
