import {STORAGE_KEY,PRE_IMPORT_KEY,FONT_SIZES,validState,parseRoute,escapeHTML as esc,searchPages,searchMatches,findMatchRanges,positionRatio,readingMinutes} from './core.js';
let data,state;let storageOK=true,focus=false,settingsOpen=false,offlineReady=false,updateWorker=null,installPrompt=null,searchReturn=null,pendingPassageTarget=null,pendingImport=null,lastAnchor=null,undoRead=null,lastWidth=typeof innerWidth==='number'?innerWidth:1280;
try{state=validState(JSON.parse(localStorage.getItem(STORAGE_KEY)));}catch{state=validState(null);storageOK=false;}
const $=s=>document.querySelector(s),t=(fr,en)=>state.language==='en'?en:fr,lang=()=>state.language==='en'?'en':'fr';
function save(){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));}catch{storageOK=false;toast(t('La sauvegarde locale est indisponible.','Local saving is unavailable.'));}}
function toast(s,action){
  const el=$('#toast');if(!el)return;
  if(action){el.innerHTML=`<span>${esc(s)}</span> <button type="button" class="toast-action" data-action="${action.type}">${esc(action.label)}</button>`;}
  else{el.textContent=s;}
  el.classList.add('visible');clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>el.classList.remove('visible'),action?5000:2800);
}
const page=id=>data.pages.find(p=>p.id===id),chapter=id=>data.chapters.find(c=>c.id===id);
const title=p=>p[lang()].title;
function route(){return parseRoute(location.hash);}
function go(hash){if(location.hash===hash){render();requestAnimationFrame(()=>applyRouteScroll(route()));}else location.hash=hash;}
function percent(){return Math.round(state.read.length/83*100);}
function nextUnread(afterNumber=0){return data.pages.find(p=>p.number>afterNumber&&!state.read.includes(p.id))||data.pages.find(p=>!state.read.includes(p.id))||null;}
function topOffset(){const tb=$('.topbar');return tb?Math.max(56,tb.getBoundingClientRect().bottom+8):90;}
function instantScroll(y){
  const root=document.documentElement;
  const prev=root.style.scrollBehavior;
  root.style.scrollBehavior='auto';
  window.scrollTo(0,Math.max(0,Math.round(y)));
  requestAnimationFrame(()=>{root.style.scrollBehavior=prev;});
}
function captureAnchor(){
  const r=route();if(r.kind!=='page')return null;
  const max=Math.max(0,document.documentElement.scrollHeight-innerHeight);
  const ratio=max>0?Math.min(1,Math.max(0,scrollY/max)):0;
  if(scrollY<60)return {ratio,passageId:null,passageOffset:0};
  const topY=topOffset();
  const nodes=[...document.querySelectorAll('.reading-body [data-passage]')];
  let best=nodes.find(el=>{const b=el.getBoundingClientRect();return b.bottom>topY&&b.height>0;});
  if(!best&&nodes.length)best=nodes[nodes.length-1];
  if(!best)return {ratio,passageId:null,passageOffset:0};
  const rect=best.getBoundingClientRect();
  const passageOffset=Math.max(0,Math.min(1,(topY-rect.top)/Math.max(1,rect.height)));
  return {ratio,passageId:best.dataset.passage,passageOffset};
}
function restoreAnchor(anchor){
  if(!anchor){instantScroll(0);return;}
  if(anchor.passageId){
    const el=document.querySelector(`.reading-body [data-passage="${anchor.passageId}"]`);
    if(el){
      const rect=el.getBoundingClientRect();
      const targetY=rect.top+scrollY-topOffset()+(anchor.passageOffset||0)*rect.height;
      instantScroll(targetY);
      return;
    }
  }
  const max=Math.max(0,document.documentElement.scrollHeight-innerHeight);
  instantScroll((anchor.ratio||0)*max);
}
function currentProgress(){
  const r=route();
  if(r.kind==='page'){
    const anchor=captureAnchor();
    if(anchor){lastAnchor=anchor;state.positions[r.id]=anchor;save();}
  }
}
function switchLanguage(l){
  const anchor=captureAnchor();
  state.language=l;
  save();
  render();
  requestAnimationFrame(()=>restoreAnchor(anchor));
}
function setFont(nextSize,focusSelector){
  if(!FONT_SIZES.includes(nextSize))return;
  const anchor=captureAnchor();
  state.font=nextSize;
  save();
  document.documentElement.style.setProperty('--reader-size',state.font+'px');
  updateSettingsUI();
  requestAnimationFrame(()=>{
    restoreAnchor(anchor);
    if(focusSelector)$(focusSelector)?.focus({preventScroll:true});
  });
}
function updateSettingsUI(){
  const trig=$('[data-action="toggle-settings"]');
  if(trig)trig.textContent=`Aa · ${state.font} px`;
  const readout=$('.font-readout');
  if(readout)readout.textContent=`${state.font} px`;
  const idx=FONT_SIZES.indexOf(state.font);
  const dec=$('[data-action="font-dec"]'),inc=$('[data-action="font-inc"]'),rst=$('[data-action="font-reset"]');
  if(dec)dec.disabled=idx<=0;
  if(inc)inc.disabled=idx>=FONT_SIZES.length-1;
  if(rst)rst.disabled=state.font===18;
}
function footer(){return `<footer class="footer"><span>${t('Guide indépendant · Édition imprimée : mai 2026 (publiée juil. 2026)','Independent guide · Printed edition: May 2026 (published Jul 2026)')}</span><span class="footer-links"><a href="${data.officialUrl}" target="_blank" rel="noopener">${t('Livret officiel','Official booklet')} ↗</a> · <a href="https://github.com/VijaySelvaraju/citoyen-study/issues" target="_blank" rel="noopener">${t('Signaler une erreur','Report an issue')} ↗</a></span></footer>`;}
function themeControls(){
  const options=[['light',t('Clair','Light'),t('Mode clair','Light mode')],['dark',t('Sombre','Dark'),t('Mode sombre','Dark mode')],['amoled','AMOLED',t('Mode noir AMOLED','AMOLED black mode')]];
  return `<div class="theme-switch" role="group" aria-label="${t('Apparence','Appearance')}">${options.map(([value,label,aria])=>`<button type="button" data-theme="${value}" aria-label="${aria}" aria-pressed="${state.theme===value}">${label}</button>`).join('')}<select class="theme-select" id="theme-select" aria-label="${t('Apparence','Appearance')}">${options.map(([value,label])=>`<option value="${value}" ${state.theme===value?'selected':''}>${label}</option>`).join('')}</select></div>`;
}
function setTheme(value){
  if(!['light','dark','amoled'].includes(value))return;
  const anchor=captureAnchor(),y=scrollY;
  state.theme=value;state.dark=value!=='light';save();render();
  requestAnimationFrame(()=>{if(anchor)restoreAnchor(anchor);else instantScroll(y);});
}
function syncTheme(){
  document.body.classList.toggle('dark',state.theme!=='light');
  document.body.classList.toggle('charcoal',state.theme==='dark');
  const color=state.theme==='light'?'#ffffff':state.theme==='dark'?'#14161c':'#000000';
  document.documentElement.style.setProperty('background-color',color);
  const meta=$('meta[name="theme-color"]');if(meta)meta.setAttribute('content',color);
}
function updateTableScrollHints(){
  for(const wrap of document.querySelectorAll('.table-wrap')){
    const scroller=wrap.querySelector?.('.table-scroll');
    if(!scroller)continue;
    wrap.classList.toggle('is-scrollable',scroller.scrollWidth>scroller.clientWidth+2);
  }
}
function shell(body,r){
  document.documentElement.lang=lang();
  document.documentElement.style.setProperty('--reader-size',state.font+'px');
  syncTheme();
  document.body.classList.toggle('focus',focus);
  const activeChapter=r.kind==='chapter'?r.id:r.kind==='page'?page(r.id)?.chapter:null;
  $('#app').innerHTML=`<div class="shell"><button type="button" class="menu-backdrop" data-action="close-menu" aria-label="${t('Fermer le menu','Close menu')}" tabindex="-1"></button><aside class="sidebar" id="sidebar" aria-label="${t('Navigation principale','Main navigation')}"><button type="button" class="close-menu icon-button" data-action="close-menu" aria-label="${t('Fermer le menu','Close menu')}">✕</button><a href="#home" class="brand"><img src="./icon.svg" alt="">Citoyen<span style="color:var(--accent)">.</span></a><div class="brand-note">${t('Le livret, autrement','A new way to study')}</div><nav><a class="nav-link ${r.kind==='home'?'active':''}" href="#home" ${r.kind==='home'?'aria-current="page"':''}><span class="nav-symbol">⌂</span>${t('Mon parcours','My study path')}</a><a class="nav-link ${r.kind==='bookmarks'?'active':''}" href="#bookmarks" ${r.kind==='bookmarks'?'aria-current="page"':''}><span class="nav-symbol">♧</span>${t('Mes favoris','My bookmarks')}<small>${state.bookmarks.length||''}</small></a><div class="nav-label">${t('LE LIVRET DU CITOYEN','THE CITIZEN’S BOOKLET')}</div>${data.chapters.filter(c=>c.id!=='intro').map((c,i)=>`<a class="nav-link ${activeChapter===c.id?'active':''}" href="#chapter/${c.id}" ${activeChapter===c.id?'aria-current="page"':''}><span class="nav-num">${i<5?'0'+(i+1):'＋'}</span>${esc(c.title[lang()])}</a>`).join('')}<a class="nav-link ${r.kind==='notes'?'active':''}" href="#notes" ${r.kind==='notes'?'aria-current="page"':''}><span class="nav-num">※</span>${t('Notes éditoriales','Editorial notes')}</a></nav><div class="nav-bottom"><div class="sidebar-progress"><div class="progress-label"><span>${t('Votre progression','Your progress')}</span><b>${percent()}%</b></div><div class="track" role="progressbar" aria-label="${t('Progression','Reading progress')}" aria-valuenow="${percent()}" aria-valuemin="0" aria-valuemax="100"><span style="width:${percent()}%"></span></div><small style="font-size:10px;color:var(--muted)">${state.read.length} / 83 ${t('pages marquées comme lues','pages marked as read')}</small></div><button type="button" class="small-button" data-action="about">${t('À propos de ce guide','About this guide')} ↗</button><div class="offline-status"><span class="status-dot"></span><span id="offline-label">${offlineLabel()}</span></div><button type="button" class="update" data-action="install" ${installPrompt?'':'hidden'}>${t('Installer l’application','Install app')} ↗</button><button type="button" class="update" data-action="update" ${updateWorker?'':'hidden'}>${t('Mise à jour disponible · Actualiser','Update available · Reload')}</button></div></aside><div class="workspace"><header class="topbar"><button type="button" class="mobile-menu icon-button" data-action="menu" aria-label="${t('Ouvrir le menu','Open menu')}" aria-expanded="false" aria-controls="sidebar">☰</button><span class="breadcrumb">${r.kind==='home'?t('Votre espace de lecture','Your reading space'):r.kind==='page'?t('Le livret','The booklet')+' / '+page(r.id)?.number:t('Le livret','The booklet')}</span><div class="top-actions"><button type="button" class="search-trigger" data-action="search" aria-label="${t('Rechercher dans le livret','Search the booklet')}">⌕ <span class="search-label">${t('Rechercher','Search')}</span><span class="key">⌘ K</span></button><div class="toolbar-selectors"><div class="language-switch" role="group" aria-label="${t('Langue de lecture','Reading language')}">${[['fr','FR','Français'],['en','EN','English'],['both','FR / EN',t('Comparer les langues','Compare languages')]].map(([l,label,aria])=>`<button type="button" data-language="${l}" aria-label="${aria}" aria-pressed="${state.language===l}">${label}</button>`).join('')}</div>${themeControls()}</div></div></header><button type="button" class="release-update" data-action="update" ${updateWorker?'':'hidden'}>${t('Une nouvelle version est prête · Actualiser','A new version is ready · Reload')} ↻</button><main class="main" id="main" tabindex="-1">${body}${footer()}</main></div></div>`;
  if(!storageOK)$('#main').insertAdjacentHTML('afterbegin',`<div class="notice">${t('La sauvegarde locale est indisponible. Votre progression ne sera pas conservée après fermeture.','Local storage is unavailable. Progress will not survive closing this session.')}</div>`);
  updateTableScrollHints();
}
function whyGuide(){
  return `<section class="why-guide" aria-labelledby="why-title"><div class="eyebrow">${t('POURQUOI CE GUIDE ?','WHY THIS GUIDE?')}</div><h2 id="why-title">${t('Préparer sa citoyenneté est déjà un grand pas. Étudier devrait être plus simple.','Preparing for citizenship is a big step. Studying should feel simpler.')}</h2><p class="why-intro">${t('Un long PDF uniquement en français est difficile à lire sur téléphone. Citoyen réunit les 83 pages en français et en anglais pour étudier à votre rythme, sans compte ni publicité.','A long, French-only PDF is hard to read on a phone. Citoyen brings all 83 pages together in French and English so you can study at your own pace, without an account or ads.')}</p><details class="why-details"><summary>${t('En savoir plus sur l’approche de Citoyen','Read more about how Citoyen works')}</summary><div class="why-grid"><div><span class="why-number">01</span><h3>${t('Comprendre, puis revenir au français','Understand, then return to French')}</h3><p>${t('Une traduction anglaise à portée de main, sans perdre votre page.','Keep an English explanation one tap away, without losing your page.')}</p></div><div><span class="why-number">02</span><h3>${t('Avancer à votre rythme','Study in small moments')}</h3><p>${t('Quelques minutes dans les transports, une page en pause : reprenez là où vous en étiez.','A few minutes on the train, a page during a break: pick up where you left off.')}</p></div><div><span class="why-number">03</span><h3>${t('Garder le livret comme référence','Keep the booklet as your reference')}</h3><p>${t('L’ordre du document, le texte complet des extractions et un lien vers chaque page originale.','The original order, the full extracted text, and a link back to each source page.')}</p></div></div><p class="why-footnote">${t('Gratuit, sans compte et sans publicité. Un outil indépendant pour étudier ; le livret officiel reste la référence.','Free, with no account or advertising. An independent study companion; the official booklet remains the reference.')}</p></details></section>`;
}
function homeProgressCard(){
  const lastP=state.last?page(state.last):null;
  const unread=nextUnread(lastP?lastP.number:0);
  if(!lastP&&!state.read.length&&!unread)return '';
  const ch=lastP?chapter(lastP.chapter):null;
  const mins=lastP?readingMinutes(lastP[lang()].markdown,lastP.number):0;
  return `<section class="resume-card" aria-label="${t('Reprendre l’étude','Resume study')}">${lastP?`<div class="resume-main"><div class="resume-meta"><span class="eyebrow">${t('REPRENDRE MA LECTURE','CONTINUE READING')}</span><small>${esc(ch.title[lang()])} · P. ${lastP.number}${mins?' · '+mins+' min':''}</small></div><strong class="resume-title">${esc(title(lastP))}</strong></div><div class="resume-actions"><a class="primary" href="#page/${lastP.id}">${t('Reprendre','Continue')} →</a>${unread&&unread.id!==lastP.id?`<a class="soft-button" href="#page/${unread.id}">${t('Prochaine non lue','Next unread')} (P. ${unread.number})</a>`:''}</div>`:`<div class="resume-main"><span class="eyebrow">${t('VOTRE PROGRESSION','YOUR PROGRESS')}</span><strong class="resume-title">${state.read.length} / 83 ${t('pages lues','pages read')} (${percent()}%)</strong></div><div class="resume-actions">${unread?`<a class="primary" href="#page/${unread.id}">${t('Prochaine page non lue','Next unread page')} (P. ${unread.number}) →</a>`:`<a class="primary" href="#page/p005">${t('Relire depuis le début','Read again from start')} →</a>`}</div>`}</section>`;
}
function home(){
  const mainCh=data.chapters.filter(c=>c.id!=='intro');
  const introCh=chapter('intro');
  const introRead=state.read.filter(id=>page(id)?.chapter==='intro').length;
  const unreadFirst=nextUnread(0);
  return `<section class="hero"><div><div class="eyebrow">${t('VOTRE GUIDE VERS LA CITOYENNETÉ','YOUR GUIDE TO FRENCH CITIZENSHIP')}</div><h1>${t('Comprendre la France.<br><em>Un pas à la fois.</em>','Understand France.<br><em>One step at a time.</em>')}</h1><p class="intro-copy">${t('Le Livret du citoyen, à votre rythme. Retrouvez les textes en français et en anglais, pour comprendre, relire et avancer en confiance.','The Citizen’s Booklet, at your own pace. Read in French and English, make sense of each idea, and build your knowledge with confidence.')}</p><div class="hero-buttons">${!state.last?`<a class="primary" href="#page/${unreadFirst?.id||'p005'}">${t('Commencer à lire','Start reading')} <span>→</span></a>`:''}<a class="text-link" href="#chapter/intro">${t('Avant-propos du livret (p. 1–4)','Booklet foreword (p. 1–4)')} ↗</a></div></div><div class="hero-art" aria-hidden="true"><div class="orbit"></div><span class="art-spark">✳</span><div class="book"><span class="book-year">ÉDITION 2026</span><span class="book-title">Livret<br>du citoyen</span><span class="book-year">LIBERTÉ · ÉGALITÉ<br>FRATERNITÉ</span></div><div class="art-label">Français ↔ English</div></div></section>${homeProgressCard()}<div class="meta-strip"><span>▤ <b>${t('5 parties + annexes','5 parts + appendices')}</b></span><span>◎ <b>83 ${t('pages, 2 langues','pages, 2 languages')}</b></span><span>↧ <b>${t('Lecture hors ligne','Offline reading')}</b></span><span>✓ <b>${state.read.length}/83 ${t('lues','read')}</b></span></div><div class="section-heading"><h2>${t('Votre parcours de découverte','Your learning journey')}</h2><small>${t('L’ordre du livret, à votre rythme','The original order. Your own pace.')}</small></div><div class="chapters-grid">${mainCh.map((c,i)=>{const total=c.end-c.start+1,read=state.read.filter(id=>page(id)?.chapter===c.id).length,pct=Math.round(read/total*100);return `<a class="chapter-card" href="#chapter/${c.id}"><div class="card-top"><span class="card-icon" aria-hidden="true">${c.icon}</span><span class="card-kicker">${i<5?t('PARTIE','PART')+' 0'+(i+1):t('POUR ALLER PLUS LOIN','FURTHER READING')}</span></div><h3>${esc(c.title[lang()])}</h3><p>${c.description[lang()]}</p><div class="card-progress"><div class="track"><span style="width:${pct}%"></span></div><span>${read}/${total} ${t('lues','read')} · p. ${c.start}–${c.end}</span></div></a>`;}).join('')}<a class="chapter-card chapter-intro-card" href="#chapter/intro"><div class="card-top"><span class="card-icon" aria-hidden="true">${introCh.icon}</span><span class="card-kicker">${t('INTRODUCTION DU LIVRET','BOOKLET INTRODUCTION')}</span></div><h3>${esc(introCh.title[lang()])}</h3><p>${introCh.description[lang()]}</p><div class="card-progress"><div class="track"><span style="width:${Math.round(introRead/4*100)}%"></span></div><span>${introRead}/4 ${t('lues','read')} · p. 1–4</span></div></a></div><details class="how-to-guide"><summary>✧ ${t('Comment utiliser ce guide ? (langues, progression, sauvegarde)','How to use this guide (languages, progress, local storage)')}</summary><p>${t('Utilisez FR, EN ou FR / EN en haut pour passer d’une langue à l’autre sans perdre votre passage. Marquez vos pages lues avec « Marquer comme lue » : le bouton « Suivant » permet de parcourir sans valider. Tout reste enregistré localement dans ce navigateur.','Use FR, EN or FR / EN at the top to switch languages without losing your passage. Mark completed pages with “Mark as read”; Next/Previous lets you browse without marking. Everything stays saved locally in this browser.')}</p></details>${whyGuide()}`;
}
function pageDurationLabel(p){
  const mins=readingMinutes(p[lang()].markdown,p.number);
  if(!mins)return p.number===2?t('Page de séparation','Divider page'):t('Page de notes','Notes page');
  return mins+' min';
}
function pageRows(pages){return `<div class="page-list">${pages.map(p=>`<a class="page-row" href="#page/${p.id}"><span class="page-number">${String(p.number).padStart(2,'0')}</span><span class="page-row-text"><strong>${esc(title(p))}</strong><small>${pageDurationLabel(p)} · ${t('Page du livret','Booklet page')} ${p.number}${data.notes.some(n=>n.pages.includes(p.number))?' · '+t('Note éditoriale','Editorial note'):''}</small></span><span class="read-check" aria-label="${state.read.includes(p.id)?t('Lu','Read'):''}">${state.read.includes(p.id)?'✓':'→'}</span></a>`).join('')}</div>`;}
function chapterView(c){
  const pages=data.pages.filter(p=>p.chapter===c.id);
  const readCount=pages.filter(p=>state.read.includes(p.id)).length;
  const unread=pages.find(p=>!state.read.includes(p.id));
  return `<div class="page-heading"><div class="eyebrow">${t('LE LIVRET DU CITOYEN','THE CITIZEN’S BOOKLET')} · P. ${c.start}–${c.end} · ${readCount}/${pages.length} ${t('lues','read')}</div><h1>${esc(c.title[lang()])}</h1><p>${c.description[lang()]} ${t('Chaque section correspond à une page du document original.','Each section corresponds to a page in the original document.')}</p>${unread?`<div class="chapter-actions"><a class="primary" href="#page/${unread.id}">${t('Prochaine page non lue','Next unread page')} (P. ${unread.number}) →</a></div>`:''}</div>${pageRows(pages)}`;
}
function figureURL(f){return f.src.startsWith('data:')?f.src:'./'+f.src;}
function visualGallery(p){
  const figures=(data.visuals||[]).filter(f=>f.page===p.number);
  if(!figures.length)return '';
  return `<section class="lesson-visuals" aria-labelledby="visuals-title"><div class="section-heading"><h2 id="visuals-title">${t('Le livret en images','The booklet in pictures')}</h2><small>${t('Touchez une image pour l’agrandir','Tap an image to enlarge')}</small></div><p class="visuals-note">${t('Extraits du PDF officiel, avec leurs libellés français d’origine. Les légendes suivent la langue choisie.','Extracts from the official PDF, retaining their original French labels. Captions follow your selected language.')}</p><div class="visual-grid ${figures.length===1?'single-visual':''}">${figures.map(f=>`<figure><button type="button" class="figure-trigger" data-figure="${f.id}" aria-label="${esc(t('Agrandir : ','Enlarge: ')+f.title[lang()])}"><img src="${figureURL(f)}" alt="${esc(f.alt[lang()])}" width="${f.width}" height="${f.height}" loading="lazy" decoding="async"><span class="enlarge-label">⤢ ${t('Agrandir','Enlarge')}</span></button><figcaption><strong>${esc(f.title[lang()])}</strong><p>${esc(f.alt[lang()])}</p><a href="${data.pdfUrl}#page=${p.number}" target="_blank" rel="noopener">${t('Source : livret officiel','Source: official booklet')} · p. ${p.number} ↗</a></figcaption></figure>`).join('')}</div></section>`;
}
let figureReturn=null,activeFigure=null,figureZoomStep=0;
const ZOOM_STEPS=[0,1,1.35,1.75,2.25];
function applyFigureZoom(stepIndex,focal){
  if(!activeFigure)return;
  figureZoomStep=Math.max(0,Math.min(ZOOM_STEPS.length-1,stepIndex));
  const pan=$('#figure-pan'),img=$('#figure-image'),btn=$('#figure-zoom'),zOut=$('#figure-zoom-out'),zIn=$('#figure-zoom-in');
  const scale=ZOOM_STEPS[figureZoomStep];
  const prevW=img.clientWidth||activeFigure.width,prevH=img.clientHeight||activeFigure.height;
  const relX=focal?focal.x:((pan.scrollLeft+pan.clientWidth/2)/Math.max(1,prevW));
  const relY=focal?focal.y:((pan.scrollTop+pan.clientHeight/2)/Math.max(1,prevH));
  if(scale===0){
    img.style.width='100%';
    img.style.maxWidth=activeFigure.width+'px';
    img.style.cursor='zoom-in';
    btn.textContent=t('Ajuster','Fit');
    btn.setAttribute('aria-pressed','false');
  }else{
    const targetW=Math.round(activeFigure.width*scale);
    img.style.maxWidth='none';
    img.style.width=targetW+'px';
    img.style.cursor='grab';
    btn.textContent=`${Math.round(scale*100)}%`;
    btn.setAttribute('aria-pressed','true');
  }
  if(zOut)zOut.disabled=figureZoomStep<=0;
  if(zIn)zIn.disabled=figureZoomStep>=ZOOM_STEPS.length-1;
  requestAnimationFrame(()=>{
    if(scale===0){pan.scrollLeft=0;pan.scrollTop=0;return;}
    const newW=img.clientWidth||Math.round(activeFigure.width*scale);
    const newH=img.clientHeight||Math.round(activeFigure.height*scale);
    const cx=Math.max(0,Math.min(1,relX))*newW;
    const cy=Math.max(0,Math.min(1,relY))*newH;
    pan.scrollLeft=Math.max(0,cx-pan.clientWidth/2);
    pan.scrollTop=Math.max(0,cy-pan.clientHeight/2);
  });
}
function openFigure(id,trigger){
  const f=(data.visuals||[]).find(x=>x.id===id);if(!f)return;
  activeFigure=f;figureReturn=trigger;
  $('#figure-title').textContent=f.title[lang()];
  const img=$('#figure-image');
  img.src=figureURL(f);img.alt=f.alt[lang()];img.width=f.width;img.height=f.height;
  $('#figure-caption').textContent=t('Libellés français d’origine. ','Original French labels. ')+f.alt[lang()]+' '+t('Source : livret officiel, page ','Source: official booklet, page ')+f.page+'. '+f.credit;
  $('#figure-source').href=data.pdfUrl+'#page='+f.page;
  $('#figure-source').textContent=t('Voir la page originale ↗','View original page ↗');
  $('#close-figure').textContent=t('Fermer ✕','Close ✕');
  applyFigureZoom(0);
  $('#figure-dialog').showModal();
}
function settingsPanel(){
  const idx=FONT_SIZES.indexOf(state.font);
  return `<div id="reader-settings" class="reader-settings" ${settingsOpen?'':'hidden'}><div class="settings-row"><span class="settings-label">${t('Taille du texte','Text size')}</span><div class="font-stepper"><button type="button" class="soft-button" data-action="font-dec" aria-label="${t('Réduire le texte','Decrease text size')}" ${idx<=0?'disabled':''}>A−</button><span class="font-readout" aria-live="polite">${state.font} px</span><button type="button" class="soft-button" data-action="font-inc" aria-label="${t('Agrandir le texte','Increase text size')}" ${idx>=FONT_SIZES.length-1?'disabled':''}>A+</button><button type="button" class="soft-button" data-action="font-reset" ${state.font===18?'disabled':''}>${t('Réinitialiser','Reset')}</button></div><button type="button" class="soft-button focus-mobile" data-action="focus" aria-pressed="${focus}">${t('Concentration','Focus')}</button></div><p class="settings-preview">${t('Aperçu : « Liberté, Égalité, Fraternité »','Preview: “Liberté, Égalité, Fraternité”')}</p></div>`;
}
function comparisonBody(p){
  const allOpen=state.compareAll;
  const pairsHtml=(p.pairs||[]).map(pair=>{
    const expanded=allOpen;
    return `<section class="passage-pair" data-passage="${pair.id}" data-align="${pair.mode}"><div class="pair-col pair-fr" lang="fr"><div class="language-caption">Français · transcription</div><div class="prose">${pair.frHtml}</div></div><div class="pair-reveal-bar"><button type="button" class="soft-button pair-toggle" data-pair-toggle="${pair.id}" aria-expanded="${expanded}"><span class="pair-toggle-label">${expanded?t('Masquer l’anglais','Hide English'):t('Afficher l’anglais','Show English')}</span>${pair.mode!=='exact'?` <span class="align-pill">${t('par section','by section')}</span>`:''}</button></div><div class="pair-col pair-en" lang="en" ${expanded?'':'data-collapsed="true"'}><div class="language-caption">English · study translation${pair.mode!=='exact'?' · '+t('aligné par section','aligned by section'):''}</div><div class="prose">${pair.enHtml}</div></div></section>`;
  }).join('');
  return `<div class="compare-bar"><span class="compare-bar-note">${t('Comparaison par passage · touchez un passage pour voir l’anglais','Passage-by-passage · tap below any French passage to reveal English')}</span><button type="button" class="soft-button" data-action="toggle-compare-all" aria-pressed="${allOpen}">${allOpen?t('Tout masquer','Hide all English'):t('Tout afficher','Show all English')}</button></div><div class="comparison-pairs">${pairsHtml}</div>`;
}
function reader(p){
  const c=chapter(p.chapter),notes=data.notes.filter(n=>n.pages.includes(p.number));
  const isRead=state.read.includes(p.id),isSaved=state.bookmarks.includes(p.id);
  const unreadAfter=nextUnread(p.number);
  const dur=pageDurationLabel(p);
  return `<div class="reader-top"><a class="text-link back-chapter" href="#chapter/${c.id}">← ${esc(c.title[lang()])}</a><div class="page-jump"><label for="jump-page">${t('Aller à une page','Jump to a page')}</label><select class="page-select" id="jump-page">${data.pages.map(x=>`<option value="${x.id}" ${x.id===p.id?'selected':''}>${x.number} · ${esc(title(x))}</option>`).join('')}</select></div></div><div class="reader-controls reader-toolbar"><button type="button" class="soft-button font-trigger" data-action="toggle-settings" aria-expanded="${settingsOpen}" aria-controls="reader-settings" aria-label="${t('Options de lecture','Reading settings')}">Aa · ${state.font} px</button><button type="button" class="soft-button focus-button" data-action="focus" aria-pressed="${focus}">${t('Concentration','Focus')}</button><button type="button" class="soft-button" data-action="bookmark" aria-pressed="${isSaved}" aria-label="${isSaved?t('Retirer des favoris','Remove bookmark'):t('Ajouter aux favoris','Save bookmark')}">${isSaved?'◆ '+t('Enregistrée · retirer','Saved · remove'):'◇ '+t('Enregistrer','Save')}</button></div>${settingsPanel()}<div class="reader-meta"><span>${t('PAGE DU LIVRET','BOOKLET PAGE')} ${String(p.number).padStart(2,'0')} / 83</span><span>•</span><span>${dur}</span><span>${isRead?'✓ '+t('Page lue','Read'):''}</span></div><h1 class="reader-title">${esc(title(p))}</h1><div class="source-hint">${t('Transcription non officielle · Édition imprimée : mai 2026.','Unofficial study translation · Printed edition: May 2026.')} <a href="${data.pdfUrl}#page=${p.number}" target="_blank" rel="noopener">${t('Voir la page originale','View original page')} ↗</a></div>${notes.length?`<aside class="editorial-note"><h2>※ ${t('À lire avec cette page · notes de la conversion du 16/11/2026','Read alongside this page · conversion notes dated 16 Nov 2026')}</h2>${notes.map(n=>`<div><b>${n.id}</b> ${n[lang()]}${n.sources?`<details><summary>${t('Sources et contexte','Sources and context')}</summary>${n.sources}</details>`:''}</div>`).join('')}<a href="#notes">${t('Toutes les notes et limites','All notes and limitations')} →</a></aside>`:''}${visualGallery(p)}<article class="reading-body ${state.language==='both'?'comparison':''}">${state.language==='both'?comparisonBody(p):`<section lang="${lang()}" aria-label="${lang()==='fr'?'Texte français':'English translation'}"><div class="language-caption">${lang()==='fr'?'Français · transcription':'English · study translation'}</div><div class="prose">${p[lang()].html}</div></section>`}</article><div class="read-action">${isRead?`<button type="button" class="primary" data-action="read" aria-pressed="true">✓ ${t('Page lue · annuler','Marked as read · undo')}</button>`:`${p.number<83?`<button type="button" class="primary" data-action="read-next" aria-pressed="false">✓ ${t('Marquer comme lue et continuer','Mark as read & continue')} →</button><button type="button" class="soft-button" data-action="read" aria-pressed="false">${t('Marquer sans avancer','Mark without leaving')}</button>`:`<button type="button" class="primary" data-action="read" aria-pressed="false">${t('Marquer comme lue','Mark as read')} ✓</button>`}`}${unreadAfter&&unreadAfter.number!==p.number+1?`<a class="soft-button" href="#page/${unreadAfter.id}">${t('Prochaine non lue','Next unread')} (P. ${unreadAfter.number})</a>`:''}</div><nav class="page-navigation" aria-label="${t('Navigation entre les pages','Page navigation')}">${p.number>1?`<a href="#page/${data.pages[p.number-2].id}"><small>← ${t('PAGE PRÉCÉDENTE','PREVIOUS PAGE')}</small>${esc(title(data.pages[p.number-2]))}</a>`:'<span></span>'}${p.number<83?`<a href="#page/${data.pages[p.number].id}"><small>${t('PAGE SUIVANTE','NEXT PAGE')} →</small>${esc(title(data.pages[p.number]))}</a>`:`<a href="#home">${t('Retour au parcours','Back to your journey')} →</a>`}</nav>`;
}
function bookmarks(){return `<div class="page-heading"><div class="eyebrow">${t('VOTRE ESPACE PERSONNEL','YOUR PERSONAL SPACE')}</div><h1>${t('À garder sous la main.','Keep it close.')}</h1><p>${t('Vos pages favorites, enregistrées uniquement sur cet appareil.','Your saved pages, stored only on this device.')}</p></div>${state.bookmarks.length?pageRows(data.pages.filter(p=>state.bookmarks.includes(p.id))):`<div class="empty"><h2>${t('Votre collection commence ici.','Your collection starts here.')}</h2><p>${t('Pendant votre lecture, utilisez « Enregistrer » pour retrouver une page ici.','While reading, use “Save” to keep a page here for later.')}</p><a href="#home" class="primary">${t('Explorer le livret','Explore the booklet')} →</a></div>`}`;}
function editorial(){return `<div class="page-heading"><div class="eyebrow">${t('HORS TEXTE SOURCE','SEPARATE FROM THE SOURCE')}</div><h1>${t('Lire avec les bonnes nuances.','Read with the full context.')}</h1><p>${t('Les notes ci-dessous proviennent des fichiers fournis. Elles sont datées du 16 novembre 2026 et ne constituent pas une nouvelle vérification exhaustive.','These notes come from the supplied files. They are dated 16 November 2026 and have not undergone a new comprehensive fact-check.')}</p></div><div class="reading-body"><div class="prose">${data.editorial[lang()]}</div></div>`;}
function highlightPassage(el,query){
  if(!el||!query)return;
  el.classList.add('passage-focus');
  setTimeout(()=>el.classList.remove('passage-focus'),2600);
}
function applyRouteScroll(r){
  if(r.kind!=='page'){instantScroll(0);return;}
  if(pendingPassageTarget&&pendingPassageTarget.pageId===r.id){
    const target=pendingPassageTarget;pendingPassageTarget=null;
    const el=target.passageId?document.querySelector(`.reading-body [data-passage="${target.passageId}"]`):null;
    if(el){
      if(state.language==='both'&&target.language==='en'){
        const toggle=el.querySelector?.('[data-pair-toggle]');
        if(toggle?.getAttribute('aria-expanded')==='false')applyPairToggle(toggle);
      }
      const match=state.language==='both'&&target.language==='en'?el.querySelector?.('.pair-en')||el:el;
      const rect=match.getBoundingClientRect();
      instantScroll(rect.top+scrollY-topOffset()-8);
      highlightPassage(el,target.query);
      return;
    }
  }
  const savedPos=state.positions[r.id];
  if(savedPos)restoreAnchor(typeof savedPos==='number'?{ratio:savedPos}:savedPos);
  else instantScroll(0);
}
function render(){
  const r=route();
  document.body.classList.remove('menu-open');
  let body;
  if(r.kind==='page'){
    const p=page(r.id);if(!p){go('#home');return;}
    state.last=p.id;save();body=reader(p);document.title=title(p)+' · Citoyen';
  }else if(r.kind==='chapter'){
    const c=chapter(r.id);if(!c){go('#home');return;}
    body=chapterView(c);document.title=c.title[lang()]+' · Citoyen';
  }else{
    body=r.kind==='bookmarks'?bookmarks():r.kind==='notes'?editorial():home();
    document.title='Citoyen — '+t('Un pas à la fois','One step at a time');
  }
  shell(body,r);
}
function offlineLabel(){
  if(location.protocol==='file:')return t('Copie téléchargée · lecture hors ligne','Downloaded copy · offline reading');
  return offlineReady?t('Disponible hors ligne','Ready for offline reading'):navigator.onLine?t('Préparation du mode hors ligne…','Preparing offline reading…'):t('Vous êtes hors ligne','You are offline');
}
function searchDefaultHTML(){
  const chips=['laïcité','1789','élections','secular','rights','vote'];
  return `<p class="search-empty">${t('Recherchez une idée, une date ou un mot, en français ou en anglais.','Find an idea, a date or a word, in French or English.')}</p><div class="search-suggestions">${chips.map(q=>`<button type="button" class="soft-button search-chip" data-suggest="${q}">${q}</button>`).join('')}</div>`;
}
function renderSearchResults(query){
  const q=query.trim();
  if($('#clear-search'))$('#clear-search').hidden=!q;
  if(!q){$('#results').innerHTML=searchDefaultHTML();return;}
  const matches=searchMatches(data.pages,q,lang());
  if(!matches.length){
    const chips=['laïcité','1789','Constitution','secular','vote','equality'];
    $('#results').innerHTML=`<div class="search-empty-box"><p class="search-empty">${t('Aucun résultat pour « ','No results for “')}${esc(q)}${t(' ».','”.')}</p><p class="search-tip">${t('Essayez un mot plus court, sans ponctuation, ou cherchez en français comme en anglais :','Try a shorter word, or search in either French or English:')}</p><div class="search-suggestions">${chips.map(c=>`<button type="button" class="soft-button search-chip" data-suggest="${c}">${c}</button>`).join('')}</div><div class="search-chapter-links"><a href="#chapter/values">${t('Principes et valeurs','Principles & values')}</a> · <a href="#chapter/institutions">${t('Institutions','Institutions')}</a> · <a href="#chapter/rights">${t('Droits et devoirs','Rights & duties')}</a></div></div>`;
    return;
  }
  $('#results').innerHTML=`<p class="search-empty">${matches.length} ${matches.length===1?t('page trouvée','page found'):t('pages trouvées','pages found')}</p>`+matches.map(m=>{
    const p=m.page,badge=m.langs.length===2?'FR · EN':m.langs[0].toUpperCase();
    return `<a class="search-result" href="#page/${p.id}" data-passage-target="${esc(m.passageId||'')}" data-query="${esc(q)}" data-match-language="${m.displayLang}"><small>P. ${p.number} · ${esc(chapter(p.chapter).title[lang()])} <span class="lang-badge">${badge}</span></small><strong>${esc(p[m.displayLang].title)}</strong><p>${m.snippetHtml}</p></a>`;
  }).join('');
}
function openSearch(){
  searchReturn=document.activeElement;
  $('#search-label').textContent=t('Rechercher dans les deux langues','Search in both languages');
  $('#search-input').value='';
  if($('#clear-search'))$('#clear-search').hidden=true;
  $('#results').innerHTML=searchDefaultHTML();
  $('#search-dialog').showModal();
  $('#search-input').focus();
}
function closeSearch(){$('#search-dialog').close();searchReturn?.focus();}
function importPreviewHTML(){
  if(!pendingImport)return '';
  const s=pendingImport.state;
  const themeLabel=s.theme==='light'?t('Clair','Light'):s.theme==='dark'?t('Sombre','Dark'):'AMOLED';
  return `<div class="import-preview" role="region" aria-label="${t('Aperçu de l’import','Import preview')}"><strong>${t('Sauvegarde détectée','Backup ready to import')}</strong><p>${s.read.length} ${t('pages lues','pages read')} · ${s.bookmarks.length} ${t('favoris','bookmarks')} · ${s.last?t('dernière page : ','last page: ')+s.last.toUpperCase():t('aucune dernière page','no last page')} · ${themeLabel} · ${s.font} px</p><p class="import-explain">${t('« Fusionner » ajoute les pages et favoris importés à vos données actuelles. « Remplacer » restaure exactement cette sauvegarde (une copie de sécurité locale de vos données actuelles est conservée).','“Merge” adds imported pages and bookmarks to your current progress. “Replace” restores this backup exactly (a safety snapshot of your current data is saved locally).')}</p><div class="inline-list"><button type="button" class="primary" data-action="apply-import-merge">${t('Fusionner','Merge')}</button><button type="button" class="soft-button" data-action="apply-import-replace">${t('Remplacer exactement','Exact replace')}</button><button type="button" class="soft-button" data-action="cancel-import">${t('Annuler','Cancel')}</button></div></div>`;
}
function renderAboutBody(){
  const fr=lang()==='fr';
  $('#about-body').innerHTML=`<p>${fr?'Citoyen est un outil d’étude indépendant et non officiel, basé sur les deux extractions fournies du Livret du citoyen (édition imprimée mai 2026, publiée en juillet 2026 par le ministère de l’Intérieur).':'Citoyen is an independent, unofficial study tool built from the two supplied extracts of the Citizen’s Booklet (printed edition May 2026, published July 2026 by the Ministry of the Interior).'}</p><h3>${t('Un contenu traçable','Traceable content')}</h3><p>${t('Les 83 pages sont conservées dans leur ordre d’origine. La traduction anglaise aide à comprendre ; le texte français et le PDF officiel restent les références. Les notes éditoriales sont séparées du livret. Ce projet n’est ni affilié ni approuvé par le gouvernement français.','All 83 page sections are retained in their original order. English helps with understanding; the French text and official PDF remain the references. Editorial notes are separate from the booklet. This project is not affiliated with or endorsed by the French government.')}</p><p>${t('Une sélection de 31 visuels du PDF est intégrée avec zoom et légendes bilingues ; les droits sur les textes et images restent détenus par le ministère de l’Intérieur (DGEF) et les titulaires mentionnés dans les crédits. Le livret indique lui-même qu’il n’est pas exhaustif : ce guide ne garantit pas de couvrir toutes les questions possibles.','A selection of 31 PDF visuals is included with zoom and bilingual captions; copyright in the booklet text and images remains with the Ministry of the Interior (DGEF) and original credit holders. The booklet itself is not exhaustive: this guide does not guarantee coverage of every possible question.')}</p><h3>${t('Vos données restent ici','Your data stays here')}</h3><p>${t('Sans compte, publicité ni suivi. Favoris, progression et préférences sont conservés dans ce navigateur. L’import par défaut fusionne vos pages lues et favoris sans effacer l’existant ; vous pouvez aussi choisir une restauration exacte après aperçu.','No account, advertising or analytics. Bookmarks, progress and preferences stay in this browser. Import lets you choose between merging into existing progress or restoring a backup exactly after previewing.')}</p><div class="inline-list"><button type="button" class="soft-button" data-action="export">${t('Exporter ma progression','Export progress')}</button><button type="button" class="soft-button" data-action="import">${t('Importer une sauvegarde','Import backup')}</button><input type="file" id="import-file" accept="application/json,.json" hidden></div>${importPreviewHTML()}<h3>${t('Lire sans connexion','Read without a connection')}</h3><p>${t('Ouvrez le guide une première fois en ligne et attendez « Disponible hors ligne ». Sur iPhone : Safari → Partager → Sur l’écran d’accueil. Sur Android : menu du navigateur → Installer l’application. Les liens vers des sources externes nécessitent une connexion.','Open the guide once online and wait for “Ready for offline reading”. On iPhone: Safari → Share → Add to Home Screen. On Android: browser menu → Install app. External source links still require an internet connection.')}</p><p><a href="${data.officialUrl}" target="_blank" rel="noopener">${t('Livret officiel — Ministère de l’Intérieur','Official booklet — Ministry of the Interior')} ↗</a> · <a href="https://github.com/VijaySelvaraju/citoyen-study/issues" target="_blank" rel="noopener">${t('Signaler une erreur ou suggérer une correction','Report an error or suggest a correction')} ↗</a></p><details><summary>${t('Méthode et limites des extractions','Extraction method and limitations')}</summary>${data.method[lang()]}</details><p style="margin-top:20px"><a href="./source-fr.md" download>Markdown FR ↓</a> · <a href="./source-en.md" download>Markdown EN ↓</a></p>`;
}
function about(){pendingImport=null;renderAboutBody();$('#about-dialog').showModal();}
function exportProgress(){currentProgress();const blob=new Blob([JSON.stringify({format:'citoyen-study',version:1,savedAt:new Date().toISOString(),state},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='citoyen-progress.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function closeMobileMenu(restoreFocus){
  document.body.classList.remove('menu-open');
  const btn=$('[data-action="menu"]');
  btn?.setAttribute('aria-expanded','false');
  if(restoreFocus)btn?.focus({preventScroll:true});
}
function applyPairToggle(btn){
  const id=btn.dataset.pairToggle;
  const pair=btn.closest('.passage-pair');
  const enCol=pair?.querySelector('.pair-en');
  if(!enCol)return;
  const expanded=btn.getAttribute('aria-expanded')==='true';
  const next=!expanded;
  btn.setAttribute('aria-expanded',String(next));
  if(next)enCol.removeAttribute('data-collapsed');
  else enCol.setAttribute('data-collapsed','true');
  const lbl=btn.querySelector('.pair-toggle-label');
  if(lbl)lbl.textContent=next?t('Masquer l’anglais','Hide English'):t('Afficher l’anglais','Show English');
}
document.addEventListener('click',async e=>{
  if(e.target.closest('.skip')){e.preventDefault();$('#main')?.focus({preventScroll:true});window.scrollTo(0,0);return;}
  const suggest=e.target.closest('[data-suggest]');
  if(suggest){$('#search-input').value=suggest.dataset.suggest;renderSearchResults(suggest.dataset.suggest);$('#search-input').focus();return;}
  const pairBtn=e.target.closest('[data-pair-toggle]');
  if(pairBtn){applyPairToggle(pairBtn);return;}
  const figure=e.target.closest('[data-figure]');
  if(figure){openFigure(figure.dataset.figure,figure);return;}
  const theme=e.target.closest('[data-theme]');
  if(theme){setTheme(theme.dataset.theme);$('[data-theme="'+theme.dataset.theme+'"]')?.focus({preventScroll:true});return;}
  const language=e.target.closest('[data-language]');
  if(language){switchLanguage(language.dataset.language);$('[data-language="'+language.dataset.language+'"]')?.focus({preventScroll:true});return;}
  const b=e.target.closest('[data-action]');if(!b)return;
  const a=b.dataset.action,p=route().kind==='page'?page(route().id):null;
  if(a==='close-menu'){closeMobileMenu(true);return;}
  if(a==='menu'){const open=document.body.classList.toggle('menu-open');b.setAttribute('aria-expanded',String(open));if(open)$('.close-menu')?.focus({preventScroll:true});else b.focus({preventScroll:true});return;}
  if(a==='search'){openSearch();return;}
  if(a==='about'){about();return;}
  if(a==='bookmark'&&p){
    const anchor=captureAnchor();
    state.bookmarks=state.bookmarks.includes(p.id)?state.bookmarks.filter(x=>x!==p.id):[...state.bookmarks,p.id];
    save();render();
    requestAnimationFrame(()=>{restoreAnchor(anchor);$('[data-action="bookmark"]')?.focus({preventScroll:true});});
    toast(state.bookmarks.includes(p.id)?t('Page enregistrée dans vos favoris','Page saved to bookmarks'):t('Favori retiré','Bookmark removed'));
    return;
  }
  if(a==='read'&&p){
    const anchor=captureAnchor();
    const wasRead=state.read.includes(p.id);
    state.read=wasRead?state.read.filter(x=>x!==p.id):[...state.read,p.id];
    save();render();
    requestAnimationFrame(()=>{restoreAnchor(anchor);($('[data-action="read"]')||$('[data-action="read-next"]'))?.focus({preventScroll:true});});
    toast(wasRead?t('Statut de lecture retiré','Read status removed'):t('Page marquée comme lue','Page marked as read'));
    return;
  }
  if(a==='read-next'&&p){
    if(!state.read.includes(p.id))state.read=[...state.read,p.id];
    save();
    undoRead=p.id;
    const nextPage=data.pages[p.number];
    if(nextPage)go('#page/'+nextPage.id);else render();
    toast(t(`Page ${p.number} marquée comme lue`,`Page ${p.number} marked as read`),{type:'undo-read',label:t('Annuler','Undo')});
    return;
  }
  if(a==='undo-read'&&undoRead){
    const targetId=undoRead;undoRead=null;
    state.read=state.read.filter(x=>x!==targetId);
    save();
    if(route().kind==='page'&&route().id!==targetId)go('#page/'+targetId);
    else{const anchor=captureAnchor();render();requestAnimationFrame(()=>restoreAnchor(anchor));}
    toast(t('Action annulée','Action undone'));
    return;
  }
  if(a==='toggle-settings'){
    settingsOpen=!settingsOpen;
    const panel=$('#reader-settings');
    if(panel)panel.hidden=!settingsOpen;
    b.setAttribute('aria-expanded',String(settingsOpen));
    return;
  }
  if(a==='font-dec'){const i=FONT_SIZES.indexOf(state.font);if(i>0)setFont(FONT_SIZES[i-1],'[data-action="font-dec"]');return;}
  if(a==='font-inc'){const i=FONT_SIZES.indexOf(state.font);if(i<FONT_SIZES.length-1)setFont(FONT_SIZES[i+1],'[data-action="font-inc"]');return;}
  if(a==='font-reset'){setFont(18,'[data-action="font-reset"]');return;}
  if(a==='focus'){focus=!focus;document.body.classList.toggle('focus',focus);document.querySelectorAll('[data-action="focus"]').forEach(btn=>btn.setAttribute('aria-pressed',String(focus)));return;}
  if(a==='toggle-compare-all'&&p){
    const anchor=captureAnchor();
    state.compareAll=!state.compareAll;
    save();render();
    requestAnimationFrame(()=>{restoreAnchor(anchor);$('[data-action="toggle-compare-all"]')?.focus({preventScroll:true});});
    return;
  }
  if(a==='export'){exportProgress();return;}
  if(a==='import'){$('#import-file')?.click();return;}
  if((a==='apply-import-merge'||a==='apply-import-replace')&&pendingImport){
    currentProgress();
    try{localStorage.setItem(PRE_IMPORT_KEY,JSON.stringify(state));}catch{
      if(a==='apply-import-replace'){toast(t('Impossible de créer une copie de sécurité. Import annulé.','Could not save a safety snapshot. Import cancelled.'));return;}
    }
    const imported=pendingImport.state;
    if(a==='apply-import-replace'){
      state=validState(imported);
      toast(t('Sauvegarde restaurée exactement','Backup restored exactly'));
    }else{
      state.read=[...new Set([...state.read,...imported.read])];
      state.bookmarks=[...new Set([...state.bookmarks,...imported.bookmarks])];
      if(!state.last)state.last=imported.last;
      for(const [k,v] of Object.entries(imported.positions||{})){if(!state.positions[k])state.positions[k]=v;}
      toast(t('Progression et favoris fusionnés','Progress and bookmarks merged'));
    }
    pendingImport=null;save();$('#about-dialog')?.close();
    if(a==='apply-import-replace'){
      lastAnchor=null;clearTimeout(scrollTimer);
      go(state.last?'#page/'+state.last:'#home');
    }else if(!state.last&&route().kind!=='page'){render();}
    else{const anchor=captureAnchor();render();requestAnimationFrame(()=>restoreAnchor(anchor));}
    return;
  }
  if(a==='cancel-import'){pendingImport=null;renderAboutBody();return;}
  if(a==='update'&&updateWorker){currentProgress();updateWorker.postMessage('ACTIVATE_UPDATE');return;}
  if(a==='install'&&installPrompt){await installPrompt.prompt();installPrompt=null;b.hidden=true;}
});
document.addEventListener('change',async e=>{
  if(e.target.id==='theme-select'){setTheme(e.target.value);requestAnimationFrame(()=>$('#theme-select')?.focus({preventScroll:true}));}
  if(e.target.id==='jump-page')go('#page/'+e.target.value);
  if(e.target.id==='import-file'&&e.target.files[0]){
    try{
      const f=e.target.files[0];if(f.size>1e6)throw Error();
      const backup=JSON.parse(await f.text());
      if(backup.format!=='citoyen-study'||backup.version!==1||!backup.state)throw Error();
      pendingImport={state:validState(backup.state),savedAt:backup.savedAt||null};
      renderAboutBody();
    }catch{toast(t('Ce fichier n’est pas une sauvegarde Citoyen valide.','This is not a valid Citoyen backup.'));}
    e.target.value='';
  }
});
$('#close-figure')?.addEventListener('click',()=>$('#figure-dialog').close());
$('#figure-dialog')?.addEventListener('close',()=>{figureReturn?.focus({preventScroll:true});$('#figure-image').src='';});
$('#figure-zoom')?.addEventListener('click',()=>applyFigureZoom(figureZoomStep===0?1:0));
$('#figure-zoom-in')?.addEventListener('click',()=>applyFigureZoom(figureZoomStep+1));
$('#figure-zoom-out')?.addEventListener('click',()=>applyFigureZoom(figureZoomStep-1));
$('#figure-image')?.addEventListener('click',e=>{
  if(!activeFigure)return;
  const rect=e.target.getBoundingClientRect();
  const focal={x:(e.clientX-rect.left)/Math.max(1,rect.width),y:(e.clientY-rect.top)/Math.max(1,rect.height)};
  applyFigureZoom(figureZoomStep===0?2:0,focal);
});
(()=>{
  const pan=$('#figure-pan');if(!pan)return;
  let dragging=false,sx=0,sy=0,sl=0,st=0,moved=false;
  pan.addEventListener('pointerdown',e=>{
    if(figureZoomStep===0||e.button!==0)return;
    dragging=true;moved=false;sx=e.clientX;sy=e.clientY;sl=pan.scrollLeft;st=pan.scrollTop;
    pan.setPointerCapture?.(e.pointerId);
  });
  pan.addEventListener('pointermove',e=>{
    if(!dragging)return;
    const dx=e.clientX-sx,dy=e.clientY-sy;
    if(Math.abs(dx)>4||Math.abs(dy)>4)moved=true;
    pan.scrollLeft=sl-dx;pan.scrollTop=st-dy;
  });
  pan.addEventListener('pointerup',e=>{if(dragging){dragging=false;if(moved)e.preventDefault();}});
})();
$('#close-search')?.addEventListener('click',closeSearch);
$('#clear-search')?.addEventListener('click',()=>{$('#search-input').value='';renderSearchResults('');$('#search-input').focus();});
$('#close-about')?.addEventListener('click',()=>$('#about-dialog').close());
for(const dialog of document.querySelectorAll('dialog')){
  let pressedOutside=false;
  const outside=e=>{const r=dialog.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};
  dialog.addEventListener('pointerdown',e=>{pressedOutside=e.target===dialog&&outside(e);});
  dialog.addEventListener('pointerup',e=>{if(pressedOutside&&e.target===dialog&&outside(e))dialog.close();pressedOutside=false;});
}
$('#search-input')?.addEventListener('input',e=>renderSearchResults(e.target.value));
$('#search-input')?.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeSearch();}});
$('#results')?.addEventListener('click',e=>{
  const link=e.target.closest('a.search-result');
  if(link){
    // Use the language of the result, so the actual matched text is visible.
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button>0)return;
    e.preventDefault();
    const hash=link.getAttribute('href'),matchLang=link.dataset.matchLanguage;
    if(link.dataset.passageTarget)pendingPassageTarget={pageId:hash.replace('#page/',''),passageId:link.dataset.passageTarget,query:link.dataset.query||'',language:matchLang};
    if(state.language!=='both'&&['fr','en'].includes(matchLang)){state.language=matchLang;save();}
    closeSearch();go(hash);
  }else if(e.target.closest('.search-chapter-links a')){
    closeSearch();
  }
});
document.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();openSearch();}
  if(e.key==='Escape'&&document.body.classList.contains('menu-open')){closeMobileMenu(true);}
});
window.addEventListener('hashchange',()=>{
  for(const d of document.querySelectorAll('dialog[open]'))d.close();
  render();
  const r=route();
  requestAnimationFrame(()=>{
    applyRouteScroll(r);
    $('#main')?.focus({preventScroll:true});
  });
});
let scrollTimer;
window.addEventListener('scroll',()=>{
  const a=captureAnchor();if(a)lastAnchor=a;
  clearTimeout(scrollTimer);scrollTimer=setTimeout(currentProgress,250);
},{passive:true});
window.addEventListener('resize',()=>{
  updateTableScrollHints();
  if(typeof innerWidth==='number'&&Math.abs(innerWidth-lastWidth)>12){
    lastWidth=innerWidth;
    if(route().kind==='page'&&lastAnchor)requestAnimationFrame(()=>restoreAnchor(lastAnchor));
  }
});
window.addEventListener('pagehide',currentProgress);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;const b=$('[data-action="install"]');if(b)b.hidden=false;});
window.addEventListener('online',()=>{if($('#offline-label'))$('#offline-label').textContent=offlineLabel();});
window.addEventListener('offline',()=>{if($('#offline-label'))$('#offline-label').textContent=offlineLabel();});
async function offline(){
  if(!('serviceWorker'in navigator)){if($('#offline-label'))$('#offline-label').textContent=t('Mode hors ligne non pris en charge','Offline mode unavailable');return;}
  try{
    const reg=await navigator.serviceWorker.register('./sw.js');
    function update(){if(reg.waiting){updateWorker=reg.waiting;document.querySelectorAll('[data-action="update"]').forEach(b=>b.hidden=false);}}
    update();reg.addEventListener('updatefound',()=>reg.installing?.addEventListener('statechange',update));
    await navigator.serviceWorker.ready;offlineReady=true;if($('#offline-label'))$('#offline-label').textContent=offlineLabel();
    let refreshing=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(updateWorker&&!refreshing){refreshing=true;location.reload();}});
  }catch{if($('#offline-label'))$('#offline-label').textContent=t('Mode hors ligne indisponible','Offline mode unavailable');}
}
try{
  if(window.CITOYEN_DATA){data=window.CITOYEN_DATA;}
  else{const response=await fetch('./content.json');if(!response.ok)throw Error('Content unavailable');data=await response.json();}
  render();
  const r=route();
  if(r.kind==='page')requestAnimationFrame(()=>applyRouteScroll(r));
  if(location.protocol!=='file:'){offline();}
  else{const status=$('#offline-label');if(status)status.textContent=t('Copie téléchargée · lecture hors ligne','Downloaded copy · offline reading');}
}catch(error){
  $('#app').innerHTML=`<main class="main" id="main" tabindex="-1"><h1>${t('Le livret n’a pas pu être chargé.','The booklet could not load.')}</h1><p>${t('Vérifiez votre connexion pour la première ouverture, puis réessayez.','Check your connection for the first visit, then try again.')}</p><button type="button" class="primary" onclick="location.reload()">${t('Réessayer','Try again')}</button><p><a href="./source-fr.md">Français</a> · <a href="./source-en.md">English</a></p></main>`;
  console.error(error);
}
