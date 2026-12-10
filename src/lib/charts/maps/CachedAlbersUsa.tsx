import { ReactNode, useMemo } from 'react';
import { geoAlbersUsa, geoCentroid, geoPath } from '@visx/vendor/d3-geo';

type Point = [number, number];

interface ProjectedGeometry {
	path: string | null;
	centroid: Point;
	/** Projected geographic centroid, `projection(geoCentroid(feature))`. */
	coords: Point | null;
}

export interface CachedAlbersUsaFeature<Feature> extends ProjectedGeometry {
	feature: Feature;
	type: 'albersUsa';
	projection: (point: Point) => Point | null;
	index: number;
}

interface CachedAlbersUsaProps<Feature> {
	data: Feature[];
	fitSize: [Point, any];
	translate: Point;
	children: (args: {
		features: CachedAlbersUsaFeature<Feature>[];
		path: ReturnType<typeof geoPath>;
		projection: ReturnType<typeof geoAlbersUsa>;
	}) => ReactNode;
}

/**
 * Drop-in for visx `AlbersUsa` that projects each feature once per fit.
 * Paths and centroids are cached by geometry object, so data, style and legend
 * edits reuse them. The projection setup follows visx `Projection` call for
 * call, so the paths are identical.
 *
 * @param root0
 * @param root0.data      Features to project.
 * @param root0.fitSize   `[[width, height], object]` passed to `fitSize`.
 * @param root0.translate Translate applied before `fitSize`, as in visx.
 * @param root0.children  Render function, as in visx.
 */
export default function CachedAlbersUsa<Feature extends { geometry?: object | null }>({
	data,
	fitSize,
	translate,
	children,
}: CachedAlbersUsaProps<Feature>) {
	const [[width, height], fitObject] = fitSize;
	const [translateX, translateY] = translate;

	const projected = useMemo(() => {
		const projection = geoAlbersUsa().translate([translateX, translateY]).fitSize([width, height], fitObject);
		return {
			projection,
			path: geoPath().projection(projection),
			geometries: new WeakMap<object, ProjectedGeometry>(),
		};
	}, [width, height, fitObject, translateX, translateY]);

	const features = useMemo(() => {
		const { projection, path, geometries } = projected;
		return data.map((feature, index): CachedAlbersUsaFeature<Feature> => {
			const key = feature.geometry;
			let geometry = key ? geometries.get(key) : undefined;
			if (!geometry) {
				geometry = {
					path: path(feature as any),
					centroid: path.centroid(feature as any),
					coords: projection(geoCentroid(feature as any)),
				};
				if (key) geometries.set(key, geometry);
			}
			return { feature, type: 'albersUsa', projection, index, ...geometry };
		});
	}, [data, projected]);

	return <>{children({ features, path: projected.path, projection: projected.projection })}</>;
}
