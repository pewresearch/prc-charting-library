import { useContext, useMemo, useRef, CSSProperties, RefObject } from 'react';

import * as topojson from 'topojson-client';

// TYPES & UTILITIES
import {
	DataContext,
	useSize,
	generateElementKey,
	Size,
	getChartDimensions,
	getTooltipHeaderFormat,
	getTooltipFormat,
	getLocalPoint,
	getSharedProps,
	createTopologyLoader,
	getTooltipMapDeemphasisProps,
	FeatureShape,
	BaseConfig,
	TableData,
	FlatData,
	getCustomTooltip,
	getCustomLabel,
	getCustomLabelText,
	getLabelFill,
	createValueColorScale,
	hasCategoryValue,
} from '@prc/charting-utilities';
import {
	StyledTooltip,
	StyledLegend,
	AnnotationsLayer,
	DrawingsLayer,
	ClickableLegend,
	SeriesPatternDefs,
	useSeriesPatternScope,
} from '../../overlays';
import { DraggableLabel } from '../../labels';

// Visx
import { scaleSqrt } from '@visx/scale';
import { useTooltip } from '@visx/tooltip';
import { EventType } from '@visx/event/lib/types';
import { Group } from '@visx/group';

// STYLED COMPONENTS
import styled from '@emotion/styled';
import MapBubbleLayer, { getBubbleGroup, getBubbleGroups } from './MapBubbleLayer';
import MapBubbleLegend from './MapBubbleLegend';
import MapSpikeLayer from './MapSpikeLayer';
import MapSpikeLegend from './MapSpikeLegend';
import { getSpikeHeightScale } from './spikeGeometry';
import { indexRowsByKey } from './indexRowsByKey';
import CachedAlbersUsa from './CachedAlbersUsa';

