import { useCallback, useRef, useState } from "react";

// uPlot requests the full extent both on setData and on double click. Mark
// actual data updates so rendering new statistics never swallows the next
// drag or reset. Keep React out of the per-frame pinch path.
export default function useGraphZoom({ dataKey, getXRange, hasFixedRange = true }) {
    const [zoom, setZoom] = useState();
    const state = useRef({}).current;
    state.getXRange = getXRange;
    state.hasFixedRange = hasFixedRange;
    if (state.dataKey !== dataKey) {
        state.dataKey = dataKey;
        state.yZoom = undefined;
    }

    const onData = useCallback(() => {
        state.restoring = true;
    }, [state]);

    const onTouchZoom = useCallback(active => {
        state.pinching = active;
        if (!active) {
            // The final scale is already applied. Publish it now, even when
            // there is no further redraw until the next gesture.
            const y = state.touchChart?.scales.y;
            if (y) state.yZoom = state.zoom ? [y.min, y.max] : undefined;
            state.touchChart = undefined;
            setZoom(state.zoom);
        }
    }, [state]);

    const xRange = useCallback((u, from, to) => {
        const full = state.getXRange();
        const restoring = state.restoring;
        state.restoring = false;
        if (!state.hasFixedRange) return full;
        if (restoring || !Number.isFinite(from) || !Number.isFinite(to)) return state.zoom || full;

        const times = u?.data[0];
        const reset = state.pinching
            ? Math.abs(from - full[0]) < 1 && Math.abs(to - full[1]) < 1
            : !times?.length || (from === times[0] && (times.length === 1 || to === times.at(-1)));

        state.zoom = reset ? undefined : [from, to];
        if (state.pinching) state.touchChart = u;
        else {
            state.yZoom = undefined;
            setZoom(state.zoom);
        }
        return state.zoom || full;
    }, [state]);

    const yRange = useCallback((_u, from, to) => {
        if (state.pinching) return [from, to];
        return state.yZoom || [from - 0.5, to + 0.5];
    }, [state]);

    return { zoom, xRange, yRange, onData, onTouchZoom };
}
