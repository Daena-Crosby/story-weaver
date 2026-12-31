const KEY = 'story-weavers.reloaded-for-update';

/**
 * A tab left open across a deployment asks for files that no longer exist. Loading the page again
 * fetches the new version; doing so at most once a minute avoids a loop if the file is truly gone.
 */
export function recoverFromStaleChunks(reload: () => void = () => window.location.reload()) {
  window.addEventListener('vite:preloadError', (event) => {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    event.preventDefault();
    reload();
  });
}
