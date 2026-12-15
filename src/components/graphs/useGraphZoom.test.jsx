import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import useGraphZoom from "./useGraphZoom";

afterEach(() => vi.unstubAllGlobals());

it("publishes the visible range once when a pinch finishes and keeps it across data refreshes", () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const root = createRoot(document.createElement("div"));
    const chart = { data: [[10, 50, 90]], scales: { y: { min: 2, max: 8 } } };
    let scales;
    let renders = 0;
    function Harness() {
        renders++;
        scales = useGraphZoom({ dataKey: "temperature", getXRange: () => [0, 100] });
        return null;
    }
    act(() => root.render(<Harness />));
    act(() => {
        scales.onTouchZoom(true);
        for (let i = 1; i <= 20; i++) scales.xRange(chart, i, 100 - i);
    });
    expect(renders).toBe(1);
    act(() => scales.onTouchZoom(false));
    expect(renders).toBe(2);
    expect(scales.zoom).toEqual([20, 80]);
    scales.onData();
    expect(scales.xRange(chart, 10, 90)).toEqual([20, 80]);
    expect(scales.yRange(chart, 0, 10)).toEqual([2, 8]);
    act(() => {
        scales.onTouchZoom(true);
        scales.xRange(chart, 0, 100);
        scales.onTouchZoom(false);
    });
    expect(scales.zoom).toBeUndefined();
    expect(scales.yRange(chart, 0, 10)).toEqual([-0.5, 10.5]);
    act(() => root.unmount());
});
