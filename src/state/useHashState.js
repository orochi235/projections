import { useEffect, useRef, useState } from 'react';
import { encodeState, readLink } from './share.js';

// How often at most the address bar is rewritten. Safari throws once a page
// passes 100 history writes in 30 seconds — a rate a dragged slider reaches
// easily — so this stays comfortably under two a second.
const HASH_INTERVAL = 600;

/**
 * The settings, opened from the address bar and kept in it. `unread` says how
 * much of the link they came from was lost, the way `readLink` reports it.
 */
export function useHashState(defaults) {
  // The hash is read once, at startup. Writing it on every change and reading
  // it back would fight the controls for who owns the view.
  const [link] = useState(() =>
    readLink(typeof window === 'undefined' ? '' : window.location.hash.slice(1)),
  );
  const [settings, setSettings] = useState(() => ({ ...defaults, ...link.settings }));
  const [unread, setUnread] = useState(link.unread);

  // Held to a few writes a second, and skipped when the token has not changed:
  // a dragged slider fires far faster than that and browsers rate-limit
  // replaceState. A trailing write always lands, so the hash ends up current.
  const lastWrite = useRef(0);
  const written = useRef(null);
  useEffect(() => {
    const write = () => {
      lastWrite.current = performance.now();
      const token = encodeState(settings, defaults);
      if (token === written.current) return;
      written.current = token;
      try {
        window.history.replaceState(null, '', token ? `#${token}` : window.location.pathname);
      } catch {
        // Safari's rate limit throws rather than dropping the write. Left
        // uncaught it takes the whole app down from inside an effect, which is
        // a steep price for an address bar that is a moment out of date.
      }
    };
    const since = performance.now() - lastWrite.current;
    if (since >= HASH_INTERVAL) {
      write();
      return undefined;
    }
    const id = setTimeout(write, HASH_INTERVAL - since);
    return () => clearTimeout(id);
  }, [settings, defaults]);

  return { settings, setSettings, unread, setUnread };
}
