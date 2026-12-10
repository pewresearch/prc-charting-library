// REACT
import { CSSProperties, Fragment, RefObject, useContext, useMemo, useRef } from 'react';

// VISX
import { EventType } from '@visx/event/lib/types';
import { Group } from '@visx/group';
import { scaleSqrt } from '@visx/scale';
import { useTooltip } from '@visx/tooltip';
import {
	AnnotationsLayer,
	ClickableLegend,
	DrawingsLayer,
	SeriesPatternDefs,
	useSeriesPatternScope,
	StyledLegend,
	StyledTooltip,
} from '../../overlays';
import { DraggableLabel } from '../../labels';

// TYPES & UTILITIES
import {
	BaseConfig,
	createTopologyLoader,
	DataContext,
	FeatureShape,
	FlatData,
	generateElementKey,
	getChartDimensions,
	getCustomLabel,
	getCustomLabelText,
	getCustomTooltip,
	getLocalPoint,
	getSharedProps,
	getTooltipFormat,
	getTooltipHeaderFormat,
	getTooltipMapDeemphasisProps,
	getLabelFill,
	Size,
	TableData,
	useSize,
	useStateData,
	fipsToStateAbbr,
	createValueColorScale,
} from '@prc/charting-utilities';

import * as topojson from 'topojson-client';
// INTERNAL
import MapBubbleLayer, { getBubbleGroup, getBubbleGroups } from './MapBubbleLayer';
import MapBubbleLegend from './MapBubbleLegend';
import MapSpikeLayer from './MapSpikeLayer';
import MapSpikeLegend from './MapSpikeLegend';
import { getSpikeHeightScale } from './spikeGeometry';
import CachedAlbersUsa from './CachedAlbersUsa';

// STYLED COMPONENTS
import styled from '@emotion/styled';

// Create topology loader for US states
const loadTopology = createTopologyLoader(() => import('../../data/maps/usa/topology.json'));

// X and Y adjustments to individual states
const coordOffsets: Record<string, number[]> = {
	FL: [11, 3],
	AK: [0, -4],
	CA: [-7, 0],
	NY: [5, 0],
	MI: [13, 20],
	LA: [-10, -3],
	HI: [-10, 10],
	ID: [0, 10],
	WV: [-2, 4],
	KY: [10, 0],
	TN: [0, 4],
};

/**
 * These states are too small to have text labels
 * inside of them and are usually displayed with pointers.
 * TODO: add a pointer for these states in the future
 */
const ignoredStates: string[] = ['VT', 'NH', 'MA', 'RI', 'CT', 'NJ', 'DE', 'MD'];

// remove focus outline from map features when focused
const MapFeature = styled.path`
	-webkit-tap-highlight-color: transparent;
	-webkit-touch-callout: none;
	-webkit-user-select: none;
	-khtml-user-select: none;
	-moz-user-select: none;
	-ms-user-select: none;
	user-select: none;
	&:focus {
		outline: none;
	}
`;

