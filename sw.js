/* Zaheer service worker: makes the app usable without internet.
   - Pages: network first; the last good copy is kept and served offline (falls back to /offline.html).
   - Build assets (/_next/static, fonts, icons): cache first (file names are content-hashed).
   - Audio saved from the Downloads page lives in the "zaheer-audio" cache and is served from there, with Range support.
   - Content the user chose to download (Mushaf, adhkar pages) lives in "zaheer-saved" and is never evicted automatically. */
const VERSION = 'v52';   // bump on every release so clients pick up the new shell
const SHELL = `zaheer-shell-${VERSION}`;
const PAGES = `zaheer-pages-${VERSION}`;
const SAVED = 'zaheer-saved';
const AUDIO = 'zaheer-audio';
const CORE = [
  '/', '/quran', '/quran/page/1', '/quran/hifz', '/quran/go', '/quran/search',
  '/azkar', '/azkar/tasbih', '/prayer', '/ibadat', '/ibadat/jumuah', '/ibadat/hijri',
  '/journey', '/journey/goals', '/journey/goals/new', '/journey/goals/view', '/journey/habits',
  '/journey/hifz', '/journey/library', '/journey/calendar', '/journey/reports', '/journey/tools',
  '/journey/plan', '/journey/focus',
  '/listen', '/downloads', '/guide', '/campaigns', '/zad', '/theme', '/whats-new', '/sponsor', '/contact',
];
const STATIC = ['/offline.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-48.png', '/sounds/zaheer-chime.mp3', '/logo/word-zaheer.png', '/logo/dot-zaheer.png', '/logo/mark-zaheer.png', '/logo/zaheer-mark.svg'];

// The offline screen is carried inside this worker as well as in the cache: a phone whose storage was
// cleared under pressure still gets ظهير's own page instead of the browser's error page.
const OFFLINE_HTML = "<!doctype html>\n<html lang=\"ar\" dir=\"rtl\">\n<head>\n<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>ظهير — بدون إنترنت</title>\n<style>\n  :root { color-scheme: light dark; }\n  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, 'Segoe UI', Tahoma, sans-serif; background: #25272A; color: #E9E1D3; }\n  main { max-width: 26rem; padding: 2rem; text-align: center; line-height: 1.9; }\n  h1 { font-size: 2.6rem; margin: 0; } small { color: #B8A58A; letter-spacing: .25em; }\n  p { color: #cfc6b6; }\n  nav { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; margin-top: 1.5rem; }\n  a { display: block; padding: .9rem; border-radius: 14px; background: #2e3034; color: #E9E1D3; text-decoration: none; border: 1px solid #44474c; }\n  a:hover { border-color: #B8A58A; }\n  .hint { margin-top: 1.4rem; font-size: .86rem; color: #B8A58A; }\n  button { margin-top: 1.2rem; background: #B8A58A; color: #25272A; border: 0; border-radius: 10px; padding: .7rem 1.4rem; font: inherit; cursor: pointer; }\n</style>\n</head>\n<body>\n<main>\n  <h1>ظهير</h1><small>ZAHEER</small>\n  <p>أنت الآن بدون إنترنت، والصفحة دي مش محفوظة على جهازك. التطبيق كله متاح بدون نت، ودي أسرع الأبواب:</p>\n  <nav>\n    <a href=\"/quran\">المصحف</a><a href=\"/quran/hifz\">أداة الحفظ</a>\n    <a href=\"/azkar\">الأذكار</a><a href=\"/azkar/tasbih\">السبحة</a>\n    <a href=\"/prayer\">مواقيت الصلاة</a><a href=\"/ibadat\">العبادات</a>\n    <a href=\"/ibadat/jumuah\">سنن الجمعة</a><a href=\"/zad\">زاد اليوم</a>\n    <a href=\"/listen\">الاستماع</a><a href=\"/journey\">رحلتي</a>\n    <a href=\"/downloads\">التنزيلات</a><a href=\"/\">الرئيسية</a>\n  </nav>\n  <p class=\"hint\">كل صفحة فتحتها قبل كده محفوظة على جهازك، وتفتح بدون نت زي ما هي.</p>\n  <button onclick=\"location.reload()\">حاول مرة أخرى</button>\n</main>\n</body>\n</html>\n";
const offlineResponse = () => new Response(OFFLINE_HTML, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

// A capped wait: whatever is slow, install always finishes, so the worker can take over and serve the home.
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

const assetsIn = (html) => [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]))];

