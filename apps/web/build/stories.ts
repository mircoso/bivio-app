/** How the pictures of the books come out of a build. */

const STORY_PICTURE = /(^|[\\/])stories[\\/][^\\/]+[\\/]images[\\/]/;

export const isStoryPicture = (path: string) => STORY_PICTURE.test(path);

/**
 * A picture of a book is named by its content alone: the list of the files kept for reading offline
 * must not tell what there is further on in a story.
 */
export function assetFileNames(asset: { originalFileNames: readonly string[] }): string {
  return asset.originalFileNames.some(isStoryPicture)
    ? 'assets/img/[hash][extname]'
    : 'assets/[name]-[hash][extname]';
}

/** The files kept on the device for reading offline. */
export const KEPT_OFFLINE = '**/*.{html,js,css,woff2,svg,png,jpg,jpeg,webp,webmanifest}';
