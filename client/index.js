

import './stylesheets/sidebar.css';
import React, { Component, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import Sidebar from './sidebar.jsx';
import MapBoundary from './components/MapBoundary.jsx';
import ResetPassword from './ResetPassword.jsx';
import { RESET_PATH, takeResetToken } from './utils/resetToken.js';
import { registerServiceWorker } from './registerServiceWorker.js';
import { MOBILE_QUERY } from './utils/breakpoints.js';
import { isRunningAsApp, watchInstallOffer } from './utils/install.js';
import { isAppleMobile } from './utils/geolocation.js';
import { isAdminPath } from './utils/adminView.js';

const Map = React.lazy(() => import('./map.jsx'));
// The admin command center: its own chunk, so visitors never download it.
const AdminPage = React.lazy(() => import('./components/AdminPage.jsx'));

// Main App component to coordinate between Sidebar and Map
class App extends Component {
  constructor(props) {
    super(props);
    this.mapRef     = React.createRef();
    this.sidebarRef = React.createRef();
    this.state = {
      isPopupCollapseScreen: typeof window !== 'undefined'
        ? window.matchMedia(MOBILE_QUERY).matches
        : false
    };
  }

  componentDidMount() {
    if (typeof window === 'undefined') return;
    this.popupCollapseMql = window.matchMedia(MOBILE_QUERY);
    this.syncPopupCollapseScreen();
    if (typeof this.popupCollapseMql.addEventListener === 'function') {
      this.popupCollapseMql.addEventListener('change', this.syncPopupCollapseScreen);
    } else {
      this.popupCollapseMql.addListener(this.syncPopupCollapseScreen);
    }
    window.addEventListener('resize', this.syncPopupCollapseScreen);
  }

  componentWillUnmount() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.syncPopupCollapseScreen);
    }
    if (!this.popupCollapseMql) return;
    if (typeof this.popupCollapseMql.removeEventListener === 'function') {
      this.popupCollapseMql.removeEventListener('change', this.syncPopupCollapseScreen);
    } else {
      this.popupCollapseMql.removeListener(this.syncPopupCollapseScreen);
    }
  }

  syncPopupCollapseScreen = () => {
    if (!this.popupCollapseMql) return;
    const matches = this.popupCollapseMql.matches;
    this.setState(prevState => (
      prevState.isPopupCollapseScreen === matches
        ? null
        : { isPopupCollapseScreen: matches }
    ));
  };

  // Called when a new pin is successfully submitted
  handlePinSubmitted = () => {
    if (this.mapRef.current) {
      this.mapRef.current.refreshPins();
    }
  };

  // Called when user logs in successfully
  handleAuthSuccess = () => {
    if (this.mapRef.current) {
      this.mapRef.current.refreshPins();
    }
  };

  // Called after sign-out: drop usernames/"my pins" state and reload public pins
  handleLogout = () => {
    if (this.mapRef.current) {
      this.mapRef.current.resetAfterLogout();
    }
  };

  // Called when user clicks "my pins" button
  handleToggleMyPins = () => {
    if (this.mapRef.current) {
      this.mapRef.current.toggleMyPins();
    }
  };

  // Called when user changes fruit filter
  handleFilterChange = (fruitType) => {
    if (this.mapRef.current) {
      this.mapRef.current.setState({ fruitFilter: fruitType });
    }
  };

  // Called when user opens the sidebar — close any open pin popups
  handleSidebarOpen = () => {
    if (this.mapRef.current) {
      this.mapRef.current.closePopups();
    }
  };

  // Called when a pin popup is opened — collapse sidebar on narrow screens only
  handlePinOpen = () => {
    if (this.sidebarRef.current && this.state.isPopupCollapseScreen) {
      this.sidebarRef.current.collapse();
    }
  };

  render() {
    return (
      <div className="main-layout">
        <div className="top-edge" aria-hidden="true" />
        <Sidebar 
          ref={this.sidebarRef}
          onPinSubmitted={this.handlePinSubmitted}
          onAuthSuccess={this.handleAuthSuccess}
          onLogout={this.handleLogout}
          onToggleMyPins={this.handleToggleMyPins}
          onFilterChange={this.handleFilterChange}
          onSidebarOpen={this.handleSidebarOpen}
        />
        <MapBoundary>
          <Suspense fallback={<div className="map-area" aria-busy="true" />}>
            <Map ref={this.mapRef} onPinOpen={this.handlePinOpen} />
          </Suspense>
        </MapBoundary>
      </div>
    );
  }
}

// Opened from an iPhone's home screen: iOS blurs the top of the map unless something solid
// is there (.top-edge in sidebar.css).
if (isRunningAsApp(window) && isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)) {
  document.documentElement.classList.add('ios-app');
}

const root = createRoot(document.getElementById('root'));

if (window.location.pathname === RESET_PATH) {
  // Reads the token and strips it from the address bar before anything renders.
  const resetToken = takeResetToken({
    location: window.location,
    history: window.history,
    storage: window.sessionStorage,
  });
  root.render(<ResetPassword token={resetToken} />);
} else if (isAdminPath(window.location.pathname)) {
  root.render(
    <Suspense fallback={<main className="admin-page" aria-busy="true" />}>
      <AdminPage />
    </Suspense>,
  );
} else {
  root.render(<App />);
}

watchInstallOffer(window);
registerServiceWorker();


