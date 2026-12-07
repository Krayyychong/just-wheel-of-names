import { describe, it, expect } from 'vitest';
import { gridShapeForBatchSize } from '../js/picker.js';

describe('gridShapeForBatchSize', () => {
  it('matches the spec sizes', () => {
    expect(gridShapeForBatchSize(2)).toEqual({ cols: 2, rows: 1 });
    expect(gridShapeForBatchSize(3)).toEqual({ cols: 3, rows: 1 });
    expect(gridShapeForBatchSize(5)).toEqual({ cols: 5, rows: 1 });
    expect(gridShapeForBatchSize(10)).toEqual({ cols: 5, rows: 2 });
    expect(gridShapeForBatchSize(20)).toEqual({ cols: 5, rows: 4 });
  });
  it('derives in-between sizes by filling rows of 5', () => {
    expect(gridShapeForBatchSize(7)).toEqual({ cols: 5, rows: 2 });
    expect(gridShapeForBatchSize(12)).toEqual({ cols: 5, rows: 3 });
    expect(gridShapeForBatchSize(4)).toEqual({ cols: 4, rows: 1 });
    expect(gridShapeForBatchSize(6)).toEqual({ cols: 5, rows: 2 });
  });
});
