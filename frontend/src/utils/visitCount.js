const MAX_SAFE_VISIT_COUNT = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_CHART_VALUE = 1_000_000_000_000n;

export function parseVisitCount(value) {
    if (typeof value === 'bigint' && value >= 0n) {
        return value;
    }

    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
        return BigInt(value);
    }

    if (typeof value === 'string' && /^\d+$/.test(value)) {
        return BigInt(value);
    }

    throw new TypeError('Visit count must be a non-negative integer.');
}

export function scaleVisitCountsForChart(values) {
    const counts = values.map(parseVisitCount);
    const maxCount = counts.reduce(
        (maximum, count) => count > maximum ? count : maximum,
        0n
    );
    let scaleFactor = 1n;

    if (maxCount > MAX_SAFE_VISIT_COUNT) {
        while (maxCount / scaleFactor > MAX_CHART_VALUE) {
            scaleFactor *= 10n;
        }
    }

    return {
        values: counts.map((count) => {
            const whole = count / scaleFactor;
            const remainder = count % scaleFactor;

            return Number(whole) + Number(remainder) / Number(scaleFactor);
        }),
        scaleFactor
    };
}

export function compareVisitCounts(left, right) {
    const leftCount = parseVisitCount(left);
    const rightCount = parseVisitCount(right);

    return leftCount < rightCount ? -1 : leftCount > rightCount ? 1 : 0;
}

export function formatVisitCount(value) {
    return parseVisitCount(value).toLocaleString();
}
