/**
 * AnimatedArrowHead — the head on the end of an arrow connector: an open
 * chevron by default, or a filled triangle when `closed`.
 *
 * The shaft is an `AnimatedLinePath`. This head follows the same timing so
 * the two read as one mark: on the first render it fades in after the shaft
 * has drawn on (`entranceDelay`), and on a data change its three corners
 * spring to the new geometry on the shaft's update clock.
 *
 * Corners spring as plain numbers and the `points` string is rebuilt every
 * frame, so the head never interpolates a string.
 */
import { SVGProps, useRef } from 'react';
import { animated, to, useSpring } from '@react-spring/web';

import useTransitionTiming from './useTransitionTiming';
import type { AnimationFamily } from './useAnimationConfig';

export type ArrowHeadCorners = [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];

export interface AnimatedArrowHeadProps extends Omit<SVGProps<SVGPolylineElement>, 'points' | 'ref'> {
	/** Tip first, then the two base corners, in pixel space. */
	corners: ArrowHeadCorners;
	/** Animation family whose update clock the head shares with its shaft. */
	family?: AnimationFamily;
	/** Draw a filled triangle (paint it with `fill`) instead of an open chevron (paint it with `stroke`). */
	closed?: boolean;
	/** Delay (ms) the entrance fade waits for the shaft to draw on. */
	entranceDelay?: number;
	/** Duration (ms) of the entrance fade. */
	entranceDuration?: number;
}

// Corners arrive tip first. An open head is drawn base corner, tip, base corner; a closed head tip first.
const pointsBuilder =
	(closed: boolean) =>
	(tipX: number, tipY: number, leftX: number, leftY: number, rightX: number, rightY: number) =>
		closed
			? `${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`
			: `${leftX},${leftY} ${tipX},${tipY} ${rightX},${rightY}`;

const AnimatedArrowHead = ({
	corners,
	closed = false,
	family = 'line',
	entranceDelay = 0,
	entranceDuration,
	opacity = 1,
	...rest
}: AnimatedArrowHeadProps) => {
	const { isFirstRender, initial, update } = useTransitionTiming(family);
	const enteringRef = useRef(isFirstRender);
	const entranceDelayRef = useRef(entranceDelay);
	const entranceDurationRef = useRef(entranceDuration);
	const paintOpacity = typeof opacity === 'number' ? opacity : 1;

	const isEntering = enteringRef.current;
	const timing = isEntering ? initial : update;
	const immediate = timing.immediate;

	const [tip, left, right] = corners;
	const target = {
		tipX: tip.x,
		tipY: tip.y,
		leftX: left.x,
		leftY: left.y,
		rightX: right.x,
		rightY: right.y,
		opacity: paintOpacity,
	};

	const fromRef = useRef({ ...target, opacity: 0 });

	const springs = useSpring({
		to: target,
		from: fromRef.current,
		config: {
			duration: isEntering ? (entranceDurationRef.current ?? initial.geometryDuration) : update.geometryDuration,
			easing: timing.easing,
		},
		delay: isEntering ? initial.geometryDelay + entranceDelayRef.current : update.geometryDelay,
		immediate: (key: string) => immediate || (!isEntering && key === 'opacity'),
		onRest: () => {
			enteringRef.current = false;
		},
	});

	if (immediate) {
		return (
			<polyline
				fill="none"
				{...rest}
				points={pointsBuilder(closed)(tip.x, tip.y, left.x, left.y, right.x, right.y)}
				opacity={paintOpacity}
			/>
		);
	}

	return (
		<animated.polyline
			fill="none"
			{...rest}
			points={to(
				[springs.tipX, springs.tipY, springs.leftX, springs.leftY, springs.rightX, springs.rightY],
				pointsBuilder(closed)
			)}
			opacity={springs.opacity}
		/>
	);
};

export default AnimatedArrowHead;
