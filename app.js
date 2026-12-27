// ═══════════════════════════════════════════════════════════════
// Учёт торговых мест — v2 (дизайн handoff v2, green-theme)
// ═══════════════════════════════════════════════════════════════
const SUPABASE_URL = 'https://ojmdqdkuzqumxnwhjhuj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_0onwjwMvQCiBuALjTmR9cQ__FcM8ppS';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ── state ──
const state = {
  currentAdmin: null,       // { user_id, fio, role, email }
  shiftStart: null,         // Date — время начала смены
  tab: 'scanner',
  selectedAdminId: null,    // на экране auth
  pavilion: null,           // текущий павильон из БД
  existingCheckin: null,    // запись если уже есть на сегодня
  editing: false,           // режим редактирования
  amounts: { kfk:{on:false,sum:0}, term:{on:false,sum:0}, ugl:{on:false,sum:0}, prist:{on:false,sum:0} },
  photoBlob: null,
  photoDateStr: '',
  scanner: null,
  cameraStream: null,
  summarySector: 'ovoshnoy',
};

const $ = id => document.getElementById(id);
const fmtRub = n => Math.round(+n||0).toLocaleString('ru-RU') + ' ₽';
const initials = fio => (fio||'').split(/\s+/).map(w=>w[0]||'').slice(0,2).join('').toUpperCase();

function show(id){
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  $(id).classList.add('active');
}
function toast(msg, type=''){
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(()=>{ el.style.opacity='0'; setTimeout(()=>el.remove(),200); }, 2500);
}

// ═══════════════════════════════════════════════════════════════
// AUTH — список админов, выбор + пароль
// ═══════════════════════════════════════════════════════════════
async function loadAdminList(){
  const list = $('admin-list');
  list.innerHTML = '<div style="color:var(--text2);font-size:13px;text-align:center;padding:12px">Загрузка списка администраторов…</div>';
  const req = sb.from('admin_profiles').select('user_id, fio, role, login').order('login');
  const timeout = new Promise(resolve => setTimeout(() => resolve({ __timeout: true }), 10000));
  const r = await Promise.race([req, timeout]).catch(e => ({ error: { message: String(e) } }));
  if(r && r.__timeout){
    list.innerHTML = '<div style="color:#b45309;font-size:13px;text-align:center;padding:12px">База не отвечает (10 сек без ответа).<br>Включите VPN на телефоне или смените сеть.</div><button class="btn btn-2" style="margin-top:8px" onclick="loadAdminList()">Повторить загрузку</button>';
    return;
  }
  const { data, error } = r;
  if(error || !data || !data.length){
    const txt = error
      ? (!error.code ? 'Нет связи с сервером базы.<br>Проверьте интернет или включите VPN на телефоне.' : ('Ошибка базы: ' + (error.message || '')))
      : 'Список администраторов пуст.';
    list.innerHTML = `<div style="color:var(--text2);font-size:13px;text-align:center;padding:12px">${txt}</div><button class="btn btn-2" style="margin-top:8px" onclick="loadAdminList()">Повторить</button>`;
    return;
  }
  list.innerHTML = data.map(a => `
    <button class="admin-row" data-id="${a.user_id}" onclick="selectAdmin('${a.user_id}', this)">
      <div class="avatar">${initials(a.fio)}</div>
      <div class="body">
        <div class="name">${a.fio}</div>
        <div class="role ${a.role==='senior'?'senior':''}">${a.role==='senior'?'Старший администратор':'Администратор'}</div>
      </div>
      <div class="radio"></div>
    </button>
  `).join('');
  // сохраняем для дальнейшего использования
  state._admins = data;
}

function selectAdmin(id, el){
  document.querySelectorAll('.admin-row').forEach(r=>r.classList.remove('selected'));
  el.classList.add('selected');
  state.selectedAdminId = id;
  updateLoginBtn();
}

$('auth-pass').addEventListener('input', updateLoginBtn);
$('auth-pass').addEventListener('change', updateLoginBtn);
$('auth-pass').addEventListener('keyup', updateLoginBtn);
function updateLoginBtn(){
  if(!$('btn-login')) return;
  const hasAdmin = !!state.selectedAdminId;
  const hasPass = $('auth-pass') && $('auth-pass').value.trim().length > 0;
  const ok = hasAdmin && hasPass;
  $('btn-login').disabled = !ok;
  // на iOS автоподстановка пароля не вызывает событие input — перепроверяем в фоне
  const msg = $('login-msg');
  if(msg){
    if(!ok){
      const hint = !hasAdmin ? 'Выберите администратора в списке выше' : 'Введите пароль';
      if(msg.textContent !== hint){ msg.textContent = hint; msg.style.color = '#6b7480'; }
    } else if(msg.textContent === 'Выберите администратора в списке выше' || msg.textContent === 'Введите пароль'){
      msg.textContent = ''; msg.style.color = '';
    }
  }
}
setInterval(() => {
  const s = $('screen-auth');
  if(s && s.classList.contains('active')) updateLoginBtn();
}, 300);

