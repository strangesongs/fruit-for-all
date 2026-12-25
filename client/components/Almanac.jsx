import React from 'react';
import { markSvg } from '../utils/fruitFamilies.js';
import { almanacMonth, almanacPlace, nextMonth, prevMonth } from '../utils/almanac.js';
import { formatMiles, MONTH_NAMES } from '../utils/pinSummary.js';

import '../stylesheets/almanac.css';

// The almanac: a page over the map, one month at a time (phones and the Jelly). A kind is
// a mark, a name and how far; only "last weeks" is set apart, because it's what changes
// what you'd do today. Rendered by Sidebar.renderAddFruitPopup.
export default class Almanac extends React.Component {
    constructor(props) {
        super(props);
        this.state = { month: new Date().getMonth() + 1, showMore: false };
        this.titleRef = React.createRef();
        this.pageRef = React.createRef();
    }

    componentDidMount() {
        document.body.classList.add('ffa-almanac');
        document.addEventListener('keydown', this.handleKeyDown);
        if (this.titleRef.current) this.titleRef.current.focus({ preventScroll: true });
    }

    componentWillUnmount() {
        document.body.classList.remove('ffa-almanac');
        document.removeEventListener('keydown', this.handleKeyDown);
    }

    handleKeyDown = (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        this.props.onClose();
    };

    turnTo = (month) => {
        this.setState({ month, showMore: false });
        if (this.pageRef.current) this.pageRef.current.scrollTop = 0;
    };

    renderKinds(label, kinds) {
        if (!kinds.length) return null;
        return (
            <section aria-label={label}>
                <h3 className="almanac-label">{label}</h3>
                <ul className="almanac-kinds">
                    {kinds.map((k) => (
                        <li key={k.fruitType}>
                            <button type="button" className="almanac-kind" onClick={() => this.props.onChoose(k)}>
                                <span className="almanac-kind__mark" aria-hidden="true"
                                    dangerouslySetInnerHTML={{ __html: markSvg(k.family, { size: 26, strokeWidth: 1.6, block: true }) }} />
                                <span className="almanac-kind__name">{k.fruitType}</span>
                                <span className="almanac-kind__away">{formatMiles(k.distanceMi)}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            </section>
        );
    }

    // Never "nothing here" when the truth is "couldn't look" (utils/connection.js).
    emptyText(month) {
        const { nearby, loadState } = this.props;
        if (!nearby.finds.length && loadState.trouble) return 'what’s in season near you will show up here once the finds load.';
        if (!nearby.finds.length && loadState.loading) return 'loading finds…';
        return `nothing logged near here is in season in ${month}.`;
    }

    render() {
        const { nearby, anchor, onClose } = this.props;
        const { month, showMore } = this.state;
        const { last, rest, more, moreCount } = almanacMonth(nearby, month);
        const name = MONTH_NAMES[month - 1];
        const place = almanacPlace(anchor);
        const turn = (to, sign, word) => (
            <button type="button" className="almanac-turn" aria-label={`${word}: ${MONTH_NAMES[to - 1]}`} onClick={() => this.turnTo(to)}>{sign}</button>
        );
        return (
            <div className="almanac-page" role="dialog" aria-modal="true" aria-label="the almanac">
                <div className="almanac-head">
                    <h2 className="almanac-month" tabIndex={-1} ref={this.titleRef} aria-live="polite">{name}</h2>
                    {turn(prevMonth(month), '‹', 'back')}
                    {turn(nextMonth(month), '›', 'next')}
                    <button type="button" className="almanac-turn" aria-label="close the almanac" onClick={onClose}>×</button>
                </div>
                <div className="almanac-body" ref={this.pageRef}>
                    {place && <p className="almanac-label">{place}</p>}
                    {!last.length && !rest.length && <p className="almanac-empty">{this.emptyText(name)}</p>}
                    {this.renderKinds('last weeks', last)}
                    {this.renderKinds('in season', rest)}
                    {moreCount > 0 && (
                        <button type="button" className="almanac-more" aria-expanded={showMore}
                            onClick={() => this.setState({ showMore: !showMore })}>
                            {moreCount} more {moreCount === 1 ? 'kind' : 'kinds'} to look for
                        </button>
                    )}
                    {showMore && (
                        <div className="almanac-others">
                            <p className="almanac-others__intro">in season around here in {name}, with none logged nearby yet.</p>
                            {more.map((g) => (
                                <React.Fragment key={g.label}>
                                    <h3 className="almanac-label">{g.label}</h3>
                                    <p className="almanac-others__kinds">{g.kinds.join(', ')}</p>
                                </React.Fragment>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        );
    }
}
