/** Text the reader chooses, and its use inside story texts. */

const PLACEHOLDER = /\{([a-z0-9][a-z0-9_-]*)\}/g;
const CONTROL_OR_LINE_BREAK = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** The answer without surrounding spaces, or null when it cannot be accepted. */
export function readAnswer(value: string, maxLength: number): string | null {
  const text = value.trim();
  const length = [...text].length;
  return length > 0 && length <= maxLength && !CONTROL_OR_LINE_BREAK.test(text) ? text : null;
}

/** The names a locale text asks to have filled in. */
export function placeholderNames(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string))];
}

/**
 * Replaces each `{name}` of a locale text with the value of that variable, in a single pass: a
 * value is never read as a placeholder itself. Other braces are left as they are.
 */
export function fillPlaceholders(
  text: string,
  variables: Readonly<Record<string, string>>,
): string {
  return text.replace(PLACEHOLDER, (match, name: string) =>
    Object.hasOwn(variables, name) ? (variables[name] ?? match) : match,
  );
}
