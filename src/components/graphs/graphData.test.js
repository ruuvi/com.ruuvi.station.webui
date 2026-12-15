import { afterEach, expect, it, vi } from "vitest";
import storage from "../../utils/storage";
import { buildGraphData, calculateStats, seriesPoints } from "./graphData";
import drawDataGapLines from "./uplotHooks/drawDataGapLines";

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

it("keeps every reading, including narrow peaks, without per-reading settings lookups", () => {
    localStorage.setItem("settings", JSON.stringify({ UNIT_TEMPERATURE: "F" }));
    const get = vi.spyOn(storage, "getItem");
    const readings = Array.from({ length: 106560 }, (_, i) => ({
        timestamp: (106560 - i) * 900,
        parsed: { temperature: 20, humidity: i === 12345 ? 99 : 50 },
    }));
    const { data, dataMin, isolated } = buildGraphData(readings, "humidity", "0");
    expect(data[0]).toHaveLength(readings.length);
    expect(data[1][readings.length - 12346]).toBe(99);
    expect(dataMin).toBe(50);
    expect(isolated).toEqual([]);
    expect(get.mock.calls.length).toBeLessThan(5);
    expect(buildGraphData(readings.slice(0, 1), "temperature").data[1]).toEqual([68]);
    expect(buildGraphData(readings.slice(0, 1), "temperature", "C").data[1]).toEqual([20]);
});

it("orders unsorted input and preserves gaps, isolated readings and missing fields", () => {
    const readings = [1, 9000, 4000, 10, 300].map(timestamp => ({
        timestamp, parsed: timestamp === 300 ? {} : { temperature: timestamp / 10 },
    }));
    const { data, isolated } = buildGraphData(readings, "temperature", "C");
    expect(data[0]).toEqual([1, 10, 3610, 4000, 7600, 9000]);
    expect(data[1]).toEqual([0.1, 1, null, 400, null, 900]);
    expect(isolated).toEqual([3, 5]);
    expect(readings[0].timestamp).toBe(1);
});

it("computes time-weighted stats using inclusive zoom bounds and skips empty ranges", () => {
    const data = [[0, 10, 12, 13, 20, 30], [-100, 1, 3, null, 5, 100]];
    expect(calculateStats(data, [10, 20], 2)).toEqual({ min: 1, max: 5, avg: 3.6 });
    expect(calculateStats(data, [10.5, 15], 2)).toEqual({ min: 3, max: 3, avg: 3 });
    expect(calculateStats(data, [13, 15], 2)).toEqual({ min: null, max: null, avg: null });
    expect(calculateStats(data, undefined, 2)).toMatchObject({ min: -100, max: 100 });
});

it("keeps the user's dots setting and lets uPlot skip overlapping circles", () => {
    expect(seriesPoints(false, "red").show).toBe(false);
    const auto = seriesPoints(true, "blue");
    expect(auto.show).toBeUndefined();
    expect(auto.space).toBe(auto.size);
});

it("draws only visible gaps, reusing the index until the series changes", () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(),
        moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
    const read = vi.fn(Reflect.get);
    const u = {
        ctx, data: [[0, 1, 2, 3, 4, 5, 6], new Proxy([1, null, 2, undefined, 3, null, 4], { get: read })],
        scales: { x: { min: 0, max: 3 }, y: { min: 0, max: 5 } },
        series: [{}, { width: 1 }], valToPos: value => value,
    };
    drawDataGapLines(u, 1, "red");
    expect(ctx.moveTo).toHaveBeenCalledExactlyOnceWith(0, 1);
    expect(ctx.lineTo).toHaveBeenCalledExactlyOnceWith(2, 2);
    read.mockClear();
    u.scales.x = { min: 3, max: 6 };
    drawDataGapLines(u, 1, "red");
    expect(ctx.moveTo).toHaveBeenLastCalledWith(4, 3);
    expect(read.mock.calls.map(call => call[1])).not.toContain("length");
    u.data[1] = [1, 2, 3, 4, 5, 4, 3];
    drawDataGapLines(u, 1, "red");
    expect(ctx.moveTo).toHaveBeenCalledTimes(2);
});
