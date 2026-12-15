import { afterEach, describe, expect, it, vi } from "vitest";
import localForage from "localforage";
import cache from "./DataCache";
import { sortSensors } from "./NetworkApi";

const measurements = n => Array.from({ length: n }, (_, i) => ({ timestamp: i }));

// Each test uses its own sensor id so tests stay independent without
// having to clear the shared localforage store between them.
let sensorSeq = 0;
const nextSensor = () => `AA:BB:CC:DD:EE:0${sensorSeq++}`;

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.removeItem("env");
});

describe("DataCache segments", () => {
    it("stores a segment under its `until` timestamp", async () => {
        const sensor = nextSensor();
        const data = { measurements: measurements(150) };
        await cache.saveSegment(sensor, "mixed", 1000, data);
        expect(await cache.getClosestSegment(sensor, "mixed", 0, 1000))
            .toEqual({ until: 1000, data: { ...data, fromCache: true } });
    });

    it("skips segments smaller than minMeasurements", async () => {
        const sensor = nextSensor();
        await cache.saveSegment(sensor, "mixed", 1000, { measurements: measurements(99) });
        expect(await cache.getClosestSegment(sensor, "mixed", 0, 1000)).toBeNull();

        await cache.saveSegment(sensor, "mixed", 1000, { measurements: measurements(5) }, 5);
        expect(await cache.getClosestSegment(sensor, "mixed", 0, 1000)).not.toBeNull();
    });

    it("returns the newest segment inside (since, until] and marks it fromCache", async () => {
        const sensor = nextSensor();
        await cache.saveSegment(sensor, "mixed", 500, { measurements: measurements(150), tag: "older" });
        await cache.saveSegment(sensor, "mixed", 800, { measurements: measurements(150), tag: "newer" });
        await cache.saveSegment(sensor, "mixed", 2000, { measurements: measurements(150), tag: "too new" });

        const hit = await cache.getClosestSegment(sensor, "mixed", 100, 1000);
        expect(hit.until).toBe(800);
        expect(hit.data.tag).toBe("newer");
        expect(hit.data.fromCache).toBe(true);
    });

    it("treats segments at exactly `since` as outside the range", async () => {
        const sensor = nextSensor();
        await cache.saveSegment(sensor, "mixed", 500, { measurements: measurements(150) });
        expect(await cache.getClosestSegment(sensor, "mixed", 500, 1000)).toBeNull();
        expect(await cache.getClosestSegment(sensor, "mixed", 499, 1000)).not.toBeNull();
    });

    it("returns null when nothing is cached", async () => {
        expect(await cache.getClosestSegment(nextSensor(), "mixed", 0, 1000)).toBeNull();
    });

    it("keeps modes separate", async () => {
        const sensor = nextSensor();
        await cache.saveSegment(sensor, "dense", 1000, { measurements: measurements(150) });
        expect(await cache.getClosestSegment(sensor, "mixed", 0, 1000)).toBeNull();
        expect(await cache.getClosestSegment(sensor, "dense", 0, 1000)).not.toBeNull();
    });

    it("round-trips raw packets, numeric values and metadata before the caller mutates the response", async () => {
        const sensor = nextSensor();
        const data = { sensor, offsetHumidity: 0.02, measurements: [
            { timestamp: 4300000000, rssi: -63, data: "0000123456789ABCDEF123456789" },
            { timestamp: 4299999999.5, rssi: 0, data: "00ff" },
        ] };
        const expected = structuredClone(data);
        const write = cache.saveSegment(sensor, "mixed", 4300000000, data, 2);
        data.measurements[0].parsed = { temperature: 20 };
        data.measurements.pop();
        data.nextUp = 100;
        await write;
        const hit = await cache.getClosestSegment(sensor, "mixed", 0, 4300000000);
        expect(hit.data).toEqual({ ...expected, fromCache: true });
        hit.data.measurements[0].rssi = 0;
        const again = await cache.getClosestSegment(sensor, "mixed", 0, 4300000000);
        expect(again.data).toEqual({ ...expected, fromCache: true });
    });

    it("keeps all fields when readings have different shapes", async () => {
        const sensor = nextSensor();
        const data = { measurements: [
            { timestamp: 400, rssi: -55, data: "00" },
            { timestamp: 399, rssi: null, data: "11", gateway: "A" },
            { timestamp: 398 },
        ] };
        await cache.saveSegment(sensor, "mixed", 400, data, 3);
        const hit = await cache.getClosestSegment(sensor, "mixed", 0, 400);
        expect(hit.data.measurements).toEqual(data.measurements);
    });

    it("keeps a sorted numeric index across concurrent writes, replacing only the matching page", async () => {
        const sensor = nextSensor();
        const write = (until, tag) => cache.saveSegment(sensor, "mixed", until, { tag, measurements: measurements(100) });
        await Promise.all([write(1000, "a"), write(90, "b"), write(800, "c"), write(800, "changed")]);
        const key = `cache_${sensor}_mixed`;
        expect(await localForage.getItem(key)).toEqual([90, 800, 1000]);
        const read = vi.spyOn(localForage, "getItem");
        const hit = await cache.getClosestSegment(sensor, "mixed", 90, 900);
        expect(hit.data.tag).toBe("changed");
        expect(read.mock.calls).toEqual([[key], [`${key}:800`]]);
        read.mockClear();
        expect(await cache.getClosestSegment(sensor, "mixed", 800, 999)).toBeNull();
        expect(read.mock.calls).toEqual([[key]]);
        read.mockClear();
        await write(1200, "new");
        expect(read.mock.calls).toEqual([[key]]);
    });

    it("skips storage entirely for open-ended dashboard requests", async () => {
        const sensor = nextSensor();
        const read = vi.spyOn(localForage, "getItem");
        const write = vi.spyOn(localForage, "setItem");
        await cache.saveSegment(sensor, "mixed", null, { measurements: measurements(100) });
        expect(await cache.getClosestSegment(sensor, "mixed", 0, null)).toBeNull();
        expect(read).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
    });

    it("does not restore pending saves after logout clears the cache", async () => {
        const sensor = nextSensor();
        const write = cache.saveSegment(sensor, "mixed", 500, { measurements: measurements(100) });
        const clearing = cache.clear();
        const read = cache.getClosestSegment(sensor, "mixed", 0, 500);
        await Promise.all([write, clearing]);
        expect(await read).toBeNull();
        expect(await localForage.keys()).toEqual(["cacheVersion"]);
    });

    it("removes pending and saved pages in all modes for only the current sensor and environment", async () => {
        const sensor = nextSensor();
        const other = nextSensor();
        const data = { measurements: measurements(100) };
        localStorage.setItem("env", "staging");
        await cache.saveSegment(sensor, "mixed", 500, data);
        localStorage.removeItem("env");
        expect(await cache.getClosestSegment(sensor, "mixed", 0, 500)).toBeNull();
        await cache.saveSegment(other, "mixed", 500, data);
        const pending = ["mixed", "dense", "sparse"].map(mode => cache.saveSegment(sensor, mode, 500, data));
        await Promise.all([...pending, cache.removeData(sensor)]);
        expect((await localForage.keys()).filter(key => key.startsWith(`cache_${sensor}_`))).toEqual([]);
        expect(await cache.getClosestSegment(other, "mixed", 0, 500)).not.toBeNull();
        localStorage.setItem("env", "staging");
        expect(await cache.getClosestSegment(sensor, "mixed", 0, 500)).not.toBeNull();
    });
});

