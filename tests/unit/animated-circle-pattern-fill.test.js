/**
 * @jest-environment jsdom
 */

import { createElement } from 'react';
import { render } from '@testing-library/react';
import { DataContext } from '@prc/charting-utilities';
import AnimatedCircle from '../../src/lib/animation/AnimatedCircle';

const ANIMATED = { config: { animation: { enabled: true, duration: 20, delay: 0 } } };

function animatedCircle(fill) {
	return createElement(
		DataContext.Provider,
		{ value: ANIMATED },
		createElement('svg', null, createElement(AnimatedCircle, { cx: 5, cy: 5, r: 4, fill }))
	);
}

function settle() {
	return new Promise((resolve) => setTimeout(resolve, 100));
}

describe('AnimatedCircle pattern fills', () => {
	test('an animated swap to a pattern id with digits keeps the color interpolator out of it', async () => {
		const errors = [];
		const onError = (event) => errors.push(event.error ?? event.message);
		window.addEventListener('error', onError);
		const { container, rerender } = render(animatedCircle('#456A83'));
		await settle();

		try {
			rerender(animatedCircle('url(#series-pattern-reps-r3u)'));
			await settle();
			expect(container.querySelector('circle')?.getAttribute('fill')).toBe('url(#series-pattern-reps-r3u)');
			rerender(animatedCircle('#2a7c4f'));
			await settle();
		} catch (error) {
			errors.push(error);
		} finally {
			window.removeEventListener('error', onError);
		}

		expect(errors).toEqual([]);
		expect(container.querySelector('circle')?.getAttribute('fill')).toBe('#2a7c4f');
	});
});
