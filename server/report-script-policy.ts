import { createHash } from 'node:crypto';
import { SECURITY_HEADERS } from './security';

const hash = (source: string) =>
  `'sha256-${createHash('sha256').update(source).digest('base64')}'`;

/** The bundled reports use script blocks and quoted handlers without HTML entities. */
export function reportScriptPolicy(html: string): string {
  const source = html.replace(/\r\n?/g, '\n');
  const scripts = new Set(
    [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)]
      .map(([, body]) => body)
      .filter((body) => body.trim())
      .map(hash),
  );
  const handlers = new Set(
    [...source.matchAll(/\son[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
      .map(([, doubleQuoted, singleQuoted]) => hash(doubleQuoted ?? singleQuoted)),
  );
  const directives = ["script-src 'self'", ...scripts].join(' ');
  const attributes = handlers.size
    ? ["script-src-attr 'unsafe-hashes'", ...handlers].join(' ')
    : "script-src-attr 'none'";
  return SECURITY_HEADERS['Content-Security-Policy']
    .replace("script-src 'self'", `${directives}; ${attributes}`);
}
