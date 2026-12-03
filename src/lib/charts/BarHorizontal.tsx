// REACT
import { RefObject, useCallback, useContext, useMemo, useRef } from 'react';

// @prc/charting-utilities
import {
	DataContext,
	generateElementKey,
	barFillForLabelContrast,
	getBarLabelFill,
	getChartDimensions,
	getCustomLabel,
	getCustomLabelText,
	getCustomTooltip,
	getFlattenedData,
	getGroupedData,
	createGroupBandScale,
	linearBarSpan,
	getGroupPositioningHorizontal,
	getGroupValue,
	getLabelFormat,
	getLocalPoint,
	getSharedProps,
	getTooltipFormat,
	getTooltipHeaderFormat,
	positionBarLabel,
	resolveCategoryColor,
	resolveCategoryOpacity,
	resolveBarPaint,
	resolvePatternFill,
	legendCategoryShapeStyle,
	resolveLabelCutoff,
	scaleAxisNumTicks,
	useSize,
	getLinearValueDataExtent,
	hasExplicitAxisDomain,
	INERT_SERIES_MASK,
	resolveLinearScaleDomain,
	resolveScaleNice,
	useDismissTooltipOnSeriesMask,
} from '@prc/charting-utilities';

// TYPES
import type { BaseConfig, FlatData, GroupedData, SeriesMaskView, Size, TableData } from '@prc/charting-utilities';

// VISX
import { AxisBottom, AxisLeft } from '@visx/axis';
import { GridColumns, GridRows } from '@visx/grid';
import { Group } from '@visx/group';
import { LegendOrdinal } from '@visx/legend';
import { scaleBand, scaleLinear, scaleOrdinal } from '@visx/scale';
import { BarGroupHorizontal } from '@visx/shape';
import { useTooltip } from '@visx/tooltip';

// OTHER LIBRARIES

// COMPONENTS
import { DiffColumn } from './DiffColumn';
import { buildNetValueItemsHorizontalGrouped, NetValueLabels } from '../labels/NetValueLabels';
import {
	AnnotationsLayer,
	DrawingsLayer,
	BreakLine,
	ClickableLegend,
	ClickableTicks,
	SeriesPatternDefs,
	useSeriesPatternScope,
	StyledLegend,
	StyledTooltip,
	ZeroBaseline,
} from '../overlays';
import { AnimatedBar, AnimatedBarLabel, TransitionProvider } from '../animation';

