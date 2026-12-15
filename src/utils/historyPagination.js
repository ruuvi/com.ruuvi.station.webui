export function oldestMeasurementTimestamp(measurements) {
    return measurements.reduce((oldest, reading) =>
        Number.isFinite(reading.timestamp) ? Math.min(oldest, reading.timestamp) : oldest,
    Infinity);
}

export function nextHistoryPage(data, since, until, pageSize) {
    let next = data.nextUp;
    if (!Number.isFinite(next)) {
        if (!data.fromCache && data.measurements.length < pageSize) return null;
        // The API's until bound is inclusive. Step past the oldest raw reading,
        // even if the decoder cannot display it, to avoid repeating a page.
        next = oldestMeasurementTimestamp(data.measurements) - 1;
    }
    return Number.isFinite(next) && next >= since && next < until ? next : null;
}

export function mergeHistoryMeasurements(previous, incoming) {
    // Previous results are already unique and newest first. Whole pages of
    // older history and live updates normally fit at either end without
    // rebuilding a timestamp map and sorting the entire range.
    if (!incoming.length) return previous;
    const newest = incoming[0].timestamp;
    const oldest = incoming[incoming.length - 1].timestamp;
    const append = !previous.length || newest < previous[previous.length - 1].timestamp;
    if ((append || oldest > previous[0].timestamp) &&
        incoming.every((reading, i) => i === 0 || reading.timestamp < incoming[i - 1].timestamp)) {
        return append ? previous.concat(incoming) : incoming.concat(previous);
    }

    const byTimestamp = new Map(previous.map(reading => [reading.timestamp, reading]));
    for (const reading of incoming) byTimestamp.set(reading.timestamp, reading);
    return Array.from(byTimestamp.values()).sort((a, b) => b.timestamp - a.timestamp);
}