const AlbersUSA = () => {
	const patternScope = useSeriesPatternScope();
	const { data, config, tableData, wpEditorFunctions } = useContext(
		DataContext as React.Context<{
			data: any;
			config: BaseConfig;
			tableData: TableData;
			wpEditorFunctions?: any;
		}>
	);

	// Suspense-compatible resource loading (throws Promise on first render)
	const topology = loadTopology();

	// Process topology data
	const { features: unitedStates } = useMemo(
		() =>
			topojson.feature(topology.default, topology.default.objects.states) as unknown as {
				type: 'FeatureCollection';
				features: FeatureShape[];
			},
		[topology]
	);

	const geojson = useMemo(
		() => topojson.feature(topology.default as any, topology.default.objects.states as any),
		[topology]
	);
	const { layout, colors, dataRender, labels, legend, tooltip, map, shapes, annotations, drawings, seriesStyles } =
		config;
	// SIZE AND LAYOUT
	const { parentClass, width, height } = layout;
	const svgRef = useRef<SVGSVGElement>(null);
	const size: Size = useSize(parentClass, svgRef as RefObject<SVGSVGElement>);

	const { chartWidth, innerWidth, innerHeight, overflow, chartHeight } = getChartDimensions(size, layout);
	const isMobileTooltip = size.windowWidth ? size.windowWidth < layout.mobileBreakpoint : false;
	const flattenedData = useMemo(
		() =>
			data.reduce((acc: string | any[], curr: any) => {
				return acc.concat(curr);
			}, []),
		[data]
	);
	// DATA ACCESSORS
	// const getIndependentValue = (d: FlatData) => d[dataRender.x].toString();
	// const getDependentValue = (d: FlatData) =>
	// 	d[dataRender.y] as number | string;

	// Merge FlatData rows onto state features via the shared hook.
	const { mergedData } = useStateData({
		features: unitedStates,
		flattenedData,
		category: dataRender.categories[0],
	});

	const isBubbleMode = dataRender.mapStyle === 'bubble';
	const isSpikeMode = dataRender.mapStyle === 'spike';
	const isSymbolMode = isBubbleMode || isSpikeMode;
	const spikeTopInset = isSpikeMode ? (map.spike?.maxHeight ?? 60) : 0;
	const category = dataRender.categories[0];

	const valueScale = createValueColorScale({
		patternScope,
		mode: dataRender.mapScale,
		domain: dataRender.mapScaleDomain,
		colors,
		emptyFill: map.pathBackgroundFill,
		seriesStyles,
		legend,
		legendOrder: legend.categories,
	});

	// Bubble radius scale — scaleSqrt so perceived area is proportional to value
	const maxDataValue = useMemo(() => {
		if (!isSymbolMode) return 0;
		return Math.max(
			0,
			...flattenedData.map((d: FlatData) => {
				const v = d[category];
				const n = typeof v === 'number' ? v : parseFloat(v as string);
				if (isNaN(n)) return 0;
				// Spikes draw positive values only, so negatives must not set the scale.
				return isSpikeMode ? Math.max(0, n) : Math.abs(n);
			})
		);
	}, [isSymbolMode, isSpikeMode, flattenedData, category]);

	const bubbleRadiusScale = useMemo(
		() =>
			scaleSqrt({
				domain: [0, maxDataValue],
				range: [map.bubble?.minRadius ?? 4, map.bubble?.maxRadius ?? 24],
			}),
		[maxDataValue, map.bubble?.minRadius, map.bubble?.maxRadius]
	);

	const spikeHeightScale = useMemo(
		() =>
			getSpikeHeightScale({
				maxValue: map.spike?.maxValue ?? maxDataValue,
				maxHeight: map.spike?.maxHeight ?? 60,
			}),
		[maxDataValue, map.spike?.maxValue, map.spike?.maxHeight]
	);

	const bubbleGroups = useMemo(
		() =>
			getBubbleGroups({
				groupBy: isSymbolMode ? dataRender.groupBreaksCategory : undefined,
				category,
				groupOrder: dataRender.groupBreaksCategoryValues,
				data: flattenedData,
				colors,
			}),
		[
			isSymbolMode,
			dataRender.groupBreaksCategory,
			category,
			dataRender.groupBreaksCategoryValues,
			flattenedData,
			colors,
		]
	);

	// Calculate centers for proper centering during resize
	const centerX = chartWidth / 2;
	const centerY = chartHeight / 2;

	// GET SHARED LAYOUT PROPS
	const { ariaProps, legendProps, tooltipVisible, annotationsVisible, labelProps } = useMemo(
		() =>
			getSharedProps({
				chartType: 'A map of the United States',
				config,
				data: flattenedData,
				size,
				tableData,
			}),
		[config, flattenedData, size, tableData]
	);

	// TOOLTIP AND HANDLERS
	const {
		tooltipData,
		tooltipLeft = 0,
		tooltipTop = 0,
		tooltipOpen,
		showTooltip,
		hideTooltip,
	} = useTooltip<FlatData>();
	const tooltipTimeoutRef = useRef<number>(0);

	return (
		<div
			style={{
				position: 'relative',
				overflowX: overflow as CSSProperties['overflowX'],
			}}
		>
			<svg
				width={chartWidth}
				height={chartHeight}
				ref={svgRef}
				{...ariaProps}
				style={{
					width: '100%',
					height: '100%',
					pointerEvents: tooltip.active ? 'auto' : 'none',
				}}
				viewBox={`0 0 ${chartWidth} ${chartHeight}`}
				preserveAspectRatio="xMidYMid meet"
			>
				<SeriesPatternDefs
					scope={patternScope}
					seriesStyles={seriesStyles}
					resolveFill={(name) =>
						seriesStyles?.[name]?.fill ??
						(isSymbolMode ? bubbleGroups.groupFill(name) : valueScale.keyFill(name))
					}
				/>
				<Group role="presentation" top={spikeTopInset}>
					<CachedAlbersUsa<FeatureShape>
						data={mergedData}
						fitSize={[[chartWidth, Math.max(0, chartHeight - spikeTopInset)], geojson]}
						translate={[centerX, centerY]}
					>
						{({ features }) => {
							// Shared per-feature calculations reused by both polygon and label layers.
							const featureMeta = features.map(({ feature, path, coords: centroid }, i) => {
								const { id, properties } = feature;
								if (!centroid || !id) return null;
								const abbr = fipsToStateAbbr[feature.id?.toString() ?? ''];
								// The centroid is cached across renders, so offset a copy.
								const offset = coordOffsets[abbr];
								const coords: [number, number] = offset
									? [centroid[0] + offset[0], centroid[1] + offset[1]]
									: centroid;
								const fill = isSymbolMode
									? map.pathBackgroundFill
									: valueScale.getFill(properties[category]);
								const shapeIdentifier = properties.x || abbr;
								const shapeKey = generateElementKey(shapeIdentifier, category, null);
								const customShapeStyles = isSymbolMode ? {} : shapes?.customStyles?.[shapeKey] || {};
								const shapeFill = customShapeStyles.fill || fill;
								return {
									feature,
									path,
									coords,
									id,
									properties,
									abbr,
									fill,
									shapeFill,
									customShapeStyles,
									i,
								};
							});

							// ── Polygon layer ─────────────────────────────────────────────────────
							// In bubble mode polygons are decorative only (no events, background fill).
							const polygonLayer = featureMeta.map((meta) => {
								if (!meta) return null;
								const { feature, path, id, properties, abbr, fill, shapeFill, customShapeStyles, i } =
									meta;

								const onPolyMouseMove = isSymbolMode
									? undefined
									: (event: EventType) => {
											if (tooltipTimeoutRef.current) clearTimeout(tooltipTimeoutRef.current);
											if (!svgRef.current) return;
											const eventSvgCoords = getLocalPoint(svgRef.current, event) || {
												x: 0,
												y: 0,
											};
											const { body: _mapTip, header: _mapHdr } = getCustomTooltip(
												feature.properties,
												category
											);
											showTooltip({
												tooltipData: {
													x: feature.properties.name,
													id: feature.id,
													y: feature.properties[category],
													category,
													fill,
													customTooltip: _mapTip,
													customHeader: _mapHdr,
												},
												tooltipTop: eventSvgCoords.y,
												tooltipLeft: eventSvgCoords.x,
											});
										};

								const onPolyMouseLeave = isSymbolMode
									? undefined
									: () => {
											tooltipTimeoutRef.current = window.setTimeout(() => hideTooltip(), 300);
										};

								const { opacity, stroke, strokeWidth } = isSymbolMode
									? { opacity: 1, stroke: map.pathStroke, strokeWidth: map.pathStrokeWidth }
									: getTooltipMapDeemphasisProps(tooltip, map, id, tooltipData as FlatData);
								const binPaint = isSymbolMode
									? { fill: shapeFill, stroke, strokeWidth, opacity }
									: valueScale.getPaint(properties[category], { stroke, strokeWidth, opacity });
								const shapeStroke = customShapeStyles.stroke || binPaint.stroke;
								const shapeStrokeWidth = customShapeStyles.strokeWidth ?? binPaint.strokeWidth;
								const shapeOpacity = customShapeStyles.opacity ?? binPaint.opacity;

								return (
									<MapFeature
										key={`map-feature-${i}`}
										className="map-feature"
										d={path || ''}
										fill={customShapeStyles.fill || binPaint.fill}
										stroke={shapeStroke}
										opacity={shapeOpacity}
										strokeWidth={shapeStrokeWidth}
										strokeOpacity={customShapeStyles.strokeOpacity ?? binPaint.strokeOpacity}
										tabIndex={isSymbolMode ? -1 : 0}
										style={{
											cursor: !isSymbolMode && wpEditorFunctions?.shapes ? 'pointer' : undefined,
											pointerEvents: isSymbolMode ? 'none' : wpEditorFunctions?.shapes && 'all',
										}}
										onClick={(event: React.MouseEvent) => {
											if (!isSymbolMode && wpEditorFunctions?.shapes?.onClick) {
												const dataPoint = { ...properties, x: properties.x || abbr };
												wpEditorFunctions.shapes.onClick(
													dataPoint,
													category,
													fill,
													event.currentTarget,
													null
												);
											}
										}}
										onMouseLeave={onPolyMouseLeave}
										onMouseMove={onPolyMouseMove}
										onFocus={onPolyMouseMove}
										onBlur={onPolyMouseLeave}
									/>
								);
							});

							// ── Label layer ───────────────────────────────────────────────────────
							// Rendered after polygons and bubbles so labels always sit on top.
							const labelLayer = labels.active
								? featureMeta.map((meta) => {
										if (!meta) return null;
										const { coords, properties, abbr, shapeFill } = meta;
										if (map.ignoreSmallStateLabels && ignoredStates.includes(abbr)) return null;
										const customLabelText = getCustomLabelText(properties, category);
										const customLabel = customLabelText || getCustomLabel(properties, category);
										const defaultLabel = map.abbreviateLabels ? abbr : properties.name;
										const labelText = customLabel || defaultLabel;
										const dataPoint = { ...properties, x: properties.x || abbr };
										const bubbleGroup = getBubbleGroup(bubbleGroups, properties);
										const contrastSrc = isSymbolMode
											? bubbleGroups.groupFill(bubbleGroup ?? '')
											: shapeFill;
										const labelSeriesKey = isSymbolMode
											? (bubbleGroup ?? '')
											: String(valueScale.styleKey(properties[category]) ?? '');
										return (
											<DraggableLabel
												key={`map-label-${abbr}`}
												x={coords[0]}
												y={coords[1]}
												dataPoint={dataPoint}
												category={category}
												seriesKey={labelSeriesKey}
												defaultDx={labels.labelPositionDX}
												defaultDy={labels.labelPositionDY}
												chartInnerWidth={innerWidth}
												chartInnerHeight={innerHeight}
												defaultLabel={defaultLabel}
												fill={
													abbr === 'HI'
														? 'light-dark(#000000, #ffffff)'
														: getLabelFill({
																labelColor: labels.color as
																	| 'contrast'
																	| 'black'
																	| 'white'
																	| 'inherit',
																seriesColor: contrastSrc,
																backgroundHex: contrastSrc,
															})
												}
												{...labelProps}
											>
												{labelText}
											</DraggableLabel>
										);
									})
								: null;

							return (
								<>
									{polygonLayer}
									{isBubbleMode && (
										<MapBubbleLayer
											features={features}
											category={category}
											bubbleRadiusScale={bubbleRadiusScale}
											fill={colors[0]}
											groups={bubbleGroups}
											patternScope={patternScope}
											seriesStyles={seriesStyles}
											bubbleConfig={map.bubble}
											svgRef={svgRef}
											showTooltip={showTooltip}
											hideTooltip={hideTooltip}
											tooltipTimeoutRef={tooltipTimeoutRef}
											coordOffsets={coordOffsets}
											getOffsetKey={(feature) => fipsToStateAbbr[feature.id?.toString() ?? '']}
											getName={(feature) => feature.properties?.name}
										/>
									)}
									{isSpikeMode && (
										<MapSpikeLayer
											features={features}
											category={category}
											spikeHeightScale={spikeHeightScale}
											fill={colors[0]}
											groups={bubbleGroups}
											patternScope={patternScope}
											seriesStyles={seriesStyles}
											spikeConfig={map.spike}
											tooltipOffset={[0, spikeTopInset]}
											svgRef={svgRef}
											showTooltip={showTooltip}
											hideTooltip={hideTooltip}
											tooltipTimeoutRef={tooltipTimeoutRef}
											coordOffsets={coordOffsets}
											getOffsetKey={(feature) => fipsToStateAbbr[feature.id?.toString() ?? '']}
											getName={(feature) => feature.properties?.name}
										/>
									)}
									{labelLayer}
								</>
							);
						}}
					</CachedAlbersUsa>
				</Group>
				{annotationsVisible && (
					<AnnotationsLayer
						config={annotations}
						width={chartWidth}
						height={chartHeight}
						layout={layout}
						chartWidth={chartWidth}
					/>
				)}
				{drawings?.active && !wpEditorFunctions && (
					<DrawingsLayer
						config={drawings}
						width={chartWidth}
						height={chartHeight}
						layout={layout}
						chartWidth={chartWidth}
					/>
				)}
			</svg>
			{legend.active && !isSymbolMode && (
				<StyledLegend
					legend={legend}
					layoutWidth={width}
					layoutHeight={height}
					chartWidth={chartWidth}
					chartHeight={chartHeight}
				>
					<ClickableLegend
						labels={valueScale.legendItems}
						shape={legend.markerStyle}
						fill={(label) => label.value}
						shapeStyle={legendProps.shapeStyle}
						direction={legend.orientation}
						legendLabelProps={legendProps.legendLabelProps}
					/>
				</StyledLegend>
			)}
			{legend.active && isBubbleMode && (
				<StyledLegend
					legend={legend}
					layoutWidth={width}
					layoutHeight={height}
					chartWidth={chartWidth}
					chartHeight={chartHeight}
				>
					<MapBubbleLegend
						bubbleRadiusScale={bubbleRadiusScale}
						maxDataValue={maxDataValue}
						fill={colors[0]}
						stroke={map.bubble?.stroke}
						strokeWidth={map.bubble?.strokeWidth}
						opacity={map.bubble?.opacity}
						refValues={legend.bubbleLegend?.refValues}
						fillMode={legend.bubbleLegend?.fill}
						layout={legend.bubbleLegend?.layout}
						fontSize={legend.fontSize}
					/>
				</StyledLegend>
			)}
			{legend.active && isSpikeMode && (
				<StyledLegend
					legend={legend}
					layoutWidth={width}
					layoutHeight={height}
					chartWidth={chartWidth}
					chartHeight={chartHeight}
				>
					<MapSpikeLegend
						spikeHeightScale={spikeHeightScale}
						maxDataValue={map.spike?.maxValue ?? maxDataValue}
						fill={colors[0]}
						width={map.spike?.width}
						stroke={map.spike?.stroke}
						strokeWidth={map.spike?.strokeWidth}
						opacity={map.spike?.opacity}
						refValues={legend.spikeLegend?.refValues}
						fontSize={legend.fontSize}
					/>
				</StyledLegend>
			)}
			{tooltipOpen && tooltipData && tooltipVisible && (
				<StyledTooltip
					top={tooltipTop}
					left={tooltipLeft}
					tooltip={tooltip}
					containerRef={svgRef}
					isMobile={isMobileTooltip}
				>
					<>
						{tooltip.headerActive && (
							<div
								style={{
									marginBottom: '10px',
								}}
							>
								<strong>
									{tooltipData.customHeader
										? tooltipData.customHeader
										: getTooltipHeaderFormat(
												{
													x: tooltipData.x,
													category: tooltipData.category,
												},
												tooltip
											)}
								</strong>
							</div>
						)}
					</>
					<div
						dangerouslySetInnerHTML={{
							__html: tooltipData.customTooltip
								? tooltipData.customTooltip
								: getTooltipFormat(
										{
											x: tooltipData.x,
											y: tooltipData.y,
											category: tooltipData.key,
											color: tooltipData.fill,
											data: tooltipData,
										},
										tooltip,
										dataRender
									),
						}}
					/>
				</StyledTooltip>
			)}
		</div>
	);
};

export default AlbersUSA;
