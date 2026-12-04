/* Tablets run the app layout (owner, 2026-12-04: the iPad should feel like an app, like the
   Base44 try). The phone screens switch their layout with width rules, @media (max-width: 760px)
   and friends, which an iPad (1024-1366 wide) never meets. On a tablet this turns those rules on
   and the computer-only ones (min-width) off, in place, so every screen lays out the way it does
   on a phone inside the centered app column. Only the app's own rules are touched (#bpx, .bpx-,
   .bp-m, .hl-, .st-); the website and the homeowner pages (#bpSign) keep theirs.
   Width rules are read against the 720px app column: a rule for screens up to 760px applies,
   one for screens up to 600px (small phones) does not, one for 1000px and up does not. */
(function () {
  'use strict';
  if (!window.bpIsTablet) return;
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
  function ours(r) {
    var t = ''; try { t = r.cssText || ''; } catch (e) { return false; }
    return /#bpx|\.bpx-|\.bp-m|\.hl-|\.st-/.test(t) && !/#bpSign|bp-home|bp-signing/.test(t);
  }
  /* every width condition is read against the app column (W px), whatever the screen is */
  var W = 720;
  function recast(m) {
    var parts = m.split(','), out = [], touched = false;
    parts.forEach(function (q) {
      var ok = true, had = false;
      var rest = q.replace(/\(\s*(max|min)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)/g, function (_, k, x) {
        had = true; x = +x; if (k === 'max' ? W > x : W < x) ok = false; return '';
      });
      if (!had) { out.push(q.trim()); return; }
      touched = true;
      if (!ok) return;
      rest = rest.replace(/\band\s*(?=\band\b|$)/g, '').replace(/^\s*and\b|\band\s*$/g, '').replace(/\s+and\s+and\s+/g, ' and ').trim();
      out.push(rest || 'all');
    });
    if (!touched) return null;
    return out.length ? out.join(', ') : 'not all';
  }
  function flip(rules) {
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.media && r.cssRules && typeof r.media.mediaText === 'string') {
        var n = ours(r) ? recast(r.media.mediaText) : null;
        if (n != null) { try { r.media.mediaText = n; } catch (e) {} if (r.media.mediaText === n) continue; }
        try { flip(r.cssRules); } catch (e) {}
      } else if (r.cssRules && r.cssRules.length && r.type !== 7) {   /* @supports, @layer; not @keyframes */
        try { flip(r.cssRules); } catch (e) {}
      }
    }
  }
  function sheet(s) {
    if (!s || (seen && seen.has(s))) return;
    var rules; try { rules = s.cssRules; } catch (e) { return; }     /* another site's stylesheet */
    if (!rules) return;
    if (seen) seen.add(s);
    flip(rules);
  }
  function all() { for (var i = 0; i < document.styleSheets.length; i++) sheet(document.styleSheets[i]); }
  document.documentElement.classList.add('bp-tab');
  all();
  document.addEventListener('DOMContentLoaded', all);
  window.addEventListener('load', all);
  /* screens that add their own <style> or a stylesheet later */
  if (window.MutationObserver) new MutationObserver(function (ms) {
    var any = false;
    ms.forEach(function (m) { if (m.target && m.target.tagName === 'STYLE') any = true; m.addedNodes && Array.prototype.forEach.call(m.addedNodes, function (n) {
      if (n.tagName === 'STYLE') any = true;
      else if (n.tagName === 'LINK' && /stylesheet/.test(n.rel)) n.addEventListener('load', function () { sheet(n.sheet); });
    }); });
    if (any) all();
  }).observe(document.documentElement, { childList: true, subtree: true });
  /* a <style> whose text changes keeps its sheet object but gets new rules */
  window.bpTabletRefresh = function () { if (seen) seen = new WeakSet(); all(); };
})();