async function doLogin(){
  const adm = (state._admins||[]).find(a => a.user_id === state.selectedAdminId);
  if(!adm) return;
  const pass = $('auth-pass').value;
  const btn = $('btn-login');
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
  // email берём из admin_profiles.login (сохранён при seed)
  const email = adm.login;
  if(!email){
    $('login-msg').textContent = 'У профиля не задан логин. Обратитесь к разработчику.';
    btn.disabled = false; btn.textContent = 'Войти';
    return;
  }
  const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
  btn.disabled = false; btn.textContent = 'Войти';
  if(error){ $('login-msg').textContent = 'Неверный пароль'; return; }
  state.currentAdmin = { user_id: adm.user_id, fio: adm.fio, role: adm.role, email };
  state.shiftStart = new Date();
  afterLogin();
}

async function doLogout(){
  await sb.auth.signOut();
  state.currentAdmin = null;
  state.shiftStart = null;
  $('auth-pass').value = '';
  document.querySelectorAll('.admin-row').forEach(r=>r.classList.remove('selected'));
  state.selectedAdminId = null;
  updateLoginBtn();
  $('tabbar').style.display = 'none';
  show('screen-auth');
}

function afterLogin(){
  $('tabbar').style.display = 'flex';
  updateProfileTab();
  setTab('scanner');
}

async function checkSession(){
  const { data } = await sb.auth.getSession();
  if(data.session){
    const uid = data.session.user.id;
    const email = data.session.user.email;
    const { data: p } = await sb.from('admin_profiles').select('user_id, fio, role, login').eq('user_id', uid).single();
    if(p){
      state.currentAdmin = { user_id: p.user_id, fio: p.fio, role: p.role, email: p.login || email };
      state.shiftStart = new Date();
      await loadAdminList();
      afterLogin();
      return;
    }
  }
  await loadAdminList();
  show('screen-auth');
}

// ═══════════════════════════════════════════════════════════════
// TABS
// ═══════════════════════════════════════════════════════════════
async function setTab(t){
  state.tab = t;
  document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
  $('tab-'+t).classList.add('active');
  if(t === 'scanner') show('screen-home');
  else if(t === 'summary'){ show('screen-summary'); await loadSummary(); }
  else if(t === 'profile'){ show('screen-profile'); updateProfileTab(); }
}

// ═══════════════════════════════════════════════════════════════
// SCANNER FLOW
// ═══════════════════════════════════════════════════════════════
function goHome(){
  state.pavilion = null;
  state.existingCheckin = null;
  state.editing = false;
  state.photoBlob = null; state.photoDateStr = '';
  state.amounts = { kfk:{on:false,sum:0}, term:{on:false,sum:0}, ugl:{on:false,sum:0}, prist:{on:false,sum:0} };
  show('screen-home');
}

function extractQrText(r){
  if(r === null || r === undefined) return '';
  if(typeof r === 'string') return r;
  if(typeof r === 'number' || typeof r === 'boolean') return String(r);
  if(typeof r.data === 'string') return r.data;
  if(typeof r.text === 'string') return r.text;
  if(typeof r.rawValue === 'string') return r.rawValue;
  if(r.data && typeof r.data === 'object'){
    if(typeof r.data.data === 'string') return r.data.data;
    if(typeof r.data.text === 'string') return r.data.text;
  }
  try { return JSON.stringify(r); } catch(e){ return String(r); }
}

async function startScanner(){
  // системный BarcodeDetector в iOS неверно читает UTF-8 байтовые сегменты с кириллицей —
  // используем проверенный ZXing WASM-движок библиотеки qr-scanner
  QrScanner._disableBarcodeDetector = true;
  show('screen-scan');
  const video = $('cam');
  state.scanner = new QrScanner(video, async result => {
    const text = extractQrText(result).trim();
    await stopScanner();
    await onQRDecoded(text);
  }, { highlightScanRegion:false, highlightCodeOutline:false, preferredCamera:'environment' });
  try { await state.scanner.start(); }
  catch(e){ toast('Не удалось открыть камеру: ' + e.message, 'error'); show('screen-home'); }
}
async function stopScanner(){
  if(state.scanner){ try{ await state.scanner.stop(); }catch(e){} state.scanner.destroy(); state.scanner = null; }
}
async function stopScannerToHome(){ await stopScanner(); show('screen-home'); }

// латинские буквы-двойники → кириллица (если в QR попала латинская "o" вместо кириллической "о")
function latinToCyr(s){
  const map = { o:'о', O:'О', c:'с', C:'С', a:'а', e:'е', p:'р', P:'Р', x:'х', X:'Х', k:'к', m:'м', M:'М', t:'т', T:'Т' };
  return s.replace(/[oOcCaepPxXkmMtT]/g, ch => map[ch] || ch);
}