async function cachePage(cacheName, url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok || res.redirected) return false;
  const html = await res.clone().text();
  await (await caches.open(cacheName)).put(url, res);
  const shell = await caches.open(SHELL);
  await Promise.all(assetsIn(html).map(async (a) => { if (!(await shell.match(a))) { try { await shell.add(a); } catch { /* skip */ } } }));
  return true;
}

// Save one page's HTML alone, without waiting on the scripts it points at.
async function cacheDoc(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok || res.redirected) return false;
  await (await caches.open(PAGES)).put(url, res);
  return true;
}

// Save every page in CORE that is not already stored, one at a time: a first open fills the app in the
// background without a burst of parallel requests, and a later open finds the work already done.
async function warmCore() {
  const pages = await caches.open(PAGES);
  for (const u of CORE) {
    try { if (await pages.match(u)) continue; await cachePage(PAGES, u); } catch { /* skip this page */ }
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // Activation must be a blink, not a download: this worker saves the home's own HTML and nothing else, then
    // takes over. Everything heavier (the scripts, the icons, the other pages) is saved afterwards, by the worker
    // itself once it is live. A phone that closes the app half a second after the first open still gets an app
    // that opens offline instead of the browser's error page.
    // the fallback first: it is the one response that has to work on a phone that has never saved a page
    await withTimeout((await caches.open(SHELL)).add('/offline.html'), 1500).catch(() => {});
    await withTimeout(cachePage(PAGES, '/'), 2200).catch(() => {});
    // Take over at once, first install or update. A phone stuck behind an old shell cannot be asked to press
    // anything: its page may never mount to show the prompt.
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const old = keys.filter((k) => (k.startsWith('zaheer-shell-') && k !== SHELL) || (k.startsWith('zaheer-pages-') && k !== PAGES));
    if (old.length) {
      // Re-save the user's downloads against the new build so they keep working offline, then drop the old shell.
      const saved = await caches.open(SAVED);
      for (const req of await saved.keys()) { try { await cachePage(SAVED, new URL(req.url).pathname); } catch { /* offline: keep the old copy */ } }
      // Drop the old shell only once this build's shell actually holds something, so the app is never
      // left with nothing to serve offline. navigator.onLine is not a reliable signal here.
      const freshShell = await caches.open(SHELL);
      const freshPages = await caches.open(PAGES);
      // retire the old set only when this build can actually open the app offline: a shell and the home page
      const canOpen = (await freshShell.keys()).length > 0 && !!(await freshPages.match('/'));
      if (canOpen) for (const k of old) await caches.delete(k);
      // A shell whose scripts are gone is not worth keeping, and it is exactly the state a phone lands in when a
      // deploy changes every chunk name: the page paints and nothing mounts. When this build has its own shell,
      // the old set goes, full or not.
      // never drop the previous shell and its pages until this build has one of each
      else for (const k of old) if (!(await (await caches.open(k)).keys()).length) await caches.delete(k);
    }
    await self.clients.claim();
    // Now that the worker is live and serving, fill in what the home needs: its scripts, the icons, the fonts,
    // and then every page in the app's own set. The worker does this itself, so a phone whose first open was
    // three seconds long still has the whole app offline without waiting for a second visit or a message.
    e.waitUntil((async () => {
      await cachePage(PAGES, '/').catch(() => {});
      const shell = await caches.open(SHELL);
      await Promise.all(STATIC.map((u) => shell.add(u).catch(() => {})));
      await warmCore();
    })());
    // This replaced an older worker, so whatever is on screen may be a shell whose scripts no longer exist.
    // Reload it once; activation does not repeat, so this cannot loop.
    if (old.length) {
      const cs = await self.clients.matchAll({ type: 'window' });
      for (const c of cs) { try { await c.navigate(c.url); } catch { /* ignore */ } }
    }
  })());
});

