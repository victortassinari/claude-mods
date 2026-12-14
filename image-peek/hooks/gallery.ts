// Gallery page (/peek gallery). It re-reads list.js every 2 s without reloading.
export const GALLERY = `<!doctype html><html lang="en"><meta charset="utf-8"><title>What Claude saw</title>
<style>
body{margin:0;background:#111;color:#ddd;font:14px system-ui,sans-serif}
h1{font-size:16px;margin:16px}
#g{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;padding:0 16px 16px}
figure{margin:0;background:#1c1c1c;border-radius:8px;overflow:hidden;cursor:zoom-in}
img{display:block;width:100%;height:220px;object-fit:contain;background:#000}
figcaption{padding:8px;word-break:break-word}
#z{position:fixed;inset:0;background:#000e;display:none;cursor:zoom-out}
#z img{width:100%;height:100%}
</style>
<h1>What Claude saw (newest first)</h1><div id="g"></div><div id="z"><img></div>
<script>
let before='',current=0
const g=document.getElementById('g'),z=document.getElementById('z'),big=z.firstElementChild
const url=p=>p.split('/').map(encodeURIComponent).join('/')
function show(i){const l=window.IMAGES||[];if(!l[i])return;current=i;big.src=url(l[i]);z.style.display='block'}
z.onclick=()=>z.style.display='none'
onkeydown=e=>{if(e.key==='Escape')z.style.display='none';if(e.key==='ArrowRight')show(current+1);if(e.key==='ArrowLeft')show(current-1)}
function draw(){const l=window.IMAGES||[],s=l.join('|');if(s===before)return;before=s
g.replaceChildren(...l.map((c,i)=>{const f=document.createElement('figure'),m=document.createElement('img'),t=document.createElement('figcaption')
m.src=url(c);m.loading='lazy';t.textContent=c.split('/').pop();f.append(m,t);f.onclick=()=>show(i);return f}))}
function poll(){const s=document.createElement('script');s.src='list.js?'+Date.now();s.onload=()=>{draw();s.remove()};s.onerror=()=>s.remove();document.body.append(s)}
poll();setInterval(poll,2000)
</script></html>`
