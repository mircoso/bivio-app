/** The pictures the story declares against the files of the book. */
import type { Picture, Story } from '../schema';
import { finding, type CheckFinding } from './findings';

/**
 * The file types every browser the app runs in can show. The extension is in lower case: the build
 * takes the pictures by name, and on most systems case counts.
 */
export const IMAGE_EXTENSIONS: readonly string[] = ['svg', 'png', 'jpg', 'jpeg', 'webp'];

/** Every picture is kept on the device to be seen offline, so each one has to be light. */
export const MAX_IMAGE_BYTES = 200 * 1024;

/** And all of a book's together: past this it is a warning. */
export const MAX_TOTAL_IMAGE_BYTES = 6 * 1024 * 1024;

export interface PictureSize {
  width: number;
  height: number;
}

/** Each declared file once, with the first place that declares it. */
function declared(story: Story): Map<string, string> {
  const files = new Map<string, string>();
  const use = (picture: Picture | undefined, path: string) => {
    if (picture && !files.has(picture.src)) {
      files.set(picture.src, path);
    }
  };

  use(story.cover, 'cover.src');
  for (const [name, section] of Object.entries(story.sections)) {
    use(section.image, `sections.${name}.image.src`);
  }
  use(story.map?.image, 'map.image.src');
  return files;
}

const isImageType = (file: string) =>
  IMAGE_EXTENSIONS.includes(file.slice(file.lastIndexOf('.') + 1));

export function imageFindings(
  story: Story,
  files: Readonly<Record<string, number>>,
): CheckFinding[] {
  const wanted = declared(story);
  const findings: CheckFinding[] = [];

  for (const [file, path] of wanted) {
    const size = Object.hasOwn(files, file) ? files[file] : undefined;
    if (size === undefined) {
      findings.push(finding('missing-image', path, { file }));
    } else if (!isImageType(file)) {
      findings.push(finding('unsupported-image-type', path, { file }));
    } else if (size === 0) {
      findings.push(finding('empty-image', path, { file }));
    } else if (size > MAX_IMAGE_BYTES) {
      const details = { file, size: String(size), max: String(MAX_IMAGE_BYTES) };
      findings.push(finding('image-too-large', path, details));
    }
  }
  // Notes about the pictures, such as a README.md, are not pictures left behind.
  for (const file of Object.keys(files).sort()) {
    if (!wanted.has(file) && !file.toLowerCase().endsWith('.md')) {
      findings.push(finding('unused-image', file, { file }));
    }
  }
  const total = Object.entries(files)
    .filter(([file]) => !file.toLowerCase().endsWith('.md'))
    .reduce((sum, [, size]) => sum + size, 0);
  if (total > MAX_TOTAL_IMAGE_BYTES) {
    const details = { size: String(total), max: String(MAX_TOTAL_IMAGE_BYTES) };
    findings.push(finding('heavy-pictures', 'images', details));
  }
  return findings;
}
