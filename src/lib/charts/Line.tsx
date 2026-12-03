/* eslint-disable @wordpress/no-setting-ds-tokens */
/* eslint-disable @wordpress/no-unknown-ds-tokens */
/* eslint-disable no-nested-ternary */
/* eslint-disable max-lines */
/* eslint-disable max-lines-per-function */
import { CSSProperties, RefObject, useCallback, useContext, useMemo, useRef, useState } from 'react';

import type { BaseConfig, FlatData, SeriesMaskView, Size, TableData } from '@prc/charting-utilities';
import {
	DataContext,
	generateElementKey as generateElementKeyUtil,
	generateSegmentKey,
	getChartDimensions,
	getCustomTooltip,
	getGroupValue,
	getLabelFill,
	getLocalPoint,
	getSharedProps,
	getTooltipFormat,
	getTooltipHeaderFormat,
	hasCategoryValue,
	INERT_SERIES_MASK,
	shouldShowLinePoint,
	isLabelVisible,
	linearBarBaseline,
	newDateByFormat,
	resolveCategoryColor,
	resolveCategoryOpacity,
	resolveBarPaint,
	resolveLinePathPaint,
	resolvePatternFill,
	resolvePointPaint,
	resolvePointSize,
	resolveSegmentPaint,
	legendCategoryShapeStyle,
	scaleAxisNumTicks,
	useDismissTooltipOnSeriesMask,
	useSize,
} from '@prc/charting-utilities';
import { useLineFamilyScales } from '../scales';
import {
	AnnotationsLayer,
	ClickableLegend,
	ClickableTicks,
	Crosshair,
	DrawingsLayer,
	PlotBands,
	SeriesPatternDefs,
	useSeriesPatternScope,
	StyledLegend,
	StyledTooltip,
	UnifiedTooltipRows,
	useUnifiedTooltip,
	ZeroBaseline,
} from '../overlays';
import { AnimatedArea, AnimatedCircle, AnimatedLinePath, AnimatedLabel, TransitionProvider } from '../animation';
import {
	buildLineChartLabelId,
	buildLineChartLabelInputs,
	DirectSeriesLegendLabels,
	DraggableLabel,
	getDeclutterOffset,
	getFirstLastLabelPlacement,
	getLineLabelContent,
	LeaderLineProvider,
	LeaderLineUnderlay,
	useDirectSeriesLegend,
	useLabelDeclutter,
} from '../labels';

import { AxisBottom, AxisLeft } from '@visx/axis';
import * as Curve from '@visx/curve';
import { GridColumns, GridRows } from '@visx/grid';
import { Group } from '@visx/group';
import { LegendOrdinal } from '@visx/legend';
import { scaleOrdinal } from '@visx/scale';
import {
	// Line as VerticalLine,
	Circle,
} from '@visx/shape';
import { useTooltip } from '@visx/tooltip';
import { voronoi, VoronoiPolygon } from '@visx/voronoi';
import { ascending, descending } from 'd3-array';

import styled from '@emotion/styled';

type CurveType = typeof Curve;

// Animated marker (PRC-17 slice 3f). For curve-mode lines its cx/cy are fed
// from the host AnimatedLinePath's shared point-array spring (so the marker
// stays glued to the path); for single-point / segment-mode it receives plain
// numbers and springs its own pop/fade entrance.
const StyledAnimatedCircle = styled(AnimatedCircle)`
	&:focus {
		outline: none;
	}
`;

/**
 * Generate a unique key for a shape (circle/node).
 * Handles Date objects by converting to ISO strings.
 * Supports optional group value for group-aware keys.
 * @param x
 * @param category
 * @param groupValue
 */
function generateShapeKey(x: any, category: string, groupValue: string | null = null): string {
	return generateElementKeyUtil(x, category, groupValue);
}

