import React from 'react';

// Imported here, not from map.css: this also shows when the map's own files didn't load.
import '../stylesheets/connectionNote.css';

// A dotted-box aside on the map: offline, slow, or the finds didn't load.
// The words come from utils/connection.js. `busy` = a try is running.
export default function ConnectionNote({ note, busy = false, onRetry }) {
  if (!note) return null;
  return (
    <div className="connection-note" role="status">
      <p className="connection-note__title">{note.title}</p>
      <p className="connection-note__body">{note.body}</p>
      {note.retry && (
        <button type="button" className="connection-note__retry" onClick={onRetry} disabled={busy}>
          {busy ? 'trying…' : 'try again'}
        </button>
      )}
    </div>
  );
}
