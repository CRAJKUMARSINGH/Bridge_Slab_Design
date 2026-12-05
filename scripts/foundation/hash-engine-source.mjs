import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Hash tracked TypeScript source consistently across LF and CRLF checkouts. */
export function hashEngineSource(path) {
  const source = readFileSync(path, 'utf8');
  return createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex');
}