async function rangeResponse(req, res) {
  const range = req.headers.get('range');
  if (!range) return res;
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const size = buf.byteLength;
  const start = m && m[1] ? Number(m[1]) : 0;
  const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' },
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Audio: downloaded files first (any origin), otherwise the network.
  if (req.destination === 'audio' || /\.(mp3|ogg|m4a)$/i.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = (await caches.match(url.href.split('#')[0], { cacheName: AUDIO, ignoreSearch: true })) || (url.origin === location.origin && (await caches.match(url.pathname, { cacheName: SHELL })));
      if (hit) return rangeResponse(req, hit);
      return fetch(req).catch(() => new Response('', { status: 504, statusText: 'offline' }));
    })());
    return;
  }
  if (url.origin !== location.origin) return;
  // A navigation is always answered, including the areas that are never cached (/admin, /manage, /auth, /api):
  // offline they must land on ظهير's own screen, and returning nothing here is exactly how the browser's error
  // page gets shown instead.
  if (req.mode !== 'navigate' && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/') || url.pathname.startsWith('/admin') || url.pathname.startsWith('/manage'))) return;

  // Immutable build assets and public files.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/data/') || url.pathname.startsWith('/sounds/') || url.pathname.startsWith('/logo/') || url.pathname.startsWith('/fonts/')) {
    e.respondWith((async () => {
      const hit = await caches.match(req, { ignoreSearch: url.pathname.startsWith('/data/') });
      if (hit) return hit;
      const res = await fetch(req).catch(() => null);
      if (!res) return new Response('', { status: 504, statusText: 'offline' });
      if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
      return res;
    })());
    return;
  }

  // Page navigations: network first, remember the result, serve the copy when offline.
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      // A cached page is only worth serving when the scripts it points at are still in the shell. Otherwise the
      // client would boot an HTML whose chunks are gone: a blank screen, or Chrome's own error page.
      const usable = async (hit) => {
        if (!hit) return null;
        try {
          const html = await hit.clone().text();
          const shell = await caches.open(SHELL);
          const need = assetsIn(html);
          const have = await Promise.all(need.map((a) => shell.match(a)));
          if (need.every((_, i) => have[i])) return hit;
          await Promise.all(need.filter((_, i) => !have[i]).map((a) => shell.add(a).catch(() => {})));
          const again = await Promise.all(need.map((a) => shell.match(a)));
          return need.every((_, i) => again[i]) ? hit : null;
        } catch { return null; }
      };
      // Every step is guarded: a rejected promise here becomes the browser's own error page, so the chain
      // ends on the screen this app designed rather than on nothing.
      // A page this phone already holds, or nothing. Used where "no answer yet" must not be read as "offline".
      const held = async () => {
        for (const name of [SAVED, PAGES]) {
          try { const hit = await usable(await caches.match(url.pathname, { cacheName: name })); if (hit) return hit; } catch { /* next */ }
        }
        return null;
      };
      const saved = async () => {
        const h = await held();
        if (h) return h;
        try { const doc = await caches.match('/offline.html'); if (doc) return doc; } catch { /* inline */ }
        return offlineResponse();
      };
      const remember = (res) => e.waitUntil((async () => {
        const copy = res.clone();
        const s2 = await caches.open(SAVED);
        if (await s2.match(url.pathname)) await s2.put(url.pathname, copy.clone());
        await (await caches.open(PAGES)).put(url.pathname, copy);
      })());
      // A stalled connection must never leave the app on a blank splash: if the network has not answered in
      // a few seconds, serve the saved page and let the request finish in the background.
      // A fetch that rejects is the ordinary offline case, not an error to pass on: with no connection the
      // request fails in milliseconds, and letting that rejection through would show Chrome's error page
      // instead of the copy this phone already holds. Both a rejection and a stall end in the saved page.
      const net = fetch(req).catch(() => null);
      const wait = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
      const done = async (res) => {
        if (res.ok && !res.redirected) { remember(res); return res; }
        if (res.ok && res.redirected) {
          // Handing a redirected response back for a navigation is refused by the browser, which then shows its
          // own error page. Follow it once and return the destination itself.
          try {
            const again = await fetch(res.url, { credentials: 'same-origin' });
            if (again.ok && !again.redirected) { remember(again); return again; }
          } catch { /* fall through */ }
          return saved();
        }
        // 404 and friends are real pages and are shown as they are; a server-side failure is not a page.
        if (res.status < 500) return res;
        return saved();
      };
      const first = await Promise.race([net, wait(4000)]);
      if (first) return done(first);
      e.waitUntil(net.then((res) => { if (res && res.ok && !res.redirected) remember(res); }).catch(() => {}));
      // A page this phone already holds is shown at once, which is what the four seconds are for. A page it has
      // never seen is a different case: the network is merely slow, so wait for it rather than tell the reader
      // there is no connection. Only a request that never answers at all ends on the offline screen.
      const quick = await held();
      if (quick) return quick;
      const later = await Promise.race([net, wait(11000)]);
      if (later) return done(later);
      return saved();
    })());
  }
});

