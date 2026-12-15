import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NetworkApi from "../NetworkApi";
import PublicSensorApi from "../PublicSensorApi";
import pjson from "../../package.json";
import notify from "../utils/notify";

const observed = vi.hoisted(() => ({ graph: null, changeRange: null, range: null }));
vi.mock("../components/graphs/Graph", () => ({ default: (props) => {
    observed.graph = props;
    return <div data-testid="sensor-graph" />;
} }));
vi.mock("../components/common/DurationPicker", () => ({ default: (props) => {
    observed.changeRange = props.onChange;
    observed.range = props.value;
    return <div data-testid="duration-picker" data-max-hours={props.showMaxHours} />;
} }));

window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
window.scrollTo = () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { default: i18n } = await import("../i18n");
const { Provider } = await import("../components/ui/provider");
const Sensor = (await import("./Sensor")).default;
const now = Date.UTC(2026, 8, 10, 12) / 1000;
const reading = (timestamp) => ({ timestamp, data: "0201061BFF99040512FC5394C37C0004FFFC040CAC364200CDCBB8334C884F", rssi: -60 });
const response = (timestamps, extra = {}) => ({ result: "success", data: {
    sensor: "test-sensor", measurements: timestamps.map(reading), ...extra,
} });
let root, container, api, sensor;
const render = async (props = {}, url = "/") => {
    await act(async () => {
        root.render(<MemoryRouter initialEntries={[url]}><Provider><Sensor sensor={sensor} {...props} /></Provider></MemoryRouter>);
    });
};
const flush = async () => { await act(async () => {}); };
const timestamps = () => observed.graph.data.map(x => x.timestamp);

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now * 1000);
    observed.graph = null;
    observed.changeRange = null;
    localStorage.setItem("user", JSON.stringify({ email: "owner@example.com" }));
    sensor = { sensor: "test-sensor", name: "Test sensor", owner: "owner@example.com", sharedTo: [], alerts: [],
        settings: { defaultDisplayOrder: "true" },
        offsetTemperature: 0, offsetHumidity: 0, offsetPressure: 0,
        subscription: { subscriptionName: "Pro", maxHistoryDays: 30 },
        measurements: [{ timestamp: now - 1, parsed: { temperature: 24.3 } }],
    };
    api = vi.fn(async (_mac, since, until) =>
        response([now - 1].filter(timestamp => timestamp >= since && timestamp <= until)));
    vi.spyOn(NetworkApi.prototype, "getAsync").mockImplementation(api);
    vi.spyOn(PublicSensorApi.prototype, "getHistory").mockImplementation(api);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
});

it.each(["settings", "alerts"])("scrolls to %s and expands Alerts only when requested", async (target) => {
    const scrollTo = vi.spyOn(window, "scrollTo");
    await render({}, `/test-sensor?scrollTo=${target}`);
    const element = document.getElementById(target);
    Object.defineProperty(element, "offsetTop", { value: 850 });
    await act(async () => vi.advanceTimersByTimeAsync(100));

    expect(scrollTo).toHaveBeenCalledWith({ top: 850, behavior: "smooth" });
    expect(document.getElementById("alerts").getAttribute("aria-expanded")).toBe(String(target === "alerts"));
});

it("loads initial history once without duplicating readings", async () => {
    await render();
    expect(PublicSensorApi.prototype.getHistory).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledTimes(1);
    expect(timestamps()).toEqual([now - 1]);
});

