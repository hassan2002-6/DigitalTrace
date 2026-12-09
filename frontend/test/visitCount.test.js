import test from 'node:test';
import assert from 'node:assert/strict';

import {
    compareVisitCounts,
    formatVisitCount,
    parseVisitCount,
    scaleVisitCountsForChart
} from '../src/utils/visitCount.js';

test('preserves exact visit counts from BIGINT strings', () => {
    assert.equal(parseVisitCount('9223372036854775807'), 9223372036854775807n);
    assert.equal(compareVisitCounts('9223372036854775807', '5000000000'), 1);
    assert.equal(formatVisitCount('5000000000'), (5000000000n).toLocaleString());
});

test('scales mixed safe and unsafe values consistently for charting', () => {
    const counts = [
        '5000000000',
        '9007199254740992',
        '18014398509481984'
    ];
    const chartData = scaleVisitCountsForChart(counts);

    assert.ok(chartData.scaleFactor > 1n);
    assert.equal(chartData.values.length, counts.length);
    assert.ok(chartData.values.every(Number.isFinite));
    assert.ok(Math.abs(chartData.values[2] / chartData.values[1] - 2) < 1e-12);
});

test('scales large PostgreSQL BIGINT values without dropping them', () => {
    const chartData = scaleVisitCountsForChart([
        '9223372036854775807',
        '4611686018427387903'
    ]);

    assert.ok(chartData.scaleFactor > 1n);
    assert.ok(chartData.values.every(Number.isFinite));
    assert.ok(Math.abs(chartData.values[0] / chartData.values[1] - 2) < 1e-12);
});

test('leaves normal-range chart values unscaled', () => {
    const chartData = scaleVisitCountsForChart(['5', '5000000000']);

    assert.equal(chartData.scaleFactor, 1n);
    assert.deepEqual(chartData.values, [5, 5000000000]);
});

test('rejects unsafe JavaScript Number inputs rather than rounding them', () => {
    assert.throws(() => parseVisitCount(Number.MAX_SAFE_INTEGER + 1), TypeError);
});
