/* Board (matrix) operations. Pure functions over a ROWS x COLS grid where
 * each cell is 0 (empty) or a piece letter ('I','J',...,'G' for garbage). */
(function (T) {
  'use strict';

  const Board = {
    create(rows, cols) {
      const m = new Array(rows);
      for (let y = 0; y < rows; y++) m[y] = new Array(cols).fill(0);
      return m;
    },

    /* Would `cells` (piece-local [x,y] list) collide at board offset (px,py)? */
    collides(matrix, cells, px, py) {
      const rows = matrix.length, cols = matrix[0].length;
      for (let i = 0; i < cells.length; i++) {
        const x = px + cells[i][0];
        const y = py + cells[i][1];
        if (x < 0 || x >= cols || y < 0 || y >= rows) return true;
        if (matrix[y][x]) return true;
      }
      return false;
    },

    merge(matrix, cells, px, py, type) {
      for (let i = 0; i < cells.length; i++) {
        matrix[py + cells[i][1]][px + cells[i][0]] = type;
      }
    },

    fullRows(matrix) {
      const rows = [];
      for (let y = 0; y < matrix.length; y++) {
        if (matrix[y].every((c) => c !== 0)) rows.push(y);
      }
      return rows;
    },

    /* Remove the given row indexes, add empty rows on top. */
    clearRows(matrix, rows) {
      const cols = matrix[0].length;
      const keep = matrix.filter((_, y) => !rows.includes(y));
      while (keep.length < matrix.length) keep.unshift(new Array(cols).fill(0));
      for (let y = 0; y < matrix.length; y++) matrix[y] = keep[y];
    },

    /* Push garbage rows in from the bottom (future multiplayer). Each row is
     * solid 'G' with a single hole. Returns true if the stack got pushed out
     * the top (top-out by garbage). */
    addGarbage(matrix, count, holeCol) {
      const cols = matrix[0].length;
      let topped = false;
      for (let n = 0; n < count; n++) {
        const shifted = matrix.shift();
        if (shifted.some((c) => c !== 0)) topped = true;
        const row = new Array(cols).fill('G');
        row[holeCol] = 0;
        matrix.push(row);
      }
      return topped;
    },

    isEmpty(matrix) {
      for (let y = 0; y < matrix.length; y++) {
        for (let x = 0; x < matrix[y].length; x++) {
          if (matrix[y][x]) return false;
        }
      }
      return true;
    },

    clone(matrix) {
      return matrix.map((row) => row.slice());
    },
  };

  T.Board = Board;
})(globalThis.Tetris = globalThis.Tetris || {});
