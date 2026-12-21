// Routes can cross lanes and reuse a palette color. Match the logical route ID.
export function attachHistoryHighlight(table) {
    let hovered, focused, active;
    const route = target => {
        const row = target?.closest?.('[data-graph-route]');
        return row && table.contains(row) ? row.dataset.graphRoute : undefined;
    };
    const toggle = (selector, attribute, enabled) => {
        for (const element of table.querySelectorAll(selector)) {
            element.toggleAttribute(attribute, enabled);
        }
    };
    const highlight = next => {
        if (next === active) return;
        // The graph may already have assigned a different route to a retained row.
        if (active !== undefined) toggle('[data-graph-member]', 'data-graph-member', false);
        if (next !== undefined) toggle(`[data-graph-route="${next}"]`, 'data-graph-member', true);

        // Each path can follow a different route, even within the same merge row.
        if (active === undefined) {
            toggle(`[data-graph-segment]:not([data-graph-segment="${next}"])`, 'data-dimmed', true);
        } else if (next === undefined) {
            toggle('[data-dimmed]', 'data-dimmed', false);
        } else {
            toggle(`[data-graph-segment="${active}"]`, 'data-dimmed', true);
            toggle(`[data-graph-segment="${next}"]`, 'data-dimmed', false);
        }
        active = next;
    };
    const pointer = event => {
        hovered = route(event.type === 'mouseover' ? event.target : event.relatedTarget);
        highlight(hovered ?? focused);
    };
    const focus = event => {
        focused = route(event.type === 'focusin' ? event.target : event.relatedTarget);
        highlight(hovered ?? focused);
    };
    table.addEventListener('mouseover', pointer);
    table.addEventListener('mouseout', pointer);
    table.addEventListener('focusin', focus);
    table.addEventListener('focusout', focus);
    return () => {
        table.removeEventListener('mouseover', pointer);
        table.removeEventListener('mouseout', pointer);
        table.removeEventListener('focusin', focus);
        table.removeEventListener('focusout', focus);
        highlight(undefined);
    };
}