describe("demo history", () => {
    const path = window.location.pathname;
    beforeEach(() => {
        window.history.replaceState(null, "", "/demo");
    });
    afterEach(() => {
        sessionStorage.removeItem("ruuvi-demo:graph_from");
        window.history.replaceState(null, "", path);
    });

    it("previews the first demo page and publishes all readings before enabling export", async () => {
        sensor.subscription.maxHistoryDays = 1096;
        await render();
        const exportButton = Array.from(container.querySelectorAll("button")).find(button => button.textContent.trim() === "Export");
        expect(exportButton.disabled).toBe(false);
        let finishPage;
        api.mockResolvedValueOnce(response([now - 1, now - 60], { nextUp: now - 86400 }))
            .mockResolvedValueOnce(response([now - 86400], { nextUp: now - 172800 }))
            .mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
        await act(async () => observed.changeRange(1095 * 24));
        expect(timestamps()).toEqual([now - 1, now - 60]);
        expect(exportButton.disabled).toBe(true);
        const start = Date.UTC(2023, 8, 10, 12) / 1000;
        expect(api.mock.calls.at(-1)[1]).toBe(start);
        await act(async () => finishPage(response([start])));
        expect(exportButton.disabled).toBe(false);
        expect(timestamps()).toEqual([now - 1, now - 60, now - 86400, start]);
    });

    it("discards buffered demo pages when a different range takes over", async () => {
        let finishPage;
        api.mockResolvedValueOnce(response([now - 1], { nextUp: now - 60 }))
            .mockResolvedValueOnce(response([now - 120], { nextUp: now - 180 }))
            .mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
        await render();
        const signal = api.mock.calls.at(-1)[4];
        api.mockResolvedValueOnce(response([now - 1, now - 60]));
        await act(async () => observed.changeRange(1));
        expect(signal.aborted).toBe(true);
        await act(async () => finishPage(response([now - 240])));
        expect(timestamps()).toEqual([now - 1, now - 60]);
    });

    it("keeps buffered demo readings when resuming an interrupted load", async () => {
        api.mockResolvedValueOnce(response([now - 1], { nextUp: now - 60 }))
            .mockResolvedValueOnce(response([now - 120], { nextUp: now - 180 }))
            .mockResolvedValueOnce({ result: "error", code: "ER_THROTTLED" })
            .mockResolvedValueOnce(response([now - 240]));
        await render();
        expect(timestamps()).toEqual([now - 1, now - 120]);
        await act(async () => vi.advanceTimersByTimeAsync(60000));
        expect(api.mock.calls.at(-1)[2]).toBe(now - 180);
        expect(timestamps()).toEqual([now - 1, now - 120, now - 240]);
    });
});

it.each([true, false])("shows readings without graph controls or history requests at zero days (public: %s)", async (isPublic) => {
    sensor.subscription.maxHistoryDays = 0;
    await render({ isPublic });
    expect(container.textContent).toContain("Test sensor");
    const reading = container.querySelector(".sensorValueBox");
    expect(reading.textContent).toContain("24.3");
    expect(reading.style.cursor).toBe("default");
    expect(container.querySelector('[data-testid="sensor-graph"]')).toBeNull();
    expect(container.querySelector('[data-testid="duration-picker"]')).toBeNull();
    expect(observed.graph).toBeNull();
    if (isPublic) expect(container.querySelector(".nodatatext")).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    expect(api).not.toHaveBeenCalled();
});

it("shows a compact empty state for a public zero-history sensor without readings", async () => {
    sensor.subscription.maxHistoryDays = 0;
    sensor.measurements = [];
    await render({ isPublic: true });
    expect(container.querySelector(".nodatatext").textContent).toBe("No data. The sensor needs to be in range of a Ruuvi Gateway.");
    expect(container.querySelector('[data-testid="sensor-graph"]')).toBeNull();
    expect(container.querySelector('[data-testid="duration-picker"]')).toBeNull();
    expect(api).not.toHaveBeenCalled();
});

it("caps the public history picker at seven days even with a longer owner plan", async () => {
    sensor.subscription.maxHistoryDays = 731;
    await render({ isPublic: true });
    expect(container.querySelector('[data-testid="duration-picker"]').dataset.maxHours).toBe(String(7 * 24));
    expect(container.querySelector('[data-testid="sensor-graph"]')).not.toBeNull();
    expect(container.querySelector(".sensorValueBox").style.cursor).toBe("pointer");
});

