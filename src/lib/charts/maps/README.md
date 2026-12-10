# `charts/maps/`

**What lives here:** Map chart renderers (`AlbersUSA`, `World`, `HexUSA`, etc.), bubble and spike layers/legends (`MapBubbleLayer`, `MapSpikeLayer`; shared mark entries and tooltip handlers in `mapMarkEntries`; spike geometry in `spikeGeometry`), and `getDisplayCentroid`. Kinds: component, utility.

**Layer + dependency rule:** Nested under `charts/`. Same import rules as `charts/`, plus may load static topology from `data/maps/` via dynamic JSON imports.

**Admission test:** Is it a geo/map mark renderer or map-specific helper? If yes, here — not in cartesian `charts/` root.
