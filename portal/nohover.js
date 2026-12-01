/* Hover effects only where there is a mouse (2026-12-01).
   On a phone or iPad, a tap fires :hover and the hover look stays stuck on whatever was
   tapped until you tap somewhere else, one of the tells that an app is "a website".
   On devices whose main pointer can't hover, this takes the :hover selectors out of every
   stylesheet the page has (the bundle, the page's own <style> blocks and any a screen adds
   later), so taps show the pressed (:active) look only. Computers keep their hover effects.
   A rule with mixed selectors ("a:hover, a.on") keeps its non-hover part. */
(function () {
  'use strict';
  if (!window.matchMedia || window.matchMedia('(hover: hover)').matches) return;
  var HOV = /:hover\b/;
  function splitSel(s) {
    var out = [], d = 0, cur = '';
    for (var i = 0; i < s.length; i++) { var c = s[i]; if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; if (c === ',' && !d) { out.push(cur); cur = ''; } else cur += c; }
    out.push(cur); return out;
  }
  function clean(list) {
    if (!list) return;
    for (var i = list.length - 1; i >= 0; i--) {
      var r = list[i];
      try {
        if (r.cssRules && !r.selectorText) { clean(r.cssRules); continue; }   /* @media, @supports, @layer */
        var sel = r.selectorText; if (!sel || !HOV.test(sel)) continue;
        var keep = splitSel(sel).filter(function (s) { return !HOV.test(s); });
        if (keep.length) r.selectorText = keep.join(','); else r.parentStyleSheet && (r.parentRule ? r.parentRule.deleteRule(i) : r.parentStyleSheet.deleteRule(i));
      } catch (e) { /* a rule the browser won't let us touch: leave it */ }
    }
  }
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
  function take(sheet) {
    if (!sheet || (seen && seen.has(sheet))) return;
    var rules; try { rules = sheet.cssRules; } catch (e) { return; }   /* other sites' stylesheets (fonts) */
    if (!rules) return;
    if (seen) seen.add(sheet);
    clean(rules);
  }
  function scan() { for (var i = 0; i < document.styleSheets.length; i++) take(document.styleSheets[i]); }
  scan();
  document.addEventListener('DOMContentLoaded', scan);
  window.addEventListener('load', scan);
  var q = false;
  new MutationObserver(function (ms) {
    for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) {
      var n = ms[i].addedNodes[j];
      if (n.nodeType === 1 && (n.tagName === 'STYLE' || n.tagName === 'LINK')) {
        if (n.tagName === 'LINK') n.addEventListener('load', scan);
        if (!q) { q = true; setTimeout(function () { q = false; scan(); }, 0); }
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