it("cancels history when its limit becomes zero and resumes after an upgrade", async () => {
    await render({ isPublic: true });
    let resolve;
    api.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    const signal = api.mock.calls.at(-1)[4];
    sensor = { ...sensor, subscription: { ...sensor.subscription, maxHistoryDays: 0 } };
    await render({ isPublic: true });
    expect(signal.aborted).toBe(true);
    expect(container.querySelector('[data-testid="sensor-graph"]')).toBeNull();
    expect(container.querySelector('[data-testid="duration-picker"]')).toBeNull();
    const calls = api.mock.calls.length;
    await act(async () => resolve(response([now - 1], { nextUp: now - 100 })));
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    expect(api).toHaveBeenCalledTimes(calls);

    sensor = { ...sensor, subscription: { ...sensor.subscription, maxHistoryDays: 731 } };
    await render({ isPublic: true });
    expect(api).toHaveBeenCalledTimes(calls + 1);
    expect(container.querySelector('[data-testid="sensor-graph"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="duration-picker"]').dataset.maxHours).toBe(String(7 * 24));
});

it("aborts pending history on unmount and ignores a late paginated response", async () => {
    let resolve;
    api.mockImplementation(() => new Promise(r => { resolve = r; }));
    await render();
    const signal = api.mock.calls[0][4];
    act(() => root.unmount());
    root = createRoot(container);
    expect(signal?.aborted).toBe(true);
    const calls = api.mock.calls.length;
    await act(async () => resolve(response([now - 1], { nextUp: now - 100 })));
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    expect(api).toHaveBeenCalledTimes(calls);
});

it("cancels the previous range even when only the end date changes", async () => {
    await render();
    const from = new Date((now - 3600) * 1000);
    let resolve;
    api.mockImplementation(() => new Promise(r => { resolve = r; }));
    await act(async () => observed.changeRange({ from, to: new Date((now - 100) * 1000) }));
    const oldSignal = api.mock.calls.at(-1)[4];
    const oldResolve = resolve;
    await act(async () => observed.changeRange({ from, to: new Date((now - 50) * 1000) }));
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => resolve(response([now - 60])));
    await act(async () => oldResolve(response([now - 200], { nextUp: now - 300 })));
    expect(timestamps()).toEqual([now - 60]);
});

it("prunes the rolling window even if the refresh returns no readings", async () => {
    api.mockImplementation(async () => response([now - 1, now - 7200, now - 86400]));
    await render();
    api.mockImplementation(async () => response([]));
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(timestamps()).toEqual([now - 1, now - 7200]);
});

it("keeps fixed custom-range history when time passes", async () => {
    await render();
    api.mockImplementation(async () => response([now - 80000]));
    await act(async () => observed.changeRange({ from: new Date((now - 86400) * 1000), to: new Date((now - 70000) * 1000) }));
    api.mockImplementation(async () => response([]));
    await act(async () => vi.advanceTimersByTimeAsync(7 * 3600000));
    expect(timestamps()).toEqual([now - 80000]);
});

it("does not start a refresh while history pagination is pending", async () => {
    let resolve;
    api.mockImplementationOnce(async () => response([now - 1], { nextUp: now - 100 }))
        .mockResolvedValueOnce(response([now - 120], { nextUp: now - 150 }))
        .mockImplementation(() => new Promise(r => { resolve = r; }));
    await render();
    expect(timestamps()).toEqual([now - 1, now - 120]);
    const calls = api.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    expect(api).toHaveBeenCalledTimes(calls);
    await act(async () => resolve(response([now - 200])));
    await flush();
});

it("ignores a response from the previous sensor after switching", async () => {
    let resolve;
    api.mockImplementation(() => new Promise(r => { resolve = r; }));
    await render();
    const previousResolve = resolve;
    const previousSignal = api.mock.calls[0][4];
    sensor = { ...sensor, sensor: "other-sensor" };
    await render();
    expect(previousSignal.aborted).toBe(true);
    await act(async () => resolve(response([now - 1], { sensor: "other-sensor" })));
    await act(async () => previousResolve(response([now - 100], { nextUp: now - 200 })));
    expect(timestamps()).toEqual([now - 1]);
    expect(api).toHaveBeenCalledTimes(2);
});

