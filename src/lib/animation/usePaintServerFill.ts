import { useEffect, useRef } from 'react';

/**
 * Whether a fill points at a paint server (`url(#pattern-id)`) rather than
 * naming a color. react-spring interpolates `fill` as a color, so a paint
 * server has to snap — there is no midpoint between a hex and a hatch.
 *
 * @param fill Fill value handed to the mark.
 */
export function isPaintServer(fill: unknown): fill is string {
	return typeof fill === 'string' && fill.startsWith('url(');
}

/**
 * Keeps paint servers out of a mark's fill spring.
 *
 * react-spring tweens non-color strings by pairing up the numbers inside
 * them, and throws when the two ends hold different counts — which a
 * per-chart pattern id (`url(#series-pattern-reps-r3u)`) against a hex
 * always does. The spring keeps the last plain color instead, and `snaps`
 * tells the caller to render the raw fill and jump the spring's fill
 * channel. It stays true for the render that leaves a pattern so the
 * outgoing paint server snaps too.
 *
 * @param fill Fill value handed to the mark.
 * @return `springFill` for the spring's `to`, and whether the fill snaps.
 */
export default function usePaintServerFill<T>(fill: T): { springFill: T | string; snaps: boolean } {
	const paintServer = isPaintServer(fill);
	const lastColorRef = useRef<T | string>(paintServer ? 'transparent' : fill);
	const wasPaintServerRef = useRef(paintServer);

	useEffect(() => {
		wasPaintServerRef.current = paintServer;
		if (!paintServer) {
			lastColorRef.current = fill;
		}
	}, [fill, paintServer]);

	return {
		springFill: paintServer ? lastColorRef.current : fill,
		snaps: paintServer || wasPaintServerRef.current,
	};
}
