/* eslint-disable max-lines-per-function */
import { CSSProperties, RefObject, useCallback, useContext, useMemo, useRef } from 'react';

import type {
	BaseConfig,
	FlatData,
	MosaicColumn,
	MosaicSegment,
	SeriesMaskView,
	Size,
	TableData,
} from '@prc/charting-utilities';
import {
	DataContext,
	INERT_SERIES_MASK,
	computeMosaicRects,
	generateElementKey,
	getChartDimensions,
	getCustomLabel,
	getCustomLabelText,
	getCustomTooltip,
	getFlattenedData,
	getLinearValueDataExtent,
	getLabelFill,
	getLabelFormat,
	getLocalPoint,
	getSharedProps,
	getTooltipFormat,
	getTooltipHeaderFormat,
	hasExplicitAxisDomain,
	legendCategoryShapeStyle,
	resolveCategoryColor,
	resolveCategoryOpacity,
	resolveLabelCutoff,
	resolveLinearScaleDomain,
	resolvePatternFill,
	resolveScaleNice,
	resolveShapePaint,
	useDismissTooltipOnSeriesMask,
	useSize,
} from '@prc/charting-utilities';
import {
	AnnotationsLayer,
	ClickableLegend,
	ClickableTicks,
	DrawingsLayer,
	SeriesPatternDefs,
	StyledLegend,
	StyledTooltip,
	useSeriesPatternScope,
} from '../overlays';
import { DraggableLabel } from '../labels';

import { AxisBottom, AxisLeft } from '@visx/axis';
import { Group } from '@visx/group';
import { LegendOrdinal } from '@visx/legend';
import { GridColumns, GridRows } from '@visx/grid';
import { scaleLinear, scaleOrdinal } from '@visx/scale';
import { useTooltip } from '@visx/tooltip';
import { ascending, descending } from 'd3-array';

type MarimekkoTooltipData = {
	column: MosaicColumn;
	segment: MosaicSegment;
	tooltip: string | null;
	tooltipHeader: string | null;
};

