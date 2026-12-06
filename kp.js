// Страница КП для клиента: …/kp.html?t=<токен>. Данные отдаёт функция kp:
// снимок КП из брифа без часов и ставок студии. Всё, что пришло, считаем
// текстом и перед выводом экранируем. Длинных тире в текстах для клиента нет.
(() => {
  const cfg = window.INTEL_CONFIG || {};
  const root = document.getElementById('kp');
  const params = new URLSearchParams(location.search);
  const token = params.get('t') || '';
  // Кто-то из команды (на этом устройстве входили в Hub ADERVIS) открывает
  // КП как просмотр: он не засчитывается, и «Клиент открыл КП» не приходит.
  const team = (() => {
    try { return Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)) || !!localStorage.getItem('adervis.email'); } catch { return false; }
  })();
  const preview = params.get('p') === '1' || team;

  // supabase.co стоит за Cloudflare, а его в России режут: у клиента страница
  // грузилась минутами (К2, 03.12.2026). Поэтому данные и медиа идут через наш
  // сервер (cfg.kpRelay, он ходит к Supabase через зарубежный узел). Если наш
  // сервер не ответил, сами переходим на прямой адрес: страница не должна
  // зависеть от одного пути.
  const DIRECT = cfg.supabaseUrl;
  const RELAY = cfg.kpRelay || '';
  let base = RELAY || DIRECT;
  const STORE = '/storage/v1/object/public/kp-media/';
  const fnInit = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey }, body });
  async function callKp(body) {
    if (base !== DIRECT) {
      try {
        const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 9000);
        const r = await fetch(`${base}/functions/v1/kp`, { ...fnInit(body), signal: ctl.signal });
        clearTimeout(tm);
        if (r.status < 500) return r;
      } catch { /* наш сервер недоступен: идём напрямую */ }
      base = DIRECT;
    }
    return fetch(`${DIRECT}/functions/v1/kp`, fnInit(body));
  }
  // адреса медиа из снимка КП: на наш сервер, если он ответил
  const viaRelay = data => base === DIRECT ? data : JSON.parse(JSON.stringify(data).split(DIRECT + STORE).join(base + STORE));
  // картинка или ролик не пришли через наш сервер: берём напрямую
  document.addEventListener('error', ev => {
    const t = ev.target;
    if (!RELAY || !t || !/^(IMG|VIDEO|SOURCE)$/.test(t.tagName)) return;
    const src = t.getAttribute('src') || '';
    if (!src.startsWith(RELAY)) return;
    t.setAttribute('src', DIRECT + src.slice(RELAY.length));
    if (t.tagName === 'VIDEO') { const p = t.getAttribute('poster') || ''; if (p.startsWith(RELAY)) t.setAttribute('poster', DIRECT + p.slice(RELAY.length)); }
  }, true);

  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rub = n => Math.round(Number(n) || 0).toLocaleString('ru-RU') + ' ₽';
  const day = (iso, opts = { day: 'numeric', month: 'long' }) => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('ru-RU', opts) : '';
  const safeUrl = u => /^https:\/\//.test(String(u || '')) ? String(u) : '';
  // «26–27 октября», «30 октября – 2 ноября»
  const range = (a, b) => {
    if (!a || !b || a === b) return day(a || b);
    const [x, y] = [new Date(a + 'T00:00:00'), new Date(b + 'T00:00:00')];
    return x.getMonth() === y.getMonth() ? `${x.getDate()}–${day(b)}` : `${day(a)} – ${day(b)}`;
  };
  // срок этапа в рабочих днях: «2 рабочих дня»; после «около» — «около 28 рабочих дней»
  const workdays = (n, about = false) => `${n} ${about ? plural(n, 'рабочего дня', 'рабочих дней', 'рабочих дней') : plural(n, 'рабочий день', 'рабочих дня', 'рабочих дней')}`;
  const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c;

  // «## » подзаголовок, «- » пункт, «1. » шаг, «**…**» жирный, пустая строка: абзац
  function richText(text) {
    const inline = x => E(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    return String(text || '').split(/\n{2,}/).map(block => {
      const out = []; let list = null;
      const close = () => { if (list) { out.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
      for (const l of block.split('\n').map(x => x.trim()).filter(Boolean)) {
        const ul = /^[-—•]\s+(.*)$/.exec(l), ol = /^\d+[.)]\s+(.*)$/.exec(l), h = /^#{2,3}\s+(.*)$/.exec(l);
        if (h) { close(); out.push(`<h3>${inline(h[1])}</h3>`); }
        else if (ul || ol) { const tag = ul ? 'ul' : 'ol'; if (list?.tag !== tag) { close(); list = { tag, items: [] }; } list.items.push((ul || ol)[1]); }
        else { close(); out.push(`<p>${inline(l)}</p>`); }
      }
      close(); return out.join('');
    }).join('');
  }

  // Концепции: «## Ролик 1…» в тексте — отдельная карточка на каждый ролик
  function conceptHtml(text) {
    const parts = String(text).split(/^##\s+/m);
    const intro = parts.shift().trim(), cards = parts.map(p => { const [title, ...rest] = p.split('\n'); return { title: title.trim(), body: rest.join('\n') }; });
    if (cards.length < 2) return `<section><div class="read"><h2>Концепция и сюжет</h2>${richText(text)}</div></section>`;
    return `<section><div class="wrap"><h2>Концепции</h2>${intro ? `<div class="read-left">${richText(intro)}</div>` : ''}
      <div class="vcards">${cards.map((c, i) => `<article class="vcard"><span class="vnum">${i + 1}</span><h3>${E(c.title)}</h3>${richText(c.body)}</article>`).join('')}</div></div></section>`;
  }

  // Примеры: без кнопки «скачать», без перетаскивания и меню по правой кнопке.
  // Полностью защитить файл в браузере нельзя, но случайно сохранить не выйдет.
  function gallery(media) {
    if (!media?.length) return '';
    const groups = [];
    for (const m of media) {
      const url = safeUrl(m.url); if (!url) continue;
      const g = groups.find(x => x.name === (m.group || '')) || (groups.push({ name: m.group || '', items: [] }), groups[groups.length - 1]);
      g.items.push({ ...m, url });
    }
    return `<section id="examples"><div class="wrap"><h2>Как видим оформление</h2>${groups.map(g => `${g.name ? `<p class="group-title">${E(g.name)}</p>` : ''}
      <div class="gallery">${g.items.map((m, i) => `<figure class="${m.kind === 'video' || (g.items.length % 2 && i === 0) ? 'wide' : ''}">
        ${m.kind === 'video'
          ? `<video src="${E(m.url)}"${safeUrl(m.poster) ? ` poster="${E(m.poster)}"` : ''} controls controlslist="nodownload noplaybackrate noremoteplayback" disablepictureinpicture disableremoteplayback playsinline muted loop preload="metadata"></video>`
          : `<div class="shot" role="button" tabindex="0" aria-label="Открыть крупно"><img src="${E(m.url)}" alt="${E(m.caption || '')}" loading="lazy" draggable="false"><span class="shield" aria-hidden="true"></span>
              <span class="zoomhint" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 15.5 21 21M10.5 7.5v6M7.5 10.5h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Крупно</span></div>`}
        ${m.caption ? `<figcaption>${E(m.caption)}</figcaption>` : ''}</figure>`).join('')}</div>`).join('')}</div></section>`;
  }

  // Смета для клиента: переключатель «базовый / полный», галочки у
  // дополнительных работ пересчитывают итог, у строк есть пояснения:
  // на компьютере при наведении, на телефоне по нажатию.
  function estimate(e) {
    if (!e?.groups?.length) return '';
    return `<section id="price"><div class="read"><h2>Стоимость</h2><div id="est"></div><div id="choose" class="choose"></div>
      <p class="smetadl">Скачать смету: <button type="button" class="linkbtn" data-smeta="pdf">PDF</button> · <button type="button" class="linkbtn" data-smeta="xlsx">Excel</button></p></div></section>`;
  }

  function mountEstimate(e, d) {
    const box = document.getElementById('est');
    if (!box) return;
    const st = { v: 'full', opts: new Set(), sent: null, budget: false, busy: null, inv: null };
    // «отправляем» держится хотя бы 0,9 с: иначе вспышка, которую не успеть прочитать
    const pause = () => new Promise(r => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900));
    const pick = () => {
      const v = e.two ? st.v : 'full', opts = [...st.opts].sort((a, b) => a - b);
      // в кнопке и подтверждении — короткое название опции: до двоеточия
      const what = [e.two ? (v === 'base' ? 'Базовый вариант' : 'Полный вариант') : 'Смета', ...opts.map(i => String(e.options[i].name).split(':')[0].trim())];
      return { v, opts, what, total: (v === 'base' ? e.base : e.full) + opts.reduce((n, i) => n + (Number(e.options[i].price) || 0), 0) };
    };
    // «Выбрать»: одно нажатие — выбор у нас в Telegram и в Hub. Поменяли
    // вариант или галочки — кнопка возвращается с новой суммой.
    const chooseBox = document.getElementById('choose');
    const drawChoose = () => {
      if (!chooseBox) return;
      const c = pick();
      const who = d.contact ? `${E(d.contact)} свяжется` : 'Мы свяжемся';
      // Отправка и ответ видны: сначала «отправляем» с золотым кольцом, потом
      // зелёная галочка прорисовывается. Иначе кнопка просто исчезала.
      const ok = (title, text) => `<div class="chosenok" role="status"><svg class="okmark" viewBox="0 0 52 52" aria-hidden="true">
          <circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg>
        <div><b>${title}</b><p>${text}</p></div></div>`;
      chooseBox.classList.toggle('is-busy', !!st.busy);
      chooseBox.classList.toggle('is-done', !!st.sent && st.sent !== 'preview');
      if (isExpired(d)) {
        chooseBox.classList.toggle('is-done', st.sent === 'renew');
        chooseBox.innerHTML = st.busy ? `<div class="choosing" role="status"><span class="ring" aria-hidden="true"></span><div><b>Отправляем…</b><p>Попросим обновить предложение</p></div></div>`
          : st.sent === 'renew' ? ok('Запрос отправлен', `${who} с вами и пришлёт актуальное предложение.`)
          : `<button type="button" class="btn" data-renew>Обновить предложение</button><small>Это предложение устарело. Нажмите, и мы пришлём актуальные цены и сроки.</small><p class="chooseerr" role="alert"></p>`;
        return;
      }
      chooseBox.innerHTML = st.busy ? `<div class="choosing" role="status"><span class="ring" aria-hidden="true"></span>
          <div><b>Отправляем ваш выбор…</b><p>${E(st.busy)}</p></div></div>`
        : st.sent === 'preview' ? '<p class="chosen">Просмотр команды: ничего не отправлено.</p>'
        : st.sent?.budget ? ok(`Бюджет ${rub(st.sent.budget)} отправлен`, `${who} с вами: подберём, что можно сделать в эту сумму.`)
        : st.sent ? ok('Выбор отправлен', `${E(c.what.join(' + '))}, ${rub(c.total)}. ${who} с вами, дальше обсудим договор.`) + invoiceBox(c)
        : `<button type="button" class="btn" data-choose>Выбрать: ${E(c.what.join(' + '))}, ${rub(c.total)}</button>
           <small>Нажмите, и мы получим ваш выбор. Обязательств это не создаёт: дальше обсудим договор.</small>
           ${st.budget ? `<div class="budget"><label for="budgetin">Ваш бюджет, ₽</label>
             <div class="budgetrow"><input id="budgetin" inputmode="numeric" autocomplete="off" maxlength="16" placeholder="Например, 300 000">
             <button type="button" class="btn" data-budgetsend>Отправить</button></div></div>`
           : '<button type="button" class="linkbtn" data-budget>Предложить свой бюджет</button>'}
           <p class="chooseerr" role="alert"></p>`;
    };
    // После выбора — счёт на предоплату: на кого выставить и куда прислать.
    // Сумму пересчитывает сервер; здесь — та же формула, чтобы клиент её видел.
    const prepay = Math.min(100, Math.max(1, Math.round(Number(d.prepay) || 100)));
    const invoiceBox = c => {
      if (st.inv === 'preview') return '<p class="chosen">Просмотр команды: запрос счёта не отправлен.</p>';
      if (st.inv?.email) return `<div class="invoice sent" role="status"><b>Запрос счёта отправлен</b>
        <p>Счёт на ${rub(st.inv.amount)} пришлём на <b>${E(st.inv.email)}</b>.</p></div>`;
      const amount = Math.round(c.total * prepay / 100);
      return `<form class="invoice" novalidate>
        <h3>${prepay < 100 ? `Предоплата ${prepay}%: ${rub(amount)}` : `К оплате: ${rub(amount)}`}</h3>
        <p>Оплата по счёту. Напишите, на кого выставить, и мы пришлём счёт на почту.</p>
        <div class="invgrid">
          <label class="wide"><span>Компания или ФИО</span><input name="payer" autocomplete="organization" maxlength="200" required></label>
          <label><span>ИНН <small>если есть</small></span><input name="inn" inputmode="numeric" autocomplete="off" maxlength="12"></label>
          <label><span>Почта для счёта</span><input name="email" type="email" autocomplete="email" maxlength="120" required></label>
        </div>
        <button type="submit" class="btn">Запросить счёт</button>
        <p class="chooseerr" role="alert"></p>
      </form>`;
    };
    chooseBox?.addEventListener('submit', async ev => {
      const f = ev.target.closest('form.invoice');
      if (!f) return;
      ev.preventDefault();
      const btn = f.querySelector('button[type=submit]'), err = f.querySelector('.chooseerr');
      const payer = f.payer.value.trim(), inn = f.inn.value.replace(/\D/g, ''), email = f.email.value.trim();
      const bad = (msg, el) => { err.textContent = msg; el.focus(); el.setAttribute('aria-invalid', 'true'); };
      f.querySelectorAll('[aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
      if (payer.length < 2) return bad('Укажите компанию или ФИО, на кого выставить счёт', f.payer);
      if (inn && inn.length !== 10 && inn.length !== 12) return bad('ИНН: 10 цифр у компании или 12 у ИП и физлица', f.inn);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad('Укажите почту, на которую прислать счёт', f.email);
      btn.disabled = true; btn.textContent = 'Отправляем…'; err.textContent = '';
      try {
        const c = pick();
        const [j] = await Promise.all([post({ action: 'invoice', variant: c.v, options: c.opts, payer, inn, email }), pause()]);
        st.inv = j.preview ? 'preview' : { amount: j.amount, email };
        drawChoose();
      } catch (e) { btn.disabled = false; btn.textContent = 'Запросить счёт'; err.textContent = e.message; }
    });
    const post = async payload => {
      const r = await callKp(JSON.stringify({ token, preview, ...payload }));
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'Не отправилось. Проверьте интернет и попробуйте ещё раз или позвоните нам.');
      return j;
    };
    chooseBox?.addEventListener('input', ev => {
      // 300000 → «300 000» прямо при вводе
      if (ev.target.id !== 'budgetin') return;
      const digits = ev.target.value.replace(/\D/g, '').slice(0, 10);
      ev.target.value = digits ? Number(digits).toLocaleString('ru-RU') : '';
    });
    chooseBox?.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'budgetin') chooseBox.querySelector('[data-budgetsend]')?.click(); });
    chooseBox?.addEventListener('click', async ev => {
      if (ev.target.closest('[data-renew]')) {
        const btn = ev.target.closest('[data-renew]'); btn.disabled = true;
        try { st.busy = 'renew'; drawChoose(); const [j] = await Promise.all([post({ action: 'renew' }), pause()]); st.busy = null; st.sent = j.preview ? 'preview' : 'renew'; drawChoose(); }
        catch (e) { st.busy = null; drawChoose(); const er = chooseBox.querySelector('.chooseerr'); if (er) er.textContent = e.message; }
        return;
      }
      if (ev.target.closest('[data-budget]')) { st.budget = true; drawChoose(); chooseBox.querySelector('#budgetin')?.focus(); return; }
      const btn = ev.target.closest('[data-choose], [data-budgetsend]');
      if (!btn) return;
      const err = chooseBox.querySelector('.chooseerr');
      try {
        if (btn.matches('[data-budgetsend]')) {
          const amount = Number(chooseBox.querySelector('#budgetin').value.replace(/\D/g, ''));
          if (amount < 1000) { err.textContent = 'Укажите сумму в рублях, например 300 000'; return; }
          btn.disabled = true;
          st.busy = `Бюджет ${rub(amount)}`; drawChoose();
          const [j] = await Promise.all([post({ action: 'budget', amount }), pause()]);
          st.sent = j.preview ? 'preview' : { budget: j.amount };
        } else {
          btn.disabled = true;
          const c = pick();
          st.busy = `${c.what.join(' + ')}, ${rub(c.total)}`; drawChoose();
          const [j] = await Promise.all([post({ action: 'choose', variant: c.v, options: c.opts }), pause()]);
          st.sent = j.preview ? 'preview' : 'ok';
        }
        st.busy = null;
        drawChoose();
      } catch (e) {
        st.busy = null;
        drawChoose();
        const er = chooseBox.querySelector('.chooseerr');
        if (er) er.textContent = e.message;
        chooseBox.classList.remove('shake'); void chooseBox.offsetWidth; chooseBox.classList.add('shake');
      }
    });
    const hints = e.groups.some(g => g.rows.some(r => r.hint));
    const draw = focus => {
      const v = e.two ? st.v : 'full';
      const extra = [...st.opts].reduce((n, i) => n + (Number(e.options?.[i]?.price) || 0), 0);
      const total = (v === 'base' ? e.base : e.full) + extra;
      const row = r => {
        const p = r[v], off = p === null || p === undefined;
        return `<tr class="${off ? 'off' : ''}${r.hint ? ' has' : ''}"${r.hint ? ' tabindex="0"' : ''}>
          <td><span class="nm">${E(r.name)}</span>${r.hint ? `<span class="tip">${E(r.hint)}</span>` : ''}</td>
          <td class="num">${off ? '<span class="offl">не входит</span>' : rub(p)}</td></tr>`;
      };
      box.innerHTML = `
        ${e.two ? `<div class="variants" role="radiogroup" aria-label="Вариант сметы">
          ${[['base', 'Базовый', e.base], ['full', 'Полный', e.full]].map(([k, t, p]) => `<button type="button" role="radio" aria-checked="${v === k}" data-v="${k}"><span>${t} вариант</span><b>${rub(p)}</b>${e.labels?.[k] ? `<small>${E(e.labels[k])}</small>` : ''}</button>`).join('')}
        </div>` : ''}
        ${hints ? '<p class="esthelp">Наведите на строку или нажмите на неё: появится пояснение, что входит в работу.</p>' : ''}
        <table class="est"><thead><tr><th>Работа</th><th class="num">Стоимость</th></tr></thead><tbody>
          ${e.groups.map(g => `<tr class="grp"><td colspan="2">${E(g.name)}</td></tr>${g.rows.map(row).join('')}
            ${e.subtotals ? `<tr class="sub"><td>Итого «${E(g.name)}»</td><td class="num">${rub(g.sum?.[v])}</td></tr>` : ''}`).join('')}
        </tbody><tfoot><tr><td>Итого${extra ? '<small>с дополнительными работами</small>' : ''}</td><td class="num">${rub(total)}</td></tr></tfoot></table>
        ${e.options?.length ? `<h3>Дополнительно, по желанию</h3><p class="esthelp">Отметьте, что хотите добавить, и итог пересчитается.</p>
          <ul class="opts">${e.options.map((o, i) => `<li><label><input type="checkbox" data-o="${i}"${st.opts.has(i) ? ' checked' : ''}>
            <span>${E(o.name)}${o.why ? `<small>${E(o.why)}</small>` : ''}</span><b class="num">+ ${rub(o.price)}</b></label></li>`).join('')}</ul>` : ''}`;
      if (focus) box.querySelector(focus)?.focus();
      st.sent = null; st.budget = false; st.inv = null; drawChoose();
    };
    box.addEventListener('click', ev => {
      const vb = ev.target.closest('[data-v]');
      if (vb) { st.v = vb.dataset.v; draw(`[data-v=${st.v}]`); return; }
      ev.target.closest('tr.has')?.classList.toggle('open');
    });
    box.addEventListener('keydown', ev => {
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('tr.has')) { ev.preventDefault(); ev.target.classList.toggle('open'); }
    });
    box.addEventListener('change', ev => {
      const i = ev.target.dataset?.o;
      if (i === undefined) return;
      ev.target.checked ? st.opts.add(Number(i)) : st.opts.delete(Number(i));
      draw(`[data-o="${i}"]`);
    });
    draw();
  }

  // ---- Смета для скачивания: только смета (оба варианта, опции, условия),
  // без всей страницы. PDF — печать скрытого блока, Excel — общий smeta.js.
  const smetaName = (d, ext) => `Смета ${d.title}`.replace(/[\/:*?"<>|«»]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) + '.' + ext;
  function smetaPrint(d) {
    const e = d.estimate || {}, two = !!e.two, money = v => v === null || v === undefined ? 'не входит' : rub(v);
    if (!e.groups?.length) return '';
    return `<section class="smetaprint" aria-hidden="true">
      <div class="sp-top"><img src="brand/logoB.svg" alt="ADERVIS"><span>${E(day(d.date, { day: 'numeric', month: 'long', year: 'numeric' }))}</span></div>
      <h1>Смета: ${E(d.title)}</h1>${d.client ? `<p>Для: <b>${E(d.client)}</b></p>` : ''}
      <table><thead><tr><th>Работа</th>${two ? `<th>Базовый${e.labels?.base ? `<small>${E(e.labels.base)}</small>` : ''}</th><th>Полный${e.labels?.full ? `<small>${E(e.labels.full)}</small>` : ''}</th>` : '<th>Стоимость</th>'}</tr></thead>
      <tbody>${e.groups.map(g => `<tr class="g"><td colspan="${two ? 3 : 2}">${E(g.name)}</td></tr>` + g.rows.map(r => `<tr><td>${E(r.name)}</td>${two ? `<td>${money(r.base)}</td>` : ''}<td>${money(r.full)}</td></tr>`).join('')).join('')}
      <tr class="total"><td>Итого</td>${two ? `<td>${rub(e.base)}</td>` : ''}<td>${rub(e.full)}</td></tr></tbody></table>
      ${e.options?.length ? `<h2>Дополнительно, по желанию</h2><table class="opt">${e.options.map(o => `<tr><td>${E(o.name)}${o.why ? `<small>${E(o.why)}</small>` : ''}</td><td>+ ${rub(o.price)}</td></tr>`).join('')}</table>` : ''}
      ${d.terms?.length ? `<h2>Условия</h2><ul>${d.terms.map(t => `<li>${E(t)}</li>`).join('')}</ul>` : ''}
      <p class="sp-foot">${d.contact ? `${E(d.contact)}, ` : ''}ADERVIS · adervis.ru${d.phone ? ` · ${E(String(d.phone).split(/[·,;]/)[0].trim())}` : ''}</p>
    </section>`;
  }
  function smetaPdf(d) {
    const title = document.title;
    document.title = smetaName(d, 'pdf').replace(/\.pdf$/, '');
    document.body.classList.add('print-smeta');
    const done = () => { document.body.classList.remove('print-smeta'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  function smetaXlsx(d) {
    const e = d.estimate || {};
    const blob = window.Smeta.xlsx({ two: !!e.two, subtotals: !!e.subtotals, groups: e.groups || [], k: { base: e.base, full: e.full }, options: e.options || [],
      terms: d.terms || [], date: day(d.date, { day: 'numeric', month: 'long', year: 'numeric' }) }, { title: d.title, client: d.client });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = smetaName(d, 'xlsx');
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // срок действия: дата КП плюс valid календарных дней (в старых снимках срока нет)
  const validUntil = d => d.valid && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? new Date(new Date(d.date + 'T00:00:00').getTime() + d.valid * 864e5) : null;
  const isExpired = d => { const u = validUntil(d); return !!u && Date.now() > u.getTime() + 864e5 - 1; };
  function renderClosed(d) {
    document.title = `${d.title || 'Предложение'} · ADERVIS`;
    const phone = String(d.phone || '').split(/[·,;]/)[0].trim(), tel = phone.replace(/[^\d+]/g, '');
    root.innerHTML = `<div class="kp-error closedkp"><img src="brand/logo.svg" alt="ADERVIS"><h1>Предложение закрыто</h1>
      <p>${d.title ? `«${E(d.title)}»: ` : ''}это предложение больше не действует. Если задача снова актуальна, напишите или позвоните${d.contact ? `, ${E(d.contact)}` : ''}: подготовим новое.</p>
      ${tel ? `<a class="btn" href="tel:${E(tel)}">Позвонить ${E(phone)}</a>` : ''}<a class="btn ghost" href="https://adervis.ru">adervis.ru</a></div>`;
  }
  function render(d) {
    document.title = `${d.title} · ADERVIS`;
    const e = d.estimate || {};
    const price = e.two ? `от ${rub(e.base)}` : rub(e.full);
    const phone = String(d.phone || '').split(/[·,;]/)[0].trim();
    const tel = phone.replace(/[^\d+]/g, '');
    const media = d.media || [];
    // несколько роликов с итогами по разделам: цена каждого — под общей ценой
    const perGroup = e.subtotals && !e.two && e.groups?.length > 1 && e.groups.length <= 4
      ? `<small class="sub">${e.groups.map(g => `${E(String(g.name).replace(/^Ролик\s*\d+[.:]?\s*/i, ''))}: ${rub(g.sum?.full)}`).join('<br>')}</small>` : '';
    // фон шапки: кадр первого примера (обложка видео или картинка), полупрозрачно
    const first = media.find(m => safeUrl(m.kind === 'video' ? m.poster : m.url));
    // можно задать отдельный кадр без надписей (cover), иначе — первый пример
    const cover = safeUrl(d.cover) ? { src: safeUrl(d.cover) } : first ? { src: safeUrl(first.kind === 'video' ? first.poster : first.url) } : null;
    root.innerHTML = `
    <header class="hero">${cover ? `<div class="herobg" aria-hidden="true"><img src="${E(cover.src)}" alt="" draggable="false"></div>` : ''}<div class="wrap">
      <div class="top"><img src="brand/logo.svg" alt="ADERVIS"><span>Коммерческое предложение · ${E(day(d.date, { day: 'numeric', month: 'long', year: 'numeric' }))}</span></div>
      <h1>${E(d.title)}</h1>
      ${d.client ? `<p class="for">Для: <b>${E(d.client)}</b></p>` : ''}
      <div class="facts">
        <div><small>Стоимость</small><b class="gold">${E(price)}</b>${perGroup}</div>
        ${d.noplan ? '' : `<div><small>Срок</small><b>${d.days ? `~${d.days} ${plural(d.days, 'рабочий день', 'рабочих дня', 'рабочих дней')}` : 'по плану'}</b></div>`}
        ${d.pay?.length > 1 ? `<div><small>Оплата</small><b>${d.pay.length} ${plural(d.pay.length, 'этап', 'этапа', 'этапов')}</b><small class="sub">${E(d.pay.map(x => x.share + '%').join(' + '))}</small></div>`
          : d.prepay ? `<div><small>Оплата</small><b>${d.prepay}% + ${100 - d.prepay}%</b><small class="sub">до старта и после сдачи</small></div>` : ''}
      </div>
      ${d.intro ? `<p class="intro">${E(d.intro)}</p>` : ''}
    </div></header>
    ${isExpired(d) ? `<div class="expired"><div class="read"><b>Предложение устарело:</b> цены и сроки могли измениться. Нажмите «Обновить предложение» внизу, и мы пришлём актуальное.</div></div>` : ''}
    ${gallery(media)}
    ${d.style ? `<section><div class="read"><h2>Стиль</h2>${richText(d.style)}</div></section>` : ''}
    ${d.concept ? conceptHtml(d.concept) : ''}
    ${d.deliverables?.length ? `<section><div class="read"><h2>Что сделаем</h2><ul class="deliver">${d.deliverables.map(x => `<li><b>${E(x.name)}</b>${x.details ? `<span>${E(x.details)}</span>` : ''}</li>`).join('')}</ul></div></section>` : ''}
    ${d.approach ? `<section><div class="read"><h2>Как будем делать</h2>${richText(d.approach)}</div></section>` : ''}
    ${estimate(e)}
    ${d.plan?.length ? `<section><div class="read"><h2>Этапы и сроки</h2><ol class="plan">${d.plan.map(s => `<li><b>${E(s.stage)}</b>
      <small>${s.days ? E(workdays(s.days)) : E(range(s.from, s.to))}</small>${s.result ? `<span>${E(s.result)}</span>` : ''}</li>`).join('')}</ol>
      ${d.days ? `<p class="plantotal">Итого: около ${E(workdays(d.days, true))}</p>` : ''}</div></section>` : ''}
    ${d.terms?.length ? `<section><div class="read"><h2>Условия</h2><ul>${d.terms.map(t => `<li>${E(t)}</li>`).join('')}</ul></div></section>` : ''}
    ${d.refs?.length ? `<section><div class="read"><h2>Наши работы</h2><ul>${d.refs.map(r => safeUrl(r.url) ? `<li><a href="${E(r.url)}" target="_blank" rel="noopener noreferrer">${E(r.name || r.url)}</a></li>` : `<li>${E(r.name)}</li>`).join('')}</ul></div></section>` : ''}
    ${d.why?.length ? `<section><div class="read"><h2>Почему ADERVIS</h2><ul>${d.why.map(w => `<li>${E(w)}</li>`).join('')}</ul></div></section>` : ''}
    ${d.nocta ? '' : `<footer class="cta"><div class="read">
      <h2>Обсудим?</h2>
      <p>${d.contact ? `${E(d.contact)}, ADERVIS. ` : ''}Ответим на вопросы и покажем, как начнём работу.</p>
      ${tel ? `<a class="btn" href="tel:${E(tel)}">Позвонить ${E(phone)}</a>` : ''}
      <button type="button" class="btn ghost" data-smeta="pdf">Смета в PDF</button>
      <button type="button" class="btn ghost" data-smeta="xlsx">Смета в Excel</button>
      <a class="btn ghost" href="https://adervis.ru" target="_blank" rel="noopener noreferrer">adervis.ru</a>
    </div></footer>
    ${tel ? `<div class="bar"><a class="btn" href="tel:${E(tel)}">Позвонить</a></div>` : ''}`}
    ${smetaPrint(d)}`;
    if (preview) root.insertAdjacentHTML('afterbegin', '<p class="teamnote">Просмотр команды: клиенту не засчитан, уведомление не придёт</p>');
    mountEstimate(e, d);
    // параллакс фона шапки: при прокрутке кадр уходит медленнее текста
    const bg = root.querySelector('.herobg img');
    if (bg && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let ticking = false;
      const move = () => { ticking = false; const y = Math.min(window.scrollY, 900); bg.style.transform = `translate3d(0, ${y * 0.35}px, 0) scale(1.08)`; };
      window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(move); } }, { passive: true });
      move();
    }
    root.querySelectorAll('[data-smeta]').forEach(btn => btn.addEventListener('click', () => btn.dataset.smeta === 'pdf' ? smetaPdf(d) : smetaXlsx(d)));
    // Вертикальные примеры показываем в их формате: ролик 9:16 целиком, кадр без
    // срезанных голов. Размеры в данных КП не хранятся — узнаём их у самого файла.
    const tall = (el, w, h) => { if (h > w * 1.05) el.closest('figure')?.classList.add('tall'); };
    root.querySelectorAll('.gallery video').forEach(v => {
      const f = () => tall(v, v.videoWidth, v.videoHeight);
      if (v.readyState >= 1) f(); else v.addEventListener('loadedmetadata', f, { once: true });
    });
    root.querySelectorAll('.gallery img').forEach(i => {
      const f = () => tall(i, i.naturalWidth, i.naturalHeight);
      if (i.complete && i.naturalWidth) f(); else i.addEventListener('load', f, { once: true });
    });
    root.querySelectorAll('.gallery img, .gallery video, .gallery .shield, .herobg img').forEach(el => {
      el.addEventListener('contextmenu', ev => ev.preventDefault());
      el.addEventListener('dragstart', ev => ev.preventDefault());
    });
    lightbox(root);
    watch();
  }

  // Пример крупно: клик открывает кадр целиком на весь экран (в галерее он обрезан под 16:9),
  // клик по кадру — 100 % с прокруткой за мышью, чтобы читать мелкий текст буклета. Стрелки листают, Esc закрывает.
  function lightbox(root) {
    const shots = [...root.querySelectorAll('.gallery .shot')];
    if (!shots.length) return;
    const box = document.createElement('div');
    box.className = 'lb'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Пример крупно');
    box.innerHTML = `<div class="lb-stage"><img alt="" draggable="false"></div>
      <p class="lb-cap"></p><p class="lb-tip">Нажмите на кадр, чтобы приблизить</p>
      <button class="lb-x" type="button" aria-label="Закрыть">×</button>
      ${shots.length > 1 ? '<button class="lb-nav prev" type="button" aria-label="Предыдущий">‹</button><button class="lb-nav next" type="button" aria-label="Следующий">›</button>' : ''}`;
    document.body.append(box);
    const stage = box.querySelector('.lb-stage'), img = box.querySelector('img'), cap = box.querySelector('.lb-cap');
    let cur = 0, zoom = false, back = null;
    img.addEventListener('contextmenu', ev => ev.preventDefault());
    const setZoom = (z, ev) => {
      zoom = z && img.naturalWidth > stage.clientWidth * 1.05;
      box.classList.toggle('zoom', zoom);
      if (zoom && ev) {                                   // приблизить в точку, куда нажали
        const r = img.getBoundingClientRect(), fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
        requestAnimationFrame(() => { stage.scrollLeft = fx * stage.scrollWidth - stage.clientWidth / 2; stage.scrollTop = fy * stage.scrollHeight - stage.clientHeight / 2; });
      }
    };
    const show = i => {
      cur = (i + shots.length) % shots.length;
      const s = shots[cur].querySelector('img');
      img.src = s.currentSrc || s.src; cap.textContent = s.alt; setZoom(false);
    };
    const open = i => {
      back = document.activeElement; show(i); box.hidden = false;
      document.documentElement.classList.add('lb-open'); box.querySelector('.lb-x').focus();
    };
    const close = () => { box.hidden = true; document.documentElement.classList.remove('lb-open'); back?.focus?.(); };
    shots.forEach((s, i) => {
      s.addEventListener('click', () => open(i));
      s.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(i); } });
    });
    box.addEventListener('click', ev => {
      const t = ev.target;
      if (t.closest('.lb-x')) close();
      else if (t.closest('.lb-nav')) show(cur + (t.closest('.next') ? 1 : -1));
      else if (t === img) setZoom(!zoom, ev);
      else if (!zoom) close();                            // клик мимо кадра закрывает
    });
    stage.addEventListener('mousemove', ev => {           // при 100 % кадр едет за мышью
      if (!zoom) return;
      const r = stage.getBoundingClientRect();
      stage.scrollLeft = (ev.clientX - r.left) / r.width * (stage.scrollWidth - stage.clientWidth);
      stage.scrollTop = (ev.clientY - r.top) / r.height * (stage.scrollHeight - stage.clientHeight);
    });
    document.addEventListener('keydown', ev => {
      if (box.hidden) return;
      if (ev.key === 'Escape') close();
      else if (ev.key === 'ArrowRight') show(cur + 1);
      else if (ev.key === 'ArrowLeft') show(cur - 1);
    });
  }

  // Как клиент читает КП: время (только пока вкладка на экране), разделы,
  // прошедшие через середину экрана, ролик, скачивание сметы, «Позвонить».
  // Раз в 20 секунд и при уходе со страницы — в функцию kp. Просмотр команды не считаем.
  function watch() {
    if (preview) return;
    const visit = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('');
    const s = { sec: 0, seen: new Set(), played: false, ended: false, events: new Set(), variant: '' };
    let lastSent = 0, sentBody = '';
    const send = keepalive => {
      const body = JSON.stringify({ token, action: 'track', visit, sec: s.sec, seen: [...s.seen], video: { played: s.played, ended: s.ended }, events: [...s.events], variant: s.variant });
      if (body === sentBody) return;
      sentBody = body; lastSent = s.sec;
      fetch(`${base}/functions/v1/kp`, { ...fnInit(body), keepalive }).catch(() => {});
    };
    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      s.sec++;
      if (s.sec - lastSent >= 20) send(false);
    }, 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(true); });
    const io = new IntersectionObserver(list => list.forEach(x => {
      const h = x.isIntersecting && x.target.querySelector('h2');
      if (h) s.seen.add(h.textContent.trim());
    }), { rootMargin: '-45% 0px -45% 0px' });
    root.querySelectorAll('section:not(.smetaprint), footer.cta').forEach(x => io.observe(x));
    // ролики в КП зациклены, «ended» у них не наступает — смотрим, дошли ли до конца
    root.querySelectorAll('.gallery video').forEach(v => {
      v.addEventListener('play', () => { s.played = true; });
      v.addEventListener('timeupdate', () => { if (!s.ended && v.duration && v.currentTime > v.duration - 0.8) { s.ended = true; send(false); } });
    });
    root.addEventListener('click', ev => {
      const t = ev.target.closest('[data-smeta], a[href^="tel:"], [data-v]');
      if (!t) return;
      if (t.dataset.smeta) s.events.add(t.dataset.smeta);
      else if (t.dataset.v) s.variant = t.dataset.v;
      else s.events.add('call');
      send(false);
    });
  }

  async function load() {
    if (!token) { fail('Ссылка неполная', 'Проверьте, что скопировали её целиком.'); return; }
    try {
      const r = await callKp(JSON.stringify({ token, preview }));
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.data) { fail('Предложение недоступно', j.error || 'Попробуйте открыть ссылку ещё раз.'); return; }
      if (j.closed) { renderClosed(viaRelay(j.data)); return; }
      render(viaRelay(j.data));
    } catch { fail('Нет связи', 'Проверьте интернет и обновите страницу.'); }
  }
  function fail(title, text) { root.innerHTML = `<div class="kp-error"><h1>${E(title)}</h1><p>${E(text)}</p></div>`; }
  window.__KP_RENDER__ = render;   // для проверки вёрстки в тестах
  load();
})();
