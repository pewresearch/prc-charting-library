import { scaleLinear } from '@visx/scale';

/**
 * Triangle spike anchored at (x, y): the base sits on the anchor and the tip
 * rises `height` pixels above it. Open path — the fill closes it implicitly,
 * so the stroke does not draw a line along the base.
 *
 * @param x      Anchor x (base center).
 * @param y      Anchor y (base line).
 * @param height Pixel height of the spike.
 * @param width  Pixel width of the base.
 */
export function getSpikePath(x: number, y: number, height: number, width: number): string {
	const half = width / 2;
	return `M${x - half},${y}L${x},${y - height}L${x + half},${y}`;
}

/**
 * Linear value → pixel height. Spike length is the encoded quantity, so the
 * scale is linear (unlike bubbles, which scale area with a square root).
 *
 * @param root0
 * @param root0.maxValue  Data value that maps to `maxHeight`.
 * @param root0.maxHeight Pixel height of the tallest spike.
 */
export function getSpikeHeightScale({ maxValue, maxHeight }: { maxValue: number; maxHeight: number }) {
	return scaleLinear<number>({
		domain: [0, maxValue > 0 ? maxValue : 1],
		range: [0, maxValue > 0 ? maxHeight : 0],
		clamp: true,
	});
}
