// ==UserScript==
// @name         Il mio Amicobus – compila il modulo CTM
// @namespace    il-mio-amicobus
// @version      0.3.0
// @description  Precompila alcuni campi nel nuovo modulo AmicoBus. La conferma è manuale.
// @author       iAvvocato
// @homepageURL  https://apps.iavvocato.cloud/amicobus/
// @updateURL    https://apps.iavvocato.cloud/amicobus/amicobus.user.js
// @downloadURL  https://apps.iavvocato.cloud/amicobus/amicobus.user.js
// @license      MIT
// @match        https://www.ctmcagliari.it/amico-bus-2/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(async function () {
  'use strict';

  const prefix = '#amicobus=';
  if (!location.hash.startsWith(prefix)) return;
  const encoded = location.hash.slice(prefix.length);
  history.replaceState(history.state, '', location.pathname + location.search);

  let data;
  try {
    const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
    data = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
  } catch {
    return;
  }
  if (!data || !['andata', 'andataritorno'].includes(data.tipo)) return;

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
  const note = document.createElement('p');
  note.setAttribute('role', 'status');
  note.style.cssText = 'background:#eef3f6;color:#12222d;padding:16px;font:18px/1.5 system-ui';
  if (!host) {
    note.textContent = 'Il modulo CTM non è disponibile. Puoi chiamare il numero verde 800 259 745.';
    document.body.prepend(note);
    return;
  }

  const root = host.shadowRoot;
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
    const input = root.getElementById(id);
    if (!(input instanceof HTMLInputElement) || input.readOnly || input.disabled ||
        input.value || typeof value !== 'string' || !value.trim()) return;
    // Use the browser setter so the form's input handler detects the new value.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  for (const [id, value] of [
    ['amico-firstName', data.n],
    ['amico-lastName', data.c],
    ['amico-email', data.e],
    ['amico-phone', data.t],
  ]) setField(id, value);

  if (tripReady) {
    for (const id of dateIds) setField(id, data.d);
    setField('departure-city', data.a?.pc);
    setField('destination-city', data.a?.ac);
    if (data.r && (data.r.p !== data.a?.a || data.r.a !== data.a?.p ||
        data.r.pc !== data.a?.ac || data.r.ac !== data.a?.pc)) {
      note.textContent = 'Controlla anche le fermate del ritorno. ';
    }
  } else {
    note.textContent = 'Scegli il tipo di corsa nel modulo. ';
  }

  const passenger = [...root.querySelectorAll('button[aria-pressed]')].find(button =>
    (data.acc === 'accompagnatore' && button.textContent.trim() === 'Accompagnatore') ||
    (data.acc === 'minore' && button.textContent.trim() === 'Minore accompagnato'));
  if (passenger?.getAttribute('aria-pressed') === 'false') passenger.click();

  note.append('Controlla i dati. Completa codice fiscale, indirizzi e orari, poi tocca Invia prenotazione.');
  host.before(note);
  note.scrollIntoView({ block: 'start' });
})();
