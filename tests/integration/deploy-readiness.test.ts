import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
const atRoot = (p: string) => resolve(ROOT_DIR, p);

/** Major version named by a `node:` image tag, an .nvmrc line or a setup-node input. */
function nodeMajor(raw: string): string | null {
  const m = raw.match(/\b(\d+)(?:\.\d+)?/);
  return m ? m[1] : null;
}

describe('Deployment Configuration Readiness', () => {
  it('DEP-001: vercel.json exists and has valid rewrites', () => {
    const config = JSON.parse(readFileSync(atRoot('vercel.json'), 'utf-8'));
    assert.ok(config.rewrites, 'Should declare routes rewrites');
    assert.ok(config.rewrites.some((r: any) => r.source === '/api/(.*)'), 'Must map API endpoints');
  });

  it('DEP-002: Netlify resolves assets, SPA routes and the Express API', () => {
    const archiveDir = atRoot('archive/20261005-netlify-config-without-function-entry');
    assert.ok(existsSync(resolve(archiveDir, 'netlify.toml')));
    const config = readFileSync(atRoot('netlify.toml'), 'utf-8');
    const pkg = JSON.parse(readFileSync(atRoot('package.json'), 'utf-8'));
    assert.match(config, /command\s*=\s*"pnpm run build:netlify"/);
    assert.match(pkg.scripts['build:netlify'], /build:client/);
    assert.equal(nodeMajor(config.match(/NODE_VERSION\s*=\s*"[^"]+"/)?.[0] ?? ''), nodeMajor(readFileSync(atRoot('.nvmrc'), 'utf-8')));
    assert.match(config, /from\s*=\s*"\/api\/\*"\s+to\s*=\s*"\/\.netlify\/functions\/api\/:splat"/);
    assert.match(config, /from\s*=\s*"\/suite\/assets\/\*"\s+to\s*=\s*"\/assets\/:splat"[\s\S]*from\s*=\s*"\/suite\/\*"\s+to\s*=\s*"\/index\.html"/);
    assert.match(readFileSync(atRoot('netlify/functions/api.ts'), 'utf-8'), /app-factory/);
    assert.ok(pkg.dependencies['serverless-http']);
    assert.match(config, /included_files\s*=\s*\["design-reports\/\*\*"/);
  });

  /** A rewrite to a non-existent serverless entry is the exact defect that archived Netlify. */
  it('DEP-003: the Vercel API entry and build script referenced by vercel.json both exist', () => {
    const config = JSON.parse(readFileSync(atRoot('vercel.json'), 'utf-8'));
    assert.equal(existsSync(atRoot('api/index.ts')), true, 'api/index.ts must back the /api/(.*) rewrite');
    assert.match(config.installCommand, /^pnpm install --frozen-lockfile$/, 'npm is refused by the root preinstall');

    const entry = readFileSync(atRoot('api/index.ts'), 'utf-8');
    assert.match(entry, /app-factory/, 'the entry must mount the same Express app the tests exercise');

    const pkg = JSON.parse(readFileSync(atRoot('package.json'), 'utf-8'));
    const buildScript = String(config.buildCommand).replace('pnpm run ', '');
    assert.ok(pkg.scripts[buildScript], `${buildScript} must exist in the root manifest`);
    assert.match(pkg.scripts[buildScript], /build:client|vite build/);
    assert.match(pkg.scripts['build:client'], /vite build/, 'the client build is what produces the publish dir');
  });

  /** CI, the container image and .nvmrc must name one Node major, or "pinned" means three things. */
  it('DEP-004: node version is pinned to one major across nvmrc, CI and Docker', () => {
    const nvmrc = readFileSync(atRoot('.nvmrc'), 'utf-8').trim();
    const ci = readFileSync(atRoot('.github/workflows/ci.yml'), 'utf-8');
    const docker = readFileSync(atRoot('Dockerfile'), 'utf-8');

    const ciMajor = nodeMajor(ci.match(/node-version:\s*\S+/)?.[0] ?? '');
    const dockerMajor = nodeMajor(docker.match(/^FROM\s+node:[^\s]+/im)?.[0] ?? '');
    const nvmrcMajor = nodeMajor(nvmrc);

    assert.ok(nvmrcMajor, `.nvmrc must name a node major (found: ${nvmrc})`);
    assert.equal(ciMajor, nvmrcMajor, 'CI setup-node must match .nvmrc');
    assert.equal(dockerMajor, nvmrcMajor, 'Dockerfile base image must match .nvmrc');
  });

  it('serves all reports advertised by the catalogue and their shared assets', async () => {
    const { default: request } = await import('supertest');
    const { createApp } = await import('../../server/app-factory');
    const app = createApp();
    const { body } = await request(app).get('/api/reports-list').expect(200);
    assert.ok(body.projects.length > 0);
    assert.equal(body.total, body.projects.length);
    await request(app).get(body.indexUrl).expect(200).expect('Content-Type', /html/);
    for (const { file } of body.projects) {
      await request(app).get(`${body.indexUrl}${file}`).expect(200).expect('Content-Type', /html/);
    }
    await request(app).get(`${body.indexUrl}_shared.css`).expect(200).expect('Content-Type', /css/);
    const docs = await request(app).get(`${body.indexUrl}api-docs.html`).expect(200);
    const policy = docs.headers['content-security-policy'];
    const handler = createHash('sha256').update("tryIt('/api/healthz','res-healthz')").digest('base64');
    assert.match(policy, /script-src-attr 'unsafe-hashes'/);
    assert.ok(policy.includes(`'sha256-${handler}'`));
    assert.doesNotMatch(policy, /script-src[^;]*'unsafe-inline'/);
    await request(app).get(`${body.indexUrl}missing-report.html`).expect(404);
  });
});
