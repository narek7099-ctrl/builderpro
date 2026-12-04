/* Sharp corners for the styles the app writes while it runs (2026-11-29).
   tools/corners.py squares the radii in portal/app.css and the page's own
   <style> blocks at build time. Some screens add their own <style> from
   JavaScript; this copies the radius rules of each one as it appears, with
   the same selectors behind html:not([data-bpcorner=round]), using the same
   rules as corners.py: circles (50%, or at least half the width/height the
   rule sets) and tiny radii (2px and under) stay; pills go square. */
(function () {
  'use strict';
  var NOT = 'html:not([data-bpcorner=round]):not(:has(>body.bp-home)):not(:has(>body.bp-signing))'; /* homeowner pages and customer link pages (estimate, invoice, signing) stay rounded */
  /* kept round on purpose: the sign-in screen and the crew clock-in button */
  var EXEMPT = /bpxLogin|bpxSetPw|\.lg-|\.ck-btn|\.chm-go|#ca-go|#chm-go/;
  var PROPS = ['border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'];
  var out = document.createElement('style'); out.id = 'bpCornersRt';
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null;

  function px(v) { var m = /^(-?[\d.]+)px$/.exec(String(v).trim()); return m ? parseFloat(m[1]) : null; }
  function sharpen(v, half) {
    v = String(v || '').trim(); if (!v || v === '0' || v === '0px' || /^(inherit|initial|unset)$/.test(v) || v.indexOf('/') > -1) return null;
    var changed = false;
    var parts = v.split(/\s+/).map(function (p) {
      var keep;
      if (/%$/.test(p)) keep = parseFloat(p) >= 30;
      else { var n = px(p); keep = n != null && (n <= 2 || (half != null && n >= half - 0.5)); }
      if (!keep) changed = true;
      return keep ? p : '0';
    });
    return changed ? parts.join(' ') : null;
  }
  /* on a phone (#bpx.bp-m) the same rules again with soft corners instead of square (2026-12-04, tools/corners.py SOFT) */
  var SOFT = 12;
  function soften(v, half) {
    v = String(v || '').trim(); if (!v || v === '0' || v === '0px' || /^(inherit|initial|unset)$/.test(v) || v.indexOf('/') > -1) return null;
    return v.split(/\s+/).map(function (p) {
      if (/%$/.test(p)) return parseFloat(p) >= 30 ? p : '0';
      var n = (p === '0' || p === '0px') ? 0 : px(p);
      if (n == null) return SOFT + 'px';
      if (n <= 2 || (half != null && n >= half - 0.5)) return p;
      return Math.min(n, SOFT) + 'px';
    }).join(' ');
  }
  function phonePrefix(sel) {
    var res = [], depth = 0, cur = '';
    for (var i = 0; i < sel.length; i++) { var c = sel[i]; if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--; if (c === ',' && !depth) { res.push(cur); cur = ''; } else cur += c; }
    res.push(cur);
    return res.map(function (s) { return s.trim(); }).filter(function (s) { return s && !EXEMPT.test(s) && !/^(html|:root|body)(?![\w-])/.test(s); }).map(function (s) {
      return /^#bpx(?![\w-])/.test(s) ? NOT + ' #bpx.bp-m' + s.slice(4) : NOT + ' #bpx.bp-m ' + s;
    }).join(',');
  }
  function prefix(sel) {
    var res = [], depth = 0, cur = '';
    for (var i = 0; i < sel.length; i++) { var c = sel[i]; if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--; if (c === ',' && !depth) { res.push(cur); cur = ''; } else cur += c; }
    res.push(cur);
    return res.filter(function (s) { return s.trim() && !EXEMPT.test(s); }).map(function (s) {
      s = s.trim();
      if (/^html(?![\w-])/.test(s)) return NOT + s.slice(4);
      if (s.indexOf(':root') === 0) return NOT + s.slice(5);
      return NOT + ' ' + s;
    }).join(',');
  }
  function copy(rules) {
    var txt = '';
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.cssRules && r.media) { var sub = copy(r.cssRules); if (sub) txt += '@media ' + r.media.mediaText + '{' + sub + '}'; continue; }
      if (r.cssRules && r.conditionText != null && !r.selectorText) { var s2 = copy(r.cssRules); if (s2) txt += '@supports ' + r.conditionText + '{' + s2 + '}'; continue; }
      if (!r.selectorText || !r.style) continue;
      var st = r.style, w = px(st.getPropertyValue('width')) || px(st.getPropertyValue('min-width')), h = px(st.getPropertyValue('height')) || px(st.getPropertyValue('min-height'));
      /* a circle only when the rule makes the box square; a pill (height alone) goes square */
      var half = (w && h && Math.abs(w - h) <= 2) ? Math.min(w, h) / 2 : null, decl = [];
      PROPS.forEach(function (k) {
        var v = st.getPropertyValue(k); if (!v) return;
        var s = sharpen(v, half); if (s != null) decl.push(k + ':' + s + (st.getPropertyPriority(k) ? ' !important' : ''));
      });
      var pre = decl.length ? prefix(r.selectorText) : '';
      if (pre) txt += pre + '{' + decl.join(';') + '}';
      var soft = [];
      if (decl.length) PROPS.forEach(function (k) { var v = st.getPropertyValue(k); if (!v) return; var s2 = soften(v, half); if (s2 != null) soft.push(k + ':' + s2 + (st.getPropertyPriority(k) ? ' !important' : '')); });
      var pp = soft.length ? phonePrefix(r.selectorText) : '';
      if (pp) txt += pp + '{' + soft.join(';') + '}';
    }
    return txt;
  }
  function take(el) {
    if (!el || el === out || el.tagName !== 'STYLE' || el.hasAttribute('data-bundle')) return;
    if (seen) { if (seen.has(el)) return; seen.add(el); } else { if (el._bpc) return; el._bpc = 1; }
    var rules; try { rules = el.sheet && el.sheet.cssRules; } catch (e) { return; }
    if (!rules || !rules.length) return;
    var t = copy(rules); if (t) out.appendChild(document.createTextNode(t));
    if (out.parentNode !== document.head || out !== document.head.lastElementChild) document.head.appendChild(out);
  }
  function scan() { document.querySelectorAll('style').forEach(take); }
  var queued = false;
  new MutationObserver(function (ms) {
    for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) {
      var n = ms[i].addedNodes[j];
      if (n.nodeType === 1 && (n.tagName === 'STYLE' || n.querySelector && n.querySelector('style'))) {
        if (!queued) { queued = true; setTimeout(function () { queued = false; scan(); }, 0); }
        return;
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
})();
