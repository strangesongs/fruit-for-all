import React from 'react';
import { markSvg } from '../utils/fruitFamilies.js';
import { ALL_KINDS, SEARCH_ABOVE, searchOffered } from '../utils/kindFilter.js';
import { formatMiles } from '../utils/pinSummary.js';

import '../stylesheets/kindFilter.css';

// The fruit filter: pick one kind and the map shows only that. The list is what's in
// view (with counts), in season first, then kinds further away (with distances: picking
// one takes the map there). It follows the map. Rendered by every layout
// (Sidebar.renderAddFruitPopup); like add-a-find, whose card and rows it shares, it
// stands in for the layout's own chrome while it's open (body.ffa-filtering).
export default class KindFilter extends React.Component {
    constructor(props) {
        super(props);
        this.state = { query: '', searchable: false };
        this.headRef = React.createRef();
    }

    // Finds may still be loading, so the search box can arrive late; it never goes away.
    static getDerivedStateFromProps(props, state) {
        const many = props.kinds.length + props.further.length > SEARCH_ABOVE;
        return many && !state.searchable ? { searchable: true } : null;
    }

    componentDidMount() {
        document.body.classList.add('ffa-filtering');
        document.addEventListener('keydown', this.handleKeyDown);
        if (this.headRef.current) this.headRef.current.focus({ preventScroll: true });
    }

    componentWillUnmount() {
        document.body.classList.remove('ffa-filtering');
        document.removeEventListener('keydown', this.handleKeyDown);
    }

    handleKeyDown = (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        this.props.onClose();
    };

    // Never "nothing here" when the truth is "couldn't look" (utils/connection.js).
    emptyText() {
        const { loading, trouble } = this.props.loadState;
        if (trouble) return 'the kinds will show up here once the finds load.';
        if (loading) return 'loading finds…';
        return 'nothing logged around here yet. move the map and look again.';
    }

    renderRow(kind) {
        const { fruitType, family, count, ripe, alias, distanceMi } = kind;
        const away = Number.isFinite(distanceMi);
        const on = fruitType === this.props.selected;
        return (
            <li key={fruitType}>
                <button type="button" className={`add-find-option kind-filter-option${on ? ' is-on' : ''}`} aria-pressed={on}
                    onClick={() => this.props.onChoose(fruitType, kind.nearest)}>
                    <span className="add-find-mark" aria-hidden="true"
                        dangerouslySetInnerHTML={{ __html: markSvg(family, { size: 22, block: ripe }) }} />
                    <span className="add-find-option__name">{fruitType}</span>
                    {alias && <span className="add-find-option__alias">{alias}</span>}
                    {away
                        ? <span className="kind-filter-count">{formatMiles(distanceMi)}</span>
                        : <span className="kind-filter-count" aria-label={`${count} ${count === 1 ? 'find' : 'finds'}`}>{count}</span>}
                </button>
            </li>
        );
    }

    renderGroup(label, kinds) {
        if (!kinds.length) return null;
        return (
            <section className="add-find-group" aria-label={label}>
                <h3 className="add-find-group__head">{label}</h3>
                <ul className="add-find-options">{kinds.map((k) => this.renderRow(k))}</ul>
            </section>
        );
    }

    renderResults(query) {
        const { found, elsewhere } = searchOffered([...this.props.kinds, ...this.props.further], query);
        if (found.length) return <ul className="add-find-options">{found.map((k) => this.renderRow(k))}</ul>;
        return (
            <p className="add-find-none" role="status">
                {elsewhere ? `no ${elsewhere} logged around here yet.` : `nothing called “${query}” around here.`}
            </p>
        );
    }

    render() {
        const { kinds, further, selected, onChoose, onClose, isTiny } = this.props;
        const { searchable } = this.state;
        const query = this.state.query.trim();
        const all = selected === ALL_KINDS;
        const none = !kinds.length && !further.length;
        return (
            <div className={`add-find kind-filter${isTiny ? ' add-find--tiny' : ''}`}>
                <div className={`add-find-card add-find-card--sheet${searchable ? ' add-find-card--kinds' : ''}`}
                    role="dialog" aria-modal="false" aria-labelledby="kind-filter-title">
                    <div className="add-find-head kind-filter-head">
                        <h2 className="add-find-title" id="kind-filter-title" tabIndex={-1} ref={this.headRef}>show me only…</h2>
                        <button type="button" className="kind-filter-close" onClick={onClose} aria-label="close the filter">×</button>
                    </div>
                    {searchable && (
                        <div className="add-find-search">
                            <input
                                type="search"
                                className="add-find-search__input"
                                value={this.state.query}
                                onChange={(e) => this.setState({ query: e.target.value })}
                                placeholder="search: fig, pineapple guava…"
                                aria-label="search these kinds"
                                autoComplete="off"
                                autoCapitalize="none"
                                spellCheck={false}
                            />
                        </div>
                    )}
                    <div className="add-find-list" role="region" aria-label="kinds of find">
                        {query ? this.renderResults(query) : (
                            <>
                                <button type="button" className={`add-find-option kind-filter-option kind-filter-all${all ? ' is-on' : ''}`}
                                    aria-pressed={all} onClick={() => onChoose(ALL_KINDS)}>
                                    <span className="add-find-option__name">every kind</span>
                                </button>
                                {none && <p className="add-find-none">{this.emptyText()}</p>}
                                {this.renderGroup('in season now', kinds.filter((k) => k.ripe))}
                                {this.renderGroup('not in season now, or it varies', kinds.filter((k) => !k.ripe))}
                                {this.renderGroup('further away', further)}
                            </>
                        )}
                    </div>
                </div>
            </div>
        );
    }
}