// Messages from the Downloads page.
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'save-pages' && Array.isArray(d.urls)) {
    e.waitUntil((async () => {
      let done = 0;
      for (const u of d.urls) {
        try { await cachePage(SAVED, u); } catch { /* keep going */ }
        done++;
        if (done % 3 === 0 || done === d.urls.length) e.source?.postMessage({ type: 'progress', job: d.job, done, total: d.urls.length });
      }
    })());
  }
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find((c) => new URL(c.url).origin === location.origin);
    if (open) { await open.focus(); open.navigate?.(target); } else await self.clients.openWindow(target);
  })());
});

self.addEventListener('message', (e) => { if (e.data && e.data.type === 'skip-waiting') self.skipWaiting(); });

// The rest of the app's pages are saved after the worker is live, so the offline home is never held hostage
// to thirteen pages finishing. Sent by the page once it is controlled.
self.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'warm-pages') return;
  e.waitUntil(warmCore());
});

// A deploy that did not touch this file still has to refresh the offline set: the page tells us its build id,
// and when it differs from the one we cached we re-save the pages and the assets they need, keeping the old
// set intact until the new one is complete.
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type !== 'refresh-shell' || !d.build) return;
  e.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    const cur = await shell.match('/__build');
    const have = cur ? await cur.text() : '';
    if (have === String(d.build)) return;
    await Promise.all(CORE.map((u) => cachePage(PAGES, u).catch(() => {})));
    await shell.put('/__build', new Response(String(d.build)));
  })());
});

// Background notifications (Web Push): they arrive even when no Zaheer page is open.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const silent = d.silent === true;
  const gentle = d.tag === 'zaheer-dhikr';   // «رفيق الذكر»: a short buzz, not the adhan pattern
  e.waitUntil(self.registration.showNotification(d.title || 'ظهير', {
    body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-48.png', tag: d.tag || 'zaheer', renotify: !silent,
    silent, vibrate: silent ? undefined : gentle ? [120, 80, 120] : [500, 250, 500, 250, 1000], data: { url: d.url || '/' }, dir: 'rtl', lang: 'ar',
  }));
});
