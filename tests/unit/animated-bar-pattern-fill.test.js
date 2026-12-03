/**
 * @jest-environment jsdom
 */

import { createElement } from 'react';
import { render } from '@testing-library/react';
import { DataContext } from '@prc/charting-utilities';
import AnimatedBar from '../../src/lib/animation/AnimatedBar';

const GEOMETRY = { x: 0, y: 0, width: 10, height: 10 };
const ANIMATED = { config: { animation: { enabled: true, duration: 20, delay: 0 } } };

function bar(fill) {
	return createElement('svg', null, createElement(AnimatedBar, { ...GEOMETRY, fill }));
}

function animatedBar(fill) {
	return createElement(DataContext.Provider, { value: ANIMATED }, bar(fill));
}

function settle() {
	return new Promise((resolve) => setTimeout(resolve, 100));
}

describe('AnimatedBar pattern fills', () => {
	test('switching a solid bar to a pattern points the fill at the def', () => {
		const { container, rerender } = render(bar('#456A83'));

		rerender(bar('url(#series-pattern-reps)'));

		expect(container.querySelector('rect')?.getAttribute('fill')).toBe('url(#series-pattern-reps)');
	});

	test('switching a patterned bar back to solid restores the color', () => {
		const { container, rerender } = render(bar('url(#series-pattern-reps)'));

		rerender(bar('#456A83'));

		expect(container.querySelector('rect')?.getAttribute('fill')).toBe('#456A83');
	});

	test('an animated swap to a pattern id with digits keeps the color interpolator out of it', async () => {
		const errors = [];
		const onError = (event) => errors.push(event.error ?? event.message);
		window.addEventListener('error', onError);
		const { container, rerender } = render(animatedBar('#456A83'));
		await settle();

		try {
			rerender(animatedBar('url(#series-pattern-reps-r3u)'));
			await settle();
			expect(container.querySelector('rect')?.getAttribute('fill')).toBe('url(#series-pattern-reps-r3u)');
			rerender(animatedBar('#2a7c4f'));
			await settle();
		} catch (error) {
			errors.push(error);
		} finally {
			window.removeEventListener('error', onError);
		}

		expect(errors).toEqual([]);
		expect(container.querySelector('rect')?.getAttribute('fill')).toBe('#2a7c4f');
	});
});
