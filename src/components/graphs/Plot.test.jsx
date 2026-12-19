import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import uPlot from "uplot";
import Plot from "./Plot";

vi.mock("uplot", () => ({
    default: vi.fn(class {
        setSize = vi.fn();
        setData = vi.fn();
        destroy = vi.fn();
    }),
}));

let root;
beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    root = createRoot(document.createElement("div"));
});

afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

it("resizes and refreshes the same chart without resetting it on an unchanged poll", () => {
    const options = { series: [{}, {}] };
    const render = (width, data) => act(() => {
        root.render(<Plot options={options} width={width} height={200} data={data} />);
    });

    render(400, [[1, 2], [15, null]]);
    const chart = uPlot.mock.instances[0];
    render(500, [[1, 2], [15, null]]);
    expect(chart.setSize).toHaveBeenCalledWith({ width: 500, height: 200 });
    expect(chart.setData).not.toHaveBeenCalled();

    const readings = [[1, 2], [15, 20]];
    render(500, readings);
    expect(chart.setData).toHaveBeenCalledWith(readings, true);
    expect(chart.setSize).toHaveBeenCalledTimes(1);
    expect(uPlot).toHaveBeenCalledTimes(1);
});

it("replaces a chart when its options change and destroys the last chart on removal", () => {
    act(() => root.render(<Plot options={{ series: [{}] }} width={200} height={100} />));
    const options = { series: [{}, {}] };
    const data = [[1], [15]];
    act(() => root.render(<Plot options={options} width={300} height={100} data={data} />));
    expect(uPlot.mock.instances[0].destroy).toHaveBeenCalledTimes(1);
    expect(uPlot).toHaveBeenLastCalledWith({ ...options, width: 300, height: 100 }, data, expect.any(HTMLDivElement));

    act(() => root.render(null));
    expect(uPlot.mock.instances[1].destroy).toHaveBeenCalledTimes(1);
});
