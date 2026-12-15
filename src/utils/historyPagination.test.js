import { expect, it } from "vitest";
import { mergeHistoryMeasurements } from "./historyPagination";

const readings = (...times) => times.map(timestamp => ({ timestamp }));

it("appends older pages and prepends live readings without changing previous graph data", () => {
    const current = readings(5, 4, 3);
    const older = mergeHistoryMeasurements(current, readings(2, 1));
    expect(older).toEqual(readings(5, 4, 3, 2, 1));
    expect(mergeHistoryMeasurements(older, readings(7, 6))).toEqual(readings(7, 6, 5, 4, 3, 2, 1));
    expect(current).toEqual(readings(5, 4, 3));
});

it("sorts and deduplicates unordered or overlapping pages, keeping the latest copy", () => {
    const incoming = [...readings(1, 4, 1), { timestamp: 3, updated: true }];
    expect(mergeHistoryMeasurements(readings(5, 3), incoming)).toEqual([
        ...readings(5, 4), { timestamp: 3, updated: true }, ...readings(1),
    ]);
});
