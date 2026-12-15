import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NetworkApi from "./NetworkApi";
import cache from "./DataCache";
import { nextHistoryPage } from "./utils/historyPagination";

describe("history cache pagination", () => {
    afterEach(() => vi.restoreAllMocks());

    it("does not fetch an empty tail after replaying a complete short page", async () => {
        const api = new NetworkApi();
        const measurements = Array.from({ length: 100 }, (_, i) => ({ timestamp: 200 - i }));
        vi.spyOn(api, "request").mockResolvedValue({ result: "success", data: { measurements } });
        const save = vi.spyOn(cache, "saveSegment");
        const fresh = await api.getAsync("short", 50, 200);
        expect(fresh.data.nextUp).toBeUndefined();
        await save.mock.results[0].value;
        const hit = await api.getAsync("short", 50, 200);
        expect(nextHistoryPage(hit.data, 50, 200, 1500)).toBeNull();
        const wider = await api.getAsync("short", 0, 200);
        expect(nextHistoryPage(wider.data, 0, 200, 1500)).toBe(49);
        expect(api.request).toHaveBeenCalledTimes(1);
    });

    it("replays the continuation cursor and raw measurements when joining cached history", async () => {
        const api = new NetworkApi();
        const sensor = "cached-history";
        const readings = end => Array.from({ length: 100 }, (_, i) => ({
            timestamp: end - i, rssi: -60, data: "00FF",
        }));
        await cache.saveSegment(sensor, "mixed", 100, { sensor, measurements: readings(100) });
        const save = vi.spyOn(cache, "saveSegment");
        const request = vi.spyOn(api, "request").mockResolvedValue({
            result: "success", data: { sensor, measurements: readings(199) },
        });
        const fresh = await api.getAsync(sensor, 0, 200);
        fresh.data.measurements[0].parsed = { temperature: 30 };
        await save.mock.results[0].value;
        const hit = await api.getAsync(sensor, 0, 200);
        expect(hit.data).toEqual({ sensor, measurements: readings(199), nextUp: 100, fromCache: true });
        const older = await api.getAsync(sensor, 0, hit.data.nextUp);
        expect(older.data.measurements).toEqual(readings(100));
        expect(request).toHaveBeenCalledTimes(1);
    });
});

describe("request cancellation and cleanup", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it.each([false, true])("cleans up after fetch settles (reject: %s)", async (reject) => {
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, "removeEventListener");
        const fetchMock = vi.fn();
        if (reject) fetchMock.mockRejectedValue(new Error("offline"));
        else fetchMock.mockResolvedValue({ json: async () => ({ result: "success" }) });
        vi.stubGlobal("fetch", fetchMock);
        const request = new NetworkApi().request("/test", { timeout: 30000, signal: controller.signal, auth: false });
        if (reject) await expect(request).rejects.toThrow("offline");
        else await expect(request).resolves.toEqual({ result: "success" });
        expect(vi.getTimerCount()).toBe(0);
        expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
    });

    it.each(["caller", "timeout"])("cancels a streaming body on %s cancellation", async (source) => {
        const controller = new AbortController();
        const remove = vi.spyOn(controller.signal, "removeEventListener");
        let readingBody;
        const started = new Promise(resolve => { readingBody = resolve; });
        vi.stubGlobal("fetch", vi.fn(async (_url, { signal }) => ({
            json: () => new Promise((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true });
                readingBody();
            }),
        })));
        const request = new NetworkApi().request("/test", { timeout: 100, signal: controller.signal, auth: false });
        const result = expect(request).rejects.toMatchObject({ name: "AbortError" });
        await started;
        expect(remove).not.toHaveBeenCalled();
        if (source === "caller") controller.abort();
        else await vi.advanceTimersByTimeAsync(100);
        await result;
        expect(remove).toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("forwards cancellation without a timeout", async () => {
        const controller = new AbortController();
        const fetchMock = vi.fn().mockResolvedValue({ json: async () => ({ result: "success" }) });
        vi.stubGlobal("fetch", fetchMock);
        await new NetworkApi().request("/test", { signal: controller.signal, auth: false });
        expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
    });

    it("rejects pre-aborted history requests without reading cache or fetching", async () => {
        const controller = new AbortController();
        controller.abort();
        const lookup = vi.spyOn(cache, "getClosestSegment");
        vi.stubGlobal("fetch", vi.fn());
        await expect(new NetworkApi().getAsync("sensor", 0, 100, {}, controller.signal))
            .rejects.toMatchObject({ name: "AbortError" });
        expect(lookup).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });

    it("does not fetch after cancellation during cache lookup", async () => {
        const controller = new AbortController();
        vi.spyOn(cache, "getClosestSegment").mockImplementation(async () => { controller.abort(); return null; });
        vi.stubGlobal("fetch", vi.fn());
        await expect(new NetworkApi().getAsync("sensor", 0, 100, {}, controller.signal))
            .rejects.toMatchObject({ name: "AbortError" });
        expect(fetch).not.toHaveBeenCalled();
    });

    it("does not cache a result that arrives after cancellation", async () => {
        const controller = new AbortController();
        const api = new NetworkApi();
        vi.spyOn(cache, "getClosestSegment").mockResolvedValue(null);
        const save = vi.spyOn(cache, "saveSegment").mockResolvedValue();
        vi.spyOn(api, "request").mockImplementation(async () => {
            controller.abort();
            return { result: "success", data: { measurements: [] } };
        });
        await expect(api.getAsync("sensor", 0, 100, {}, controller.signal))
            .rejects.toMatchObject({ name: "AbortError" });
        expect(save).not.toHaveBeenCalled();
    });
});
