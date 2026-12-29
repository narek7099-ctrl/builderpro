/* ==================================================================
   Google and Apple sign-in inside the BuilderPro app (iPhone, iPad, Android).

   On the website the page simply goes to Google or Apple and comes back.
   Inside the app that can't work: Google refuses to show its sign-in inside
   an app's own web view, and the iPhone app may only show BuilderPro's pages.
   So the app opens the phone's real browser sheet, and the answer comes back
   to the app on its own address, com.builderpro.app://auth.

     bpNativeOAuth(sb, provider, {link})  -> a promise, or null on the website
        sb     the page's Supabase client
        link   true to add this login to the person already signed in
               (an invited team member), instead of signing someone in
     bpNativeOAuthResume(sb)   finishes a sign-in that was under way when the
                               phone closed the app behind the browser

   The answer is a one-time code (PKCE), swapped for the session here, so no
   login token ever travels in the address.

   Needs, outside this file: the address above in Supabase > Authentication >
   URL configuration > Redirect URLs, and the app registered for it
   (ios/App/App/Info.plist, android AndroidManifest.xml). See docs/APP-STORES.md.
   ================================================================== */
(function () {
  var C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  var BACK = 'com.builderpro.app://auth', KEY = 'bp-native-oauth';
  var P = function (n) { return (C.Plugins && C.Plugins[n]) || (C.registerPlugin ? C.registerPlugin(n) : null); };
  var Browser = P('Browser'), App = P('App');
  var mine = function (u) { return String(u || '').toLowerCase().indexOf(BACK) === 0; };
  var wait = null;        // { ok, no } while the browser sheet is open
  var early = '';         // an answer that arrived before the page was ready for it

  function side(sb) {
    if (!window.supabase || !supabase.createClient || !sb || !sb.supabaseUrl) return null;
    return supabase.createClient(sb.supabaseUrl, sb.supabaseKey, { auth: { flowType: 'pkce', storageKey: KEY, detectSessionInUrl: false, persistSession: true, autoRefreshToken: false } });
  }
  /* the code in the answer becomes the session of the page's own client */
  function finish(sb, c, url) {
    var u; try { u = new URL(url); } catch (e) { return Promise.reject(new Error('bad answer')); }
    var q = u.searchParams, err = q.get('error_description') || q.get('error'), code = q.get('code');
    if (err) return Promise.reject(new Error(err));
    if (!code) return Promise.reject(new Error('no code'));
    return c.auth.exchangeCodeForSession(code).then(function (r) {
      if (r.error || !r.data || !r.data.session) throw (r.error || new Error('no session'));
      var s = r.data.session;
      return sb.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
    }).then(function (r) {
      if (r && r.error) throw r.error;
      try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf(KEY) === 0) localStorage.removeItem(k); }); } catch (e) {}
      return true;
    });
  }
  if (App) {
    App.addListener('appUrlOpen', function (e) {
      var url = e && e.url; if (!mine(url)) return;
      try { if (Browser) Browser.close(); } catch (x) {}
      if (wait) { var w = wait; wait = null; w.ok(url); } else early = url;
    });
    try { App.getLaunchUrl().then(function (r) { if (r && mine(r.url) && !wait) early = r.url; }).catch(function () {}); } catch (e) {}
  }
  /* they closed the browser sheet without finishing */
  if (Browser) Browser.addListener('browserFinished', function () { setTimeout(function () { if (wait) { var w = wait; wait = null; w.no(new Error('closed')); } }, 800); });

  window.bpNativeOAuth = function (sb, provider, opts) {
    var c = side(sb); if (!c || !Browser) return Promise.reject(new Error('not ready'));
    var o = { provider: provider, options: { redirectTo: BACK, skipBrowserRedirect: true } };
    var pre = opts && opts.link
      ? sb.auth.getSession().then(function (r) { var s = r && r.data && r.data.session; if (!s) throw new Error('signed out'); return c.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token }); })
          .then(function (r) { if (r && r.error) throw r.error; return c.auth.linkIdentity(o); })
      : c.auth.signInWithOAuth(o);
    return Promise.resolve(pre).then(function (r) {
      if (r.error || !r.data || !r.data.url) throw (r.error || new Error('no address'));
      var got = new Promise(function (ok, no) { wait = { ok: ok, no: no }; });
      return Browser.open({ url: r.data.url, presentationStyle: 'popover' }).then(function () { return got; });
    }).then(function (url) { return finish(sb, c, url); });
  };
  window.bpNativeOAuthResume = function (sb) {
    if (!early) return Promise.resolve(false);
    var url = early, c = side(sb); early = '';
    return c ? finish(sb, c, url).catch(function () { return false; }) : Promise.resolve(false);
  };
})();
