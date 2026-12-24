import { type ForwardedRef, useCallback, useLayoutEffect, useRef } from 'react';

/**
 * react-spring writes `animated.*` SVG props with `setAttribute(propName)`, so
 * a `tabIndex` prop lands as a camel-case `tabIndex` attribute that browsers
 * ignore. Pull `tabIndex` out of the forwarded props and set the real
 * `tabindex` attribute on the node instead.
 *
 * @param forwardedRef Ref passed to the animated component.
 * @param tabIndex     Tab index for the node, or undefined for none.
 * @return Ref callback to put on the `animated.*` element.
 */
export function useSvgTabIndex<T extends SVGElement>(forwardedRef: ForwardedRef<T>, tabIndex: number | undefined) {
	const nodeRef = useRef<T | null>(null);

	useLayoutEffect(() => {
		const node = nodeRef.current;
		if (!node) {
			return;
		}
		if (tabIndex === undefined) {
			node.removeAttribute('tabindex');
		} else {
			node.setAttribute('tabindex', String(tabIndex));
		}
	}, [tabIndex]);

	return useCallback(
		(node: T | null) => {
			nodeRef.current = node;
			if (typeof forwardedRef === 'function') {
				forwardedRef(node);
			} else if (forwardedRef) {
				forwardedRef.current = node;
			}
		},
		[forwardedRef]
	);
}
