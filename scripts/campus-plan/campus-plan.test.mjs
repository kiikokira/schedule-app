import { describe, expect, it } from 'vitest';
import {
  MARKER_IDS,
  buildGrid,
  findMarkers,
  markerIds,
} from './campus-plan.mjs';

const rect = (rgb, x0, y0, x1, y1) => ({
  rgb,
  subs: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]],
});

const marker = (cx, cy) => ({
  rgb: [0, 0, 0],
  subs: [Array.from({ length: 25 }, (_, k) => {
    const a = (2 * Math.PI * k) / 25;
    return [cx + 3.55 * Math.cos(a), cy + 3.55 * Math.sin(a)];
  })],
});

const GREEN = [150, 205, 161];
const ROAD = [255, 255, 255];
const POND = [90, 200, 255];
const GROUND = [255, 248, 176];
const BUILDING = [250, 190, 70];

// 陸地の外接範囲を 292×202 にすると 1 マス = 1 単位、余白は各 4 マスになる
const LAND = rect(GREEN, 0, 0, 292, 202);

const at = (rows, x, y) => rows[Math.floor(202 - y + 4)][Math.floor(x + 4)];

const build = (polys, extra = {}) => buildGrid({
  polys,
  mediaBox: [0, 0, 292, 202],
  markers: [],
  markerIds: [],
  islandPolygon: [],
  anchors: {},
  anchors: {},
  ...extra,
});

describe('findMarkers', () => {
  it('24 個の番号マーカーを描画順に返す', () => {
    const polys = [];
    for (let k = 0; k < 24; k++) polys.push(marker(10 + k * 10, 20));
    polys.push(rect(ROAD, 0, 0, 5, 5));
    const found = findMarkers(polys);
    expect(found).toHaveLength(24);
    expect(found[0].index).toBe(0);
    expect(found[23].index).toBe(23);
    expect(found[5].cx).toBeCloseTo(60, 1);
    expect(found[5].cy).toBeCloseTo(20, 1);
  });

  it('点数や大きさが合わない黒い図形は番号マーカーにしない', () => {
    const small = { rgb: [0, 0, 0], subs: [[[0, 0], [1, 0], [1, 1]]] };
    const big = { rgb: [0, 0, 0], subs: [Array.from({ length: 25 }, (_, k) => {
      const a = (2 * Math.PI * k) / 25;
      return [20 * Math.cos(a), 20 * Math.sin(a)];
    })] };
    expect(findMarkers([small, big])).toHaveLength(0);
  });
});

describe('markerIds', () => {
  it('マーカー順に id を割り当てる', () => {
    const markers = Array.from({ length: 24 }, (_, k) => ({ index: k, cx: k, cy: 0 }));
    const ids = markerIds(markers);
    expect(ids).toEqual(MARKER_IDS);
    expect(ids[0]).toBe('alpha');
    expect(ids[23]).toBe('seminar');
  });

  it('マーカーが 24 個でなければ例外', () => {
    expect(() => markerIds([{ index: 0, cx: 0, cy: 0 }])).toThrow();
  });
});