const Line = () => {
	const patternScope = useSeriesPatternScope();
	const { data, config, tableData, wpEditorFunctions, seriesMask } = useContext(
		DataContext as React.Context<{
			data: any;
			config: BaseConfig;
			tableData: TableData;
			wpEditorFunctions?: any;
			seriesMask?: SeriesMaskView;
		}>
	);

	const {
		dependentAxis,
		independentAxis,
		line,
		layout,
		colors,
		seriesStyles,
		nodes,
		dataRender,
		tooltip,
		labels,
		shapes,
		legend,
		plotBands,
		voronoi: voronoiConfig,
		events,
		annotations,
		drawings,
	} = config;
	const seriesMaskView = seriesMask ?? INERT_SERIES_MASK;
	const visibleCategories = seriesMaskView.filterKeys(dataRender.categories) as string[];
	const plotDataRender =
		visibleCategories === dataRender.categories ? dataRender : { ...dataRender, categories: visibleCategories };
	const directLegend = useMemo(() => {
		if (!legend.categories?.length) {
			return legend;
		}
		const categories = seriesMaskView.filterKeys(legend.categories) as string[];
		return categories === legend.categories ? legend : { ...legend, categories };
	}, [legend, seriesMaskView]);

	// SIZE AND LAYOUT
	const { width, height, parentClass, padding } = layout;
	const svgRef = useRef<SVGSVGElement>(null);
	const size: Size = useSize(parentClass, svgRef as RefObject<SVGSVGElement>);

	const { chartWidth, innerWidth, innerHeight, overflow } = getChartDimensions(size, layout);

	const isMobileTooltip = size.windowWidth ? size.windowWidth < layout.mobileBreakpoint : false;

	const scaledNumTicks = useMemo(
		() => scaleAxisNumTicks(independentAxis.tickCount || 5, chartWidth, width),
		[independentAxis.tickCount, chartWidth, width]
	);

	// DATA PROCESSING
	const flattenedData = useMemo(
		() =>
			data.reduce((acc: string | any[], curr: any) => {
				return acc.concat(curr);
			}, []),
		[data]
	);
	flattenedData.sort((a: FlatData, b: FlatData) => {
		if (dataRender.sortOrder === 'ascending') {
			if (independentAxis.scale === 'time') {
				return ascending(
					newDateByFormat(a[dataRender.x], dataRender.xFormat) as Date,
					newDateByFormat(b[dataRender.x], dataRender.xFormat) as Date
				);
			}
			return ascending(a[dataRender.sortKey], b[dataRender.sortKey]);
		}
		if (dataRender.sortOrder === 'descending') {
			return descending(a[dataRender.sortKey], b[dataRender.sortKey]);
		}
		return 0;
	});

	// to render the voronoi, we need to flatten the data further,
	// assigning each point its own polygon

	const voronoiData = useMemo(
		() =>
			flattenedData
				.map((d: FlatData) =>
					// eslint-disable-next-line array-callback-return
					visibleCategories.map((c: string) => {
						if (d[c]) {
							const { body: _lineTip, header: _lineHdr } = getCustomTooltip(d, c);
							return {
								...d,
								x: d.x,
								y: d[c],
								category: c,
								label: d.__labels?.[c] ? d.__labels[c] : '',
								tooltip: _lineTip,
								tooltipHeader: _lineHdr,
								color: resolveCategoryColor({
									category: c,
									fallback: colors[dataRender.categories.indexOf(c)],
									dataRender,
								}),
							};
						}
					})
				)
				.flat()
				.filter(Boolean),
		[dataRender, flattenedData, colors, visibleCategories]
	);

	// DATA ACCESSORS

	const getIndependentValue = useCallback(
		(d: FlatData) => {
			if (independentAxis.scale === 'time') {
				return newDateByFormat(d[dataRender.x], dataRender.xFormat) as Date;
			}
			return d[dataRender.x] as number;
		},
		[dataRender, independentAxis]
	);

	const getDependentValue = useCallback((d: FlatData) => d[dataRender.y] as number, [dataRender]);

	const getSeriesColor = useCallback(
		(category: string, index: number) =>
			resolveCategoryColor({
				category,
				fallback: colors[dataRender.categories.indexOf(category)] ?? colors[index],
				dataRender,
			}),
		[colors, dataRender]
	);

	// Keep the chart's original dependent scale. A temporary hide must not
	// switch the extent method or drop hidden series from the domain.
	const { independentScale, dependentScale } = useLineFamilyScales({
		independentAxis,
		dependentAxis,
		innerWidth,
		innerHeight,
		flattenedData,
		getIndependentValue,
		getDependentValue,
	});
	const areaBaseline = linearBarBaseline(dependentScale);

	const colorScale = useMemo(
		() =>
			scaleOrdinal<string, string>({
				domain: dataRender.categories,
				range: colors,
			}),
		[dataRender.categories, colors]
	);
	const voronoiLayout = useMemo(
		() =>
			voronoi<FlatData>({
				x: (d) => independentScale(getIndependentValue(d)),
				y: (d) => dependentScale(getDependentValue(d)),
				width: innerWidth,
				height: innerHeight,
			})(voronoiData),
		[innerWidth, innerHeight, independentScale, dependentScale, voronoiData, getIndependentValue, getDependentValue]
	);
	const interpolation: keyof CurveType = line.interpolation;

	// When segment mode is active, render individual straight segments so
	// per-segment color/dash customization works. When off, render a single
	// LinePath so the curve interpolation setting is respected.
	// segmentsActive is the explicit opt-in flag; falling back to checking
	// segmentStyles ensures charts saved before the flag existed still work.
	const isSegmentMode = shapes?.segmentsActive === true || Object.keys(shapes?.segmentStyles ?? {}).length > 0;

	// GET SHARED LAYOUT PROPS
	const onTickClick = wpEditorFunctions?.tickLabels?.onClick;
	const independentTicksComponent = useCallback(
		(props: any) => <ClickableTicks {...props} axisKey="independent" onTickClick={onTickClick} />,
		[onTickClick]
	);
	const dependentTicksComponent = useCallback(
		(props: any) => <ClickableTicks {...props} axisKey="dependent" onTickClick={onTickClick} />,
		[onTickClick]
	);
	const {
		dependentAxisProps,
		independentAxisProps,
		dependentGridProps,
		independentGridProps,
		voronoiProps,
		ariaProps,
		legendProps,
		tooltipVisible,
		annotationsVisible,
		labelProps,
	} = useMemo(
		() =>
			getSharedProps({
				chartType: 'line chart',
				config,
				data: flattenedData,
				size,
				tableData,
				dependentScale,
				independentScale,
				independentTicksComponent,
				dependentTicksComponent,
			}),
		[
			config,
			flattenedData,
			size,
			tableData,
			dependentScale,
			independentScale,
			independentTicksComponent,
			dependentTicksComponent,
		]
	);

	const { isDirectLegend, directSeriesDeclutterInputs, directSeriesOffsets, omittedCategories, labelScales } =
		useDirectSeriesLegend({
			legend: directLegend,
			labels,
			dataRender: plotDataRender,
			flattenedData,
			innerWidth,
			innerHeight,
			padding,
			layout,
			independentScale,
			dependentScale,
			getIndependentValue,
		});

	// UNIFIED TOOLTIP
	// One column per x, every series in it. Bypasses voronoi entirely; point
	// mode never reaches any of this.
	const {
		isUnified,
		activeColumn,
		snapTo: snapUnifiedColumn,
		clear: clearUnifiedColumn,
	} = useUnifiedTooltip({
		tooltip,
		flattenedData,
		categories: visibleCategories,
		independentScale,
		dependentScale,
		getIndependentValue,
		getSeriesColor,
	});

	// With every series lit there is no sibling to dim, and `!== category`
	// would dim all of them. Locked decision 9: bypassed, not merely hidden.
	const deemphasisActive = tooltip.deemphasizeSiblings && !isUnified;

	const lineLabelDeclutterInputs = useMemo(() => {
		if (!labels.active || !labels.autoDeclutter) {
			return [];
		}
		return buildLineChartLabelInputs({
			categories: visibleCategories,
			flattenedData,
			labels,
			labelProps,
			independentScale,
			dependentScale,
			getIndependentValue,
		}).filter((input) => !input.category || !omittedCategories.has(input.category));
	}, [
		labels,
		visibleCategories,
		flattenedData,
		labelProps,
		independentScale,
		dependentScale,
		getIndependentValue,
		omittedCategories,
	]);

	const lineLabelOffsets = useLabelDeclutter(
		lineLabelDeclutterInputs,
		{
			padding: labels.declutterPadding ?? 4,
			lockX: false,
			iterations: 160,
			anchorStrengthX: 0.35,
			anchorStrengthY: 0.35,
			innerWidth,
			innerHeight,
			omitWithin: labels.declutterOmitWithin,
		},
		!!(labels.active && labels.autoDeclutter)
	);

	const renderLineChartLabel = (
		key: string,
		LabelComponent: typeof AnimatedLabel | typeof DraggableLabel,
		{
			anchorX,
			anchorY,
			labelId,
			dataPoint,
			category,
			defaultLabel,
			labelContent,
			seriesColor,
			pointIndex,
			pointCount,
		}: {
			anchorX: number;
			anchorY: number;
			labelId: string;
			dataPoint: FlatData;
			category: string;
			defaultLabel: string;
			labelContent: string;
			seriesColor: string;
			pointIndex: number;
			pointCount: number;
		}
	) => {
		const placement = getFirstLastLabelPlacement({
			pointIndex,
			pointCount,
			labels,
			fallbackTextAnchor:
				(labelProps as { textAnchor?: 'start' | 'middle' | 'end' }).textAnchor ?? labels.textAnchor,
		});
		const { dx, dy, hidden } = getDeclutterOffset(
			lineLabelOffsets,
			labelId,
			placement.defaultDx,
			placement.defaultDy
		);
		if (hidden) {
			return null;
		}

		return (
			<LabelComponent
				key={key}
				x={anchorX}
				y={anchorY}
				dataPoint={dataPoint}
				category={category}
				defaultDx={dx}
				defaultDy={dy}
				chartInnerWidth={innerWidth}
				chartInnerHeight={innerHeight}
				defaultLabel={defaultLabel}
				fill={getLabelFill({ labelColor: labels.color, seriesColor })}
				leaderLine={
					labels.autoDeclutter && labels.declutterLeaderLines
						? { enabled: true, anchorRadius: nodes.pointSize }
						: undefined
				}
				{...labelProps}
				textAnchor={placement.textAnchor}
			>
				{labelContent}
			</LabelComponent>
		);
	};

	// TOOLTIP AND HANDLERS
	const {
		tooltipData,
		tooltipLeft = 0,
		tooltipTop = 0,
		tooltipOpen,
		showTooltip,
		hideTooltip,
	} = useTooltip<FlatData>();
	useDismissTooltipOnSeriesMask(seriesMaskView, hideTooltip);

	// Track cursor position for better tooltip positioning
	const [cursorPosition, setCursorPosition] = useState<{
		x: number;
		y: number;
	} | null>(null);

	// Track hovered segment for editor visual feedback
	// Key format: "categoryIndex-segmentIndex" e.g., "0-3" for category 0, segment 3
	const [hoveredSegment, setHoveredSegment] = useState<string | null>(null);

	let tooltipTimeout: number = 0;

	const handleMouseMove = useCallback(
		(event: React.MouseEvent | React.TouchEvent) => {
			if (tooltipTimeout) clearTimeout(tooltipTimeout);
			if (!svgRef.current) return;

			// Use our iframe-aware utility function to get point coordinates
			const point = getLocalPoint(svgRef.current, event);

			if (!point) {
				return;
			}

			// Store SVG-relative cursor position for tooltip positioning
			setCursorPosition({ x: point.x, y: point.y });

			const adjustedX = point.x - padding.left;
			const adjustedY = point.y - padding.top;

			// Unified mode snaps on x alone, so a hover high above every line
			// still resolves the column beneath it. A proximity search cannot.
			if (isUnified) {
				snapUnifiedColumn(adjustedX);
				return;
			}

			// Use a max search radius to avoid showing tooltips when cursor is
			// far from any data point. Scale the radius relative to chart size
			// so it works at different viewport widths.
			const maxSearchRadius = Math.max(innerWidth, innerHeight) * 0.15;
			const closest = voronoiLayout.find(adjustedX, adjustedY, maxSearchRadius);
			if (closest) {
				showTooltip({
					tooltipLeft: independentScale(getIndependentValue(closest.data)),
					tooltipTop: dependentScale(getDependentValue(closest.data)),
					tooltipData: closest.data,
				});
			} else {
				hideTooltip();
			}
		},
		[
			independentScale,
			dependentScale,
			showTooltip,
			hideTooltip,
			voronoiLayout,
			getDependentValue,
			getIndependentValue,
			innerWidth,
			innerHeight,
			tooltipTimeout,
			padding,
			setCursorPosition,
			isUnified,
			snapUnifiedColumn,
		]
	);
	const handleOnClick = useCallback(
		(event: React.MouseEvent | React.TouchEvent) => {
			if (events.click) {
				if (!svgRef.current) return;

				// find the nearest polygon to the current mouse position
				const point = getLocalPoint(svgRef.current, event);
				if (!point) return;
				const closest = voronoiLayout.find(point.x - padding.left, point.y - padding.top);
				if (closest) {
					events.click(closest.data, event);
				}
			}
		},
		[voronoiLayout, events, padding.left, padding.top]
	);

	const handleMouseLeave = useCallback(() => {
		// eslint-disable-next-line react-hooks/exhaustive-deps
		tooltipTimeout = window.setTimeout(() => {
			hideTooltip();
			clearUnifiedColumn();
		}, 300);
	}, [hideTooltip, clearUnifiedColumn]);

	return (
		<TransitionProvider data={data} family="line">
			<div
				style={{
					position: 'relative',
					overflowX: overflow as CSSProperties['overflowX'],
				}}
			>
				<svg
					width={chartWidth}
					height={height}
					ref={svgRef}
					style={{
						pointerEvents: tooltip.active ? 'auto' : 'none',
					}}
					{...ariaProps}
				>
					<SeriesPatternDefs
						scope={patternScope}
						seriesStyles={seriesStyles}
						resolveFill={(category) => colorScale(category)}
					/>
					<LeaderLineProvider>
						<Group
							top={padding.top}
							left={padding.left}
							onMouseMove={handleMouseMove}
							onMouseLeave={handleMouseLeave}
							onClick={handleOnClick}
							role="presentation"
						>
							{/* Invisible rect to capture mouse events across the entire chart area.
              Without this, SVG <g> elements only receive events on child elements,
              leaving empty space unresponsive to hover/voronoi detection. */}
							<rect
								width={innerWidth}
								height={innerHeight}
								fill="transparent"
								style={{ pointerEvents: 'all' }}
							/>
							{plotBands.active && (
								<PlotBands
									plotBands={plotBands}
									independentScale={independentScale}
									innerHeight={innerHeight}
								/>
							)}
							<GridRows {...dependentGridProps} />
							<GridColumns {...independentGridProps} />
							<ZeroBaseline
								scale={dependentScale}
								along="x"
								length={innerWidth}
								stroke={dependentAxis.axis.stroke}
								strokeWidth={dependentAxis.axis.strokeWidth}
							/>
							{voronoiConfig.active &&
								voronoiLayout
									.polygons()
									.map((polygon, i) => (
										<VoronoiPolygon
											{...voronoiProps}
											key={`polygon-${i}`}
											polygon={polygon}
											fillOpacity={tooltipData === polygon.data ? 0.1 : 0}
										/>
									))}
							{dependentAxis.active && (
								<g style={{ pointerEvents: 'none' }}>
									<AxisLeft {...dependentAxisProps} />
								</g>
							)}
							{independentAxis.active && (
								<g style={{ pointerEvents: 'none' }}>
									<AxisBottom {...independentAxisProps} top={innerHeight} numTicks={scaledNumTicks} />
								</g>
							)}
							{(labels.autoDeclutter && labels.declutterLeaderLines) ||
							(labels.active && wpEditorFunctions?.labels) ? (
								<LeaderLineUnderlay />
							) : null}
							{/* iterate over each category and render a line for each */}
							{visibleCategories.map((category: string, i: number) => {
								// it's not guaranteed that all categories have the same number of data points
								// so we need to filter out any data points that don't have a value for the current category
								const filteredData = flattenedData.filter((d: FlatData) =>
									hasCategoryValue(d, category)
								);
								const seriesColor = resolveCategoryColor({
									category,
									fallback: colors[dataRender.categories.indexOf(category)],
									dataRender,
								});
								const seriesOpacity = resolveCategoryOpacity({
									category,
									dataRender,
								});
								const pathPaint = resolveLinePathPaint(line, seriesColor, seriesStyles?.[category]);
								const areaPaint = resolveBarPaint(
									{
										fill: seriesColor,
										opacity: 1,
									},
									seriesStyles?.[category]
								);
								const areaFill = resolvePatternFill(areaPaint, category, patternScope);

								// Marker renderer shared by curve mode (where `cx`/`cy` are
								// fed from the AnimatedLinePath shared point-array spring so
								// the marker stays glued to the path — Option A) and the
								// segment / single-point fallback (plain numeric `cx`/`cy`,
								// so the marker springs its own pop/fade entrance).
								// `cx`/`cy` may be a number or a react-spring animated value.
								const renderMarker = (
									d: FlatData,
									j: number,
									// eslint-disable-next-line @typescript-eslint/no-explicit-any
									cx: any,
									// eslint-disable-next-line @typescript-eslint/no-explicit-any
									cy: any,
									entranceDelay = 0,
									entranceDuration: number | undefined = undefined
								) => {
									if (
										!shouldShowLinePoint({
											showPoints: line.showPoints,
											showFirstLastPointsOnly: line.showFirstLastPointsOnly,
											index: j,
											pointCount: filteredData.length,
										})
									) {
										return null;
									}
									const groupValue = getGroupValue(d, dataRender);
									const shapeKey = generateShapeKey(d.x, category, groupValue);
									const customShapeStyles = shapes?.customStyles?.[shapeKey] || {};
									const pointPaint = resolvePointPaint(
										nodes,
										seriesColor,
										seriesStyles?.[category],
										customShapeStyles
									);
									const shapeFill = pointPaint.fill;
									const shapeStroke = pointPaint.stroke;
									const shapeStrokeWidth = pointPaint.strokeWidth;
									const shapeOpacity = (customShapeStyles.opacity ?? 1) * seriesOpacity;
									const pointRadius = resolvePointSize(
										nodes,
										seriesStyles?.[category],
										customShapeStyles
									);
									return (
										<StyledAnimatedCircle
											key={j}
											tabIndex={0}
											r={pointRadius}
											cx={cx}
											cy={cy}
											entranceDelay={entranceDelay}
											entranceDuration={entranceDuration}
											stroke={shapeStroke}
											strokeWidth={shapeStrokeWidth}
											strokeOpacity={pointPaint.strokeOpacity}
											fill={shapeFill}
											opacity={shapeOpacity}
											style={{
												cursor: wpEditorFunctions?.shapes ? 'pointer' : undefined,
												pointerEvents: wpEditorFunctions?.shapes ? 'all' : undefined,
											}}
											onClick={(event: React.MouseEvent) => {
												if (wpEditorFunctions?.shapes?.onClick) {
													wpEditorFunctions.shapes.onClick(
														d,
														category,
														seriesColor,
														event.currentTarget,
														groupValue
													);
												}
											}}
											fillOpacity={
												tooltipData &&
												tooltipVisible &&
												deemphasisActive &&
												tooltipData.category !== category
													? tooltip.deemphasizeOpacity
													: (pointPaint.fillOpacity ?? 1)
											}
											onBlur={() => {
												tooltipTimeout = window.setTimeout(() => {
													hideTooltip();
												}, 300);
											}}
											onFocus={() => {
												if (tooltipTimeout) clearTimeout(tooltipTimeout);
												const { body: _focusTip, header: _focusHdr } = getCustomTooltip(
													d,
													category
												);
												showTooltip({
													tooltipLeft: independentScale(getIndependentValue(d)),
													tooltipTop: dependentScale(d[category]),
													tooltipData: {
														...d,
														y: d[category],
														category,
														color: seriesColor,
														tooltip: _focusTip,
														tooltipHeader: _focusHdr,
													},
												});
											}}
										/>
									);
								};

								return (
									<g key={`line-group-${i}`}>
										{line.showArea && (
											<AnimatedArea
												key={`area-${i}`}
												points={filteredData.map((d: FlatData) => ({
													x: independentScale(getIndependentValue(d)) ?? 0,
													y0: areaBaseline,
													y1: dependentScale(d[category]) ?? 0,
												}))}
												strokeWidth={0}
												fill={areaFill}
												fillOpacity={line.areaFillOpacity * seriesOpacity}
												opacity={areaPaint.opacity}
												curve={Curve[interpolation]}
												style={{
													cursor: wpEditorFunctions?.line ? 'pointer' : undefined,
													pointerEvents: wpEditorFunctions?.line ? 'all' : 'none',
												}}
												onClick={(event: React.MouseEvent<SVGPathElement>) => {
													wpEditorFunctions?.line?.onClick?.(event.currentTarget);
												}}
											/>
										)}
										{/* Line rendering: single curved LinePath when no segment styles,
								    individual straight segments when segment styles exist */}
										{filteredData.length > 1 &&
											(isSegmentMode ? (
												/* --- Segment mode: straight segments with per-segment customization --- */
												filteredData
													.slice(0, -1)
													.map((startPoint: FlatData, segIdx: number) => {
														const endPoint = filteredData[segIdx + 1];
														const segmentKey = generateSegmentKey(
															startPoint.x,
															endPoint.x,
															category
														);
														const hoverKey = `${i}-${segIdx}`;

														// Get custom segment styles
														const customSegmentStyles =
															shapes?.segmentStyles?.[segmentKey] || {};

														// Calculate coordinates
														const x1 = independentScale(getIndependentValue(startPoint));
														const y1 = dependentScale(startPoint[category]);
														const x2 = independentScale(getIndependentValue(endPoint));
														const y2 = dependentScale(endPoint[category]);

														// Skip if coordinates are invalid
														if (
															x1 === undefined ||
															y1 === undefined ||
															x2 === undefined ||
															y2 === undefined
														) {
															return null;
														}

														// Determine if this segment is hovered (editor mode only)
														const isHovered =
															wpEditorFunctions?.segments && hoveredSegment === hoverKey;

														const segmentPaint = resolveSegmentPaint(
															customSegmentStyles,
															{
																stroke: seriesColor,
																strokeWidth: line.strokeWidth,
																opacity: 1,
																strokeDasharray: line.strokeDasharray || undefined,
															},
															seriesStyles?.[category]
														);

														// Tooltip deemphasis
														const isDeemphasized =
															tooltipData &&
															tooltipVisible &&
															deemphasisActive &&
															tooltipData.category !== category;

														// Hover highlight styling
														const displayStrokeWidth = isHovered
															? (segmentPaint.strokeWidth ?? 0) + 2
															: tooltipData &&
																  tooltipVisible &&
																  deemphasisActive &&
																  tooltipData.category === category
																? (segmentPaint.strokeWidth ?? 0) + 1
																: segmentPaint.strokeWidth;

														// Generate path d attribute for the segment
														const pathD = `M ${x1} ${y1} L ${x2} ${y2}`;

														return (
															<g key={`segment-${i}-${segIdx}`}>
																{/* Invisible hit area for easier clicking (editor mode only) */}
																{wpEditorFunctions?.segments && (
																	<path
																		d={pathD}
																		stroke="transparent"
																		strokeWidth={16}
																		fill="none"
																		style={{
																			cursor: 'pointer',
																			pointerEvents: 'all',
																		}}
																		onMouseEnter={() => setHoveredSegment(hoverKey)}
																		onMouseLeave={() => setHoveredSegment(null)}
																		onClick={(event: React.MouseEvent) => {
																			wpEditorFunctions.segments.onClick(
																				startPoint,
																				endPoint,
																				category,
																				seriesColor,
																				event.currentTarget
																			);
																		}}
																	/>
																)}
																{/* Visible segment path */}
																<path
																	d={pathD}
																	stroke={isHovered ? '#007cba' : segmentPaint.stroke}
																	strokeWidth={displayStrokeWidth}
																	strokeOpacity={
																		isDeemphasized
																			? tooltip.deemphasizeOpacity
																			: segmentPaint.strokeOpacity
																	}
																	opacity={
																		(segmentPaint.opacity ?? 1) * seriesOpacity
																	}
																	strokeDasharray={segmentPaint.strokeDasharray}
																	fill="none"
																	strokeLinecap="round"
																	strokeLinejoin="round"
																	style={{
																		pointerEvents: 'none',
																		transition: wpEditorFunctions?.segments
																			? 'stroke 0.15s ease, stroke-width 0.15s ease'
																			: undefined,
																	}}
																/>
															</g>
														);
													})
											) : (
												/* --- Curve mode: single AnimatedLinePath respecting interpolation setting.
										   Owns the shared point-array spring; markers (showPoints) are rendered
										   via the render-prop and glued to the path (Option A). --- */
												<AnimatedLinePath
													key={`line-path-${i}`}
													points={filteredData.map((d: FlatData) => ({
														x: independentScale(getIndependentValue(d)) ?? 0,
														y: dependentScale(d[category]) ?? 0,
													}))}
													stroke={pathPaint.stroke ?? seriesColor}
													strokeWidth={pathPaint.strokeWidth}
													strokeDasharray={pathPaint.strokeDasharray}
													strokeOpacity={
														tooltipData &&
														tooltipVisible &&
														deemphasisActive &&
														tooltipData.category !== category
															? tooltip.deemphasizeOpacity
															: pathPaint.strokeOpacity
													}
													opacity={(pathPaint.opacity ?? 1) * seriesOpacity}
													strokeLinejoin="round"
													curve={Curve[interpolation]}
													style={{
														cursor: wpEditorFunctions?.line ? 'pointer' : undefined,
														pointerEvents: wpEditorFunctions?.line ? 'all' : 'none',
													}}
													onClick={(event: React.MouseEvent<SVGPathElement>) => {
														wpEditorFunctions?.line?.onClick?.(event.currentTarget);
													}}
												>
													{(glide) =>
														line.showPoints
															? filteredData.map((d: FlatData, j: number) => {
																	const { cx, cy } = glide.pointAt(j);
																	return renderMarker(
																		d,
																		j,
																		cx,
																		cy,
																		glide.entranceDelay,
																		glide.entranceDuration
																	);
																})
															: null
													}
												</AnimatedLinePath>
											))}
										{/* Markers for segment mode / single-point series (no host
								    line spring to glue to — own pop/fade entrance). Curve-mode
								    markers are rendered inside AnimatedLinePath above. */}
										{line.showPoints &&
											(isSegmentMode || filteredData.length <= 1) &&
											filteredData?.map((d: FlatData, j: number) =>
												renderMarker(
													d,
													j,
													independentScale(getIndependentValue(d)),
													dependentScale(d[category])
												)
											)}
										{labels.active &&
											!wpEditorFunctions?.labels &&
											filteredData?.map((d: FlatData, j: number) => {
												if (omittedCategories.has(category)) {
													return null;
												}
												if (!isLabelVisible(d, category)) {
													return null;
												}

												const { content: labelContent, defaultLabel } = getLineLabelContent(
													d,
													category,
													j,
													filteredData.length,
													labels
												);

												if (!labelContent) return null;

												const labelId = buildLineChartLabelId(i, category, d, j);

												return renderLineChartLabel(`line-group-${j}-label`, AnimatedLabel, {
													anchorX: independentScale(getIndependentValue(d)),
													anchorY: dependentScale(d[category]),
													labelId,
													dataPoint: d,
													category,
													defaultLabel,
													labelContent,
													seriesColor,
													pointIndex: j,
													pointCount: filteredData.length,
												});
											})}
										{/* Point mode only. This sits inside the per-category map, so
										    in unified mode N series would each draw the same pair of
										    circles; `<Crosshair>` draws them once instead. */}
										{!isUnified && tooltipData && tooltipVisible && (
											<g>
												<Circle
													cx={tooltipLeft}
													cy={tooltipTop}
													r={nodes.pointSize + 2}
													fill={resolveCategoryColor({
														category: tooltipData.category || '',
														fallback: colorScale(tooltipData.category || ''),
														dataRender,
													})}
													fillOpacity={line.showPoints ? 0.1 : 1}
													stroke={resolveCategoryColor({
														category: tooltipData.category || '',
														fallback: colorScale(tooltipData.category || ''),
														dataRender,
													})}
													strokeOpacity={0.1}
													strokeWidth={2}
													pointerEvents="none"
												/>
												<Circle
													cx={tooltipLeft}
													cy={tooltipTop}
													r={nodes.pointSize + 1}
													fill="transparent"
													stroke="white"
													strokeWidth={2}
													pointerEvents="none"
												/>
											</g>
										)}
									</g>
								);
							})}
							{/* After the series so the rule and nodes sit above the lines. */}
							{isUnified && activeColumn && tooltipVisible && (
								<Crosshair column={activeColumn} nodeRadius={nodes.pointSize} />
							)}
						</Group>
						{annotationsVisible && (
							<AnnotationsLayer
								config={annotations}
								width={chartWidth}
								height={height}
								layout={layout}
								chartWidth={chartWidth}
							/>
						)}
						{drawings?.active && !wpEditorFunctions && (
							<DrawingsLayer
								config={drawings}
								width={chartWidth}
								height={height}
								layout={layout}
								chartWidth={chartWidth}
							/>
						)}
						{/* Render draggable labels outside main Group to avoid event capture */}
						{labels.active && wpEditorFunctions?.labels && (
							<Group top={padding.top} left={padding.left}>
								{visibleCategories.map((category: string, i: number) => {
									const filteredData = flattenedData.filter((d: FlatData) =>
										hasCategoryValue(d, category)
									);
									const seriesColor = resolveCategoryColor({
										category,
										fallback: colors[dataRender.categories.indexOf(category)],
										dataRender,
									});
									return filteredData?.map((d: FlatData, j: number) => {
										if (omittedCategories.has(category)) {
											return null;
										}
										const { content: labelContent, defaultLabel } = getLineLabelContent(
											d,
											category,
											j,
											filteredData.length,
											labels
										);

										if (!labelContent) return null;

										const labelId = buildLineChartLabelId(i, category, d, j);

										return renderLineChartLabel(`draggable-line-label-${i}-${j}`, DraggableLabel, {
											anchorX: independentScale(getIndependentValue(d)),
											anchorY: dependentScale(d[category]),
											labelId,
											dataPoint: d,
											category,
											defaultLabel,
											labelContent,
											seriesColor,
											pointIndex: j,
											pointCount: filteredData.length,
										});
									});
								})}
							</Group>
						)}
						{isDirectLegend && (
							<DirectSeriesLegendLabels
								inputs={directSeriesDeclutterInputs}
								offsets={directSeriesOffsets}
								legend={legend}
								colors={colors}
								dataRender={dataRender}
								padding={padding}
								chartInnerWidth={innerWidth}
								chartInnerHeight={innerHeight}
								labelScales={labelScales}
							/>
						)}
					</LeaderLineProvider>
				</svg>
				{legend.active && legend.variation !== 'direct' && (
					<StyledLegend legend={legend} layoutWidth={width} chartWidth={chartWidth}>
						<LegendOrdinal
							{...legendProps}
							scale={scaleOrdinal<string, string>({
								domain: dataRender.categories,
								range: colors,
							})}
							domain={legend.categories.length > 0 ? legend.categories : colorScale.domain()}
						>
							{(legendLabels) => (
								<ClickableLegend
									labels={legendLabels}
									shape={legend.markerStyle}
									fill={(label) =>
										resolveCategoryColor({
											category: label.datum,
											fallback: colorScale(label.datum),
											dataRender,
										})
									}
									shapeStyle={(label) =>
										legendCategoryShapeStyle(label, dataRender, legendProps.shapeStyle)
									}
									direction={legend.orientation}
									legendLabelProps={legendProps.legendLabelProps}
								/>
							)}
						</LegendOrdinal>
					</StyledLegend>
				)}
				{isUnified && activeColumn && tooltipVisible && (
					<StyledTooltip
						top={cursorPosition?.y ?? 0}
						left={activeColumn.px + padding.left}
						tooltip={tooltip}
						anchorX={activeColumn.px + padding.left}
						cursorY={cursorPosition?.y}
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
									{/* The x value in both branches of
									    `headerValue`: with every series in the box
									    there is no one category to name. */}
									<strong>
										{getTooltipHeaderFormat(
											{
												x: activeColumn.xValue,
												category: activeColumn.xValue,
											},
											tooltip
										)}
									</strong>
								</div>
							)}
						</>
						<UnifiedTooltipRows column={activeColumn} tooltip={tooltip} dataRender={dataRender} />
					</StyledTooltip>
				)}
				{!isUnified && tooltipOpen && tooltipData && tooltipVisible && (
					<StyledTooltip
						top={tooltipTop}
						left={tooltipLeft}
						tooltip={tooltip}
						cursorX={cursorPosition?.x}
						cursorY={cursorPosition?.y}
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
										{tooltipData.tooltipHeader
											? tooltipData.tooltipHeader
											: getTooltipHeaderFormat(
													{
														x: getIndependentValue(tooltipData),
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
								__html: tooltipData.tooltip
									? tooltipData.tooltip
									: getTooltipFormat(
											{
												x: getIndependentValue(tooltipData),
												y: getDependentValue(tooltipData),
												category: tooltipData.category,
												color: resolveCategoryColor({
													category: tooltipData.category || '',
													fallback: colorScale(tooltipData.category || ''),
													dataRender,
												}),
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
		</TransitionProvider>
	);
};

export default Line;
