import getStroke from 'perfect-freehand';
/** Pen reacts to pressure; highlighter is deliberately flat and wide. */
export const PEN_OPTS = {
    size: 4,
    thinning: 0.62,
    smoothing: 0.5,
    streamline: 0.42,
    simulatePressure: true,
};
export const HIGHLIGHTER_OPTS = {
    size: 22,
    thinning: 0,
    smoothing: 0.4,
    streamline: 0.5,
    simulatePressure: false,
};
export function optionsFor(tool, size, isPen) {
    const base = tool === 'highlighter' ? HIGHLIGHTER_OPTS : PEN_OPTS;
    return {
        ...base,
        size,
        // A real stylus reports pressure; a mouse or finger does not, so let
        // perfect-freehand fake velocity-based pressure in that case.
        simulatePressure: base.simulatePressure && !isPen,
        last: false,
    };
}
/** Flat [x, y, pressure, t, ...] -> the [x, y, pressure][] perfect-freehand wants. */
export function unpack(points) {
    const out = [];
    for (let i = 0; i < points.length; i += 4) {
        out.push([points[i], points[i + 1], points[i + 2]]);
    }
    return out;
}
function outlineToPath(outline) {
    const path = new Path2D();
    if (!outline.length)
        return path;
    path.moveTo(outline[0][0], outline[0][1]);
    for (let i = 1; i < outline.length; i++) {
        const [x0, y0] = outline[i - 1];
        const [x1, y1] = outline[i];
        path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
    }
    path.closePath();
    return path;
}
const pathCache = new WeakMap();
export function strokePath(stroke, isPen = true) {
    const cached = pathCache.get(stroke);
    if (cached)
        return cached;
    const outline = getStroke(unpack(stroke.points), {
        ...optionsFor(stroke.tool, stroke.size, isPen),
        last: true,
    });
    const path = outlineToPath(outline);
    pathCache.set(stroke, path);
    return path;
}
/** Live path for the stroke currently under the pen (not yet committed). */
export function livePath(points, tool, size, isPen) {
    const outline = getStroke(unpack(points), optionsFor(tool, size, isPen));
    return outlineToPath(outline);
}
export function drawStroke(ctx, stroke, opts = {}) {
    ctx.save();
    if (stroke.tool === 'highlighter') {
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = opts.dim ? 0.12 : 0.32;
    }
    else {
        ctx.globalAlpha = opts.dim ? 0.22 : 1;
    }
    ctx.fillStyle = opts.highlight ? '#ffd166' : stroke.color;
    ctx.fill(strokePath(stroke));
    ctx.restore();
}
