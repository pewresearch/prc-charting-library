import { createElement } from 'react';
import { render } from '@testing-library/react';
import { DataProvider, baseConfig } from '../../../prc-shared/includes/scripts/src/@prc/charting-utilities';
import { createSeriesMaskView } from '../../../prc-shared/includes/scripts/src/@prc/charting-utilities/utilities/seriesMask';
import DivergingBarHorizontal from '../../src/lib/charts/DivergingBarHorizontal';
import DivergingBarVertical from '../../src/lib/charts/DivergingBarVertical';

beforeAll(() => {
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
		measureText: () => ({ width: 0 }),
	});
});

function renderDiverging(Component, orientation, seriesStyles, secondary, divergingBarExtras, configExtras = {}) {
	const config = {
		...baseConfig,
		...configExtras,
		layout: {
			...baseConfig.layout,
			type: 'diverging-bar',
			orientation,
		},
		colors: ['#456A83', '#BF3B27', '#888888'],
		seriesStyles,
		labels: {
			...baseConfig.labels,
			active: false,
		},
		dataRender: {
			...baseConfig.dataRender,
			categories: ['Dems', 'Reps', 'Neutral'],
			sortOrder: 'none',
		},
		divergingBar: {
			...baseConfig.divergingBar,
			negativeCategories: ['Dems'],
			positiveCategories: ['Reps'],
			...(secondary ? { secondary } : {}),
			...divergingBarExtras,
		},
	};

	const { container } = render(
		createElement(
			DataProvider,
			{
				value: {
					data: [{ x: 'Adults', Dems: 40, Reps: 60, DemsGhost: 25, RepsGhost: 35, Neutral: 15 }],
					config,
					tableData: { header: [], rows: [] },
				},
			},
			createElement(Component)
		)
	);

	return container.innerHTML;
}

describe('diverging bar series patterns', () => {
	test('grouped horizontal chart places the dependent axis below all groups', () => {
		const padding = { top: 20, right: 20, bottom: 30, left: 40 };
		const config = {
			...baseConfig,
			layout: {
				...baseConfig.layout,
				type: 'diverging-bar',
				orientation: 'horizontal',
				height: 240,
				padding,
			},
			dependentAxis: {
				...baseConfig.dependentAxis,
				active: true,
			},
			dataRender: {
				...baseConfig.dataRender,
				categories: ['Dems', 'Reps'],
				groupBreaksActive: true,
				groupBreaksCategory: 'Party',
				groupBreaksCategoryValues: ['Group A', 'Group B'],
				groupBreaks: {
					breakStyles: {
						height: 40,
					},
				},
				sortOrder: 'none',
			},
			divergingBar: {
				...baseConfig.divergingBar,
				negativeCategories: ['Dems'],
				positiveCategories: ['Reps'],
			},
		};

		const { container } = render(
			createElement(
				DataProvider,
				{
					value: {
						data: [
							{
								x: 'Adults',
								Party: 'Group A',
								Dems: 40,
								Reps: 60,
							},
							{
								x: 'Voters',
								Party: 'Group B',
								Dems: 45,
								Reps: 55,
							},
						],
						config,
						tableData: { header: [], rows: [] },
					},
				},
				createElement(DivergingBarHorizontal)
			)
		);

		const svg = container.querySelector('svg');
		const dependentAxis = container.querySelector('.visx-axis-bottom');
		const contentHeight = Number(svg.getAttribute('height')) - padding.top - padding.bottom;
		const axisTop = Number(dependentAxis.getAttribute('transform').match(/^translate\(0, ([^)]+)\)$/)?.[1]);

		expect(axisTop).toBeCloseTo(contentHeight);
	});

	test('horizontal neutral column does not repeat the dependent axis', () => {
		const markup = renderDiverging(
			DivergingBarHorizontal,
			'horizontal',
			undefined,
			undefined,
			{
				neutralBar: {
					...baseConfig.divergingBar.neutralBar,
					active: true,
					category: 'Neutral',
				},
			},
			{
				dependentAxis: {
					...baseConfig.dependentAxis,
					active: true,
				},
			}
		);
		const container = document.createElement('div');
		container.innerHTML = markup;

		expect(container.querySelectorAll('.visx-axis-bottom')).toHaveLength(1);
	});

	test('horizontal primary bars render and reference the series pattern', () => {
		const markup = renderDiverging(DivergingBarHorizontal, 'horizontal', {
			Dems: {
				pattern: 'striped',
			},
		});

		expect(markup).toMatch(/id="series-pattern-dems-[\w-]+"/);
		expect(markup).toMatch(/fill="url\(#series-pattern-dems-[\w-]+\)"/);
	});

	test('a ghost overlay with no authored stroke follows the color scheme', () => {
		const markup = renderDiverging(DivergingBarHorizontal, 'horizontal', undefined, {
			active: true,
			negativeCategories: ['DemsGhost'],
			positiveCategories: ['RepsGhost'],
		});

		expect(markup).toContain('stroke="light-dark(#000000, #ffffff)"');
	});

	test('vertical ghost overlay follows the color scheme stroke', () => {
		const markup = renderDiverging(DivergingBarVertical, 'vertical', undefined, {
			active: true,
			negativeCategories: ['DemsGhost'],
			positiveCategories: ['RepsGhost'],
		});

		expect(markup).toContain('stroke="light-dark(#000000, #ffffff)"');
	});

	test('vertical chart does not draw a neutral bar', () => {
		const markup = renderDiverging(
			DivergingBarVertical,
			'vertical',
			{
				Neutral: {
					pattern: 'striped',
				},
			},
			undefined,
			{
				neutralBar: {
					...baseConfig.divergingBar.neutralBar,
					active: true,
					category: 'Neutral',
				},
			}
		);

		expect(markup).not.toMatch(/fill="url\(#series-pattern-neutral-/);
	});

	test('vertical legend mask hides a series and drops it from a row tooltip check', () => {
		const seriesMask = createSeriesMaskView({
			armed: true,
			hidden: new Set(['Dems']),
			toggle: () => {},
			revision: 1,
		});
		const config = {
			...baseConfig,
			layout: {
				...baseConfig.layout,
				type: 'diverging-bar',
				orientation: 'vertical',
			},
			colors: ['#456A83', '#BF3B27'],
			labels: {
				...baseConfig.labels,
				active: true,
				labelCutoff: 0,
			},
			dataRender: {
				...baseConfig.dataRender,
				categories: ['Dems', 'Reps'],
				sortOrder: 'none',
			},
			divergingBar: {
				...baseConfig.divergingBar,
				negativeCategories: ['Dems'],
				positiveCategories: ['Reps'],
			},
		};
		const { container } = render(
			createElement(
				DataProvider,
				{
					value: {
						data: [{ x: 'Adults', Dems: 40, Reps: 60 }],
						config,
						tableData: { header: [], rows: [] },
						seriesMask,
					},
				},
				createElement(DivergingBarVertical)
			)
		);

		const hiddenBar = container.querySelector('rect[tabindex="-1"]');
		expect(hiddenBar).not.toBeNull();
		expect(hiddenBar.getAttribute('opacity')).toBe('0');
	});

	test('vertical primary bars render and reference the series pattern', () => {
		const markup = renderDiverging(DivergingBarVertical, 'vertical', {
			Dems: {
				pattern: 'striped',
			},
		});

		expect(markup).toMatch(/id="series-pattern-dems-[\w-]+"/);
		expect(markup).toMatch(/fill="url\(#series-pattern-dems-[\w-]+\)"/);
	});

	test('horizontal neutral bars render and reference the series pattern', () => {
		const markup = renderDiverging(
			DivergingBarHorizontal,
			'horizontal',
			{
				Neutral: {
					pattern: 'striped',
				},
			},
			undefined,
			{
				neutralBar: {
					...baseConfig.divergingBar.neutralBar,
					active: true,
					category: 'Neutral',
				},
			}
		);

		expect(markup).toMatch(/id="series-pattern-neutral-[\w-]+"/);
		expect(markup).toMatch(/fill="url\(#series-pattern-neutral-[\w-]+\)"/);
	});

	test('horizontal neutral bars stay visible when the diff column is active', () => {
		const markup = renderDiverging(
			DivergingBarHorizontal,
			'horizontal',
			{
				Neutral: {
					pattern: 'striped',
				},
			},
			undefined,
			{
				neutralBar: {
					...baseConfig.divergingBar.neutralBar,
					active: true,
					category: 'Neutral',
				},
			},
			{
				diffColumn: {
					...baseConfig.diffColumn,
					active: true,
					category: 'Reps',
					columnHeader: 'NET',
				},
			}
		);

		expect(markup).toMatch(/fill="url\(#series-pattern-neutral-[\w-]+\)"/);
		expect(markup).toContain('NET');
	});
});