// Create topology loader for US counties
const loadTopology = createTopologyLoader(() => import('../../data/maps/usa-counties/topology.json'));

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
const AlbersUSACounties = () => {
	const patternScope = useSeriesPatternScope();
	const { data, config, tableData, wpEditorFunctions } = useContext(
		DataContext as React.Context<{
			data: any;
			config: BaseConfig;
			tableData: TableData;
			wpEditorFunctions?: any;
		}>
	);

	// Suspense-compatible resource loading
	const topology = loadTopology();

	// Process topology data
	const { features: usCounties } = useMemo(
		() =>
			topojson.feature(topology.default, topology.default.objects.counties) as unknown as {
				type: 'FeatureCollection';
				features: FeatureShape[];
			},
		[topology]
	);

	const { features: usStates } = useMemo(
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

	const { layout, colors, dataRender, map, labels, legend, tooltip, shapes, annotations, drawings, seriesStyles } =
		config;
	const { padding, parentClass, width, height } = layout;
	const svgRef = useRef<SVGSVGElement>(null);
	const size: Size = useSize(parentClass, svgRef as RefObject<SVGSVGElement>);

	const { chartWidth, chartHeight, innerWidth, innerHeight, overflow } = getChartDimensions(size, layout);
	const isMobileTooltip = size.windowWidth ? size.windowWidth < layout.mobileBreakpoint : false;

	const flattenedData = useMemo(
		() =>
			data.reduce((acc: string | any[], curr: any) => {
				return acc.concat(curr);
			}, []),
		[data]
	);

	const isBubbleMode = dataRender.mapStyle === 'bubble';
	const isSpikeMode = dataRender.mapStyle === 'spike';
	const isSymbolMode = isBubbleMode || isSpikeMode;
	const spikeTopInset = isSpikeMode ? (map.spike?.maxHeight ?? 60) : 0;
	const category = dataRender.categories[0];

	const mergedData = useMemo(() => {
		const rowsByFIPS = indexRowsByKey(flattenedData, ['x', 'FIPS']);
		return usCounties.map((county) => {
			const countyData = rowsByFIPS.get(county.id);
			return {
				...county,
				properties: {
					...county.properties,
					...countyData,
				},
			};
		});
	}, [usCounties, flattenedData]);

	const mergedAndFilteredData = useMemo(() => {
		return mergedData.filter((county) => hasCategoryValue(county.properties, category));
	}, [mergedData, category]);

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

	const centerX = innerWidth / 2 + padding.left;
	const centerY = innerHeight / 2 + padding.top;

	// Bubble radius scale — scaleSqrt so perceived area is proportional to value.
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

	// GET SHARED LAYOUT PROPS
	const { ariaProps, legendProps, tooltipVisible, labelProps, annotationsVisible } = useMemo(
		() =>
			getSharedProps({
				chartType: 'A map of the United State’s counties',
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
				style={{ pointerEvents: tooltip.active ? 'auto' : 'none' }}
			>
				<SeriesPatternDefs
					scope={patternScope}
					seriesStyles={seriesStyles}
					resolveFill={(name) =>
						seriesStyles?.[name]?.fill ??
						(isSymbolMode ? bubbleGroups.groupFill(name) : valueScale.keyFill(name))
					}
				/>
				<Group role="presentation" top={padding.top + spikeTopInset} left={padding.left}>
					{map.showStateBoundaries && (
						<CachedAlbersUsa<FeatureShape>
							data={usStates}
							fitSize={[[innerWidth, Math.max(0, innerHeight - spikeTopInset)], geojson]}
							translate={[centerX, centerY]}
						>
							{({ features }) =>
								features.map(({ feature, path }, i) => {
									if (!feature.id) return null;
									return (
										<path
											key={`state-boundary-${i}`}
											d={path || ''}
											fill={map.pathBackgroundFill}
											stroke={map.pathStroke}
											strokeWidth={1}
										/>
									);
								})
							}
						</CachedAlbersUsa>
					)}
					{map.showCountyBoundaries && (
						<CachedAlbersUsa<FeatureShape>
							data={usCounties}
							fitSize={[[innerWidth, Math.max(0, innerHeight - spikeTopInset)], geojson]}
							translate={[centerX, centerY]}
						>
							{({ features }) =>
								features.map(({ feature, path }, i) => {
									if (!feature.id) return null;
									return (
										<path
											key={`county-boundary-${i}`}
											d={path || ''}
											fill={map.pathBackgroundFill}
											stroke={map.pathStroke}
											strokeWidth={0.5}
										/>
									);
								})
							}
						</CachedAlbersUsa>
					)}
					<CachedAlbersUsa<FeatureShape>
						data={mergedAndFilteredData}
						fitSize={[[innerWidth, Math.max(0, innerHeight - spikeTopInset)], geojson]}
						translate={[centerX, centerY]}
					>
						{({ features }) => {
							// Shared per-feature calculations reused by polygon + label layers.
							const featureMeta = features.map(({ feature, path, coords }, i) => {
								const { id, properties } = feature;
								if (!coords || !id) return null;
								const fill = isSymbolMode
									? map.pathBackgroundFill
									: valueScale.getFill(properties[category]);
								const shapeIdentifier = properties.x || properties.name;
								const shapeKey = generateElementKey(shapeIdentifier, category, null);
								const customShapeStyles = isSymbolMode ? {} : shapes?.customStyles?.[shapeKey] || {};
								const shapeFill = customShapeStyles.fill || fill;
								return {
									feature,
									path,
									coords,
									id,
									properties,
									fill,
									shapeFill,
									customShapeStyles,
									i,
								};
							});

							// ── Polygon layer ────────────────────────────────────────────────
							// In bubble mode polygons are decorative (no events, background fill).
							const polygonLayer = featureMeta.map((meta) => {
								if (!meta) return null;
								const { feature, path, id, properties, fill, shapeFill, customShapeStyles, i } = meta;

								const onPolyMouseMove = isSymbolMode
									? undefined
									: (event: EventType) => {
											if (tooltipTimeoutRef.current) clearTimeout(tooltipTimeoutRef.current);
											if (!svgRef.current) return;
											const eventSvgCoords = getLocalPoint(svgRef.current, event) || {
												x: 0,
												y: 0,
											};
											const { body: _tip, header: _hdr } = getCustomTooltip(
												feature.properties,
												category
											);
											showTooltip({
												tooltipData: {
													x: feature.properties.name,
													id: feature.id,
													y: feature.properties[category],
													fill,
													category,
													customTooltip: _tip,
													customHeader: _hdr,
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

								let polyPointerEvents: CSSProperties['pointerEvents'];
								if (isSymbolMode) {
									polyPointerEvents = 'none';
								} else if (wpEditorFunctions?.shapes) {
									polyPointerEvents = 'all';
								}

								return (
									<MapFeature
										key={`map-feature-${i}`}
										className="map-feature"
										d={path || ''}
										fill={customShapeStyles.fill || binPaint.fill}
										stroke={customShapeStyles.stroke || binPaint.stroke}
										opacity={customShapeStyles.opacity ?? binPaint.opacity}
										strokeWidth={customShapeStyles.strokeWidth ?? binPaint.strokeWidth}
										strokeOpacity={customShapeStyles.strokeOpacity ?? binPaint.strokeOpacity}
										tabIndex={isSymbolMode ? -1 : 0}
										style={{
											cursor: !isSymbolMode && wpEditorFunctions?.shapes ? 'pointer' : undefined,
											pointerEvents: polyPointerEvents,
										}}
										onClick={(event: React.MouseEvent) => {
											if (!isSymbolMode && wpEditorFunctions?.shapes?.onClick) {
												wpEditorFunctions.shapes.onClick(
													{ ...properties, x: properties.x || properties.name },
													category,
													fill,
													event.currentTarget,
													null
												);
											}
										}}
										onMouseMove={onPolyMouseMove}
										onMouseLeave={onPolyMouseLeave}
										onFocus={onPolyMouseMove}
										onBlur={onPolyMouseLeave}
									/>
								);
							});

							// ── Label layer ──────────────────────────────────────────────────
							// Rendered after polygons and bubbles so labels always sit on top.
							const labelLayer = labels.active
								? featureMeta.map((meta) => {
										if (!meta) return null;
										const { coords, properties, shapeFill, id } = meta;
										const customLabelText = getCustomLabelText(properties, category);
										const customLabel = customLabelText || getCustomLabel(properties, category);
										const defaultLabel = properties.name || '';
										const labelText = customLabel || defaultLabel;
										if (!labelText) return null;
										const dataPoint = {
											...properties,
											x: properties.x || properties.name,
										};
										const bubbleGroup = getBubbleGroup(bubbleGroups, properties);
										const contrastSrc = isSymbolMode
											? bubbleGroups.groupFill(bubbleGroup ?? '')
											: shapeFill;
										const labelSeriesKey = isSymbolMode
											? (bubbleGroup ?? '')
											: String(valueScale.styleKey(properties[category]) ?? '');
										return (
											<DraggableLabel
												key={`county-label-${id}`}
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
												fill={getLabelFill({
													labelColor: labels.color as
														| 'contrast'
														| 'black'
														| 'white'
														| 'inherit',
													seriesColor: contrastSrc,
													backgroundHex: contrastSrc,
												})}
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
											tooltipOffset={[padding.left, padding.top + spikeTopInset]}
											svgRef={svgRef}
											showTooltip={showTooltip}
											hideTooltip={hideTooltip}
											tooltipTimeoutRef={tooltipTimeoutRef}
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
											category: tooltipData.category,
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

export default AlbersUSACounties;
