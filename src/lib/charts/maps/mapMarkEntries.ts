import type { EventType } from '@visx/event/lib/types';
import { FeatureShape, getCustomTooltip, getLocalPoint } from '@prc/charting-utilities';
import { getDisplayCentroid } from './getDisplayCentroid';

/** One entry from a @visx/geo render prop. */
export interface MapMarkFeatureEntry {
	feature: FeatureShape;
	projection: (geo: any) => [number, number] | null;
}

export interface MapMarkEntry {
	id: string | number;
	properties: Record<string, any>;
	coords: [number, number];
	val: number;
	name: string;
}

export interface MapMarkEntryOptions {
	features: MapMarkFeatureEntry[];
	category: string;
	/** Per-feature pixel offsets applied after centroid projection. */
	coordOffsets?: Record<string, number[]>;
	/** Key into `coordOffsets`; defaults to nothing (no offset). */
	getOffsetKey?: (feature: FeatureShape) => string | undefined;
	/** Tooltip header; defaults to `feature.properties.name`. */
	getName?: (feature: FeatureShape) => string;
}

/**
 * Features that carry a numeric value for `category`, positioned at their
 * display centroid and sorted largest-first so smaller marks paint on top.
 * Shared by the bubble and spike layers. String values are coerced with
 * `parseFloat`; features without a finite value are dropped.
 *
 * @param root0
 * @param root0.features     Features array from the @visx/geo render prop.
 * @param root0.category     Data category key.
 * @param root0.coordOffsets Optional pixel nudges keyed by `getOffsetKey`.
 * @param root0.getOffsetKey Offset lookup key for a feature.
 * @param root0.getName      Tooltip header for a feature.
 */
export function getMapMarkEntries({
	features,
	category,
	coordOffsets,
	getOffsetKey,
	getName,
}: MapMarkEntryOptions): MapMarkEntry[] {
	const entries: MapMarkEntry[] = [];
	features.forEach(({ feature, projection }) => {
		const { id, properties } = feature;
		if (!id) return;

		const coords: [number, number] | null = projection(getDisplayCentroid(feature));
		if (!coords) return;

		if (coordOffsets && getOffsetKey) {
			const key = getOffsetKey(feature);
			if (key && coordOffsets[key]) {
				coords[0] += coordOffsets[key][0];
				coords[1] += coordOffsets[key][1];
			}
		}

		// Coerce value — data can arrive as string or number
		const rawVal = properties?.[category];
		if (rawVal === null || rawVal === undefined) return;
		const val = typeof rawVal === 'number' ? rawVal : parseFloat(rawVal);
		if (isNaN(val)) return;

		const name = getName ? getName(feature) : (properties?.name ?? id.toString());
		entries.push({ id, properties, coords, val, name });
	});
	return entries.sort((a, b) => Math.abs(b.val) - Math.abs(a.val));
}

export interface MapMarkTooltipOptions {
	entry: MapMarkEntry;
	category: string;
	/** Fill shown in the tooltip swatch. */
	fill: string;
	svgRef: React.RefObject<SVGSVGElement>;
	showTooltip: (args: { tooltipData: any; tooltipTop: number; tooltipLeft: number }) => void;
	hideTooltip: () => void;
	/** Tooltip debounce timer, cleared on each enter. */
	tooltipTimeoutRef: React.MutableRefObject<number>;
	/** Shift from SVG space to the mark's group, for focus tooltips. */
	tooltipOffset?: [number, number];
}

/**
 * Pointer and keyboard handlers that show the map tooltip for one mark.
 * Pointer events use the cursor position; focus uses the mark's own centroid,
 * because `getLocalPoint` returns (0, 0) for synthetic focus events.
 *
 * @param root0
 * @param root0.entry             The mark's feature entry.
 * @param root0.category          Data category key.
 * @param root0.fill              Tooltip swatch fill.
 * @param root0.svgRef            SVG ref for local coordinates.
 * @param root0.showTooltip       visx showTooltip.
 * @param root0.hideTooltip       visx hideTooltip.
 * @param root0.tooltipTimeoutRef Debounce timer ref.
 * @param root0.tooltipOffset     [x, y] added to the focus position when the mark sits in a translated group.
 */
export function getMapMarkTooltipHandlers({
	entry,
	category,
	fill,
	svgRef,
	showTooltip,
	hideTooltip,
	tooltipTimeoutRef,
	tooltipOffset = [0, 0],
}: MapMarkTooltipOptions) {
	const { id, properties, coords, val, name } = entry;
	const show = (tooltipTop: number, tooltipLeft: number) => {
		const { body: customTooltip, header: customHeader } = getCustomTooltip(properties, category);
		showTooltip({
			tooltipData: { x: name, id, y: val, category, fill, customTooltip, customHeader },
			tooltipTop,
			tooltipLeft,
		});
	};
	const hideSoon = () => {
		tooltipTimeoutRef.current = window.setTimeout(() => hideTooltip(), 300);
	};

	return {
		onMouseMove: (event: EventType) => {
			if (tooltipTimeoutRef.current) clearTimeout(tooltipTimeoutRef.current);
			if (!svgRef.current) return;
			const svgCoords = getLocalPoint(svgRef.current, event) || { x: 0, y: 0 };
			show(svgCoords.y, svgCoords.x);
		},
		onMouseLeave: hideSoon,
		onFocus: () => {
			if (tooltipTimeoutRef.current) clearTimeout(tooltipTimeoutRef.current);
			show(coords[1] + tooltipOffset[1], coords[0] + tooltipOffset[0]);
		},
		onBlur: hideSoon,
	};
}