it("retains only 24 hours of one-minute readings after seven hours of refreshes", async () => {
    api.mockImplementation(async (_mac, since, until) => {
        const times = [];
        for (let ts = until - 1; ts >= since; ts -= 60) times.push(ts);
        return response(times);
    });
    await render();
    await act(async () => vi.advanceTimersByTimeAsync(7 * 3600000));
    expect(timestamps()).toHaveLength(1440);
    expect(timestamps()[0]).toBe(now + 7 * 3600 - 1);
    expect(timestamps().at(-1)).toBe(now - 17 * 3600 + 59);
    expect(api).toHaveBeenCalledTimes(421);
});

it("keeps current readings and a single connection notice until a refresh succeeds", async () => {
    const errorToast = vi.spyOn(notify, "error");
    api.mockResolvedValueOnce(response([now - 1, now - 86400]));
    await render();
    const failure = { result: "error", message: "Failed to fetch data", error: new TypeError("Failed to fetch") };
    api.mockResolvedValueOnce(failure).mockResolvedValueOnce(failure);
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    expect(timestamps()).toEqual([now - 1]);
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
    const messages = i18n.getResourceBundle("en", "translation");
    expect(container.querySelector('[role="status"]').textContent).toBe(messages.sensor_refresh_unavailable ?? messages.internet_connection_problem);
    expect(errorToast).not.toHaveBeenCalled();
    api.mockResolvedValueOnce(response([now + 179]));
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(timestamps()).toEqual([now + 179, now - 1]);
    expect(container.querySelector('[role="status"]')).toBeNull();
});

it("assembles paginated history through a cached segment before resuming polling", async () => {
    api.mockImplementationOnce(async () => response([now - 1], { nextUp: now - 60 }))
        .mockImplementationOnce(async () => response([now - 120], { fromCache: true }))
        .mockImplementationOnce(async () => response([now - 180]));
    await render();
    expect(api.mock.calls.map(call => call[2])).toEqual([now, now - 60, now - 121]);
    expect(timestamps()).toEqual([now - 1, now - 120, now - 180]);
    api.mockImplementation(async () => response([now + 59]));
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(api).toHaveBeenCalledTimes(4);
    expect(timestamps()).toEqual([now + 59, now - 1, now - 120, now - 180]);
});

it("shows the first cached page immediately and publishes buffered pages while the network is pending", async () => {
    let finish;
    api.mockResolvedValueOnce(response([], { nextUp: now - 1 }))
        .mockResolvedValueOnce(response([now - 1], { fromCache: true }))
        .mockResolvedValueOnce(response([now - 120], { fromCache: true }))
        .mockResolvedValueOnce(response([now - 180], { fromCache: true }))
        .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render();
    expect(timestamps()).toEqual([now - 1]);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(timestamps()).toEqual([now - 1, now - 120, now - 180]);
    await act(async () => finish(response([now - 240])));
    expect(timestamps()).toEqual([now - 1, now - 120, now - 180, now - 240]);
});

it("discards pending cached readings when a different range replaces the request", async () => {
    let finish;
    api.mockResolvedValueOnce(response([now - 30], { fromCache: true }))
        .mockResolvedValueOnce(response([now - 120], { fromCache: true }))
        .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
        .mockResolvedValueOnce(response([now - 1, now - 10]));
    await render();
    await act(async () => observed.changeRange(1));
    await act(async () => vi.advanceTimersByTimeAsync(100));
    await act(async () => finish(response([now - 180])));
    expect(timestamps()).toEqual([now - 1, now - 10]);
});

