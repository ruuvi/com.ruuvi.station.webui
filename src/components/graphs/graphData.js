import { getUnitHelper } from "../../UnitHelper";
import { readSettings, UNIT_DEFAULTS, UNIT_SETTING_KEYS } from "../../units/settings";

const GAP_LIMIT_SECONDS = 3600;

// uPlot already preserves per-pixel extrema when drawing dense lines. Leave
// its automatic point visibility enabled when dots are requested, so it only
// builds circles when the visible samples are at least a dot's width apart.
export function seriesPoints(showDots, fill) {
    return { size: 3, fill, ...(showDots ? { space: 3 } : { show: false }) };
}

// Keep full resolution for the cursor and statistics. The input is normally
// newest first, including newly prepended live readings.
export function buildGraphData(data, dataKey, unitKey) {
    const timestamps = [];
    const values = [];
    const isolated = [];
    let dataMin = Number.POSITIVE_INFINITY;
    if (!data?.length) return { data: [timestamps, values], dataMin, isolated };

    const unitHelper = getUnitHelper(dataKey);
    const settings = readSettings();
    const settingKey = UNIT_SETTING_KEYS[dataKey];
    const unit = unitKey || (settingKey && (settings[settingKey] || UNIT_DEFAULTS[settingKey]));
    const temperatureUnit = settings.UNIT_TEMPERATURE || UNIT_DEFAULTS.UNIT_TEMPERATURE;
    const points = [];
    let newestFirst = true;
    for (const point of data) {
        if (point.parsed?.[dataKey] === undefined) continue;
        if (points.length && point.timestamp > points[points.length - 1].timestamp) newestFirst = false;
        points.push(point);
    }
    if (!newestFirst) points.sort((a, b) => b.timestamp - a.timestamp);

    let startsSegment = true;
    for (let i = points.length - 1; i >= 0; i--) {
        const { timestamp, parsed } = points[i];
        const value = unit && unitHelper.valueWithUnit
            ? unitHelper.valueWithUnit(parsed[dataKey], unit, parsed.temperature, temperatureUnit)
            : unitHelper.value(parsed[dataKey]);

        const endsSegment = i === 0 || points[i - 1].timestamp - timestamp >= GAP_LIMIT_SECONDS;
        if (startsSegment && endsSegment) isolated.push(timestamps.length);
        timestamps.push(timestamp);
        values.push(value);
        if (value !== null && value < dataMin) dataMin = value;
        if (endsSegment && i > 0) {
            timestamps.push(timestamp + GAP_LIMIT_SECONDS);
            values.push(null);
        }
        startsSegment = endsSegment;
    }

    return { data: [timestamps, values], dataMin, isolated };
}

// First timestamp inside the zoom. Include readings at both boundaries.
function lowerBound(timestamps, from) {
    let low = 0;
    let high = timestamps.length;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (timestamps[mid] < from) low = mid + 1;
        else high = mid;
    }
    return low;
}

// Time-weighted stats over the (possibly zoomed) visible data.
export function calculateStats(graphData, zoom, decimals) {
    const [timestamps, values] = graphData;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    let sum = 0;
    let count = 0;
    let weightedSum = 0;
    let totalTime = 0;
    let prevTs = null;
    let prevVal = null;

    const start = zoom ? lowerBound(timestamps, zoom[0]) : 0;
    const end = zoom ? zoom[1] : Infinity;
    for (let i = start; i < timestamps.length && timestamps[i] <= end; i++) {
        const value = values[i];
        if (value === null) continue;

        if (value < min) min = value;
        if (value > max) max = value;
        sum += value;
        count++;

        if (prevTs !== null) {
            const timeDiff = timestamps[i] - prevTs;
            weightedSum += ((value + prevVal) / 2) * timeDiff;
            totalTime += timeDiff;
        }
        prevTs = timestamps[i];
        prevVal = value;
    }

    if (count === 0) return { min: null, max: null, avg: null };

    let avg = totalTime > 0 ? weightedSum / totalTime : sum / count;
    const factor = Math.pow(10, decimals);
    avg = Math.round(avg * factor) / factor;

    return { min, max, avg };
}
