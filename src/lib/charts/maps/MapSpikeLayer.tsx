/**
 * MapSpikeLayer
 *
 * Spike overlay for the Albers USA state, county, and CBSA maps (see
 * https://observablehq.com/@d3/spike-map). Each feature with a value gets a
 * triangle whose base sits on the feature's display centroid and whose height
 * is linear in the value. Consumed inside an @visx/geo render prop.
 *
 * Rendering contract (mirrors MapBubbleLayer):
 * - Polygons in spike mode are inert (handled by the parent component).
 * - Spikes are sorted largest-first so shorter spikes sit on top.
 * - Tooltip handlers live on the spikes, not the polygons.
 * - Fill is translucent and the outline solid, so overlapping spikes read.
 */
import { CategoryStyle, FeatureShape, resolvePaint, resolvePatternFill } from '@prc/charting-utilities';
import { getBubbleGroup, type BubbleGroups } from './MapBubbleLayer';
import { getMapMarkEntries, getMapMarkTooltipHandlers, type MapMarkFeatureEntry } from './mapMarkEntries';
import { getSpikePath } from './spikeGeometry';

export interface SpikeConfig {
	maxHeight?: number;
	width?: number;
	opacity?: number;
	stroke?: string;
	strokeWidth?: number;
}

/**
 * Spike paint: `map.spike` is the chart default; a group's series style lays
 * over it. The outline defaults to the spike's own fill so it stays solid.
 *
 * @param root0
 * @param root0.fill         Palette fill for this spike.
 * @param root0.spikeConfig  `map.spike` settings.
 * @param root0.group        Group value, when grouped.
 * @param root0.seriesStyle  `seriesStyles[group]`.
 * @param root0.patternScope Per-chart pattern id suffix.
 */
export function resolveSpikePaint({
	fill,
	spikeConfig,
	group,
	seriesStyle,
	patternScope,
}: {
	fill: string;
	spikeConfig: SpikeConfig;
	group?: string;
	seriesStyle?: CategoryStyle | null;
	patternScope?: string;
}) {
	const paint = resolvePaint({
		defaults: {
			fill,
			opacity: spikeConfig.opacity ?? 0.3,
			stroke: spikeConfig.stroke ?? fill,
			strokeWidth: spikeConfig.strokeWidth ?? 1,
		},
		series: group ? seriesStyle : undefined,
	});
	return {
		fill: (group ? resolvePatternFill(paint, group, patternScope) : paint.fill) ?? fill,
		fillOpacity: paint.opacity,
		stroke: paint.stroke,
		strokeWidth: paint.strokeWidth,
	};
}

export interface MapSpikeLayerProps {
	/** Features array from the @visx/geo render prop. */
	features: MapMarkFeatureEntry[];
	/** The data category key (e.g. "Response", "value"). */
	category: string;
	/** Linear scale: value → pixel height. */
	spikeHeightScale: (value: number) => number;
	/** Fill applied to every spike when ungrouped (typically colors[0]). */
	fill: string;
	/** Group column and per-group fill; omit for one series. */
	groups?: BubbleGroups;
	/** Named series styles, keyed by group value. */
	seriesStyles?: Record<string, CategoryStyle | undefined> | null;
	/** Per-chart pattern id suffix, matching the map's `SeriesPatternDefs`. */
	patternScope?: string;
	/** Spike appearance config from map.spike. */
	spikeConfig?: SpikeConfig;
	svgRef: React.RefObject<SVGSVGElement>;
	showTooltip: (args: { tooltipData: any; tooltipTop: number; tooltipLeft: number }) => void;
	hideTooltip: () => void;
	tooltipTimeoutRef: React.MutableRefObject<number>;
	/** Optional per-feature pixel offsets applied after centroid projection. */
	coordOffsets?: Record<string, number[]>;
	getOffsetKey?: (feature: FeatureShape) => string | undefined;
	getName?: (feature: FeatureShape) => string;
	/** [x, y] from SVG space to the mark's group, for focus tooltips. */
	tooltipOffset?: [number, number];
}

const MapSpikeLayer = ({
	features,
	category,
	spikeHeightScale,
	fill,
	groups,
	seriesStyles,
	patternScope,
	spikeConfig = {},
	svgRef,
	showTooltip,
	hideTooltip,
	tooltipTimeoutRef,
	coordOffsets,
	getOffsetKey,
	getName,
	tooltipOffset,
}: MapSpikeLayerProps) => {
	// Spikes show growth, so zero and negative values get no mark.
	const spikes = getMapMarkEntries({ features, category, coordOffsets, getOffsetKey, getName }).filter(
		({ val }) => val > 0
	);
	const width = spikeConfig.width ?? 7;

	return (
		<>
			{spikes.map((entry) => {
				const { id, properties, coords, val, name } = entry;
				const group = getBubbleGroup(groups, properties);
				const groupFill = group ? groups!.groupFill(group) : fill;
				const paint = resolveSpikePaint({
					fill: groupFill,
					spikeConfig,
					group,
					seriesStyle: group ? seriesStyles?.[group] : undefined,
					patternScope,
				});
				const handlers = getMapMarkTooltipHandlers({
					entry,
					category,
					fill: groupFill,
					svgRef,
					showTooltip,
					hideTooltip,
					tooltipTimeoutRef,
					tooltipOffset,
				});

				return (
					<path
						key={`spike-${id}`}
						className="map-spike"
						d={getSpikePath(coords[0], coords[1], spikeHeightScale(val), width)}
						fill={paint.fill}
						fillOpacity={paint.fillOpacity}
						stroke={paint.stroke}
						strokeWidth={paint.strokeWidth}
						role="img"
						aria-label={`${name}: ${val}`}
						tabIndex={0}
						style={{ cursor: 'default' }}
						{...handlers}
					/>
				);
			})}
		</>
	);
};

export default MapSpikeLayer;
