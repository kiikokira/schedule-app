import { describe, expect, it } from 'vitest';
import { COLS, ROWS } from './campus-plan.mjs';
import { applyNeighborhood } from './neighborhood.mjs';

const sea = () => Array.from({ length: ROWS }, () => ' '.repeat(COLS));
const put = (rows, col, row, ch) => {
  rows[row] = rows[row].slice(0, col) + ch + rows[row].slice(col + 1);
};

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
});
