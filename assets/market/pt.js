/* the contractor pages' counter (tools/build-pros.py), the same as TRACK in tools/build-pages.py */
/* counts this visit and clicks (phone taps, contractor sign-ups) for Command Center > Website. No names, numbers or IPs. */
/* "Send to someone" buttons ([data-share]): the phone's own share sheet, or the link copied. The link is marked so opens from a shared link can be counted. */
(function(){document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-share]');if(!b)return;e.preventDefault();
var u=location.origin+location.pathname+'?utm_source=share',t=b.getAttribute('data-share')||document.title;
function done(m){var l=b.querySelector('span:last-child')||b,o=l.textContent;l.textContent=m;setTimeout(function(){l.textContent=o},1800)}
if(navigator.share){navigator.share({title:document.title,text:t,url:u}).catch(function(){});return}
try{navigator.clipboard.writeText(u).then(function(){done('Link copied')},function(){done('Copy the address above')})}catch(x){done('Copy the address above')}});})();
(function(){try{
var on=/[?&]track=1\b/.test(location.search)||(!/^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname)&&!navigator.webdriver&&!/bot|crawl|spider|slurp|lighthouse|preview|headless|externalagent|facebookexternalhit|GoogleOther|Google-|adbeat/i.test(navigator.userAgent));
if(!on)return;var K='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InR0end6b3VoaXdkd2FtdWltaHBvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMTc2NjgsImV4cCI6MjA5ODY5MzY2OH0.oVqdHZlZLWJd_8nkgPRA9VgAqY4ytg51N1mT3Hqekso',U='https://ttzwzouhiwdwamuimhpo.supabase.co/rest/v1/rpc/market_track';
function rid(){var a='';for(var i=0;i<20;i++)a+='abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random()*36));return a;}
function g(s,k){try{return s.getItem(k)||''}catch(e){return ''}}function p(s,k,v){try{s.setItem(k,v)}catch(e){}}
var v=g(localStorage,'bpm_vid');if(!v){v=rid();p(localStorage,'bpm_vid',v);}var s=g(sessionStorage,'bpm_sid');if(!s){s=rid();p(sessionStorage,'bpm_sid',s);}
var ref='';try{ref=document.referrer?new URL(document.referrer).hostname:'';}catch(e){}if(ref===location.hostname)ref='';
var u=new URLSearchParams(location.search),d=/iPad|Tablet/i.test(navigator.userAgent)?'tablet':/Mobi|Android|iPhone/i.test(navigator.userAgent)?'phone':'desktop';
function send(ev){try{fetch(U,{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',apikey:K,Authorization:'Bearer '+K},body:JSON.stringify({e:{v:v,s:s,d:d,src:(u.get('utm_source')||'').slice(0,40),ref:ref,e:ev}})}).catch(function(){});}catch(e){}}
var path=location.pathname.slice(0,200),k=document.body.getAttribute('data-k')||'visit',first=!g(sessionStorage,'bpm_seen');p(sessionStorage,'bpm_seen','1');
var ev=[{k:k,p:path,q:document.body.getAttribute('data-q')||undefined,near:document.body.getAttribute('data-near')||undefined,pro:document.body.getAttribute('data-pro')||undefined}];if(first&&k!=='visit')ev.unshift({k:'visit',p:path});send(ev);
document.addEventListener('click',function(e){var el=e.target.closest&&e.target.closest('[data-t]');if(el)send([{k:el.getAttribute('data-t'),p:path,pro:el.getAttribute('data-pro')||undefined}]);},true);
}catch(e){}})();
/* anything that breaks on this page is reported to Command Center > Errors (the same scrubbed report the app sends: no names, emails or numbers) */
(function(){try{if(window.bpErrors)return;var s=document.createElement('script');s.src='/portal/errors.js?v=20261118c';s.async=true;document.head.appendChild(s);}catch(e){}})();