describe("sortSensors", () => {
    it("names unnamed sensors from the MAC and sorts numerically", () => {
        const sensors = sortSensors([
            { sensor: "CB:B8:33:4C:88:4F", name: "Sensor 10" },
            { sensor: "CB:B8:33:4C:88:50", name: "Sensor 2" },
            { sensor: "CB:B8:33:4C:88:51", name: "" },
        ]);
        expect(sensors.map(s => s.name)).toEqual(["Ruuvi 8851", "Sensor 2", "Sensor 10"]);
    });

    it("truncates names to the configured maximum length", () => {
        const [sensor] = sortSensors([{ sensor: "CB:B8:33:4C:88:4F", name: "x".repeat(100) }]);
        expect(sensor.name).toHaveLength(32);
    });
});


describe("cache lookup deadlines", () => {
    it("clears the deadline after a successful lookup and skips invalid segments", async () => {
        await cache.init();
        vi.useFakeTimers();
        vi.spyOn(localForage, "getItem")
            .mockResolvedValueOnce([500, 700, 800, 2000])
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ meta: {}, packets: [], rssis: [], timestamps: [700] })
            .mockResolvedValueOnce({ meta: {}, measurements: [] });
        expect((await cache.getClosestSegment("sensor", "mixed", 100, 1000)).until).toBe(500);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("returns null when storage hangs", async () => {
        await cache.init();
        vi.useFakeTimers();
        vi.spyOn(localForage, "getItem").mockReturnValue(new Promise(() => {}));
        const lookup = cache.getClosestSegment("sensor", "mixed", 0, 1000, 100);
        await vi.advanceTimersByTimeAsync(100);
        expect(await lookup).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });
});