it("uses only the public API and stops after a short page", async () => {
    api.mockResolvedValueOnce(response(Array.from({ length: pjson.settings.dataFetchPaginationSize }, (_, i) => now - i - 1)));
    await render({ isPublic: true });
    expect(api).toHaveBeenCalledTimes(1);
    expect(NetworkApi.prototype.getAsync).not.toHaveBeenCalled();
    expect(PublicSensorApi.prototype.getHistory).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1][3]).toEqual(api.mock.calls[0][3]);
});

it("accepts less than 30 minutes of data for a seven-day public window", async () => {
    sensor.subscription.maxHistoryDays = 92;
    localStorage.setItem("graph_from", String(7 * 24));
    api.mockResolvedValueOnce(response([now - 1, now - 60]));
    await render({ isPublic: true });
    expect(api).toHaveBeenCalledTimes(1);
    expect(api.mock.calls[0].slice(1, 3)).toEqual([now - 7 * 86400, now]);
    expect(timestamps()).toEqual([now - 1, now - 60]);
});

it("stops after a public response whose readings cannot be decoded", async () => {
    api.mockResolvedValueOnce(response([], { measurements: [{ timestamp: now - 60, data: "00" }] }));
    await render({ isPublic: true });
    expect(api).toHaveBeenCalledTimes(1);
    expect(observed.graph).toBeNull();
});

it("ignores public continuation hints and deduplicates overlapping refreshes", async () => {
    api.mockResolvedValueOnce(response([now - 1, now - 60], { nextUp: now - 60 }));
    await render({ isPublic: true });
    expect(api).toHaveBeenCalledTimes(1);
    api.mockResolvedValueOnce(response([now - 60, now - 120], { fromCache: true }));
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(api).toHaveBeenCalledTimes(2);
    expect(timestamps()).toEqual([now - 1, now - 60, now - 120]);
});

it.each(["network", "api"])("retries the public range after a %s failure", async (failure) => {
    if (failure === "network") api.mockRejectedValueOnce(new Error("offline"));
    else api.mockResolvedValueOnce({ result: "error", code: "ER_INTERNAL" });
    api.mockResolvedValueOnce(response([now - 7200]));
    await render({ isPublic: true });
    expect(api).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1].slice(1, 3)).toEqual([now + 60 - 86400, now + 60]);
    expect(timestamps()).toContain(now - 7200);
});

it("fetches one full-range response after the public page has been asleep", async () => {
    await render({ isPublic: true });
    vi.setSystemTime((now + 7200) * 1000);
    api.mockResolvedValueOnce(response([now + 7000, now + 5000]));
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1].slice(1, 3)).toEqual([now + 7260 - 86400, now + 7260]);
    expect(timestamps()).toEqual([now + 7000, now + 5000, now - 1]);
});

it("clamps a saved multi-year selection to the seven-day public sensor preset", async () => {
    sensor.subscription.maxHistoryDays = 92;
    localStorage.setItem("graph_from", String(24 * 365 * 2));
    await render({ isPublic: true });
    expect(observed.range).toBe(7 * 24);
    expect(api.mock.calls[0][1]).toBe(now - 7 * 86400);
});

it("clamps the selected range when the owner downgrades to three days", async () => {
    sensor.subscription.maxHistoryDays = 731;
    localStorage.setItem("graph_from", String(24 * 168));
    await render({ isPublic: true });
    sensor = { ...sensor, subscription: { ...sensor.subscription, maxHistoryDays: 3 } };
    const calls = api.mock.calls.length;
    await render({ isPublic: true });
    expect(observed.range).toBe(3 * 24);
    expect(api.mock.calls[calls][1]).toBe(now - 3 * 86400);
});

