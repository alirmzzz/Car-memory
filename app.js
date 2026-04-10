const STORAGE_KEY = 'car-memory-pwa-v2';
const DAY = 24 * 60 * 60 * 1000;
let db = loadDB();
let currentView = 'dashboard';
let reviewQueue = [];
let reviewIndex = 0;
let deferredPrompt = null;
let tempForcedReview = null;
let adVoiceRecognizer = null;
const CAR_CATALOG = [
  {brand:'BMW',model:'528i',year:2014,trim:'وارداتی',priceMin:7900,priceMax:8400,engine:'2.0T',gearbox:'auto',options:['Soft Close','iDrive','مموری صندلی'],dealNotes:'رنگ، سرویس گیربکس و واقعی‌بودن آپشن چک شود.',tags:['لوکس','وارداتی']},
  {brand:'BMW',model:'X4',year:2016,trim:'28i',priceMin:10800,priceMax:12200,engine:'2.0T',gearbox:'auto',options:['xDrive','سانروف','کروز'],dealNotes:'سرویس جلوبندی و نشتی موتور چک شود.',tags:['شاسی‌بلند','بازار خاص']},
  {brand:'مرسدس بنز',model:'E200',year:2015,trim:'فیس جدید',priceMin:11200,priceMax:12500,engine:'2.0T',gearbox:'auto',options:['مموری صندلی','سانروف','رادار'],dealNotes:'تصادف و افت قیمت قطعات بدنه مهم است.',tags:['بنز','لوکس']},
  {brand:'تارا',model:'V4',year:1404,trim:'اتومات',priceMin:1180,priceMax:1260,engine:'TU5P',gearbox:'auto',options:['ESP','سانروف','۶ کیسه هوا'],dealNotes:'بیمه بدنه و سرویس اولیه چک شود.',tags:['ایران‌خودرو','سریع‌فروش']},
  {brand:'دنا',model:'پلاس توربو',year:1404,trim:'اتومات آپشنال',priceMin:1270,priceMax:1370,engine:'EF7 TC',gearbox:'auto',options:['صندلی برقی','سانروف','کروز'],dealNotes:'توربو، نشتی و داغی موتور مهم است.',tags:['توربو','داخلی']},
  {brand:'هایما',model:'S7 پلاس',year:1403,trim:'اتومات',priceMin:1750,priceMax:1950,engine:'1.8T',gearbox:'auto',options:['صندلی برقی','کروز','سانروف'],dealNotes:'سابقه گیربکس و جلوبندی چک شود.',tags:['SUV','بازار متوسط']},
  {brand:'BYD',model:'Song Plus',year:2024,trim:'PHEV',priceMin:3200,priceMax:3900,engine:'هیبرید',gearbox:'auto',options:['360','رادار','سقف پانوراما'],dealNotes:'سلامت باتری و گارانتی مهم است.',tags:['هیبرید','چینی']},
  {brand:'پژو',model:'207',year:1404,trim:'اتومات پانوراما',priceMin:980,priceMax:1120,engine:'TU5P',gearbox:'auto',options:['سقف شیشه‌ای','مانیتور','کروز'],dealNotes:'کارکرد واقعی و صدای جلوبندی بررسی شود.',tags:['داخلی','پرفروش']},
  {brand:'هیوندای',model:'سوناتا هیبرید',year:2018,trim:'GLS+',priceMin:2950,priceMax:3450,engine:'هیبرید',gearbox:'auto',options:['گرمکن','سردکن','کروز'],dealNotes:'سلامت پک باتری و تست دیاگ مهم است.',tags:['هیبرید','کره‌ای']}
];

const els = {};
['dueCount','totalCount','masteryAvg','staleCount','recentCards','adTextInput','parseAdBtn','sampleAdBtn','carForm','cardId','formTitle','brand','model','year','trim','priceMin','priceMax','gearbox','engine','options','weaknesses','technicalNotes','dealNotes','comparisonNotes','tags','source','duplicateAlert','resetFormBtn','searchInput','filterBrand','filterGearbox','sortBy','staleFilter','cardsList','resultCount','reviewProgress','reviewEmpty','reviewBox','reviewModeBadge','reviewHint','reviewQuestion','showAnswerBtn','reviewAnswer','gradeActions','statsGrid','exportAllBtn','importFile','seedBtn','wipeBtn','voiceFillBtn','exportOneBtn','detailDialog','detailContent','closeDetailBtn','installBtn','voiceAdBtn','voiceStatus','onlineSearchInput','onlineSearchBtn','onlineSearchSampleBtn','searchResults'].forEach(id => els[id] = document.getElementById(id));