const BarHorizontal = () => {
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
		layout,
		colors,
		dataRender,
		tooltip,
		labels,
		shapes,
		legend,
		bar: barConfig,
		diffColumn,
		netValues,
		events,
		annotations,
		drawings,
		seriesStyles,
	} = config;
	const patternScope = useSeriesPatternScope();
	const seriesMaskView = seriesMask ?? INERT_SERIES_MASK;
	const visibleCategories = seriesMaskView.filterKeys(dataRender.categories) as string[];
	const plotDataRender =
		visibleCategories === dataRender.categories ? dataRender : { ...dataRender, categories: visibleCategories };
	// SIZE AND LAYOUT
	const { width, height, parentClass, padding } = layout;
	const svgRef = useRef<SVGSVGElement>(null);
	const size: Size = useSize(parentClass, svgRef as RefObject<SVGSVGElement>);
	const { chartWidth, innerWidth, innerHeight, overflow } = getChartDimensions(size, layout, diffColumn);
	const labelCutoff = resolveLabelCutoff(labels, size.width, width);
	const isMobileTooltip = size.windowWidth ? size.windowWidth < layout.mobileBreakpoint : false;
	const scaledNumTicks = useMemo(
		() => scaleAxisNumTicks(dependentAxis.tickCount || 5, chartWidth, width),
		[dependentAxis.tickCount, chartWidth, width]
	);

	// DATA PROCESSING
	const flattenedData = getFlattenedData(data);

	// DATA ACCESSORS
	const getIndependentValue = useCallback((d: FlatData) => d[dataRender.x].toString(), [dataRender.x]);

	// GROUP BREAKS PROCESSING
	const groupedData: GroupedData[] = useMemo(
		() => getGroupedData(flattenedData, dataRender),
		[flattenedData, dataRender]
	);

	// SCALES
	const independentScale = useMemo(() => {
		const allValues = groupedData.flatMap((group) => group.data.map(getIndependentValue));
		return scaleBand<string>({
			domain: allValues,
			range: [0, innerHeight],
			padding: barConfig.barGroupPadding,
		});
	}, [groupedData, getIndependentValue, innerHeight, barConfig.barGroupPadding]);

	// GROUP POSITIONING - Calculate actualContentHeight
	const { groupPositioning, actualContentHeight } = useMemo(
		() => getGroupPositioningHorizontal(groupedData, dataRender, independentScale, innerHeight),
		[groupedData, dataRender, independentScale, innerHeight]
	);

	// Domain stays the full series list so a hidden series keeps its slot
	// and the remaining bars do not grow.
	const keyScale = useMemo(
		() =>
			scaleBand<string>({
				domain: dataRender.categories,
				padding: barConfig.barPadding,
			}),
		[dataRender.categories, barConfig.barPadding]
	);
	const dependentScale = useMemo(
		() =>
			scaleLinear({
				// Null/auto domains fall back to the data extent; visx would
				// otherwise silently keep d3's default [0, 1].
				domain: resolveLinearScaleDomain(
					dependentAxis.domain,
					// Full series list: a temporary hide must not move the axis.
					getLinearValueDataExtent(flattenedData, dataRender.categories)
				),
				range: [0, innerWidth],
				nice: resolveScaleNice(dependentAxis.nice, hasExplicitAxisDomain(dependentAxis.domain)),
			}),
		[innerWidth, dependentAxis.domain, dependentAxis.nice, flattenedData, dataRender.categories]
	);
	const colorScale = useMemo(
		() =>
			scaleOrdinal<string, string>({
				domain: dataRender.categories,
				range: colors,
			}),
		[dataRender.categories, colors]
	);
	const getSeriesColor = useCallback(
		(category: string, baseColor: string, rowHighlighted?: boolean) => {
			if (rowHighlighted) {
				return dataRender.isHighlightedColor;
			}

			return resolveCategoryColor({
				category,
				fallback: baseColor,
				dataRender,
			});
		},
		[dataRender]
	);
	const getSeriesOpacity = useCallback(
		(category: string, rowHighlighted?: boolean) => {
			if (rowHighlighted) {
				return 1;
			}

			return resolveCategoryOpacity({
				category,
				dataRender,
			});
		},
		[dataRender]
	);
	dependentScale.rangeRound([0, innerWidth]);
	independentScale.rangeRound([0, innerHeight]);
	keyScale.rangeRound([0, independentScale.bandwidth()]);

	// GET SHARED LAYOUT PROPS
	// For shared props, we use the first group's data (or flattened if no grouping)
	const sharedPropsData = useMemo(() => (groupedData.length > 0 ? groupedData[0].data : []), [groupedData]);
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
		ariaProps,
		legendProps,
		tooltipVisible,
		annotationsVisible,
		labelProps,
	} = useMemo(
		() =>
			getSharedProps({
				chartType: 'horizontal bar chart',
				config,
				data: sharedPropsData,
				size,
				tableData,
				dependentScale,
				independentScale,
				actualContentHeight,
				independentTicksComponent,
				dependentTicksComponent,
			}),
		[
			config,
			sharedPropsData,
			size,
			tableData,
			dependentScale,
			independentScale,
			actualContentHeight,
			independentTicksComponent,
			dependentTicksComponent,
		]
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
	useDismissTooltipOnSeriesMask(seriesMaskView, hideTooltip);
	let tooltipTimeout: number;

	return (
		<TransitionProvider data={data} family="bar">
			<div
				style={{
					position: 'relative',
					...(overflow === 'scroll' ? { overflowX: 'scroll' as const } : {}),
				}}
			>
				<svg
					width={chartWidth}
					height={dataRender.groupBreaksActive ? actualContentHeight + padding.top + padding.bottom : height}
					ref={svgRef}
					style={{ pointerEvents: tooltip.active ? 'auto' : 'none' }}
					onClick={(event) => {
						events?.click?.(null, event);
					}}
					{...ariaProps}
				>
					<SeriesPatternDefs
						seriesStyles={seriesStyles}
						resolveFill={(category) => colorScale(category)}
						scope={patternScope}
					/>
					<Group top={padding.top} left={padding.left} role="presentation">
						<GridColumns {...dependentGridProps} />

						{/* Render grouped bar charts with breaks */}
						{groupPositioning.map((groupPos, groupIndex) => {
							const { group, data: groupData, startY, height: groupHeight, breakHeight } = groupPos;

							// Create scales for this group:
							// - groupScale: for positioning bars relative to the group's startY
							// - gridScale: for grid lines within the group (range starts at 0)
							const groupScale = createGroupBandScale(
								groupData.map(getIndependentValue),
								[0, groupHeight],
								barConfig.barGroupPadding
							);

							const gridScale = createGroupBandScale(
								groupData.map(getIndependentValue),
								[0, groupHeight],
								barConfig.barGroupPadding
							);

							return (
								<Group key={`group-${groupIndex}-${group}`}>
									{/* Render grid rows for this group - wrapped in Group for positioning */}
									<Group top={startY}>
										<GridRows
											scale={gridScale}
											width={innerWidth}
											stroke={independentGridProps.stroke}
											strokeWidth={independentGridProps.strokeWidth}
											strokeOpacity={independentGridProps.strokeOpacity}
											strokeDasharray={independentGridProps.strokeDasharray}
											numTicks={groupData.length}
										/>
									</Group>

									<Group top={startY}>
										<BarGroupHorizontal
											data={groupData}
											keys={visibleCategories}
											height={groupHeight}
											width={innerWidth}
											y0={getIndependentValue}
											y0Scale={groupScale}
											y1Scale={keyScale}
											xScale={dependentScale}
											color={colorScale}
										>
											{(barGroups) => {
												return barGroups.map((barGroup, i) => {
													const independentValue = groupData.map(getIndependentValue)[i];
													return (
														<Group
															key={`bar-group-horizontal-${groupIndex}-${barGroup.index}-${barGroup.y0}`}
															top={barGroup.y0}
														>
															{barGroup.bars.map((bar) => {
																// check if there are custom labels or tooltips in the data model
																const customLabelText = getCustomLabelText(
																	groupData[i],
																	bar.key
																);
																const customLabel =
																	customLabelText ||
																	getCustomLabel(groupData[i], bar.key);
																const { body: customTooltip, header: customHeader } =
																	getCustomTooltip(groupData[i], bar.key);
																const isHighlighted =
																	groupData[i].__isHighlighted?.[bar.key];

																// Get custom shape styles (group-aware key)
																const groupValue = getGroupValue(
																	groupData[i],
																	dataRender
																);
																const shapeKey = generateElementKey(
																	independentValue,
																	bar.key,
																	groupValue
																);
																const customShapeStyles =
																	shapes?.customStyles?.[shapeKey] || {};
																const defaultColor = getSeriesColor(
																	bar.key,
																	bar.color,
																	isHighlighted
																);
																const paint = resolveBarPaint(
																	{
																		fill: defaultColor,
																		opacity: 1,
																	},
																	seriesStyles?.[bar.key],
																	customShapeStyles,
																	barConfig
																);
																const shapeFill = resolvePatternFill(
																	paint,
																	bar.key,
																	patternScope
																);
																const labelContrastFill = barFillForLabelContrast(
																	shapeFill,
																	defaultColor
																);
																const shapeStroke = paint.stroke;
																const shapeStrokeWidth = paint.strokeWidth;
																const shapeOpacity =
																	(paint.opacity ?? 1) *
																	getSeriesOpacity(bar.key, isHighlighted);

																const {
																	start: x,
																	size: barWidth,
																	baseline,
																	valueAtStart,
																} = linearBarSpan(dependentScale, bar.value);
																const hasValue = Number.isFinite(bar.value);

																return (
																	<g
																		key={`${groupIndex}-${barGroup.index}-${bar.index}-${bar.key}`}
																	>
																		<AnimatedBar
																			orientation="horizontal"
																			x={x}
																			y={bar.y}
																			tabIndex={0}
																			width={barWidth}
																			height={bar.height}
																			baseline={baseline}
																			fill={shapeFill}
																			stroke={shapeStroke}
																			strokeWidth={shapeStrokeWidth}
																			strokeOpacity={paint.strokeOpacity}
																			opacity={shapeOpacity}
																			fillOpacity={
																				tooltipData &&
																				tooltipVisible &&
																				tooltip.deemphasizeSiblings &&
																				(tooltipData?.x !== independentValue ||
																					tooltipData?.y !== bar.value ||
																					tooltipData?.key !== bar.key)
																					? tooltip.deemphasizeOpacity
																					: 1
																			}
																			style={{
																				cursor: wpEditorFunctions?.shapes
																					? 'pointer'
																					: undefined,
																				pointerEvents: wpEditorFunctions?.shapes
																					? 'all'
																					: undefined,
																			}}
																			onClick={(event: React.MouseEvent) => {
																				if (
																					wpEditorFunctions?.shapes?.onClick
																				) {
																					wpEditorFunctions.shapes.onClick(
																						groupData[i],
																						bar.key,
																						defaultColor,
																						event.currentTarget,
																						groupValue
																					);
																				}
																			}}
																			onMouseLeave={() => {
																				tooltipTimeout = window.setTimeout(
																					() => {
																						hideTooltip();
																					},
																					300
																				);
																			}}
																			onMouseMove={(event) => {
																				if (tooltipTimeout)
																					clearTimeout(tooltipTimeout);
																				if (!svgRef.current) return;
																				const eventSvgCoords = getLocalPoint(
																					svgRef.current,
																					event
																				);
																				const coords = eventSvgCoords || {
																					x: 0,
																					y: 0,
																				};
																				showTooltip({
																					tooltipData: {
																						...groupData[i],
																						y: bar.value,
																						key: bar.key,
																						customTooltip,
																						customHeader,
																						fill: bar.color,
																					},
																					tooltipTop: coords.y,
																					tooltipLeft: coords.x,
																				});
																			}}
																			onBlur={() => {
																				tooltipTimeout = window.setTimeout(
																					() => {
																						hideTooltip();
																					},
																					300
																				);
																			}}
																			onFocus={() => {
																				if (tooltipTimeout)
																					clearTimeout(tooltipTimeout);
																				showTooltip({
																					tooltipLeft: x,
																					tooltipTop: bar.y,
																					tooltipData: {
																						...groupData[i],
																						y: bar.value,
																						key: bar.key,
																						customTooltip,
																						fill: bar.color,
																					},
																				});
																			}}
																		/>
																		{hasValue && labels.active && (
																			<AnimatedBarLabel
																				key={`bar-group-horizontal-${groupIndex}-${barGroup.index}-${barGroup.y0}-label`}
																				{...positionBarLabel(
																					{
																						...bar,
																						x,
																						width: barWidth,
																						valueAtStart,
																					},
																					labels,
																					labelCutoff,
																					'horizontal',
																					'single'
																				)}
																				dataPoint={groupData[i]}
																				category={bar.key}
																				defaultDx={0}
																				defaultDy={0}
																				chartInnerWidth={innerWidth}
																				chartInnerHeight={innerHeight}
																				fill={getBarLabelFill(
																					labels.color,
																					labels.labelPositionBar,
																					bar.value,
																					labelCutoff,
																					labelContrastFill,
																					labelContrastFill
																				)}
																				fillOpacity={
																					tooltipData &&
																					tooltipVisible &&
																					tooltip.deemphasizeSiblings &&
																					(tooltipData?.x !==
																						independentValue ||
																						tooltipData?.y !== bar.value ||
																						tooltipData?.key !== bar.key)
																						? tooltip.deemphasizeOpacity
																						: 1
																				}
																				{...labelProps}
																			>
																				{customLabel ||
																					`${getLabelFormat(
																						bar.value,
																						bar.key,
																						labels,
																						null
																					)}`}
																			</AnimatedBarLabel>
																		)}
																	</g>
																);
															})}
														</Group>
													);
												});
											}}
										</BarGroupHorizontal>
									</Group>

									{/* Net value labels (positive / right) */}
									{netValues.active && netValues.positive.category && (
										<Group top={startY}>
											<NetValueLabels
												items={buildNetValueItemsHorizontalGrouped({
													data: groupData,
													dataRender: plotDataRender,
													dependentScale,
													groupScale,
													getIndependentValue,
													margin: netValues.positive.margin,
												})}
												side="positive"
												netValues={netValues}
												labelProps={labelProps}
												innerWidth={innerWidth}
												innerHeight={innerHeight}
											/>
										</Group>
									)}

									{/* Render diff column for this group */}
									{diffColumn.active && diffColumn.category && (
										<Group top={startY}>
											<DiffColumn
												diffColumn={diffColumn}
												innerHeight={groupHeight}
												innerWidth={innerWidth}
												flattenedData={groupData}
												scale={groupScale}
												dataRender={dataRender}
												labels={labels}
												layout={layout}
												showHeader={groupIndex === 0}
												groupValue={dataRender.groupBreaksActive ? group : null}
											/>
										</Group>
									)}

									{/* Render visual break line on top - after DiffColumn to appear above background */}
									{groupIndex > 0 && (
										<BreakLine
											x1={-padding.left}
											x2={
												diffColumn.active && diffColumn.category
													? innerWidth + diffColumn.style.marginLeft + diffColumn.style.width
													: innerWidth + padding.right
											}
											y1={startY - breakHeight / 2}
											y2={startY - breakHeight / 2}
											variation={dataRender.groupBreaks?.breakStyles?.variation || 'solid'}
											stroke={dataRender.groupBreaks?.breakStyles?.stroke || '#A4A4A4'}
											strokeWidth={dataRender.groupBreaks?.breakStyles?.strokeWidth || 1.4}
											strokeDasharray={
												dataRender.groupBreaks?.breakStyles?.strokeDasharray || 'none'
											}
										/>
									)}
								</Group>
							);
						})}
						<ZeroBaseline
							scale={dependentScale}
							along="y"
							length={actualContentHeight}
							stroke={dependentAxis.axis.stroke}
							strokeWidth={dependentAxis.axis.strokeWidth}
						/>
						{independentAxis.active && (
							<>
								{/* Render custom axis for grouped data */}
								{groupPositioning.map((groupPos, groupIndex) => {
									const { data: groupData, startY, height: groupHeight } = groupPos;

									// Create individual scale for this group's axis
									const groupScale = createGroupBandScale(
										groupData.map(getIndependentValue),
										[startY, startY + groupHeight],
										barConfig.barGroupPadding
									);

									return (
										<AxisLeft
											key={`axis-${groupIndex}`}
											{...independentAxisProps}
											tickValues={groupData.map(getIndependentValue)}
											numTicks={groupData.length}
											scale={groupScale}
										/>
									);
								})}
							</>
						)}
						{dependentAxis.active && (
							<AxisBottom
								{...dependentAxisProps}
								top={actualContentHeight}
								scale={dependentScale}
								numTicks={scaledNumTicks}
							/>
						)}
					</Group>
					{annotationsVisible && (
						<AnnotationsLayer
							config={annotations}
							width={chartWidth}
							height={actualContentHeight}
							layout={layout}
							chartWidth={chartWidth}
						/>
					)}
					{drawings?.active && !wpEditorFunctions && (
						<DrawingsLayer
							config={drawings}
							width={chartWidth}
							height={actualContentHeight}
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
														category: tooltipData.key,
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
												color: resolveCategoryColor({
													category: tooltipData.key,
													fallback: colorScale(tooltipData.key),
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

export default BarHorizontal;
