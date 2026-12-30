/**
 * Keys written more than once in an object of a JSON document. Reading such a document keeps only
 * the last one, without a word: two sections or two texts with the same name lose the first.
 */
import { finding, type CheckFinding } from './findings';

const SPACE = ' \t\r\n';
const END_OF_SCALAR = `,]}${SPACE}`;

/** The dotted paths of the repeated keys. The argument must be text that `JSON.parse` accepts. */
export function findDuplicateKeys(json: string): string[] {
  const found: string[] = [];
  let at = 0;

  const skipSpace = () => {
    while (at < json.length && SPACE.includes(json.charAt(at))) {
      at += 1;
    }
  };
  const readString = (): string => {
    const start = at;
    at += 1;
    while (at < json.length && json.charAt(at) !== '"') {
      at += json.charAt(at) === '\\' ? 2 : 1;
    }
    at += 1;
    return JSON.parse(json.slice(start, at)) as string;
  };
  /** Reads the members of an object or array, up to and including `close`. */
  const readMembers = (close: string, member: (index: number) => void) => {
    at += 1;
    skipSpace();
    for (let index = 0; at < json.length && json.charAt(at) !== close; index += 1) {
      member(index);
      skipSpace();
      if (json.charAt(at) === ',') {
        at += 1;
        skipSpace();
      }
    }
    at += 1;
  };
  const readValue = (path: string[]) => {
    skipSpace();
    const first = json.charAt(at);
    if (first === '{') {
      const seen = new Set<string>();
      readMembers('}', () => {
        const key = readString();
        const inner = [...path, key];
        if (seen.has(key)) {
          found.push(inner.join('.'));
        }
        seen.add(key);
        skipSpace();
        at += 1; // the colon
        readValue(inner);
      });
    } else if (first === '[') {
      readMembers(']', (index) => readValue([...path, String(index)]));
    } else if (first === '"') {
      readString();
    } else {
      while (at < json.length && !END_OF_SCALAR.includes(json.charAt(at))) {
        at += 1;
      }
    }
  };

  readValue([]);
  return found;
}

/** The same as findings, for the story document or the locale of a language. */
export function duplicateKeyFindings(json: string, language?: string): CheckFinding[] {
  return findDuplicateKeys(json).map((path) => finding('duplicate-key', path, {}, language));
}
