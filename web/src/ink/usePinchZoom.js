import { useEffect, useLayoutEffect, useRef } from 'react';
import { useUI } from '../state/store';
const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
const mid = (a, b) => ({
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
});
/**
 * Two-finger pinch zoom and pan for the page scroller.
 *
 * One finger is left alone entirely so the browser keeps native momentum
 * scrolling, which is most of what "feels right" on an iPad. Only two-finger
 * gestures are intercepted.
 *
 * Zoom is anchored on the midpoint between the fingers: the content under your
 * fingers stays under your fingers. Because changing zoom re-lays-out the page
 * stack, the scroll correction has to run after the DOM updates — hence the
 * layout effect rather than doing it inline.
 */
export function usePinchZoom(scrollEl) {
    const { zoom, setZoom } = useUI();
    /** Content-space point to hold still, plus where it should land on screen. */
    const anchor = useRef(null);
    const pinch = useRef(null);
    useEffect(() => {
        const el = scrollEl;
        if (!el)
            return;
        const onTouchStart = (e) => {
            if (e.touches.length !== 2) {
                pinch.current = null;
                return;
            }
            const [a, b] = [e.touches[0], e.touches[1]];
            pinch.current = {
                startDist: dist(a, b) || 1,
                startZoom: useUI.getState().zoom,
                lastMid: mid(a, b),
            };
        };
        const onTouchMove = (e) => {
            const p = pinch.current;
            if (!p || e.touches.length !== 2)
                return;
            e.preventDefault();
            const [a, b] = [e.touches[0], e.touches[1]];
            const centre = mid(a, b);
            const rect = el.getBoundingClientRect();
            const current = useUI.getState().zoom;
            const next = Math.min(4, Math.max(0.25, (p.startZoom * dist(a, b)) / p.startDist));
            // Where the pinch centre sits in unscaled content coordinates right now.
            const contentX = (el.scrollLeft + centre.x - rect.left) / current;
            const contentY = (el.scrollTop + centre.y - rect.top) / current;
            // Two-finger drag pans as well as zooms.
            const panX = centre.x - p.lastMid.x;
            const panY = centre.y - p.lastMid.y;
            p.lastMid = centre;
            anchor.current = {
                contentX,
                contentY,
                screenX: centre.x - rect.left + panX,
                screenY: centre.y - rect.top + panY,
            };
            if (Math.abs(next - current) < 0.001) {
                // Pure pan — no relayout coming, so move the scroller now.
                el.scrollLeft -= panX;
                el.scrollTop -= panY;
                anchor.current = null;
            }
            else {
                setZoom(next);
            }
        };
        const onTouchEnd = (e) => {
            if (e.touches.length < 2)
                pinch.current = null;
        };
        // Non-passive: preventDefault on a passive listener is ignored, and without
        // it Safari runs its own two-finger scroll underneath ours.
        el.addEventListener('touchstart', onTouchStart, { passive: false });
        el.addEventListener('touchmove', onTouchMove, { passive: false });
        el.addEventListener('touchend', onTouchEnd);
        el.addEventListener('touchcancel', onTouchEnd);
        return () => {
            el.removeEventListener('touchstart', onTouchStart);
            el.removeEventListener('touchmove', onTouchMove);
            el.removeEventListener('touchend', onTouchEnd);
            el.removeEventListener('touchcancel', onTouchEnd);
        };
    }, [scrollEl, setZoom]);
    // Runs after the pages have been re-laid-out at the new zoom, so the anchored
    // content point can be put back under the fingers before the frame paints.
    useLayoutEffect(() => {
        const el = scrollEl;
        const a = anchor.current;
        if (!el || !a)
            return;
        anchor.current = null;
        el.scrollLeft = a.contentX * zoom - a.screenX;
        el.scrollTop = a.contentY * zoom - a.screenY;
    }, [zoom, scrollEl]);
    /** Ctrl/⌘ + wheel and trackpad pinch on desktop, anchored the same way. */
    useEffect(() => {
        const el = scrollEl;
        if (!el)
            return;
        const onWheel = (e) => {
            if (!e.ctrlKey && !e.metaKey)
                return;
            e.preventDefault();
            const rect = el.getBoundingClientRect();
            const current = useUI.getState().zoom;
            const next = Math.min(4, Math.max(0.25, current * (1 - e.deltaY / 400)));
            anchor.current = {
                contentX: (el.scrollLeft + e.clientX - rect.left) / current,
                contentY: (el.scrollTop + e.clientY - rect.top) / current,
                screenX: e.clientX - rect.left,
                screenY: e.clientY - rect.top,
            };
            setZoom(next);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [scrollEl, setZoom]);
}
