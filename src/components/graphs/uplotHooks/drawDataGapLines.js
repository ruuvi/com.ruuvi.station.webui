// A scale change redraws the same series. Index its gaps once and let the
// index go when uPlot replaces that series with a new array.
const gapIndexes = new WeakMap();

function getGaps(values) {
    let gaps = gapIndexes.get(values);
    if (gaps) return gaps;
    gaps = [];
    let last = -1;
    let inGap = false;
    for (let i = 0; i < values.length; i++) {
        // uPlot.join uses undefined for another sensor's timestamp. Only an
        // explicit null breaks the line.
        if (values[i] === null) inGap = true;
        else if (values[i] !== undefined) {
            if (inGap && last >= 0) gaps.push([last, i]);
            last = i;
            inGap = false;
        }
    }
    gapIndexes.set(values, gaps);
    return gaps;
}

export default (u, si, strokeColor) => {
    if (si === 0) return;
    const xd = u.data[0];
    const yd = u.data[si];
    const gaps = getGaps(yd);
    if (!gaps.length) return;

    const { ctx } = u;
    const { x, y } = u.scales;
    const ratio = window.devicePixelRatio || 1;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([Math.max(2 * ratio, 2), Math.max(4 * ratio, 4)]);
    ctx.lineWidth = Math.max(u.series[si].width, 1.3) * Math.max(ratio, 1.3);
    ctx.strokeStyle = strokeColor;
    for (const [left, right] of gaps) {
        if (xd[right] > x.max) break;
        if (xd[left] < x.min || yd[left] < y.min || yd[left] > y.max || yd[right] < y.min || yd[right] > y.max) continue;
        ctx.moveTo(u.valToPos(xd[left], "x", true), u.valToPos(yd[left], "y", true));
        ctx.lineTo(u.valToPos(xd[right], "x", true), u.valToPos(yd[right], "y", true));
    }
    ctx.stroke();
    ctx.restore();
};
