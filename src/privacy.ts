// The privacy page: shared tokens, summits footer, and offline service worker status.

import './theme.css'
import './summits.css'
import './privacy.css'

const offline = document.getElementById('offline-status')
if (offline !== null) {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        offline.textContent = 'Ready to work offline: the site and both sample decks are saved in this browser.'
      })
      .catch(() => {
        offline.textContent = 'Offline use is not available in this browser.'
      })
  } else {
    offline.textContent = 'Offline use is not available here.'
  }
}
