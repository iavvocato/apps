// ==UserScript==
// @name         Il mio Amicobus – compila il modulo CTM
// @namespace    il-mio-amicobus
// @version      0.4.0
// @description  Precompila alcuni campi nel nuovo modulo AmicoBus. La conferma è manuale.
// @author       iAvvocato
// @homepageURL  https://apps.iavvocato.cloud/amicobus/
// @updateURL    https://apps.iavvocato.cloud/amicobus/amicobus.user.js
// @downloadURL  https://apps.iavvocato.cloud/amicobus/amicobus.user.js
// @license      MIT
// @match        https://www.ctmcagliari.it/amico-bus-2*
// @match        https://ctmcagliari.it/amico-bus-2*
// @noframes
// @run-at       document-end
// @grant        none
// ==/UserScript==

(async function () {
  'use strict';

  if (!['/amico-bus-2/', '/amico-bus-2'].includes(location.pathname)) return;
  const prefix = '#amicobus=';
  if (!location.hash.startsWith(prefix)) return;
  const note = document.createElement('p');
  note.setAttribute('role','status');
  note.style.cssText = 'background:#124878;color:white;padding:16px;font:18px/1.5 system-ui;text-align:left';
  function report(message) {
    note.textContent = 'AmicoBus 0.4.0 · ' + message;
    note.scrollIntoView({block:'center'});
  }
  document.body.prepend(note);
  report('Preparo il modulo…');
  try {
  const encoded = location.hash.slice(prefix.length);
  try { history.replaceState(history.state, '', location.pathname + location.search); }
  catch { return report('Impossibile rimuovere i dati dalla barra degli indirizzi.'); }
  let data;
  try {
    const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
    data = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
  } catch {
    return report("Dati illeggibili.");
  }
  if (!data || !['andata', 'andataritorno'].includes(data.tipo)) return report('Tipo di corsa sconosciuto.');
  report('Dati letti. Cerco il modulo CTM…');

  async function waitFor(get) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const result = get();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return null;
  }

  const host = await waitFor(() => {
    const element = document.getElementById('ctm-amico-bus');
    return element?.shadowRoot?.getElementById('amico-firstName') ? element : null;
  });
  if (!host) return report('Campo Nome non trovato.');
  host.before(note);
  report('Modulo trovato. Verifico i campi…');
  const expected = new Map();
  const root = host.shadowRoot;
  if (data.prova) {
  const stop = e => {e.preventDefault();e.stopImmediatePropagation();};
  root.addEventListener('submit',stop,true);
  root.addEventListener('click',e=>{
    const b=e.target.closest('button,input[type=submit]');
    if(b && (b.type==='submit'||/invia prenotazione/i.test(b.textContent))) stop(e);
  },true);
  }
  const fiscal=root.getElementById('amico-fiscalCode')||root.querySelector('input[placeholder="RSSMRA80A01H501U"]');
  if(fiscal?.id) setField(fiscal.id,data.cf);
  else if(data.cf) expected.set("Codice fiscale",data.cf);
  function streetName(s) {
    return normStreet(s).replace(/^via (?:blaise pascal|pascal blaise|pascal)$/,'via pascal')
      .replace(/^via (?:baldassarre castiglione|castiglione baldassarre|baldassare castiglione|castiglione baldassare)$/,'via castiglione');
  }
  function normStreet(s){return String(s).trim().toLowerCase().replace(/\s+/g,' ');}

  for (const [id, value] of [
    ['amico-firstName', data.n],
    ['amico-lastName', data.c],
    ['amico-email', data.e],
    ['amico-phone', data.t],
  ]) setField(id, value);

  const roundTrip = data.tipo === 'andataritorno';
  const tripLabel = roundTrip ? 'Andata e ritorno' : 'Solo andata';
  const trip = [...root.querySelectorAll('button[role="radio"]')]
    .find(button => button.textContent.trim() === tripLabel);
  if (trip?.getAttribute('aria-checked') === 'false') trip.click();

  const dateIds = roundTrip
    ? ['amico-arrivalDateTime-date', 'amico-departureDateTime-date']
    : ['amico-routeDateTime-date'];
  const tripReady = trip && await waitFor(() =>
    trip.getAttribute('aria-checked') === 'true' && dateIds.every(id => root.getElementById(id)));

  function setField(id, value) {
    if (typeof value !== 'string' || !value.trim()) return;
    expected.set(id,value);
    const input = root.getElementById(id);
    if (!(input instanceof HTMLInputElement) || input.readOnly || input.disabled ||
        input.value) return;
    // Use the browser setter so the form's input handler detects the new value.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const checks = new Map();
  let warning = '';
  if (tripReady) {
    for (const id of dateIds) setField(id, data.d);
    const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
    for (const [i,time] of [data.arrivo,data.ritorno].slice(0,dateIds.length).entries()) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
      for (const [j,part] of time.split(':').entries()) {
        const key = (i ? 'Ritorno' : 'Arrivo') + (j ? ' minuti' : ' ora');
        const find = () => {
          let group = root.getElementById(dateIds[i])?.parentElement;
          while (group && !group.querySelector('select')) group = group.parentElement;
          const selects = group?.querySelectorAll('select');
          return selects?.length === 2 ? selects[j] : null;
        };
        const select = find();
        const option = select && [...select.options].find(o => !o.disabled && /^\d{1,2}$/.test(o.text.trim()) && +o.text === +part);
        checks.set(key, () => !!option && find()?.value === option.value);
        if(select && !option) warning += key+' '+part+' non disponibile. ';
        if (!option || (select.value && /^\d+$/.test(select.selectedOptions[0]?.text.trim()))) continue;
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,option.value);
        select.dispatchEvent(new Event('change',{bubbles:true}));
        await delay(80);
      }
    }
    function uniqueRow(rows) {
      return rows.length === 1 ? rows[0] : null;
    }
    function norm(s) {
      return String(s).normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
    }
    async function choose(get, address, city) {
      const road = streetName(address.v);
      const place = norm(city+', '+address.pr+', Italia');
      function matches(el) {
        const lines = el.innerText?.split(/\n+/).map(norm).filter(Boolean);
        return lines?.length===2 && streetName(lines[0])===road && lines[1]===place;
      }
      function rows() {
        let group = get()?.parentElement;
        while (group && group.querySelectorAll('input').length===1) {
          const found = [...group.querySelectorAll('li,button,div,[role="option"],a')]
            .filter(el=>el.getClientRects().length && matches(el));
          if (found.length) return found.filter(el=>!found.some(other=>other!==el && el.contains(other)));
          group=group.parentElement;
        }
        return [];
      }
      for(let i=0;i<24;i++) {
        await delay(150);
        if(![road,road.slice(4)].includes(streetName(get()?.value))) return false;
        const row=uniqueRow(rows());
        if(!row) continue;
        await delay(250);
        if(uniqueRow(rows())!==row || ![road,road.slice(4)].includes(streetName(get()?.value))) continue;
        const target=row.closest('button,li,[role="option"]') || row;
        if(!matches(target) || target.closest('button[type="submit"],a') || (target.tagName==='BUTTON' && target.type!=='button')) return false;
        row.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));
        if(row.isConnected && uniqueRow(rows())===row) row.click();
        await delay(1000);
        return !rows().length && streetName(get()?.value)===road;
      }
      return false;
    }
    let touched=false;
    root.addEventListener('input',e=>{if(e.isTrusted)touched=true;});
    for (const [side,city,address] of [['departure',data.a?.pc,data.da],['destination',data.a?.ac,data.aDest]]) {
      function section() {
        let group = root.getElementById(side+'-city')?.parentElement;
        let candidate=null;
        while (group) {
          if (group.querySelectorAll('input[id$="-city"]').length !== 1) return candidate;
          if ([...group.querySelectorAll('label')].some(l=>caption(l)==='Civico')) {
            candidate=group;
            if(group.querySelector('input[placeholder="Via Roma"]') || [...group.querySelectorAll('label')].some(l=>caption(l)==='Via')) return group;
          }
          group=group.parentElement;
        }
        return candidate;
      }
      function caption(l) { return l.textContent.replace(/\s*\*?\s*$/,'').trim(); }
      function field(label) {
        const group=section();
        if (!group) return null;
        const l=[...group.querySelectorAll('label')].find(x=>caption(x)===label);
        if (l?.control instanceof HTMLInputElement && group.contains(l.control)) return l.control;
        const hint={'Via':'Via Roma','Civico':'1','Provincia':'Es. CA'}[label];
        const byHint=group.querySelector('input[placeholder="'+hint+'"]');
        if(byHint) return byHint;
        const inputs=l?.parentElement?.querySelectorAll('input');
        return inputs?.length===1 ? inputs[0] : null;
      }
      function street() {
        const input=field('Via');
        if(input) return input;
        const group=section();
        if(!group || group.querySelector('[role="listbox"],[role="option"]')) return null;
        const exact=[...group.querySelectorAll('span,div,p,button')].find(el=>
          el.getClientRects().length && streetName(el.innerText)===streetName(address.v) && !el.closest('li,[role="option"]'));
        return exact ? {value:exact.innerText} : null;
      }
      if(address?.v && city) {
        const input=field('Via');
        const cityInput=()=>root.getElementById(side+'-city');
        const locked=()=>!!(cityInput()?.disabled || cityInput()?.readOnly) &&
          norm(cityInput()?.value)===norm(city) && norm(field('Provincia')?.value)===norm(address.pr);
        const correct=()=>locked() && streetName(street()?.value)===streetName(address.v);
        checks.set(side+' Via',correct);
        checks.set(side+' Civico',()=>!!address.n && field('Civico')?.value===address.n);
        checks.set(side+' Provincia',()=>norm(field('Provincia')?.value)===norm(address.pr));
        expected.set(side+'-city',city);
        function write(el,value) {
          if(touched||!(el instanceof HTMLInputElement)||el.value||el.readOnly||el.disabled||!value) return;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);
          for(const event of ['input','change']) el.dispatchEvent(new Event(event,{bubbles:true,composed:true}));
        }
        if(input && !input.value && !input.disabled && !input.readOnly) {
          write(input,['via pascal','via castiglione'].includes(streetName(address.v)) ? streetName(address.v).slice(4) : address.v);
          await choose(street,address,city);
        }
        for(let i=0;i<20 && !locked();i++) await delay(150);
        if(correct() && address.n) {
          await delay(300);
          write(field('Civico'),address.n);
          await delay(650);
          if(correct() && !touched) write(field('Civico'),address.n);
        }
      } else setField(side+'-city',city);
    }
    if (data.r && (data.r.p !== data.a?.a || data.r.a !== data.a?.p ||
        data.r.pc !== data.a?.ac || data.r.ac !== data.a?.pc)) {
      warning = 'Controlla anche le fermate del ritorno. ';
    }
  } else {
    warning = 'Scegli il tipo di corsa nel modulo. ';
  }

  const passenger = [...root.querySelectorAll('button[aria-pressed]')].find(button =>
    (data.acc === 'accompagnatore' && button.textContent.trim() === 'Accompagnatore') ||
    (data.acc === 'minore' && button.textContent.trim() === 'Minore accompagnato'));
  if (passenger?.getAttribute('aria-pressed') === 'false') passenger.click();

  await new Promise(resolve => setTimeout(resolve, 1200));
  const live = document.getElementById('ctm-amico-bus')?.shadowRoot;
  for (const [id,value] of expected) checks.set(id,()=>live?.getElementById(id)?.value===value);
  if (data.acc) checks.set('Accompagnatore',()=>passenger?.getAttribute('aria-pressed')==='true');
  checks.set(tripLabel,()=>trip?.getAttribute('aria-checked')==='true');
  const missing = [...checks].filter(([,ok])=>!ok()).map(([key])=>key.replace('departure ','Partenza ').replace('destination ','Destinazione '));
  if (!data.e) missing.push('email');
  if (!data.cf) missing.push('codice fiscale');
  if (!data.arrivo) missing.push('ora di arrivo');
  if (roundTrip && !/^\d\d:\d\d$/.test(data.ritorno)) missing.push('ora di ritorno');
  if (!data.da?.v || !data.a?.pc) missing.push('indirizzo di partenza');
  if (!data.aDest?.v || !data.a?.ac) missing.push('indirizzo di destinazione');
  const labels = {'amico-firstName':'nome','amico-lastName':'cognome','amico-email':'email',
    'amico-phone':'telefono','amico-fiscalCode':'codice fiscale','amico-routeDateTime-date':'data',
    'amico-arrivalDateTime-date':'data di arrivo','amico-departureDateTime-date':'data del ritorno'};
  report(warning + (missing.length ? 'Controlla questi campi — ' + missing.map(k=>labels[k]||k).join(', ') + '. ' : 'Controlla il viaggio. ') +
    (data.prova ? 'Prova. Non inviare.' : 'Completa i campi vuoti. Se è tutto corretto, tocca Invia prenotazione.'));
  } catch (error) {
    report('Compilazione interrotta (' + error.name + ').');
  }
})();