function queryLines(markup, selector) {
	const container = document.createElement('div');
	container.innerHTML = markup;
	return [...container.querySelectorAll(selector)];
}

const AXIS_STROKE = '#112233';
const axisStrokeConfig = {
	dependentAxis: {
		...baseConfig.dependentAxis,
		axis: { ...baseConfig.dependentAxis.axis, stroke: AXIS_STROKE },
	},
};

describe.each([
	['horizontal', DivergingBarHorizontal],
	['vertical', DivergingBarVertical],
])('%s dividing line', (orientation, Component) => {
	test.each([
		['omitted', undefined],
		['empty', { stroke: '' }],
	])('follows the dependent axis stroke when zeroLine is %s', (_label, zeroLine) => {
		const markup = renderDiverging(Component, orientation, undefined, undefined, { zeroLine }, axisStrokeConfig);

		expect(queryLines(markup, `line[stroke="${AXIS_STROKE}"]`).length).toBeGreaterThan(0);
	});

	test('uses zeroLine.stroke when set', () => {
		const markup = renderDiverging(
			Component,
			orientation,
			undefined,
			undefined,
			{ zeroLine: { stroke: '#ff00aa' } },
			axisStrokeConfig
		);

		expect(queryLines(markup, 'line[stroke="#ff00aa"]').length).toBeGreaterThan(0);
		expect(queryLines(markup, `line[stroke="${AXIS_STROKE}"]`)).toHaveLength(0);
	});
});

describe('horizontal neutral separator', () => {
	function renderSeparator(separatorStroke) {
		const markup = renderDiverging(DivergingBarHorizontal, 'horizontal', undefined, undefined, {
			neutralBar: {
				...baseConfig.divergingBar.neutralBar,
				active: true,
				category: 'Neutral',
				separator: true,
				separatorStroke,
			},
		});
		return queryLines(markup, 'line[stroke-dasharray="2 2"]');
	}

	test.each([
		['omitted', undefined],
		['empty', ''],
	])('defaults to the light-dark neutral gray when separatorStroke is %s', (_label, separatorStroke) => {
		const separators = renderSeparator(separatorStroke);

		expect(separators).toHaveLength(1);
		expect(separators[0].getAttribute('stroke')).toBe('light-dark(#C6C8CA, #404345)');
	});

	test('uses separatorStroke when set', () => {
		const separators = renderSeparator('#00aaff');

		expect(separators).toHaveLength(1);
		expect(separators[0].getAttribute('stroke')).toBe('#00aaff');
	});
});