function manualOpenPavilion(){
  const el = $('manual-id');
  const v = el ? el.value.trim() : '';
  if(!v){ toast('Введите номер места', 'error'); return; }
  onQRDecoded(v);
}

function showScanDebug(raw, okMsg){
  const el = $('last-scan-info');
  if(!el) return;
  const hex = [...String(raw)].map(ch => ch.codePointAt(0).toString(16).padStart(4, '0')).join(' ');
  el.innerHTML = (okMsg || 'Считано сканером:') + ' «' + String(raw).replace(/</g,'&lt;').replace(/>/g,'&gt;') + '»<br><span style="opacity:.7">коды: ' + hex + '</span>';
}

async function onQRDecoded(rawText){
  showScanDebug(rawText);
  let pavId = rawText;
  try { const j = JSON.parse(rawText); if(j && j.id) pavId = String(j.id); } catch{}
  pavId = String(pavId).trim();

  // 1) проверяем, жива ли сессия входа — без неё база не отдаёт павильоны и всё выглядит как «не найдено»
  const { data: sess } = await sb.auth.getSession();
  if(!sess.session){
    toast('Сессия входа истекла — войдите заново', 'error');
    doLogout();
    return;
  }

  // 2) строим варианты ключа: сканер по умолчанию читает байты UTF-8 как Latin-1
  //    (русская "о" превращается в "Ð¾"), а цифры выглядят одинаково — отсюда баг только с буквами.
  const baseList = [];
  const addBase = s => { if(s && !baseList.includes(s)) baseList.push(s); };
  if(pavId.includes('%')){
    try { addBase(decodeURIComponent(pavId)); } catch(e){}
  }
  if([...pavId].some(ch => ch.charCodeAt(0) >= 128)){
    try {
      const bytes = Uint8Array.from(pavId, ch => ch.charCodeAt(0) & 0xff);
      addBase(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch(e){}
  }
  addBase(pavId);
  // расширяем буквами-двойниками (латинская o/О ↔ кириллическая о/О и регистром)
  const candidates = [];
  for(const b of baseList){
    for(const v of [b, latinToCyr(b)]){
      if(!candidates.includes(v)) candidates.push(v);
      if(v.length > 1){
        const u = v[0] + v.slice(1).toUpperCase();
        const l = v[0] + v.slice(1).toLowerCase();
        if(!candidates.includes(u)) candidates.push(u);
        if(!candidates.includes(l)) candidates.push(l);
      }
    }
  }

  const COLS = 'id, tenant, building_id, building_label, building_type, rate_kfk, rate_term, rate_ugl, rate_prist, debt';
  const { data: rows, error } = await sb.from('pavilions').select(COLS).in('id', candidates);
  const data = (rows && rows.length) ? (candidates.map(c => rows.find(r => String(r.id) === c)).find(Boolean) || null) : null;

  if(error || !data){
    if(error && (error.code === 'PGRST301' || (error.status && [401,403].includes(error.status)))){
      toast('Сессия входа истекла — войдите заново', 'error');
      doLogout();
      return;
    }
    if(error && (!error.code || /fetch|network|Failed/i.test(error.message || ''))){
      toast('Нет связи с базой — проверьте Wi-Fi или включите мобильный интернет', 'error');
    } else if(error){
      toast('База не ответила: ' + (error.message || 'ошибка'), 'error');
    } else {
      toast(`Места «${pavId}» нет в базе приложения`, 'error');
    }
    show('screen-home');
    return;
  }
  pavId = String(data.id); // используем точный номер из базы
  showScanDebug(rawText, 'Место найдено:');
  state.pavilion = data;

  // проверяем — есть ли уже чекин на сегодня
  const today = new Date().toISOString().slice(0,10);
  const { data: existing } = await sb.from('checkins')
    .select('id, status, object_type, kfk_sum, kfk_on, term_sum, term_on, ugl_sum, ugl_on, prist_sum, prist_on, scan_admin_fio, scanned_at, last_admin_fio, updated_at')
    .eq('pavilion_id', pavId).eq('date_key', today).maybeSingle();

  if(existing){
    state.existingCheckin = existing;
    $('ex-num').textContent = pavId;
    const meta = `Внесено: ${existing.scan_admin_fio||'—'} · ${formatDateTime(existing.scanned_at)}` +
                 (existing.last_admin_fio && existing.last_admin_fio !== existing.scan_admin_fio
                    ? ` · изм. ${existing.last_admin_fio} ${formatDateTime(existing.updated_at)}` : '');
    $('ex-meta').textContent = meta;
    show('screen-exists');
  } else {
    state.existingCheckin = null;
    state.editing = false;
    fillDialog();
    show('screen-dialog');
  }
}

function onEditExisting(){
  // загружаем прежние данные → переходим сразу на amounts (если sdano) или camera (если ne_sdano)
  state.editing = true;
  const ex = state.existingCheckin;
  if(ex.status === 'sdano'){
    state.amounts = {
      kfk:   { on: !!ex.kfk_on,   sum: +ex.kfk_sum   || 0 },
      term:  { on: !!ex.term_on,  sum: +ex.term_sum  || 0 },
      ugl:   { on: !!ex.ugl_on,   sum: +ex.ugl_sum   || 0 },
      prist: { on: !!ex.prist_on, sum: +ex.prist_sum || 0 },
    };
    renderAmounts(ex.object_type || state.pavilion.building_type);
    show('screen-amounts');
  } else {
    fillDialog();
    show('screen-dialog');
  }
}

function fillDialog(){
  const p = state.pavilion;
  $('dlg-label').textContent = state.editing ? 'РЕДАКТИРОВАНИЕ' : 'КОД СЧИТАН';
  $('dlg-num').textContent = p.id;
  $('dlg-info').textContent = [p.tenant, p.building_label].filter(Boolean).join(' · ') || 'Выберите статус места';
  ['cam-num','type-num'].forEach(id => { const el = $(id); if(el) el.textContent = p.id; });
  ['pd-num','dn-num'].forEach(id => { const el = $(id); if(el) el.textContent = '№ ' + p.id; });
}

function onStatus(status){
  if(status === 'ne_sdano'){ startCamera(); return; }
  // Сдано — переходим к выбору типа (или сразу на amounts если building_type задан)
  const t = state.pavilion.building_type;
  $('type-label').innerHTML = (state.editing?'РЕДАКТИРОВАНИЕ':'СДАНО') + ' · № <span class="mono">'+state.pavilion.id+'</span>';
  show('screen-type');
}

function onType(type){
  // предзаполняем суммы из тарифа
  const p = state.pavilion;
  state.amounts = {
    kfk:   { on: false, sum: +p.rate_kfk   || 0 },
    term:  { on: false, sum: +p.rate_term  || 0 },
    ugl:   { on: false, sum: +p.rate_ugl   || 0 },
    prist: { on: false, sum: +p.rate_prist || 0 },
  };
  // в режиме редактирования — оставляем прежние галочки
  if(state.editing && state.existingCheckin && state.existingCheckin.status === 'sdano'){
    const ex = state.existingCheckin;
    state.amounts.kfk.on   = !!ex.kfk_on;
    state.amounts.term.on  = !!ex.term_on;
    state.amounts.ugl.on   = !!ex.ugl_on;
    state.amounts.prist.on = !!ex.prist_on;
  }
  renderAmounts(type);
  show('screen-amounts');
}

// ═══════════════════════════════════════════════════════════════
// AMOUNTS — рендер позиций по типу
// ═══════════════════════════════════════════════════════════════
function renderAmounts(type){
  state._currentType = type;
  $('am-label').innerHTML = (type==='ovoshnoy'?'ОВОЩНОЙ':'РЕГИОН') + ' · № <span class="mono">'+state.pavilion.id+'</span>';
  // позиции: овощной = kfk, term, ugl(Угловые), prist(Приставки); регион = kfk, ugl
  const positions = type === 'ovoshnoy'
    ? [['kfk','КФК'],['term','Терминал'],['ugl','Угловые'],['prist','Приставки']]
    : [['kfk','КФК'],['ugl','Угл/Пристав']];

  // баннер роли
  const isSenior = state.currentAdmin.role === 'senior';
  $('role-banner').className = 'role-banner ' + (isSenior ? 'senior' : 'admin');
  $('role-banner').textContent = isSenior
    ? 'У вас права старшего администратора — суммы можно редактировать'
    : 'Редактировать суммы может только старший администратор';

  // рендер
  const rows = positions.map(([key, name])=>{
    const a = state.amounts[key];
    const lockedAttr = isSenior ? '' : 'readonly';
    const wrapCls = isSenior ? 'editable' : 'locked';
    return `<div class="amount-row" data-key="${key}">
      <div class="pos">${name}</div>
      <div class="sum-wrap ${wrapCls}">
        <input type="number" class="sum-inp" data-key="${key}" value="${a.sum||0}" min="0" max="9999999" ${lockedAttr} inputmode="numeric" oninput="onSumChange('${key}', this.value)">
      </div>
    </div>`;
  }).join('');
  $('amounts-rows').innerHTML = rows;

  // долг
  const debt = +state.pavilion.debt || 0;
  $('debt-dot').className = 'dot ' + (debt > 0 ? 'red' : 'green');
  $('debt-text').textContent = debt > 0 ? `Есть: ${fmtRub(debt)}` : 'Нет';

  // кнопка
  $('btn-amounts-save').textContent = state.editing ? 'Сохранить изменения' : 'Сохранить';
  updateAmTotal();
}

function onSumChange(key, val){
  state.amounts[key].sum = +val || 0;
  updateAmTotal();
}
function updateAmTotal(){
  const keys = state._currentType === 'ovoshnoy' ? ['kfk','term','ugl','prist'] : ['kfk','ugl'];
  const t = keys.reduce((a,k)=> a + (+state.amounts[k].sum||0), 0);
  $('am-total').textContent = fmtRub(t);
}

async function saveAmounts(){
  const p = state.pavilion;
  const a = state.amounts;
  // «учёт» убран: в итог идёт сумма всех позиций типа; *_on выставляем по (сумма>0)
  const keys = state._currentType === 'ovoshnoy' ? ['kfk','term','ugl','prist'] : ['kfk','ugl'];
  ['kfk','term','ugl','prist'].forEach(k => { a[k].on = keys.includes(k) && (+a[k].sum||0) > 0; });
  const total = keys.reduce((acc,k)=> acc + (+a[k].sum||0), 0);
  const btn = $('btn-amounts-save');
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';

  const today = new Date().toISOString().slice(0,10);
  const now = new Date().toISOString();

  const payload = {
    pavilion_id: p.id,
    status: 'sdano',
    object_type: state._currentType,
    kfk_sum: a.kfk.sum, kfk_on: a.kfk.on,
    term_sum: a.term.sum, term_on: a.term.on,
    ugl_sum: a.ugl.sum, ugl_on: a.ugl.on,
    prist_sum: a.prist.sum, prist_on: a.prist.on,
    debt_snapshot: +p.debt || 0,
    last_admin_id: state.currentAdmin.user_id,
    last_admin_fio: state.currentAdmin.fio,
    updated_at: now,
    date_key: today,
  };
  let err;
  if(state.editing && state.existingCheckin){
    // UPDATE существующей записи (не меняем scan_admin/scanned_at)
    ({ error: err } = await sb.from('checkins').update(payload).eq('id', state.existingCheckin.id));
  } else {
    // INSERT новой записи
    payload.scan_admin_id  = state.currentAdmin.user_id;
    payload.scan_admin_fio = state.currentAdmin.fio;
    payload.scanned_at = now;
    ({ error: err } = await sb.from('checkins').insert(payload));
  }
  btn.disabled = false; btn.textContent = state.editing ? 'Сохранить изменения' : 'Сохранить';
  if(err){ toast('Ошибка сохранения: ' + err.message, 'error'); return; }
  renderDoneSummary(total);
  $('done-title').textContent = state.editing ? 'Запись обновлена' : 'Данные отправлены';
  show('screen-done');
}

function renderDoneSummary(total){
  const a = state.amounts;
  const type = state._currentType;
  const rows = [
    ['Тип объекта', type === 'ovoshnoy' ? 'Овощной' : 'Регион', false],
  ];
  if(type === 'ovoshnoy'){
    rows.push(
      ['КФК',       a.kfk.on  ? fmtRub(a.kfk.sum)   : '—', !a.kfk.on,   true],
      ['Терминал',  a.term.on ? fmtRub(a.term.sum)  : '—', !a.term.on,  true],
      ['Угловые',   a.ugl.on  ? fmtRub(a.ugl.sum)   : '—', !a.ugl.on,   true],
      ['Приставки', a.prist.on? fmtRub(a.prist.sum) : '—', !a.prist.on, true],
    );
  } else {
    rows.push(
      ['КФК',         a.kfk.on  ? fmtRub(a.kfk.sum)  : '—', !a.kfk.on,  true],
      ['Угл/Пристав', a.ugl.on  ? fmtRub(a.ugl.sum)  : '—', !a.ugl.on,  true],
    );
  }
  const debt = +state.pavilion.debt || 0;
  rows.push(['Долг (справочно)', debt > 0 ? fmtRub(debt) : 'Нет', debt === 0, true]);
  rows.push(['Внёс', state.editing ? state.existingCheckin?.scan_admin_fio || state.currentAdmin.fio : state.currentAdmin.fio, false]);
  if(state.editing) rows.push(['Изменил', state.currentAdmin.fio, false]);
  rows.push(['Время', formatDateTime(new Date()), false]);

  let html = rows.map(r => {
    const [l, v, empty, mono] = r;
    const cls = (empty ? 'v empty' : 'v') + (mono ? ' mono' : '');
    return `<div class="row"><span class="l">${l}</span><span class="${cls}">${v}</span></div>`;
  }).join('');
  html += `<div class="row total"><span class="l">Итого</span><span class="v">${fmtRub(total)}</span></div>`;
  $('dn-summary').innerHTML = html;
}

// ═══════════════════════════════════════════════════════════════
// CAMERA (Не сдано)
// ═══════════════════════════════════════════════════════════════
async function startCamera(){
  show('screen-camera');
  const video = $('cam-video');
  const canvas = $('cam-canvas');
  const ph = $('cam-ph');
  canvas.style.display = 'none';
  video.style.display = 'block';
  ph.style.display = 'none';
  updateCamDate();
  try {
    state.cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode:'environment', width:{ideal:1920}, height:{ideal:1080} }, audio:false,
    });
    video.srcObject = state.cameraStream;
  } catch(e){ toast('Камера недоступна: '+e.message, 'error'); show('screen-dialog'); }
}
function updateCamDate(){
  const d = new Date();
  const p = n => String(n).padStart(2,'0');
  state.photoDateStr = `${p(d.getDate())}.${p(d.getMonth()+1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  $('cam-date-tag').textContent = state.photoDateStr;
}
function stopCameraStream(){
  if(state.cameraStream){ state.cameraStream.getTracks().forEach(t=>t.stop()); state.cameraStream = null; }
}
function cancelCamera(){ stopCameraStream(); show('screen-dialog'); }

async function onShutter(){
  if(!state.cameraStream){ toast('Камера не готова', 'error'); return; }
  const video = $('cam-video'), canvas = $('cam-canvas');
  let w = video.videoWidth, h = video.videoHeight;
  const MAX = 1600;
  if(w > MAX || h > MAX){ const k = Math.min(MAX/w, MAX/h); w = Math.round(w*k); h = Math.round(h*k); }
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, w, h);
  updateCamDate();
  const text = state.photoDateStr;
  const fontPx = Math.round(w/35);
  ctx.font = `600 ${fontPx}px 'IBM Plex Mono', monospace`;
  ctx.textBaseline = 'bottom'; ctx.textAlign = 'left';
  const padX = Math.round(fontPx*0.5), padY = Math.round(fontPx*0.35);
  const tw = ctx.measureText(text).width;
  const margin = Math.round(w/45);
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.fillRect(margin, h - fontPx - padY*2 - margin, tw + padX*2, fontPx + padY*2);
  ctx.fillStyle = '#ffd23f';
  ctx.fillText(text, margin + padX, h - padY - margin);

  video.style.display = 'none';
  canvas.style.display = 'block';
  stopCameraStream();
  await new Promise(res => canvas.toBlob(b => { state.photoBlob = b; res(); }, 'image/jpeg', 0.85));
  await submitPhoto();
}

async function submitPhoto(){
  if(!state.photoBlob){ toast('Нет фото', 'error'); return; }
  const today = new Date().toISOString().slice(0,10);
  const stamp = new Date().toISOString().replace(/[:.]/g,'-');
  // Supabase Storage не принимает кириллицу в ключах файлов — кодируем номер павильона в ASCII-hex
  const folderAscii = Array.from(new TextEncoder().encode(String(state.pavilion.id)))
    .map(b => b.toString(16).padStart(2, '0')).join('');
  const filename = `${folderAscii}/${stamp}.jpg`;
  const { error: upErr } = await sb.storage.from('checkin-photos').upload(filename, state.photoBlob, { contentType:'image/jpeg' });
  if(upErr){ toast('Не удалось загрузить фото: '+upErr.message, 'error'); return; }

  const now = new Date().toISOString();
  const payload = {
    pavilion_id: state.pavilion.id,
    status: 'ne_sdano',
    photo_path: filename,
    debt_snapshot: +state.pavilion.debt || 0,
    last_admin_id: state.currentAdmin.user_id,
    last_admin_fio: state.currentAdmin.fio,
    updated_at: now,
    date_key: today,
  };
  let err;
  if(state.editing && state.existingCheckin){
    ({ error: err } = await sb.from('checkins').update(payload).eq('id', state.existingCheckin.id));
  } else {
    payload.scan_admin_id  = state.currentAdmin.user_id;
    payload.scan_admin_fio = state.currentAdmin.fio;
    payload.scanned_at = now;
    ({ error: err } = await sb.from('checkins').insert(payload));
  }
  if(err){ toast('Ошибка: '+err.message, 'error'); return; }

  // показываем preview
  const preview = $('pd-preview');
  preview.innerHTML = '';
  const img = document.createElement('img');
  img.src = URL.createObjectURL(state.photoBlob);
  preview.appendChild(img);
  const dt = document.createElement('span');
  dt.className = 'date-tag mono';
  dt.textContent = state.photoDateStr;
  preview.appendChild(dt);
  $('pd-meta').textContent = `Внёс: ${state.currentAdmin.fio} · ${formatDateTime(now)}`;
  show('screen-photo-done');
}

// ═══════════════════════════════════════════════════════════════
// SUMMARY
// ═══════════════════════════════════════════════════════════════
async function setSector(s){
  state.summarySector = s;
  $('seg-veg').classList.toggle('active', s==='ovoshnoy');
  $('seg-reg').classList.toggle('active', s==='region');
  await loadSummary();
}

async function loadSummary(){
  if(!state.currentAdmin) return;               // без входа сводки нет
  const today = new Date().toISOString().slice(0,10);
  const sector = state.summarySector;
  // Сводка ЛК: только записи текущего аккаунта (по последнему редактировавшему).
  // При входе под другим аккаунтом фильтр меняется → сводка «сбрасывается» на данные нового пользователя.
  const [ckRes, totalRes] = await Promise.all([
    sb.from('checkins')
      .select('pavilion_id, status, total_amount, scan_admin_fio, last_admin_fio, updated_at, pavilions!inner(building_type, tenant)')
      .eq('date_key', today)
      .eq('last_admin_id', state.currentAdmin.user_id)
      .eq('pavilions.building_type', sector)
      .order('updated_at', { ascending:false }).limit(20),
    sb.from('pavilions').select('id', { count:'exact', head:true }).eq('building_type', sector),
  ]);
  const items = ckRes.data || [];
  const totalPavilions = totalRes.count || 0;
  const sdanoArr = items.filter(x => x.status === 'sdano');
  const neArr    = items.filter(x => x.status === 'ne_sdano');
  const amount = sdanoArr.reduce((a,x)=>a + (+x.total_amount||0), 0);
  const processed = items.length;
  $('sum-amount').textContent  = fmtRub(amount);
  $('sum-processed').textContent = processed;
  $('sum-ne').textContent  = neArr.length;
  $('sum-sdano').textContent = sdanoArr.length;
  $('sum-ne2').textContent  = neArr.length;
  $('sum-sub').textContent = `Внесено мной · обработано ${processed} из ${totalPavilions}`;
  const pct = totalPavilions ? Math.round(processed / totalPavilions * 100) : 0;
  $('sum-bar').style.width = pct + '%';
  // последние записи
  const recsEl = $('sum-records');
  if(!items.length){
    recsEl.innerHTML = '<div class="empty-records">Вы ещё не вносили записи по этому сектору</div>';
  } else {
    recsEl.innerHTML = items.map(x => `
      <div class="rec">
        <div class="l">
          <div class="num">№ ${x.pavilion_id}</div>
          <div class="meta">${x.last_admin_fio || x.scan_admin_fio || '—'} · ${formatDateTime(x.updated_at)}</div>
        </div>
        <div class="r">
          <div class="sum">${x.status==='sdano' ? fmtRub(x.total_amount) : '—'}</div>
          <span class="badge ${x.status}">${x.status==='sdano' ? 'Сдано' : 'Не сдано'}</span>
        </div>
      </div>
    `).join('');
  }
}

// ═══════════════════════════════════════════════════════════════
// PROFILE
// ═══════════════════════════════════════════════════════════════
async function updateProfileTab(){
  const a = state.currentAdmin;
  if(!a) return;
  $('pr-avatar').textContent = initials(a.fio);
  $('pr-fio').textContent = a.fio;
  $('pr-role').textContent = a.role === 'senior' ? 'Старший администратор' : 'Администратор';
  $('pr-login').textContent = a.email || '';
  $('pr-edit').textContent = a.role === 'senior' ? 'Есть' : 'Нет';
  $('pr-shift').textContent = state.shiftStart ? formatTime(state.shiftStart) : '—';
  $('btn-import').style.display = a.role === 'senior' ? 'flex' : 'none';
  // счётчик «обработано мной сегодня»
  const today = new Date().toISOString().slice(0,10);
  const { count } = await sb.from('checkins')
    .select('id', { count:'exact', head:true })
    .eq('date_key', today)
    .eq('last_admin_id', a.user_id);
  $('pr-count').textContent = count || 0;
}

// ═══════════════════════════════════════════════════════════════
// UTILS
// ═══════════════════════════════════════════════════════════════
function formatDateTime(d){
  if(!d) return '';
  const dt = (d instanceof Date) ? d : new Date(d);
  const p = n => String(n).padStart(2,'0');
  return `${p(dt.getDate())}.${p(dt.getMonth()+1)} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
}
function formatTime(d){
  const p = n => String(n).padStart(2,'0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ═══════════════════════════════════════════════════════════════
// QR ОВЕРЛЕЙ — показ кода места на экране (вкладка в карточке павильона)
// ═══════════════════════════════════════════════════════════════
function showQrOverlay(){
  const p = state.pavilion;
  if(!p) return;
  $('qr-ov-num').textContent = p.id;
  $('qr-ov-sub').textContent = [p.building_label, p.tenant].filter(Boolean).join(' · ');
  const qr = qrcode(0, 'M');
  qr.addData(String(p.id));
  qr.make();
  const cell = Math.max(2, Math.floor(240 / qr.getModuleCount()));
  $('qr-ov-box').innerHTML = qr.createSvgTag(cell, 2);
  $('qr-overlay').classList.add('active');
}
function hideQrOverlay(){ $('qr-overlay').classList.remove('active'); }

// ═══════════════════════════════════════════════════════════════
// ИМПОРТ ПЛАНА (JSON) — «общий импорт» всех мест разом, без python-скрипта.
// Отбор и тарифы — те же, что в sync_to_supabase.py.
// ═══════════════════════════════════════════════════════════════
function openImport(){
  state.importItems = null;
  $('imp-file').value = '';
  $('imp-del').checked = false;
  $('imp-preview').style.display = 'none';
  $('imp-result').textContent = '';
  show('screen-import');
}

function numOr0(v){
  const n = parseFloat(v);
  return isFinite(n) ? n : 0;
}

function planToPavilions(data){
  const items = [];
  let skipped = 0;
  for(const fl of (data.floors || [])){
    const bldDefs = {};
    for(const b of (fl.buildings || [])) bldDefs[b.id] = b.label || b.id;
    for(const [sid, s] of Object.entries(fl.stalls || {})){
      const bid = s.building || '';
      const blbl = bldDefs[bid] || bid;
      const isC5 = blbl.includes('Овощн');
      const isC2 = blbl.includes('Бабушкин');
      if(!isC5 && !isC2){ skipped++; continue; }
      let rate_kfk, rate_term, rate_ugl, rate_prist;
      if(isC5){
        rate_kfk   = numOr0(s.rateKfk);
        rate_term  = numOr0(s.rateTerm);
        rate_ugl   = numOr0(s.rateUgl);
        rate_prist = numOr0(s.ratePrist);
      } else {  // C2: тариф Бабушкина идёт в КФК и Угл/Пристав
        const bab = numOr0(s.rateBab);
        rate_kfk = bab; rate_term = 0; rate_ugl = bab; rate_prist = 0;
      }
      items.push({
        id: String(sid),
        tenant: (s.tenant || '').trim(),
        building_id: bid,
        building_label: blbl,
        floor_name: fl.name || '',
        building_type: isC5 ? 'ovoshnoy' : 'region',
        rate_kfk, rate_term, rate_ugl, rate_prist,
        debt: 0,
      });
    }
  }
  return { items, skipped };
}

function onImportFile(ev){
  const f = ev.target.files && ev.target.files[0];
  if(!f) return;
  const r = new FileReader();
  r.onload = () => {
    try{
      const data = JSON.parse(r.result);
      if(!data || !Array.isArray(data.floors)) throw new Error('в файле нет раздела floors — это не файл плана');
      const { items, skipped } = planToPavilions(data);
      if(!items.length) throw new Error('в плане не найдено мест С2/С5');
      state.importItems = items;
      $('imp-total').textContent = items.length;
      $('imp-c5').textContent = items.filter(i => i.building_type === 'ovoshnoy').length;
      $('imp-c2').textContent = items.filter(i => i.building_type === 'region').length;
      $('imp-skip').textContent = skipped;
      $('imp-result').textContent = '';
      $('imp-preview').style.display = 'block';
    }catch(e){
      state.importItems = null;
      $('imp-preview').style.display = 'none';
      toast('Не удалось прочитать файл: ' + e.message, 'error');
    }
  };
  r.readAsText(f);
}

async function runImport(){
  const items = state.importItems;
  if(!items) return;
  const del = $('imp-del').checked;
  if(del && !confirm('Удалить из базы места, которых нет в файле?\nИстория их приёмок (чекины) будет стёрта безвозвратно.')) return;
  const btn = $('imp-run');
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
  $('imp-result').textContent = '';
  const { data, error } = await sb.rpc('import_pavilions', { payload: items, delete_stale: del });
  btn.disabled = false; btn.textContent = 'Загрузить в базу';
  if(error){
    $('imp-result').innerHTML = '<span class="imp-err">Ошибка: ' + (error.message || error) + '<br>Если «function not found» — сначала выполните migration_import.sql в SQL Editor.</span>';
    return;
  }
  $('imp-result').innerHTML = '✅ Готово: обновлено мест — <b>' + data.imported + '</b>' +
    (data.deleted ? ', удалено лишних — <b>' + data.deleted + '</b>' : '');
}

// ═══════════════════════════════════════════════════════════════
// START
// ═══════════════════════════════════════════════════════════════
checkSession();
if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});

Object.assign(window, {
  loadAdminList, manualOpenPavilion, selectAdmin, doLogin, doLogout, setTab,
  startScanner, stopScannerToHome, goHome,
  onEditExisting, onStatus, onType, onSumChange, saveAmounts,
  onShutter, cancelCamera, setSector,
  showQrOverlay, hideQrOverlay, openImport, onImportFile, runImport,
});
