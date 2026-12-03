import { useId } from 'react';
import { isHatchingPattern, seriesPatternId, type CategoryStyle } from '@prc/charting-utilities';
import { PatternDef } from '../primitives/PatternDef';

export type SeriesPatternDefsProps = {
	seriesStyles?: Record<string, CategoryStyle | undefined>;
	/** Resolved mark fill for a category, so the hatch keeps the series color. */
	resolveFill?: (category: string) => string | undefined;
	/** Per-chart id suffix from `useSeriesPatternScope`; marks must pass the same one. */
	scope?: string;
};

/**
 * Per-chart suffix for series pattern ids.
 *
 * The editor renders a chart twice on one page (the hidden block and the
 * wizard preview), and a post can hold many charts. Each chart needs ids no
 * other chart shares, so its marks paint from its own defs.
 */
export function useSeriesPatternScope(): string {
	return useId().replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * SVG hatch defs for every series that sets a non-solid pattern.
 */
export function SeriesPatternDefs({ seriesStyles = {}, resolveFill, scope }: SeriesPatternDefsProps) {
	const hatches = Object.entries(seriesStyles).filter(([, style]) => isHatchingPattern(style?.pattern));

	if (hatches.length === 0) {
		return null;
	}

	return (
		<>
			{hatches.map(([category, style]) => (
				<PatternDef
					key={category}
					id={seriesPatternId(category, scope)}
					pattern={style?.pattern ?? 'striped'}
					fill={resolveFill?.(category) ?? style?.fill}
				/>
			))}
		</>
	);
}
