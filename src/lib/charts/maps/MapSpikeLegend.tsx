/**
 * MapSpikeLegend
 *
 * Reference-spike legend for maps in spike mode. Replaces the standard
 * threshold/ordinal/linear legend when `dataRender.mapStyle === 'spike'`.
 *
 * Spikes stand side by side on a shared baseline, drawn at the same height
 * scale and base width as the map's spikes, with the value below each.
 * Reference values come from `legend.spikeLegend.refValues`; when empty, the
 * quarter, half, and full data maximum are used.
 *
 * Per-item text overrides are read from `legend.customLabels[String(value)].text`,
 * and clicks are wired to `wpEditorFunctions.legendItems.onClick` so editors can
 * rewrite the auto-generated labels via the standard popover.
 */
import { DataContext, decodeHtmlEntities, type BaseConfig, type TableData } from '@prc/charting-utilities';
import { useContext } from 'react';
import { getSpikePath } from './spikeGeometry';

export interface MapSpikeLegendProps {
	spikeHeightScale: (value: number) => number;
	maxDataValue: number;
	/** Spike fill color (typically `colors[0]`). */
	fill: string;
	/** Pixel width of each spike's base; matches the map's spikes. */
	width?: number;
	/** Outline color; defaults to `fill`. */
	stroke?: string;
	strokeWidth?: number;
	/** Fill opacity; matches the map's spikes. */
	opacity?: number;
	refValues?: number[];
	formatValue?: (v: number) => string;
	fontSize?: number;
}

const defaultFormat = (v: number) =>
	new Intl.NumberFormat(undefined, {
		notation: 'compact',
		maximumSignificantDigits: 3,
	}).format(v);

const MIN_SLOT_GAP = 12;
const LABEL_MARGIN = 6;
// Average glyph width as a share of the font size, for sizing label slots.
const GLYPH_WIDTH_RATIO = 0.6;

/**
 * Auto-pick up to three representative values when refValues is empty.
 *
 * @param max Maximum data value across the bound category.
 * @return Values at 25%, 50%, and 100% of `max` (deduped, positive).
 */
function autoRefValues(max: number): number[] {
	if (max <= 0) return [];
	return [Math.round(max * 0.25), Math.round(max * 0.5), Math.round(max)].filter(
		(v, i, arr) => v > 0 && arr.indexOf(v) === i
	);
}

const MapSpikeLegend = ({
	spikeHeightScale,
	maxDataValue,
	fill,
	width = 7,
	stroke,
	strokeWidth = 1,
	opacity = 0.3,
	refValues = [],
	formatValue = defaultFormat,
	fontSize: fontSizeProp,
}: MapSpikeLegendProps) => {
	const context = useContext(
		DataContext as React.Context<{
			data: any;
			config: BaseConfig;
			tableData: TableData;
			wpEditorFunctions?: any;
		}>
	);
	const legendConfig = context?.config?.legend;
	const customLabels = legendConfig?.customLabels ?? {};
	const onLegendItemClick = context?.wpEditorFunctions?.legendItems?.onClick;
	const fontSize = fontSizeProp ?? legendConfig?.fontSize ?? 11;

	const positiveRefValues = refValues.filter((v) => v > 0);
	const values =
		positiveRefValues.length > 0 ? [...positiveRefValues].sort((a, b) => a - b) : autoRefValues(maxDataValue);
	if (!values.length) return null;

	// One size key serves every group, so grouped spikes never take a single group fill.
	const isGrouped = Boolean(context?.config?.dataRender?.groupBreaksCategory);

	const labelFor = (value: number) => {
		const customText = customLabels[String(value)]?.text;
		return customText ? decodeHtmlEntities(customText) : formatValue(value);
	};

	// Each spike sits in a slot as wide as its label, so long labels never overlap.
	let slotStart = 0;
	const spikes = values.map((value) => {
		const displayText = labelFor(value);
		const slotWidth = Math.max(width, displayText.length * fontSize * GLYPH_WIDTH_RATIO);
		const cx = slotStart + slotWidth / 2;
		slotStart += slotWidth + MIN_SLOT_GAP;
		return { value, displayText, height: spikeHeightScale(value), cx };
	});
	const tallest = Math.max(...spikes.map((s) => s.height));
	const svgWidth = slotStart - MIN_SLOT_GAP;
	const labelY = tallest + LABEL_MARGIN + fontSize;

	return (
		<div style={{ display: 'inline-block', verticalAlign: 'middle' }}>
			<svg
				width={svgWidth}
				height={labelY + 2}
				role="img"
				aria-label="Spike size legend"
				style={{ overflow: 'visible' }}
			>
				{spikes.map(({ value, displayText, height, cx }) => {
					const itemKey = String(value);
					return (
						<g
							key={`spike-legend-${itemKey}`}
							role={onLegendItemClick ? 'button' : undefined}
							tabIndex={onLegendItemClick ? 0 : undefined}
							onClick={
								onLegendItemClick
									? (e: React.MouseEvent<SVGGElement>) =>
											onLegendItemClick(itemKey, displayText, e.currentTarget)
									: undefined
							}
							onKeyDown={
								onLegendItemClick
									? (e: React.KeyboardEvent<SVGGElement>) => {
											if (e.key === 'Enter' || e.key === ' ') {
												onLegendItemClick(itemKey, displayText, e.currentTarget);
											}
										}
									: undefined
							}
							style={{ cursor: onLegendItemClick ? 'pointer' : 'default', pointerEvents: 'auto' }}
						>
							<path
								d={getSpikePath(cx, tallest, height, width)}
								fill={isGrouped ? 'transparent' : fill}
								fillOpacity={opacity}
								stroke={stroke ?? (isGrouped ? 'currentColor' : fill)}
								strokeWidth={strokeWidth}
							/>
							<text
								x={cx}
								y={labelY}
								textAnchor="middle"
								fontSize={fontSize}
								fill="currentColor"
								style={{ fontVariantNumeric: 'tabular-nums' }}
							>
								{displayText}
							</text>
						</g>
					);
				})}
			</svg>
		</div>
	);
};

export default MapSpikeLegend;
