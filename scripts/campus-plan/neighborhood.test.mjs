import { describe, expect, it } from 'vitest';
import { COLS, ROWS, buildGrid } from './campus-plan.mjs';
import { applyNeighborhood } from './neighborhood.mjs';

const sea = () => Array.from({ length: ROWS }, () => ' '.repeat(COLS));
const put = (rows, col, row, ch) => {
  rows[row] = rows[row].slice(0, col) + ch + rows[row].slice(col + 1);
};

// campus-plan.test.mjs と同じ作図ヘルパー（陸地 292x202 で 1 マス = 1 単位）。
const rect = (rgb, x0, y0, x1, y1) => ({
  rgb,
  subs: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]],
});
const GREEN = [150, 205, 161];
const ROAD = [255, 255, 255];
const GROUND = [255, 248, 176];
const BUILDING = [250, 190, 70];
const LAND = rect(GREEN, 0, 0, 292, 202);
const build = (polys, extra = {}) => buildGrid({
  polys,
  mediaBox: [0, 0, 292, 202],
  markers: [],
  markerIds: [],
  islandPolygon: [],
  anchors: {},
  ...extra,
});

describe('applyNeighborhood', () => {
  it('陸地・病院・私道を追加し、外周は空白のまま', () => {
    const { rows, addedLand, hospitalCells } = applyNeighborhood(sea());
    // 全部海のフィクスチャでは多角形の内側がすべて新規の陸地になる（4200 マス）。
    // 実際の図面では一部が既存の陸地なので 3732 マスになる。
    expect(addedLand).toBe(4200);
    expect(hospitalCells).toBe(134);
    expect(rows[0]).toBe(' '.repeat(COLS));
    expect(rows[ROWS - 1]).toBe(' '.repeat(COLS));
    for (let r = 0; r < ROWS; r += 1) {
      expect(rows[r][0]).toBe(' ');
      expect(rows[r][COLS - 1]).toBe(' ');
    }
  });

  it('病院は8近傍で1つの塊', () => {
    const { rows, hospitalCells } = applyNeighborhood(sea());
    const seen = new Set();
    const key = (c, r) => `${c},${r}`;
    let start = null;
    for (let r = 0; r < ROWS && !start; r += 1) {
      for (let c = 0; c < COLS; c += 1) if (rows[r][c] === '1') { start = [c, r]; break; }
    }
    expect(start).not.toBeNull();
    const queue = [start];
    seen.add(key(start[0], start[1]));
    while (queue.length) {
      const [c, r] = queue.pop();
      for (let dr = -1; dr <= 1; dr += 1) for (let dc = -1; dc <= 1; dc += 1) {
        if (!dc && !dr) continue;
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
        if (rows[nr][nc] !== '1' || seen.has(key(nc, nr))) continue;
        seen.add(key(nc, nr));
        queue.push([nc, nr]);
      }
    }
    expect(seen.size).toBe(hospitalCells);
  });

  it('海以外の地形は塗り替えない', () => {
    const rows = sea();
    put(rows, 225, 158, '~');
    put(rows, 229, 170, '=');
    const out = applyNeighborhood(rows).rows;
    expect(out[158][225]).toBe('~');
    expect(out[170][229]).toBe('=');
    expect(out[170][232]).toBe('=');
  });

  it('keeps a one-cell grass or road buffer between tennis ground and seminar buildings', () => {
    const grid = build([LAND, rect(GROUND, 70, 120, 90, 140), rect(BUILDING, 60, 110, 70, 120), rect(ROAD, 0, 0, 292, 2)], {
      markers: [{ index: 0, cx: 65, cy: 115 }],
      markerIds: ['seminar'],
    });
    expect(grid.rows.length).toBe(210);
    const flat = grid.rows.join('');
    expect(flat).toContain('R');
    expect(flat).toContain(':');
    let touching = 0;
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        if (grid.rows[r][c] !== 'R') continue;
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            if (!dr && !dc) continue;
            const nc = c + dc;
            const nr = r + dr;
            if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
            if (grid.rows[nr][nc] === ':') { touching += 1; break; }
          }
        }
      }
    }
    expect(touching).toBe(0);
  });

  it('病院の配置で既存の建物を塗り替えない', () => {
    const rows = sea();
    put(rows, 229, 157, 'A');
    const { rows: out, hospitalCells } = applyNeighborhood(rows);
    expect(out[157][229]).toBe('A');
    expect(hospitalCells).toBe(133);
  });
});
