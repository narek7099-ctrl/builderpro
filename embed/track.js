/* Old name of the BuilderPro traffic snippet, kept for snippets already pasted.
   Loads embed/bp.js with the same ?u= (ad blockers drop "track" names; see bp.js). */
(function () { var me = document.currentScript; if (!me || window.__bpTrack) return; var s = document.createElement('script'); s.async = true; s.src = me.src.replace(/\/track\.js/, '/bp.js'); if (me.getAttribute('data-endpoint')) s.setAttribute('data-endpoint', me.getAttribute('data-endpoint')); (document.head || document.documentElement).appendChild(s); })();
