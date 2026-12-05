import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../server/app-factory.ts';

const app = createApp({ cors: false, logging: false });

const VALID_INPUT = {
  projectName: "Drawing Test",
  spanLength: 8,
  numberOfSpans: 1,
  carriageWidth: 7.5,
  numberOfLanes: 2,
  bedLevel: 95,
  hfl: 100,
  foundationLevel: 90,
  discharge: 150,
  manningN: 0.035,
  bedSlope: 500,
  laceysSiltFactor: 1.1,
  pierWidth: 1.2,
  pierLength: 8.5,
  pierDepth: 5,
  numberOfPiers: 0,
  pierBaseWidth: 4.5,
  pierBaseLength: 10.5,
  abutmentHeight: 6.5,
  abutmentWidth: 10.5,
  abutmentDepth: 4.5,
  concreteGrade: "M30",
  steelGrade: "Fe500",
  sbc: 250,
  gamma: 18,
  crossSectionData: [
    { chainage: 0, gl: 100 },
    { chainage: 20, gl: 95 },
    { chainage: 40, gl: 100 }
  ]
};

describe('API Integration — Drawings & SVG', () => {
  const drawingEndpoints = [
    'gad',
    'pier',
    'abutment',
    'slab',
    'scour-profile',
    'pier-stability',
    'abutment-pressure',
    'slab-reinf-plan'
  ];

  for (const ep of drawingEndpoints) {
    it(`GET /api/design/drawings/svg/${ep} returns valid SVG content`, async () => {
      const res = await request(app)
        .get(`/api/design/drawings/svg/${ep}`)
        .expect(200);

      const len = res.text?.length || (Buffer.isBuffer(res.body) ? res.body.length : 0);
      assert.ok(len > 0, `expected non-empty SVG for ${ep}`);
    });

    it(`POST /api/design/drawings/svg/${ep} returns valid SVG content`, async () => {
      const res = await request(app)
        .post(`/api/design/drawings/svg/${ep}`)
        .send(VALID_INPUT)
        .expect(200);

      const len = res.text?.length || (Buffer.isBuffer(res.body) ? res.body.length : 0);
      assert.ok(len > 0, `expected non-empty SVG for ${ep}`);
    });
  }

  it('shows schematic deck joints only when requested', async () => {
    const draw = async (includeDeckDiscontinuities: boolean) => {
      const res = await request(app).post('/api/design/dxf')
        .send({ ...VALID_INPUT, abutmentWidth: 1.5, dwl: 101,
          numberOfSpans: 3, numberOfPiers: 2, totalLength: 24, includeDeckDiscontinuities })
        .buffer(true).expect(200);
      return (res.text ?? res.body.toString('utf8')).split(/^ *0\r?\n(?=[A-Z])/gm)
        .filter((record: string) => /^LINE\r?\n/.test(record) && /^ *8\r?\nS-DECK-JOINT\r?$/m.test(record));
    };
    assert.equal((await draw(false)).length, 0);
    assert.equal((await draw(true)).length, 2);
  });

  it('POST /api/design/dxf updates the calculated flood line while retaining the project DWL', async () => {
    const draw = async (hfl: number, units: 'm' | 'mm') => {
      const res = await request(app)
        .post('/api/design/dxf')
        .send({ ...VALID_INPUT, abutmentWidth: 1.5, hfl, totalLength: 8, dwl: 101, units })
        .buffer(true)
        .expect(200);
      const dxf = res.text ?? res.body.toString('utf8');
      assert.match(dxf, /SECTION/);
      assert.match(dxf, /DWL 101\.000 m/);
      assert.match(dxf, new RegExp(`HFL ${hfl}\\.000 m`));
      assert.doesNotMatch(dxf, /REVIEW DWL CONFLICT/);
      const label = dxf.match(/FLOOD WITH AFFLUX RL (\d+\.\d+) m/);
      assert.ok(label);
      const line = dxf.split(/^ *0\r?\n(?=[A-Z])/gm).find((record) =>
        /^LINE\r?\n/.test(record) && /^ *8\r?\nG-FLOOD-AFFLUX\r?$/m.test(record));
      assert.ok(line, 'expected an elevation LINE on the afflux layer');
      const elevation = line.match(/^ *20\r?\n([^\r\n]+)/m);
      assert.ok(elevation);
      const scale = units === 'mm' ? 1000 : 1;
      assert.ok(Math.abs(Number(elevation[1]) / scale - 20 - Number(label[1])) <= 0.00051);
      return Number(label[1]);
    };

    const baseline = await draw(100, 'm');
    assert.equal(await draw(100, 'mm'), baseline);
    assert.ok(await draw(101, 'm') > baseline);
  });
});
