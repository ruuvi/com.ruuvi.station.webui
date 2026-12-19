import { useEffect, useRef } from "react";
import uPlot from "uplot";

// Polling can return a fresh array of identical readings. Calling setData
// in that case would needlessly reset the scales and redraw the chart.
function sameData(a, b) {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    return a.every((series, i) =>
        series.length === b[i].length && series.every((value, j) => value === b[i][j])
    );
}

export default function Plot({ options, width, height, data }) {
    const container = useRef(null);
    const chartRef = useRef(null);

    useEffect(() => {
        const previous = chartRef.current;
        let plot = previous?.plot;
        if (!previous || previous.options !== options) {
            plot?.destroy();
            plot = new uPlot({ ...options, width, height }, data, container.current);
        } else {
            if (previous.width !== width || previous.height !== height) {
                plot.setSize({ width, height });
            }
            if (!sameData(previous.data, data)) plot.setData(data, true);
        }
        chartRef.current = { plot, options, width, height, data };
    }, [options, width, height, data]);

    useEffect(() => () => {
        chartRef.current?.plot.destroy();
        chartRef.current = null;
    }, []);

    return <div ref={container} />;
}