function loadDB(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(raw) return JSON.parse(raw);
  }catch{}
  return { cards: seedCards(), updatedAt: new Date().toISOString() };
}
function saveDB(){ db.updatedAt = new Date().toISOString(); localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); }
function uid(){ return 'c_' + Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4); }
function nowISO(){ return new Date().toISOString(); }
function splitList(v){ return String(v||'').split(/[،,\n]/).map(s=>normalizeText(s)).filter(Boolean); }
function normalizeText(str){ return String(str||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim(); }
function formatPrice(min,max){ if(!min && !max) return 'قیمت ثبت نشده'; if(min && max && min !== max) return `${num(min)} تا ${num(max)} میلیون`; return `${num(max||min)} میلیون`; }
function num(v){ return Number(v||0).toLocaleString('fa-IR'); }
function daysUntil(date){ return Math.ceil((new Date(date).getTime() - Date.now()) / DAY); }
function isStale(card){ return !card.priceUpdatedAt || (Date.now() - new Date(card.priceUpdatedAt).getTime()) > 14*DAY; }
function dueCards(){ return db.cards.filter(c => new Date(c.review.dueAt).getTime() <= Date.now()); }
function masteryClass(score){ if(score < 40) return 'low'; if(score < 70) return 'mid'; return 'high'; }
function calcMasteryAvg(){ if(!db.cards.length) return 0; return Math.round(db.cards.reduce((a,c)=>a+(c.review.masteryScore||0),0)/db.cards.length); }
function quickSearchScore(card, q){ if(!q) return 1; const hay = [card.brand,card.model,card.trim,card.engine,card.technicalNotes,card.dealNotes,card.comparisonNotes, ...(card.options||[]), ...(card.tags||[]), ...(card.weaknesses||[])].map(normalizeText).join(' | ').toLowerCase(); const qq = normalizeText(q).toLowerCase(); if(hay.includes(qq)) return 100; return qq.split(' ').reduce((acc,p)=> acc + (hay.includes(p)?10:0),0); }

function seedCards(){
  const base = new Date();
  return [
    createCard({brand:'BMW',model:'528i',year:2014,trim:'وارداتی ابوظبی',priceMin:7900,priceMax:8400,gearbox:'auto',engine:'2.0T',options:['Soft Close','iDrive','مموری صندلی'],weaknesses:['گرانی قطعات','حساسیت سرویس گیربکس'],dealNotes:'وضعیت رنگ و سرویس گیربکس و آپشن واقعی سریع چک شود.',comparisonNotes:'بین نیمه‌فول و فول تفاوت آپشن مهم است.',tags:['لوکس','بازار خاص']}, -1),
    createCard({brand:'تارا',model:'V4',year:1404,trim:'اتومات',priceMin:1180,priceMax:1260,gearbox:'auto',engine:'TU5P',options:['۶ کیسه هوا','ESP','سانروف'],weaknesses:['بازار نوسانی','اختلاف قیمت شهرها'],dealNotes:'چک شود بیمه بدنه و سرویس‌های اولیه انجام شده باشد.',comparisonNotes:'از V2 آپشن بیشتری دارد.',tags:['ایران‌خودرو','نقدشوندگی خوب']}, -2),
    createCard({brand:'دنا',model:'پلاس توربو',year:1404,trim:'اتومات آپشنال',priceMin:1270,priceMax:1370,gearbox:'auto',engine:'EF7 TC',options:['صندلی برقی','سانروف','کروز'],weaknesses:['حساسیت موتور','هزینه نگهداری بالاتر'],dealNotes:'سابقه داغی و نشتی و سرویس توربو حتماً پرسیده شود.',comparisonNotes:'آپشنال با نسخه معمولی اشتباه نشود.',tags:['سریع‌فروش','توربو']}, -3)
  ];
}
function createCard(data, dueOffsetDays = 0){
  const createdAt = new Date(Date.now() - Math.max(0, -dueOffsetDays) * DAY).toISOString();
  return {
    id: uid(), brand: normalizeText(data.brand), model: normalizeText(data.model), year: Number(data.year), trim: normalizeText(data.trim||''), bodyType:'', gearbox:data.gearbox||'', engine: normalizeText(data.engine||''), priceMin:Number(data.priceMin)||null, priceMax:Number(data.priceMax)||null,
    options:data.options||[], weaknesses:data.weaknesses||[], technicalNotes:normalizeText(data.technicalNotes||''), dealNotes:normalizeText(data.dealNotes||''), comparisonNotes:normalizeText(data.comparisonNotes||''), tags:data.tags||[], source:normalizeText(data.source||''), createdAt, updatedAt:nowISO(), priceUpdatedAt:nowISO(), review:{masteryScore:25,easeFactor:2.5,intervalDays:1,repetition:0,dueAt:new Date(Date.now()+dueOffsetDays*DAY).toISOString(),lastReviewedAt:null,lapses:0}
  };
}

function render(){ renderStats(); renderRecent(); renderFilters(); renderCards(); prepareReviewQueue(); renderReview(); renderStatsPage(); renderSearchResults(els.onlineSearchInput?.value || ''); }
function renderStats(){
  els.dueCount.textContent = num(dueCards().length);
  els.totalCount.textContent = num(db.cards.length);
  els.masteryAvg.textContent = `${num(calcMasteryAvg())}%`;
  els.staleCount.textContent = num(db.cards.filter(isStale).length);
}
function renderRecent(){
  const list = [...db.cards].sort((a,b)=> new Date(b.updatedAt)-new Date(a.updatedAt)).slice(0,4);
  els.recentCards.innerHTML = list.length ? '' : '<div class="empty">هنوز کارتی ثبت نشده.</div>';
  list.forEach(card => els.recentCards.appendChild(buildRecentPreviewNode(card)));
}
function buildRecentPreviewNode(card){
  const item = document.createElement('button');
  item.className = 'card recent-preview-item';
  item.type = 'button';
  item.innerHTML = `<div class="recent-preview-line"><strong>${escapeHtml(card.brand)} ${escapeHtml(card.model)}</strong> | ${escapeHtml(String(card.year))} | ${escapeHtml(formatPrice(card.priceMin, card.priceMax))}</div>`;
  item.onclick = () => { switchView('cards'); els.searchInput.value = `${card.brand} ${card.model}`; renderCards(); };
  return item;
}
function renderFilters(){
  const brands = [...new Set(db.cards.map(c=>c.brand).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fa'));
  const current = els.filterBrand.value;
  els.filterBrand.innerHTML = '<option value="">همه برندها</option>' + brands.map(b=>`<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
  els.filterBrand.value = current;
}
function filteredCards(){
  const q = els.searchInput.value || '';
  const brand = els.filterBrand.value || '';
  const gearbox = els.filterGearbox.value || '';
  const stale = els.staleFilter.value || '';
  const sortBy = els.sortBy.value || 'updatedAt';
  let list = db.cards.filter(card => {
    if(brand && card.brand !== brand) return false;
    if(gearbox && card.gearbox !== gearbox) return false;
    if(stale === 'stale' && !isStale(card)) return false;
    if(stale === 'due' && new Date(card.review.dueAt).getTime() > Date.now()) return false;
    return quickSearchScore(card,q) > (q ? 0 : -1);
  });
  list.sort((a,b)=>{
    if(sortBy === 'dueAt') return new Date(a.review.dueAt)-new Date(b.review.dueAt);
    if(sortBy === 'mastery') return (a.review.masteryScore||0) - (b.review.masteryScore||0);
    if(sortBy === 'priceMax') return (b.priceMax||b.priceMin||0) - (a.priceMax||a.priceMin||0);
    return new Date(b.updatedAt)-new Date(a.updatedAt);
  });
  return list;
}
function renderCards(){
  const list = filteredCards();
  els.cardsList.innerHTML = '';
  els.resultCount.textContent = `${num(list.length)} نتیجه`;
  if(!list.length){ els.cardsList.innerHTML = '<div class="empty">نتیجه‌ای پیدا نشد.</div>'; return; }
  list.forEach(card => els.cardsList.appendChild(buildCardNode(card)));
}
function buildCardNode(card){
  const tpl = document.getElementById('cardTemplate').content.cloneNode(true);
  tpl.querySelector('.card-title').textContent = `${card.brand} ${card.model}`;
  tpl.querySelector('.meta').textContent = `${num(card.year)}${card.trim ? ' | ' + card.trim : ''}${card.engine ? ' | ' + card.engine : ''}`;
  tpl.querySelector('.price-line').textContent = `قیمت: ${formatPrice(card.priceMin, card.priceMax)}`;
  const mastery = tpl.querySelector('.mastery-badge');
  mastery.textContent = `${num(card.review.masteryScore)}%`;
  mastery.classList.add(masteryClass(card.review.masteryScore));
  const chips = tpl.querySelector('.chips');
  [...(card.options||[]).slice(0,3), ...(card.tags||[]).slice(0,2)].forEach(item => { const s = document.createElement('span'); s.className = 'chip'; s.textContent = item; chips.appendChild(s); });
  tpl.querySelector('.deal-note').textContent = card.dealNotes || card.technicalNotes || 'یادداشت ثبت نشده';
  tpl.querySelector('.btn-view').onclick = ()=> openDetail(card.id);
  tpl.querySelector('.btn-edit').onclick = ()=> startEdit(card.id);
  tpl.querySelector('.btn-review-now').onclick = ()=> forceReview(card.id);
  tpl.querySelector('.btn-delete').onclick = ()=> deleteCard(card.id);
  return tpl;
}
function openDetail(id){
  const c = db.cards.find(x=>x.id===id); if(!c) return;
  els.detailContent.innerHTML = `
    <div class="detail-grid">
      <div class="detail-block"><h4>${escapeHtml(c.brand)} ${escapeHtml(c.model)}</h4><p>${escapeHtml(`${c.year}${c.trim ? ' | ' + c.trim : ''}${c.engine ? ' | ' + c.engine : ''}`)}</p></div>
      <div class="detail-block"><h4>قیمت</h4><p>${escapeHtml(formatPrice(c.priceMin,c.priceMax))}</p></div>
      <div class="detail-block"><h4>آپشن‌ها</h4><p>${escapeHtml((c.options||[]).join('، ') || 'ندارد')}</p></div>
      <div class="detail-block"><h4>ضعف‌ها / ریسک‌ها</h4><p>${escapeHtml((c.weaknesses||[]).join('، ') || 'ثبت نشده')}</p></div>
      <div class="detail-block"><h4>نکات فنی</h4><p>${escapeHtml(c.technicalNotes || 'ثبت نشده')}</p></div>
      <div class="detail-block"><h4>نکات معامله</h4><p>${escapeHtml(c.dealNotes || 'ثبت نشده')}</p></div>
      <div class="detail-block"><h4>تفاوت نسخه</h4><p>${escapeHtml(c.comparisonNotes || 'ثبت نشده')}</p></div>
      <div class="detail-block"><h4>مرور</h4><p>تسلط: ${num(c.review.masteryScore)}٪\nمرور بعدی: ${new Date(c.review.dueAt).toLocaleString('fa-IR')}</p></div>
      <div class="detail-block"><h4>منبع / برچسب‌ها</h4><p>${escapeHtml(c.source || '—')}\n${escapeHtml((c.tags||[]).join('، ') || '—')}</p></div>
    </div>`;
  els.detailDialog.showModal();
}
function escapeHtml(s){ return String(s||'').replace(/[&<>"']/g, m=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function startEdit(id){
  const c = db.cards.find(x=>x.id===id); if(!c) return;
  switchView('add');
  els.formTitle.textContent = 'ویرایش کارت';
  els.cardId.value = c.id; els.brand.value = c.brand; els.model.value = c.model; els.year.value = c.year; els.trim.value = c.trim||''; els.priceMin.value = c.priceMin||''; els.priceMax.value = c.priceMax||''; els.gearbox.value = c.gearbox||''; els.engine.value = c.engine||''; els.options.value = (c.options||[]).join('، '); els.weaknesses.value = (c.weaknesses||[]).join('، '); els.technicalNotes.value = c.technicalNotes||''; els.dealNotes.value = c.dealNotes||''; els.comparisonNotes.value = c.comparisonNotes||''; els.tags.value = (c.tags||[]).join('، '); els.source.value = c.source||'';
  checkDuplicate();
}
function resetForm(){ els.carForm.reset(); els.cardId.value=''; els.formTitle.textContent='افزودن کارت'; els.duplicateAlert.classList.add('hidden'); }
function deleteCard(id){ if(!confirm('این کارت حذف شود؟')) return; db.cards = db.cards.filter(c=>c.id!==id); saveDB(); render(); }
function getFormCard(){
  return {
    id: els.cardId.value || uid(), brand: normalizeText(els.brand.value), model: normalizeText(els.model.value), year: Number(els.year.value), trim: normalizeText(els.trim.value), gearbox: els.gearbox.value, engine: normalizeText(els.engine.value), priceMin: Number(els.priceMin.value)||null, priceMax: Number(els.priceMax.value)||null, options: splitList(els.options.value), weaknesses: splitList(els.weaknesses.value), technicalNotes: normalizeText(els.technicalNotes.value), dealNotes: normalizeText(els.dealNotes.value), comparisonNotes: normalizeText(els.comparisonNotes.value), tags: splitList(els.tags.value), source: normalizeText(els.source.value)
  };
}
function upsertCard(data){
  const existing = db.cards.find(c=>c.id===data.id);
  if(existing){ Object.assign(existing, data, { updatedAt: nowISO(), priceUpdatedAt: data.priceMin || data.priceMax ? nowISO() : existing.priceUpdatedAt }); }
  else{ db.cards.unshift({ ...createCard(data), id:data.id, updatedAt:nowISO(), priceUpdatedAt:(data.priceMin||data.priceMax)?nowISO():null }); }
  saveDB(); render(); resetForm(); switchView('cards');
}
function checkDuplicate(){
  const data = getFormCard();
  const dupes = db.cards.filter(c => c.id !== data.id && normalizeText(c.brand) === data.brand && normalizeText(c.model) === data.model && Number(c.year) === data.year);
  if(!dupes.length){ els.duplicateAlert.classList.add('hidden'); return; }
  const top = dupes[0];
  els.duplicateAlert.textContent = `احتمال تکراری: ${top.brand} ${top.model} ${num(top.year)} | قیمت ${formatPrice(top.priceMin, top.priceMax)}`;
  els.duplicateAlert.classList.remove('hidden');
}
function prepareReviewQueue(){ reviewQueue = tempForcedReview ? [db.cards.find(c=>c.id===tempForcedReview)].filter(Boolean) : dueCards().sort((a,b)=> new Date(a.review.dueAt)-new Date(b.review.dueAt)); reviewIndex = Math.min(reviewIndex, Math.max(0, reviewQueue.length-1)); }
function forceReview(id){ tempForcedReview = id; reviewIndex = 0; switchView('review'); renderReview(); }
function reviewModes(card){
  return [
    {mode:'تشخیص آپشن', question:`این آپشن‌ها مربوط به کدام خودرو است؟\n${(card.options||[]).slice(0,4).join(' | ') || 'آپشن ثبت نشده'}`, answer:`${card.brand} ${card.model} ${card.year}${card.trim ? ' | ' + card.trim : ''}`},
    {mode:'قیمت', question:`بازه قیمت تقریبی ${card.brand} ${card.model} ${card.year} چیست؟`, answer:formatPrice(card.priceMin, card.priceMax)},
    {mode:'مقایسه', question:`تفاوت مهم این نسخه با نسخه مشابه چیست؟\n${card.brand} ${card.model}`, answer:card.comparisonNotes || 'ثبت نشده'},
    {mode:'معامله', question:`نکته فشار مذاکره برای ${card.brand} ${card.model} چیست؟`, answer:card.dealNotes || card.technicalNotes || 'ثبت نشده'}
  ];
}
function renderReview(){
  prepareReviewQueue();
  els.reviewProgress.textContent = `${reviewQueue.length ? reviewIndex+1 : 0} / ${reviewQueue.length}`;
  if(!reviewQueue.length){ els.reviewEmpty.classList.remove('hidden'); els.reviewBox.classList.add('hidden'); return; }
  els.reviewEmpty.classList.add('hidden'); els.reviewBox.classList.remove('hidden');
  const card = reviewQueue[reviewIndex]; const modes = reviewModes(card); const current = modes[Math.abs(hashCode(card.id + (card.review.repetition||0))) % modes.length];
  els.reviewModeBadge.textContent = current.mode; els.reviewHint.textContent = `${card.brand} ${card.model}`; els.reviewQuestion.textContent = current.question; els.reviewAnswer.textContent = `${current.answer}\n\nپاسخ کامل: ${card.brand} ${card.model} ${card.year}${card.trim ? ' | ' + card.trim : ''}\nآپشن‌ها: ${(card.options||[]).join('، ') || '—'}`; els.reviewAnswer.classList.add('hidden'); els.gradeActions.classList.add('hidden'); els.showAnswerBtn.classList.remove('hidden');
}
function hashCode(str){ let h=0; for(let i=0;i<str.length;i++) h=((h<<5)-h)+str.charCodeAt(i)|0; return h; }
function applyReviewGrade(card, grade){
  const intervals = [1,2,4,7];
  card.review.repetition = Math.max(0, (card.review.repetition||0) + (grade===0 ? 0 : 1));
  if(grade===0) card.review.lapses = (card.review.lapses||0)+1;
  card.review.intervalDays = intervals[grade] * Math.max(1, Math.ceil((card.review.repetition||1)/2));
  card.review.lastReviewedAt = nowISO();
  card.review.dueAt = new Date(Date.now() + card.review.intervalDays * DAY).toISOString();
  card.review.masteryScore = Math.min(100, Math.max(0, (card.review.masteryScore||25) + [-18,-5,8,16][grade]));
  card.updatedAt = nowISO();
  saveDB();
  if(tempForcedReview){ tempForcedReview = null; }
  reviewIndex += 1;
  render();
}
function renderStatsPage(){
  const cards = db.cards;
  const reviewed = cards.filter(c=>c.review.lastReviewedAt).length;
  const low = cards.filter(c=>c.review.masteryScore < 40).length;
  const high = cards.filter(c=>c.review.masteryScore >= 70).length;
  const stats = [
    ['کل کارت‌ها', cards.length],
    ['مرور امروز', dueCards().length],
    ['نیازمند آپدیت قیمت', cards.filter(isStale).length],
    ['ضعیف‌تر از ۴۰٪', low],
    ['بالای ۷۰٪', high],
    ['مرورشده', reviewed]
  ];
  els.statsGrid.innerHTML = stats.map(([k,v])=>`<article class="card stat-card"><span>${escapeHtml(k)}</span><strong>${num(v)}</strong></article>`).join('');
}

function searchCatalog(keyword){
  const q = normalizeText(keyword).toLowerCase();
  const merged = [];
  const seen = new Set();
  [...db.cards, ...CAR_CATALOG.map(c=>({ ...c, id:'catalog-'+normalizeText(c.brand+'-'+c.model+'-'+c.year) }))].forEach(item=>{
    const key = normalizeText(`${item.brand}|${item.model}|${item.year}|${item.trim||''}`);
    if(!seen.has(key)){ seen.add(key); merged.push(item); }
  });
  return merged.map(item=>({ item, score: quickSearchScore(item, q) })).filter(x=> q ? x.score > 0 : true).sort((a,b)=> b.score - a.score || (b.item.priceMax||0)-(a.item.priceMax||0)).slice(0,3);
}
function renderSearchResults(keyword=''){
  const results = searchCatalog(keyword);
  els.searchResults.innerHTML = '';
  if(!normalizeText(keyword)){ els.searchResults.innerHTML = '<div class="empty">کلیدواژه را وارد کن.</div>'; return; }
  if(!results.length){ els.searchResults.innerHTML = '<div class="empty">نتیجه‌ای پیدا نشد.</div>'; return; }
  results.forEach(({item, score})=>{
    const tpl = document.getElementById('searchResultTemplate').content.cloneNode(true);
    tpl.querySelector('.result-title').textContent = `${item.brand} ${item.model}`;
    tpl.querySelector('.result-meta').textContent = `${num(item.year)}${item.trim ? ' | ' + item.trim : ''}${item.engine ? ' | ' + item.engine : ''}`;
    tpl.querySelector('.result-score').textContent = `امتیاز ${num(score)}`;
    tpl.querySelector('.result-price').textContent = `قیمت: ${formatPrice(item.priceMin, item.priceMax)}`;
    const chips = tpl.querySelector('.result-chips');
    [...(item.options||[]).slice(0,3), ...(item.tags||[]).slice(0,2)].forEach(v=>{ const s=document.createElement('span'); s.className='chip'; s.textContent=v; chips.appendChild(s); });
    tpl.querySelector('.result-note').textContent = item.dealNotes || item.technicalNotes || 'یادداشت ثبت نشده';
    tpl.querySelector('.btn-result-open').onclick = ()=> fillParsedData(item);
    tpl.querySelector('.btn-result-detail').onclick = ()=> { if(item.id && String(item.id).startsWith('catalog-')){ fillParsedData(item); switchView('add'); } else openDetail(item.id); };
    els.searchResults.appendChild(tpl);
  });
}

function switchView(name){ currentView = name; document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active', v.id === 'view-' + name)); document.querySelectorAll('.nav-btn').forEach(b=>b.classList.toggle('active', b.dataset.nav === name)); if(name==='review') renderReview(); }
function exportAll(){ const blob = new Blob([JSON.stringify(db,null,2)], {type:'application/json'}); downloadBlob(blob, `car-memory-backup-${Date.now()}.json`); }
function exportOne(){ const data = getFormCard(); const blob = new Blob([JSON.stringify(data,null,2)], {type:'application/json'}); downloadBlob(blob, `${normalizeText(data.brand||'card')}-${normalizeText(data.model||'item')}.json`); }
function downloadBlob(blob, name){ const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href); }
function importFile(file){ const r = new FileReader(); r.onload = ()=>{ try{ const data = JSON.parse(r.result); if(Array.isArray(data.cards)) db = data; else if(data.brand && data.model) db.cards.unshift(createCard(data)); else throw new Error('bad'); saveDB(); render(); alert('ورود داده انجام شد.'); } catch{ alert('فایل معتبر نیست.'); } }; r.readAsText(file); }
function wipeAll(){ if(!confirm('همه داده‌ها حذف شود؟')) return; db = { cards: [], updatedAt: nowISO() }; saveDB(); render(); resetForm(); }
function fillParsedData(parsed){
  switchView('add');
  if(parsed.brand) els.brand.value = parsed.brand;
  if(parsed.model) els.model.value = parsed.model;
  if(parsed.year) els.year.value = parsed.year;
  if(parsed.trim) els.trim.value = parsed.trim;
  if(parsed.priceMin) els.priceMin.value = parsed.priceMin;
  if(parsed.priceMax) els.priceMax.value = parsed.priceMax;
  if(parsed.engine) els.engine.value = parsed.engine;
  if(parsed.gearbox) els.gearbox.value = parsed.gearbox;
  if(parsed.options?.length) els.options.value = parsed.options.join('، ');
  if(parsed.source) els.source.value = parsed.source;
  checkDuplicate();
}
function parseAdText(text){
  const t = normalizeText(text);
  const brands = ['BMW','بنز','مرسدس','پژو','تارا','دنا','هایما','BYD','بی وای دی','جک','فونیکس','لاماری','کی ام سی','کیا','هیوندای','رنو','تویوتا'];
  const knownOptions = ['Soft Close','سافت کلوز','سانروف','مانیتور','مموری صندلی','گرمکن صندلی','ورود بدون کلید','استارت دکمه‌ای','کروز','صندلی برقی','۶ کیسه هوا','ESP','navi','iDrive'];
  const parsed = { options: [], source: 'استخراج از متن آگهی' };
  parsed.brand = brands.find(b=> t.toLowerCase().includes(b.toLowerCase())) || '';
  const year = t.match(/(?:مدل|سال)?\s*(13\d{2}|14\d{2}|20\d{2})/);
  if(year) parsed.year = Number(year[1]);
  const priceMatches = [...t.matchAll(/(\d+[\d,\/]*)\s*(?:میلیارد|م|میلیون)?/g)].map(m=>m[1].replace(/[\/,]/g,''));
  if(priceMatches.length){
    const nums = priceMatches.map(Number).filter(Boolean);
    const plausible = nums.filter(n => n >= 50 && n <= 50000);
    if(plausible.length){ parsed.priceMin = Math.min(...plausible); parsed.priceMax = Math.max(...plausible); }
  }
  const modelMatch = t.match(/(?:BMW|بی ام و|بنز|مرسدس|تارا|دنا|هایما|BYD|پژو)\s*([A-Za-z0-9آ-ی+\- ]{1,20})/i);
  if(modelMatch) parsed.model = normalizeText(modelMatch[1]).slice(0,20);
  const engine = t.match(/(\d\.\d\s*[Tt]?|TU5P|EF7\s*TC|توربو)/);
  if(engine) parsed.engine = normalizeText(engine[1]);
  if(/اتومات|اتوماتیک/.test(t)) parsed.gearbox = 'auto'; else if(/دستی/.test(t)) parsed.gearbox = 'manual';
  if(/وارداتی/.test(t)){ const m = t.match(/وارداتی\s+([آ-یA-Za-z ]{2,20})/); if(m) parsed.trim = 'وارداتی ' + normalizeText(m[1]); }
  parsed.options = knownOptions.filter(o=> t.toLowerCase().includes(o.toLowerCase())).map(normalizeText);
  return parsed;
}
function startVoiceFill(target='form'){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SR){ alert('مرورگر از ورود صوتی پشتیبانی نمی‌کند.'); return; }
  if(adVoiceRecognizer){ try{ adVoiceRecognizer.stop(); }catch{} adVoiceRecognizer = null; }
  const rec = new SR();
  adVoiceRecognizer = rec;
  rec.lang = 'fa-IR';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  els.voiceStatus.textContent = 'در حال گوش دادن... بعد از پایان مکث کن.';
  toast('در حال گوش دادن...');
  rec.onresult = e => {
    const text = Array.from(e.results).map(r=>r[0]?.transcript||'').join(' ').trim();
    if(!text) return;
    if(target === 'ad'){
      els.adTextInput.value = text;
      fillParsedData(parseAdText(text));
    } else {
      els.technicalNotes.value = [els.technicalNotes.value, text].filter(Boolean).join('\n');
      fillParsedData(parseAdText(text));
    }
    els.voiceStatus.textContent = 'متن صوتی ثبت شد.';
  };
  rec.onerror = e => {
    const code = e?.error || 'unknown';
    const msg = code === 'not-allowed' ? 'دسترسی میکروفون داده نشده است.' : code === 'no-speech' ? 'صدایی تشخیص داده نشد.' : 'ورود صوتی ناموفق بود.';
    els.voiceStatus.textContent = msg;
    alert(msg);
  };
  rec.onend = ()=> { if(els.voiceStatus.textContent === 'در حال گوش دادن... بعد از پایان مکث کن.') els.voiceStatus.textContent = 'ورود صوتی پایان یافت.'; };
  try{ rec.start(); }catch{ els.voiceStatus.textContent = 'شروع ضبط ناموفق بود.'; }
}
function toast(msg){ const n=document.createElement('div'); n.className='install-toast'; n.textContent=msg; document.body.appendChild(n); setTimeout(()=>n.remove(),2200); }

// Events
els.carForm.addEventListener('submit', e => { e.preventDefault(); const data = getFormCard(); if(!data.brand || !data.model || !data.year){ alert('فیلدهای ستاره‌دار لازم است.'); return; } upsertCard(data); });
['input','change'].forEach(evt => ['brand','model','year'].forEach(id=> els[id].addEventListener(evt, checkDuplicate)));
els.resetFormBtn.onclick = resetForm;
els.searchInput.oninput = renderCards; els.filterBrand.onchange = renderCards; els.filterGearbox.onchange = renderCards; els.sortBy.onchange = renderCards; els.staleFilter.onchange = renderCards;
[...document.querySelectorAll('[data-nav]')].forEach(btn=> btn.onclick = ()=> switchView(btn.dataset.nav));
els.showAnswerBtn.onclick = ()=> { els.reviewAnswer.classList.remove('hidden'); els.gradeActions.classList.remove('hidden'); els.showAnswerBtn.classList.add('hidden'); };
[...document.querySelectorAll('[data-grade]')].forEach(btn=> btn.onclick = ()=> { const c = reviewQueue[reviewIndex]; if(c) applyReviewGrade(c, Number(btn.dataset.grade)); });
els.exportAllBtn.onclick = exportAll; els.exportOneBtn.onclick = exportOne; els.importFile.onchange = e => e.target.files[0] && importFile(e.target.files[0]); els.seedBtn.onclick = ()=>{ if(!confirm('داده نمونه اضافه شود؟')) return; db.cards = [...seedCards(), ...db.cards]; saveDB(); render(); }; els.wipeBtn.onclick = wipeAll;
els.parseAdBtn.onclick = ()=> fillParsedData(parseAdText(els.adTextInput.value)); els.sampleAdBtn.onclick = ()=> { els.adTextInput.value = 'BMW 528i مدل 2014 وارداتی ابوظبی قیمت 7900 تا 8400 میلیون موتور 2.0T گیربکس اتومات soft close مانیتور iDrive مموری صندلی سانروف'; };
els.voiceFillBtn.onclick = ()=> startVoiceFill('form');
els.voiceAdBtn.onclick = ()=> startVoiceFill('ad');
els.onlineSearchBtn.onclick = ()=> renderSearchResults(els.onlineSearchInput.value);
els.onlineSearchInput.oninput = ()=> renderSearchResults(els.onlineSearchInput.value);
els.onlineSearchSampleBtn.onclick = ()=> { els.onlineSearchInput.value = 'تارا V4'; renderSearchResults(els.onlineSearchInput.value); };
els.closeDetailBtn.onclick = ()=> els.detailDialog.close();

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; els.installBtn.classList.remove('hidden'); });
els.installBtn.onclick = async ()=> { if(!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; els.installBtn.classList.add('hidden'); };
if('serviceWorker' in navigator){ navigator.serviceWorker.register('sw.js').catch(()=>{}); }

render(); switchView('dashboard');
