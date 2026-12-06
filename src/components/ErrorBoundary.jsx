import { Component } from 'react';
import { Icon } from './ui.jsx';

/**
 * If a screen crashes, show a friendly message with a way out instead of a blank page.
 * Give it a key per screen so moving to another screen starts fresh.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Screen error:', error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <div className="card crash">
          <Icon name="x" size={28} />
          <h1>Something went wrong on this screen</h1>
          <p className="muted">Your saved service reports are safe. Go back, or reload the app and try again.</p>
          <p className="crash-detail">{String(this.state.error?.message || this.state.error).slice(0, 200)}</p>
          <div className="row gap wrap">
            <button className="btn" onClick={() => window.history.back()}>
              <Icon name="back" size={18} /> Go back
            </button>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