describe('buildGrid', () => {
  it('寸法は 300×210、陸地の外は空白、陸地の中は芝', () => {
    const { rows } = build([LAND]);
    expect(rows).toHaveLength(210);
    expect(rows.every((r) => r.length === 300)).toBe(true);
    expect(rows[0][0]).toBe(' ');
    expect(at(rows, 146, 100)).toBe('.');
  });

  it('陸地の中は道路・池・グラウンドの文字になる', () => {
    const { rows } = build([
      LAND,
      rect(POND, 20, 20, 60, 60),
      rect(GROUND, 80, 20, 120, 60),
      rect(ROAD, 150, 0, 160, 202),
    ]);
    expect(at(rows, 40, 40)).toBe('~');
    expect(at(rows, 100, 40)).toBe(':');
    expect(at(rows, 155, 100)).toBe('=');
    expect(at(rows, 200, 100)).toBe('.');
  });

  it('面積 2 未満の図形は無視される', () => {
    const { rows } = build([LAND, rect(ROAD, 100, 100, 101, 101)]);
    expect(at(rows, 100.5, 100.5)).toBe('.');
  });

  it('面積 2 以上の図形は使われる', () => {
    const { rows } = build([LAND, rect(ROAD, 100, 100, 102, 102)]);
    expect(at(rows, 100.5, 100.5)).toBe('=');
  });

  it('建物の文字はマーカーの id に対応する（近い方のマーカー）', () => {
    const { rows, buildings } = build([
      LAND,
      rect(BUILDING, 40, 40, 60, 60),
      rect(BUILDING, 200, 150, 220, 170),
    ], {
      markers: [{ index: 0, cx: 62, cy: 62 }, { index: 1, cx: 218, cy: 152 }],
      markerIds: ['alpha', 'omega'],
    });
    expect(at(rows, 50, 50)).toBe('A');
    expect(at(rows, 210, 160)).toBe('W');
    expect(buildings).toEqual(expect.arrayContaining([
      { ch: 'A', id: 'alpha', name: 'Α本館' },
      { ch: 'W', id: 'omega', name: 'Ω大講義室棟' },
    ]));
  });

  it('建物の重心が遠くても、マーカーに一番近い辺が 70 単位以内なら建物になる', () => {
    const long = rect(BUILDING, 40, 20, 140, 40);
    const { rows } = build([LAND, long], {
      markers: [{ index: 0, cx: 35, cy: 45 }],
      markerIds: ['alpha'],
    });
    expect(at(rows, 100, 30)).toBe('A');
  });

  it('マーカーから 70 単位より遠い建物は道路になる', () => {
    const { rows } = build([LAND, rect(BUILDING, 40, 40, 60, 60)], {
      markers: [{ index: 0, cx: 200, cy: 150 }],
      markerIds: ['alpha'],
    });
    expect(at(rows, 50, 50)).toBe('=');
  });

  it('接している建物片も図形ごとに一番近いマーカーの id になる', () => {
    const { rows } = build([
      LAND,
      rect(BUILDING, 40, 40, 60, 60),
      rect(BUILDING, 60, 40, 80, 60),
      rect(BUILDING, 200, 100, 220, 120),
    ], {
      markers: [{ index: 0, cx: 42, cy: 42 }, { index: 1, cx: 90, cy: 50 }],
      markerIds: ['alpha', 'omega'],
    });
    expect(at(rows, 50, 50)).toBe('A');
    expect(at(rows, 70, 50)).toBe('W');
    expect(at(rows, 210, 110)).toBe('=');
  });

  it('建物の輪郭の中にある道路色の図形は建物の文字になる', () => {
    const { rows } = build([
      LAND,
      rect(BUILDING, 40, 40, 60, 60),
      rect(ROAD, 45, 45, 50, 50),
    ], {
      markers: [{ index: 0, cx: 42, cy: 42 }],
      markerIds: ['alpha'],
    });
    expect(at(rows, 47.5, 47.5)).toBe('A');
  });

  it('3 マス未満の建物片は道路になる', () => {
    const { rows } = build([
      LAND,
      rect(BUILDING, 100, 100, 102, 101),
    ], {
      markers: [{ index: 0, cx: 101, cy: 102 }],
      markerIds: ['alpha'],
    });
    expect(at(rows, 100.5, 100.5)).toBe('=');
    expect(rows.join('')).not.toContain('A');
  });

  it('keeps two diagonally touching different buildings instead of turning one into a road', () => {
    const polys = [LAND, rect(BUILDING, 10, 10, 20, 20), rect(BUILDING, 20, 20, 30, 30), rect(ROAD, 0, 0, 292, 2)];
    const grid = build(polys, {
      markers: [{ index: 0, cx: 12, cy: 12 }, { index: 1, cx: 28, cy: 28 }],
      markerIds: ['epsilon', 'kappa'],
    });
    const flat = grid.rows.join('');
    expect(flat.includes('E') || flat.includes('K')).toBe(true);
    const count = (ch) => [...flat].filter((c) => c === ch).length;
    expect(count('E')).toBe(100);
    expect(count('K')).toBe(100);
  });

  it('assigns each close figure to its nearest marker instead of merging them', () => {
    const polys = [LAND, rect(BUILDING, 10, 10, 20, 20), rect(BUILDING, 21, 10, 31, 20), rect(ROAD, 0, 0, 292, 2)];
    const grid = build(polys, {
      markers: [{ index: 0, cx: 5, cy: 15 }, { index: 1, cx: 36, cy: 15 }],
      markerIds: ['epsilon', 'kappa'],
    });
    expect(grid.rows.length).toBe(210);
    const flat = grid.rows.join('');
    expect(flat.includes('E')).toBe(true);
    expect(flat.includes('K')).toBe(true);
  });

  it('異なる建物の文字は 8 近傍で接しない', () => {
    const { rows } = build([
      LAND,
      rect(BUILDING, 40, 40, 60, 60),
      rect(BUILDING, 63, 40, 80, 60),
    ], {
      markers: [{ index: 0, cx: 42, cy: 42 }, { index: 1, cx: 78, cy: 42 }],
      markerIds: ['alpha', 'omega'],
    });
    const isB = (ch) => /[AW]/.test(ch);
    let touching = 0;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const a = rows[r][c];
        if (!isB(a)) continue;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const b = rows[r + dr]?.[c + dc];
          if (b && isB(b) && b !== a) touching++;
        }
      }
    }
    expect(touching).toBe(0);
    expect(rows.join('')).toContain('A');
    expect(rows.join('')).toContain('W');
  });

  it('切り離された道路は、芝の上を通って主な道路につなぐ', () => {
    const { rows } = build([
      LAND,
      rect(ROAD, 0, 98, 100, 102),
      rect(ROAD, 130, 98, 200, 102),
    ]);
    const roads = rows.join('').split('=').length - 1;
    expect(roads).toBeGreaterThan(200);
    expect([96, 97, 98, 99, 100, 101, 102, 103, 104].some((y) => at(rows, 115, y) === '=')).toBe(true);
    const isRoad = (r, c) => rows[r]?.[c] === '=';
    const seen = new Set();
    const start = [...Array(210).keys()].flatMap((r) => [...Array(300).keys()].map((c) => [r, c]))
      .find(([r, c]) => isRoad(r, c));
    const stack = [start];
    seen.add(start.join(','));
    while (stack.length) {
      const [r, c] = stack.pop();
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const key = `${r + dr},${c + dc}`;
        if (!seen.has(key) && isRoad(r + dr, c + dc)) {
          seen.add(key);
          stack.push([r + dr, c + dc]);
        }
      }
    }
    expect(seen.size).toBe(roads);
  });

  it('道路は周りの芝へ 8 近傍の 1 マスだけ広がる', () => {
    const { rows } = build([LAND, rect(ROAD, 150, 0, 151, 202)]);
    expect(rows[100].slice(152, 157)).toBe('.===.');
  });

  it('道路を広げても池と建物の文字は変わらない', () => {
    const { rows } = build([
      LAND,
      rect(ROAD, 150, 0, 151, 202),
      rect(POND, 151, 20, 165, 40),
      rect(BUILDING, 151, 90, 165, 110),
    ], {
      markers: [{ index: 0, cx: 160, cy: 100 }],
      markerIds: ['alpha'],
    });
    expect(rows[100][154]).toBe('=');
    expect(rows[100][155]).toBe('A');
    expect(rows[175][155]).toBe('~');
  });

  it('島の多角形は陸地に加わる', () => {
    const island = [[200, 50], [292, 50], [292, 150], [200, 150]];
    const { rows } = build([rect(GREEN, 0, 0, 200, 202)], {
      islandPolygon: island,
    });
    expect(at(rows, 250, 100)).toBe('.');
    expect(at(rows, 250, 10)).toBe(' ');
  });

  it('南門の道路マス・並木道・鴨池の位置を返す', () => {
    const { rows, cells } = build([
      LAND,
      rect(ROAD, 0, 98, 200, 102),
      rect(POND, 240, 150, 270, 180),
    ], {
      markers: [{ index: 0, cx: 200, cy: 100 }],
      markerIds: ['alpha'],
      anchors: { 南門: [10, 100], 鴨池: [255, 165] },
    });
    const cellChar = (p) => rows[p.row][p.col];
    expect(cellChar(cells.spawn)).toBe('=');
    expect(cellChar(cells.namiki)).toBe('=');
    expect(cellChar(cells.kamoike)).toBe('~');
    expect(cellChar(cells.areas.鴨池)).toBe('~');
    expect(cellChar(cells.areas.南門)).toBe('=');
    expect(cells.namiki.col).toBeGreaterThan(cells.spawn.col);
  });
});
