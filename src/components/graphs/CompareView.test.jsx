import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import NetworkApi from "../../NetworkApi";
import UplotReact from "uplot-react";

vi.mock("uplot-react", () => ({ default: vi.fn(() => null) }));
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
await import("../../i18n");
const { Provider } = await import("../ui/provider");
const { default: CompareView } = await import("./CompareView");

const packet = "0201061BFF99040512FC5394C37C0004FFFC040CAC364200CDCBB8334C884F";
const page = (timestamps, extra) => ({
    result: "success",
    data: { measurements: timestamps.map(timestamp => ({ timestamp, data: packet, rssi: -60 })), ...extra },
});

let root, api, props;
beforeEach(() => {
    root = createRoot(document.createElement("div"));
    api = vi.spyOn(NetworkApi.prototype, "getAsync").mockResolvedValue(page([]));
    props = { sensors: ["a"], from: 100, to: 200, isLoading: vi.fn(), setData: vi.fn() };
});
afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
});
const render = () => act(async () => root.render(<Provider><CompareView {...props} /></Provider>));

it.each([true, false])("buffers intermediate comparison pages only in the demo (demo: %s)", async demo => {
    const path = window.location.pathname;
    if (demo) window.history.replaceState(null, "", "/demo/compare");
    try {
        let finishPage;
        props.sensors = ["a", "b"];
        api.mockResolvedValueOnce(page([190], { nextUp: 180 }))
            .mockResolvedValueOnce(page([170], { nextUp: 160 }))
            .mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }))
            .mockResolvedValueOnce(page([185]));
        await render();
        expect(UplotReact.mock.lastCall[0].data[0]).toEqual(demo ? [190] : [170, 190]);

        await act(async () => finishPage(page([150])));
        const sensors = props.setData.mock.lastCall[0];
        expect(sensors.map(s => s.measurements.map(m => m.timestamp))).toEqual([[150, 170, 190], [185]]);
        expect(UplotReact.mock.lastCall[0].data[0]).toEqual([150, 170, 185, 190]);
        expect(props.isLoading).toHaveBeenLastCalledWith(false);
    } finally {
        window.history.replaceState(null, "", path);
    }
});

it("keeps the selected time axis when an empty page precedes cached history on reload", async () => {
    let finishCacheRead;
    api.mockResolvedValueOnce(page([], { nextUp: 190 }))
        .mockImplementationOnce(() => new Promise(resolve => { finishCacheRead = resolve; }));
    await render();
    const emptyChart = UplotReact.mock.lastCall[0];
    expect(emptyChart.data[0]).toEqual([]);
    // uPlot requests an automatic scale with null bounds while the cache read is pending.
    act(() => { emptyChart.options.scales.x.range(null, null, null); });

    await act(async () => finishCacheRead(page([185, 180], { fromCache: true })));
    const { data, options } = UplotReact.mock.lastCall[0];
    expect(data[0]).toEqual([180, 185]);
    let axis;
    act(() => { axis = options.scales.x.range(null, data[0][0], data[0].at(-1)); });
    expect(axis).toEqual([props.from, props.to]);
});

it("reuses the sensor view's inclusive cursors for consecutive cached pages", async () => {
    api.mockResolvedValueOnce(page([200, 190], { fromCache: true }))
        .mockResolvedValueOnce(page([189, 101], { fromCache: true }))
        .mockResolvedValueOnce(page([100], { fromCache: true }));
    await render();
    expect(api.mock.calls.map(call => call[2])).toEqual([200, 189, 100]);
    expect(UplotReact.mock.lastCall[0].data[0]).toEqual([100, 101, 189, 190, 200]);
});

it("accepts consecutive zooms, preserves the range on setData and resets on the first double click", async () => {
    api.mockResolvedValueOnce(page([190, 160, 110]));
    await render();
    const { data, options } = UplotReact.mock.lastCall[0];
    const chart = { data };
    const range = (from, to) => {
        let result;
        act(() => { result = options.scales.x.range(chart, from, to); });
        return result;
    };
    options.hooks.setData[0](chart);
    expect(range(110, 190)).toEqual([100, 200]);
    expect(range(120.5, 180.5)).toEqual([120.5, 180.5]);
    expect(range(130, 170)).toEqual([130, 170]);
    options.hooks.setData[0](chart);
    expect(range(110, 190)).toEqual([130, 170]);
    expect(range(110, 190)).toEqual([100, 200]);
});
