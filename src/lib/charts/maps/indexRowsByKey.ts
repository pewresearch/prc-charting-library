/**
 * Index data rows by the values in `keys`, so a map feature finds its row in
 * one lookup instead of a scan. The first row that holds a value wins, which
 * matches `rows.find(...)` over the same keys.
 *
 * @param rows      Data rows.
 * @param keys      Row fields that can hold the feature id.
 * @param normalize Maps a field value to the lookup key.
 */
export function indexRowsByKey<Row extends Record<string, any>>(
	rows: Row[],
	keys: string[],
	normalize: (value: any) => unknown = (value) => value
): Map<unknown, Row> {
	const index = new Map<unknown, Row>();
	for (const row of rows) {
		for (const key of keys) {
			const value = row[key];
			if (value === null || value === undefined) continue;
			const normalized = normalize(value);
			if (!index.has(normalized)) index.set(normalized, row);
		}
	}
	return index;
}