const Marimekko = () => {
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
		layout,
		colors,
		dataRender,
		labels,
		legend,
		tooltip,
		shapes,
		seriesStyles,
		independentAxis,
		dependentAxis,
		annotations,
		drawings,
		marimekko: marimekkoConfig,
		bar,
	} = config;
	const seriesMaskView = seriesMask ?? INERT_SERIES_MASK;
	const visibleSeries = seriesMaskView.filterKeys(dataRender.categories) as string[];

	const { width, height, parentClass, padding } = layout;
	const svgRef = useRef<SVGSVGElement>(null);
	const size: Size = useSize(parentClass, svgRef as RefObject<SVGSVGElement>);
	const { chartWidth, innerWidth, innerHeight, overflow } = getChartDimensions(size, layout);
	const isMobileTooltip = size.windowWidth ? size.windowWidth < layout.mobileBreakpoint : false;

	const { sortKey, sortOrder } = dataRender;
	const flattenedData = useMemo(() => {
		const rows = [...getFlattenedData(data)];
		if (sortOrder === 'ascending') {
			rows.sort((a: FlatData, b: FlatData) => ascending(a[sortKey], b[sortKey]));
		}
		if (sortOrder === 'descending') {
			rows.sort((a: FlatData, b: FlatData) => descending(a[sortKey], b[sortKey]));
		}
		return rows;
	}, [data, sortKey, sortOrder]);

	const colorScale = useMemo(
		() => scaleOrdinal<string, string>({ domain: dataRender.categories, range: colors }),
		[dataRender.categories, colors]
	);

	const isValueMode = marimekkoConfig.stackMode === 'value';
	const isHorizontal = layout.orientation === 'horizontal';
	// Percent mode: heights are shares of the column, so the axis is 0-100%.
	// Value mode: one shared scale from zero up to the tallest column total.
	const dependentScale = useMemo(() => {
		const valueRange: [number, number] = isHorizontal ? [0, innerWidth] : [innerHeight, 0];
		if (!isValueMode) {
			return scaleLinear<number>({ domain: [0, 100], range: valueRange });
		}
		const [, max] = resolveLinearScaleDomain(
			dependentAxis.domain,
			// Full series list: a temporary hide must not move the axis.
			getLinearValueDataExtent(flattenedData, dataRender.categories, { stacked: true })
		);
		return scaleLinear<number>({
			domain: [0, max],
			range: valueRange,
			nice: resolveScaleNice(dependentAxis.nice, hasExplicitAxisDomain(dependentAxis.domain)),
		});
	}, [
		isValueMode,
		isHorizontal,
		innerWidth,
		innerHeight,
		dependentAxis.domain,
		dependentAxis.nice,
		flattenedData,
		dataRender.categories,
	]);

	const { columns } = useMemo(
		() =>
			computeMosaicRects({
				rows: flattenedData,
				seriesKeys: visibleSeries,
				getColumnKey: (row: FlatData) => String(row[dataRender.x]),
				widthKey: marimekkoConfig.widthKey,
				width: innerWidth,
				height: innerHeight,
				columnGap: marimekkoConfig.columnGap,
				segmentGap: marimekkoConfig.segmentGap,
				stackMode: marimekkoConfig.stackMode,
				orientation: isHorizontal ? 'horizontal' : 'vertical',
				valueMax: dependentScale.domain()[1],
			}),
		[
			flattenedData,
			visibleSeries,
			dataRender.x,
			marimekkoConfig.widthKey,
			marimekkoConfig.columnGap,
			marimekkoConfig.segmentGap,
			marimekkoConfig.stackMode,
			isHorizontal,
			dependentScale,
			innerWidth,
			innerHeight,
		]
	);

	// Ticks sit on column centres, but the axis line must span the whole mosaic.
	// The axis draws its line from the scale's range, so report the plot edges.
	const independentScale = useMemo(() => {
		const centers = scaleOrdinal<string, number>({
			domain: columns.map((column) => column.key),
			range: columns.map((column) => column.center),
		});
		return Object.assign((key: string) => centers(key), centers, {
			range: () => [0, isHorizontal ? innerHeight : innerWidth],
			copy: () => centers.copy(),
		}) as typeof centers;
	}, [columns, innerWidth, innerHeight, isHorizontal]);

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
		ariaProps,
		legendProps,
		tooltipVisible,
		labelProps,
		annotationsVisible,
		independentAxisProps,
		dependentAxisProps,
		dependentGridProps,
	} = useMemo(
		() =>
			getSharedProps({
				chartType: 'marimekko chart',
				config,
				data: flattenedData,
				size,
				tableData,
				independentScale,
				dependentScale,
				independentTicksComponent,
				dependentTicksComponent,
			}),
		[
			config,
			flattenedData,
			size,
			tableData,
			independentScale,
			dependentScale,
			independentTicksComponent,
			dependentTicksComponent,
		]
	);

	const {
		tooltipOpen,
		tooltipLeft = 0,
		tooltipTop = 0,
		tooltipData,
		hideTooltip,
		showTooltip,
	} = useTooltip<MarimekkoTooltipData>();
	useDismissTooltipOnSeriesMask(seriesMaskView, hideTooltip);
	let tooltipTimeout: number;

	const isDeemphasized = (column: MosaicColumn, segment: MosaicSegment) =>
		!!tooltipData &&
		tooltipVisible &&
		tooltip.deemphasizeSiblings &&
		(tooltipData.column.key !== column.key || tooltipData.segment.seriesKey !== segment.seriesKey);

	const openTooltip = (column: MosaicColumn, segment: MosaicSegment, top: number, left: number) => {
		const { body, header } = getCustomTooltip(column.row, segment.seriesKey);
		showTooltip({
			tooltipData: { column, segment, tooltip: body, tooltipHeader: header },
			tooltipTop: top,
			tooltipLeft: left,
		});
	};

	const getPaint = (column: MosaicColumn, segment: MosaicSegment) => {
		const defaultColor = resolveCategoryColor({
			category: segment.seriesKey,
			fallback: colorScale(segment.seriesKey),
			dataRender,
		});
		const paint = resolveShapePaint(
			shapes?.customStyles?.[generateElementKey(column.row.x, segment.seriesKey)],
			{
				fill: defaultColor,
				stroke: bar?.hasRectStroke ? bar.rectStrokeColor || '#ffffff' : undefined,
				strokeWidth: bar?.hasRectStroke ? (bar.rectStrokeWidth ?? 1) : 0,
				opacity: 1,
			},
			seriesStyles?.[segment.seriesKey]
		);
		return { defaultColor, paint };
	};

	const renderLabel = (column: MosaicColumn, segment: MosaicSegment) => {
		if (segment.value <= resolveLabelCutoff(labels)) {
			return null;
		}
		const { defaultColor, paint } = getPaint(column, segment);
		const customLabel =
			getCustomLabelText(column.row, segment.seriesKey) || getCustomLabel(column.row, segment.seriesKey);
		const defaultLabel = customLabel || getLabelFormat(segment.value, segment.seriesKey, labels, null);
		return (
			<DraggableLabel
				{...labelProps}
				key={`label-${column.key}-${segment.seriesKey}`}
				x={segment.x + segment.width / 2}
				y={segment.y + segment.height / 2}
				dataPoint={column.row}
				category={segment.seriesKey}
				seriesKey={segment.seriesKey}
				defaultDx={labels.labelPositionDX || 0}
				defaultDy={labels.labelPositionDY || 0}
				chartInnerWidth={innerWidth}
				chartInnerHeight={innerHeight}
				defaultLabel={defaultLabel}
				maxWidth={Math.max(24, segment.width - 8)}
				fill={getLabelFill({
					labelColor: labels.color,
					seriesColor: defaultColor,
					backgroundHex: paint.fill ?? defaultColor,
				})}
				fillOpacity={isDeemphasized(column, segment) ? tooltip.deemphasizeOpacity : 1}
				textAnchor="middle"
				dominantBaseline="middle"
			>
				{defaultLabel}
			</DraggableLabel>
		);
	};

	return (
		<div style={{ position: 'relative', overflow: overflow as CSSProperties['overflowX'] }}>
			<svg
				width={chartWidth}
				height={height}
				ref={svgRef}
				{...ariaProps}
				style={{ pointerEvents: tooltip.active ? 'auto' : 'none' }}
			>
				<SeriesPatternDefs
					scope={patternScope}
					seriesStyles={seriesStyles}
					resolveFill={(seriesKey) => colorScale(seriesKey)}
				/>
				<Group top={padding.top} left={padding.left} role="presentation">
					{dependentAxis.active &&
						(isHorizontal ? <GridColumns {...dependentGridProps} /> : <GridRows {...dependentGridProps} />)}
					{columns.map((column) =>
						column.segments.map((segment) => {
							const { defaultColor, paint } = getPaint(column, segment);
							const categoryOpacity = resolveCategoryOpacity({ category: segment.seriesKey, dataRender });

							return (
								<g key={`${column.key}::${segment.seriesKey}`}>
									<rect
										x={segment.x}
										y={segment.y}
										width={segment.width}
										height={segment.height}
										fill={resolvePatternFill(paint, segment.seriesKey, patternScope)}
										fillOpacity={
											isDeemphasized(column, segment)
												? tooltip.deemphasizeOpacity
												: (paint.opacity ?? 1) * categoryOpacity
										}
										stroke={paint.stroke}
										strokeWidth={paint.strokeWidth}
										tabIndex={0}
										role="img"
										aria-label={`${column.key}, ${segment.seriesKey}: ${segment.value}`}
										style={{
											cursor: wpEditorFunctions?.shapes ? 'pointer' : 'default',
											pointerEvents: wpEditorFunctions?.shapes ? 'all' : undefined,
											transition: 'fill-opacity 0.15s ease-out',
										}}
										onClick={(event: React.MouseEvent) => {
											wpEditorFunctions?.shapes?.onClick?.(
												column.row,
												segment.seriesKey,
												defaultColor,
												event.currentTarget,
												null
											);
										}}
										onMouseLeave={() => {
											tooltipTimeout = window.setTimeout(() => hideTooltip(), 300);
										}}
										onMouseMove={(event: React.MouseEvent) => {
											if (tooltipTimeout) clearTimeout(tooltipTimeout);
											if (!svgRef.current) return;
											const point = getLocalPoint(svgRef.current, event) || { x: 0, y: 0 };
											openTooltip(column, segment, point.y, point.x);
										}}
										onBlur={() => {
											tooltipTimeout = window.setTimeout(() => hideTooltip(), 300);
										}}
										onFocus={() => {
											if (tooltipTimeout) clearTimeout(tooltipTimeout);
											openTooltip(
												column,
												segment,
												padding.top + segment.y + segment.height / 2,
												padding.left + segment.x + segment.width / 2
											);
										}}
									/>
									{labels.active && !wpEditorFunctions?.labels && renderLabel(column, segment)}
								</g>
							);
						})
					)}
					{independentAxis.active &&
						(isHorizontal ? (
							<AxisLeft {...independentAxisProps} />
						) : (
							<AxisBottom {...independentAxisProps} top={innerHeight} />
						))}
					{dependentAxis.active &&
						(isHorizontal ? (
							<AxisBottom {...dependentAxisProps} top={innerHeight} />
						) : (
							<AxisLeft {...dependentAxisProps} />
						))}
				</Group>
				{labels.active && wpEditorFunctions?.labels && (
					<Group top={padding.top} left={padding.left}>
						{columns.map((column) => column.segments.map((segment) => renderLabel(column, segment)))}
					</Group>
				)}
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
			</svg>
			{legend.active && (
				<StyledLegend legend={legend} layoutWidth={width} chartWidth={chartWidth}>
					<LegendOrdinal
						{...legendProps}
						scale={colorScale}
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
							<div style={{ marginBottom: '10px' }}>
								<strong>
									{tooltipData.tooltipHeader ||
										getTooltipHeaderFormat(
											{ x: tooltipData.column.key, category: tooltipData.segment.seriesKey },
											tooltip
										)}
								</strong>
							</div>
						)}
					</>
					<div
						dangerouslySetInnerHTML={{
							__html:
								tooltipData.tooltip ||
								getTooltipFormat(
									{
										x: tooltipData.column.key,
										y: tooltipData.segment.value,
										category: tooltipData.segment.seriesKey,
										color: colorScale(tooltipData.segment.seriesKey),
										data: tooltipData.column.row,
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

export default Marimekko;
