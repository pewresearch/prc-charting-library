import { useLayoutEffect, type RefObject } from 'react';

const LIVE_REGION_ID = 'prc-chart-tooltip-announcer';

const announcedMark = new WeakMap<Document, Element>();
const pendingAnnouncement = new WeakMap<Document, number>();
const watchedDocuments = new WeakSet<Document>();

const getLiveRegion = (doc: Document): HTMLElement => {
	const existing = doc.getElementById(LIVE_REGION_ID);
	if (existing) {
		return existing;
	}
	const region = doc.createElement('div');
	region.id = LIVE_REGION_ID;
	region.setAttribute('aria-live', 'polite');
	region.setAttribute('aria-atomic', 'true');
	Object.assign(region.style, {
		position: 'absolute',
		width: '1px',
		height: '1px',
		margin: '-1px',
		padding: '0',
		overflow: 'hidden',
		clip: 'rect(0 0 0 0)',
		whiteSpace: 'nowrap',
		border: '0',
	});
	doc.body.appendChild(region);
	return region;
};

const forgetAnnouncedMarkOnFocusChange = (doc: Document) => {
	if (watchedDocuments.has(doc)) {
		return;
	}
	watchedDocuments.add(doc);
	doc.addEventListener('focusin', () => announcedMark.delete(doc), true);
};

/**
 * Speak a tooltip once each time a data mark gets focus. Marks sit inside the
 * chart's role="img" SVG, so screen readers do not read their own names; a
 * shared live region reads the tooltip text instead. Tooltips that open or
 * change on hover stay silent, even while a mark has focus.
 *
 * A layout effect reads the tooltip text and the focused mark in the same
 * commit, so a focus change cannot pair one mark with another mark's text.
 *
 * @param tooltipRef Rendered tooltip box.
 */
export function useAnnounceFocusedTooltip(tooltipRef: RefObject<HTMLElement | null>) {
	useLayoutEffect(() => {
		const box = tooltipRef.current;
		if (!box) {
			return;
		}
		const doc = box.ownerDocument;
		forgetAnnouncedMarkOnFocusChange(doc);
		const focused = doc.activeElement;
		if (!(focused instanceof SVGElement) || !focused.closest('svg') || announcedMark.get(doc) === focused) {
			return;
		}
		const text = (box.innerText || box.textContent || '').replace(/\s+/g, ' ').trim();
		if (!text) {
			return;
		}
		announcedMark.set(doc, focused);

		// Screen readers skip a live region whose text does not change, so empty
		// it first and write the text on the next task.
		const region = getLiveRegion(doc);
		const view = doc.defaultView ?? window;
		region.textContent = '';
		view.clearTimeout(pendingAnnouncement.get(doc));
		pendingAnnouncement.set(
			doc,
			view.setTimeout(() => {
				region.textContent = text;
			}, 0)
		);
	});
}