it("bounds custom dates and cached readings to the owner's available history", async () => {
    sensor.subscription.maxHistoryDays = 3;
    await render({ isPublic: true });
    const calls = api.mock.calls.length;
    api.mockResolvedValueOnce(response([now - 1, now - 3 * 86400, now - 100 * 86400], { fromCache: true }));
    await act(async () => observed.changeRange({
        from: new Date((now - 365 * 86400) * 1000),
        to: new Date((now + 86400) * 1000),
    }));
    expect(api.mock.calls[calls].slice(1, 3)).toEqual([now - 3 * 86400, now]);
    const endOfToday = new Date(now * 1000);
    endOfToday.setHours(23, 59, 59, 999);
    expect(observed.range).toEqual({ from: new Date((now - 3 * 86400) * 1000), to: endOfToday });
    expect(observed.graph.from).toBe((now - 3 * 86400) * 1000);
    expect(observed.graph.to).toBe(now * 1000);
    expect(timestamps()).toEqual([now - 1, now - 3 * 86400]);
});

it("keeps a custom range ending today live while requesting no future readings", async () => {
    await render({ isPublic: true });
    const endOfToday = new Date(now * 1000);
    endOfToday.setHours(23, 59, 59, 999);
    await act(async () => observed.changeRange({ from: new Date((now - 3600) * 1000), to: endOfToday }));
    const calls = api.mock.calls.length;
    api.mockResolvedValueOnce(response([now + 30])).mockResolvedValueOnce(response([]));
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(api.mock.calls[calls].slice(1, 3)).toEqual([now - 3600, now + 60]);
    expect(timestamps()).toContain(now + 30);
    expect(observed.graph.to).toBe((now + 60) * 1000);
});

it("warns on throttling and retries the public range after Retry-After", async () => {
    const errorToast = vi.spyOn(notify, "error");
    api.mockResolvedValueOnce({ result: "error", code: "ER_THROTTLED", retryAfterMs: 120000 })
        .mockResolvedValueOnce(response([now - 120]));
    await render({ isPublic: true });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Too many requests");
    expect(errorToast).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(119999));
    expect(api).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1].slice(1, 3)).toEqual([now + 120 - 86400, now + 120]);
    expect(timestamps()).toContain(now - 120);
    expect(container.querySelector('[role="status"]')).toBeNull();
});

it("keeps graph data and clears a throttle warning after a successful refresh", async () => {
    const errorToast = vi.spyOn(notify, "error");
    await render({ isPublic: true });
    api.mockResolvedValueOnce({ result: "error", code: "ER_THROTTLED" });
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(timestamps()).toEqual([now - 1]);
    expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(errorToast).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(container.querySelector('[role="status"]')).toBeNull();
});

it.each([["ER_FORBIDDEN", "Forbidden"], ["ER_NEW_CODE", "Something went wrong"]])("shows readable text for API error %s", async (code, message) => {
    const errorToast = vi.spyOn(notify, "error");
    api.mockResolvedValue({ result: "error", code });
    await render({ isPublic: true });
    expect(errorToast).toHaveBeenCalledWith(message);
    expect(container.querySelector('[role="status"]')).toBeNull();
});


it("preserves longer saved history ranges in the signed-in sensor view", async () => {
    sensor.subscription.maxHistoryDays = 92;
    localStorage.setItem("graph_from", String(90 * 24));
    await render();
    expect(observed.range).toBe(90 * 24);
    expect(api.mock.calls[0][1]).toBe(now - 90 * 86400);
    expect(container.querySelector('[data-testid="duration-picker"]').dataset.maxHours).toBe(String(92 * 24));
});

it("trims custom public ranges and older cached readings to seven days", async () => {
    await render({ isPublic: true });
    const calls = api.mock.calls.length;
    api.mockResolvedValueOnce(response([now - 1, now - 7 * 86400, now - 8 * 86400], { fromCache: true }));
    await act(async () => observed.changeRange({
        from: new Date((now - 30 * 86400) * 1000),
        to: new Date(now * 1000),
    }));
    expect(api.mock.calls[calls].slice(1, 3)).toEqual([now - 7 * 86400, now]);
    expect(observed.graph.from).toBe((now - 7 * 86400) * 1000);
    expect(timestamps()).toEqual([now - 1, now - 7 * 86400]);
});
