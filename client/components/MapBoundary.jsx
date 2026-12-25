import React, { Component } from 'react';
import ConnectionNote from './ConnectionNote.jsx';
import { isOnline } from '../utils/connection.js';

// The map is a separate download. If it doesn't arrive (no signal, or a deploy replaced the
// file), say so instead of letting the whole app go blank. React keeps a failed lazy import,
// so trying again means reloading the page.
export default class MapBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('[MAP] could not load:', error);
    window.dispatchEvent(new CustomEvent('ffa:load-state', { detail: { loading: false, trouble: true } }));
    window.addEventListener('online', this.reload);
  }

  componentWillUnmount() {
    window.removeEventListener('online', this.reload);
  }

  reload = () => window.location.reload();

  render() {
    if (!this.state.failed) return this.props.children;
    const note = {
      title: 'couldn’t load the map.',
      body: isOnline() ? 'check your connection.' : 'you’re offline. it will load when you’re back online.',
      retry: true,
    };
    return <div className="map-area"><ConnectionNote note={note} onRetry={this.reload} /></div>;
  }
}
