import { beforeEach, describe, expect, it, vi } from "vitest";
const storage = vi.hoisted(() => ({ getItem: vi.fn(), setItem: vi.fn(), clear: vi.fn(), removeItem: vi.fn() }));
vi.mock("localforage", () => ({ default: storage }));
vi.mock("./utils/logger", () => ({ default: { error: vi.fn() } }));
let cache;
beforeEach(async () => {
    vi.resetModules();
    for (const mock of Object.values(storage)) mock.mockReset();
    ({ default: cache } = await import("./DataCache"));
});

describe("cache initialization barrier", () => {
    it("holds concurrent reads and writes until stale storage has been cleared", async () => {
        let finishVersion;
        let finishClear;
        storage.getItem.mockImplementation(key => key === "cacheVersion"
            ? new Promise(resolve => { finishVersion = resolve; }) : null);
        storage.clear.mockImplementation(() => new Promise(resolve => { finishClear = resolve; }));
        const read = cache.getClosestSegment("sensor", "mixed", 0, 100);
        const write = cache.saveSegment("sensor", "mixed", 100, { measurements: [{ timestamp: 99 }] }, 1);
        const init = cache.init();
        expect(cache.init()).toBe(init);
        expect(storage.getItem).toHaveBeenCalledTimes(1);
        finishVersion(3);
        await Promise.resolve();
        expect(storage.clear).toHaveBeenCalledTimes(1);
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(storage.getItem).toHaveBeenCalledTimes(1);
        finishClear();
        await expect(read).resolves.toBeNull();
        await write;
        expect(storage.getItem).toHaveBeenCalledWith("cache_sensor_mixed");
        expect(storage.setItem.mock.calls[0]).toEqual(["cacheVersion", 4]);
        expect(storage.setItem).toHaveBeenLastCalledWith("cache_sensor_mixed", [100]);
    });

    it("retries initialization after a storage failure", async () => {
        storage.getItem.mockRejectedValueOnce(new Error("storage unavailable")).mockResolvedValue("4");
        await expect(cache.init()).rejects.toThrow("storage unavailable");
        await cache.init();
        expect(storage.getItem).toHaveBeenCalledTimes(2);
        expect(storage.clear).not.toHaveBeenCalled();
        expect(storage.setItem).not.toHaveBeenCalled();
    });

    it("holds new reads until an explicit clear finishes", async () => {
        storage.getItem.mockResolvedValueOnce(4).mockResolvedValue(null);
        await cache.init();
        storage.getItem.mockClear();
        let finishClear;
        storage.clear.mockImplementation(() => new Promise(resolve => { finishClear = resolve; }));
        const clearing = cache.clear();
        const read = cache.getClosestSegment("sensor", "mixed", 0, 100);
        await Promise.resolve();
        await Promise.resolve();
        expect(storage.getItem).not.toHaveBeenCalled();
        finishClear();
        await clearing;
        await read;
        expect(storage.getItem).toHaveBeenCalledTimes(1);
    });

    it("cleans up an unindexed page after a quota failure and allows a later save", async () => {
        storage.getItem.mockResolvedValueOnce(4).mockResolvedValue(null);
        storage.setItem.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("quota"));
        const page = { measurements: [{ timestamp: 99 }] };
        await cache.saveSegment("sensor", "mixed", 100, page, 1);
        expect(storage.removeItem).toHaveBeenCalledWith("cache_sensor_mixed:100");
        await cache.saveSegment("sensor", "mixed", 200, page, 1);
        expect(storage.setItem).toHaveBeenLastCalledWith("cache_sensor_mixed", [200]);
    });
});
