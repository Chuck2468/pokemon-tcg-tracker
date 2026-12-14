import { VARIANTS } from "../constants.js";
import { state } from "../state.js";
import { escapeHtml, leafCollections, findLeafMeta, splitCollectionName, cardTotal } from "../cardUtils.js";
import { leafCollectionGroups } from "../collectionGroups.js";
import { loadCollectionData } from "../collectionsService.js";
import { storage } from "../cardRepository.js";
import { openCardImage } from "../imageModal.js";
import { buildPageHtml, showToast } from "../ui.js";
import { isWished, setWished } from "../wishlistService.js";

// ---- Abrir sobres (solo admin) ----
// Entrada rápida de cartas: eliges el set, escribes el número, eliges la
// variante (tecla N/R/H/F o botón), ajustas la cantidad y pulsas Intro.
// La carta se queda seleccionada tras añadir, para poder sumar otra variante
// de la misma sin volver a escribirla; para pasar a otra basta con escribir
// el siguiente número (el anterior queda seleccionado y se sustituye).
//
// A diferencia del resto de vistas, esta NO llama a render() en cada
// pulsación: actualiza solo sus trozos (ficha de carta y registro) para no
// perder el foco ni el cursor del campo de número.

const LAST_COLLECTION_KEY = "pack-last-collection";
const VARIANT_KEYS = { n: "normal", r: "reverse", h: "holo", f: "fullart" };
const KEY_OF_VARIANT = { normal: "N", reverse: "R", holo: "H", fullart: "F" };
const MAX_QTY = 20;

// Nombres cortos (caben en los botones del móvil): "Holo" en vez de
// "Holográfica".
const VARIANT_LABELS = { normal: "Normal", reverse: "Reverse", holo: "Holo", fullart: "FullArt" };

function variantName(key){
  return VARIANT_LABELS[key] || VARIANTS.find(v => v.key === key)?.name || key;
}

function readLastCollection(){
  try { return localStorage.getItem(LAST_COLLECTION_KEY); } catch { return null; }
}
function saveLastCollection(id){
  try { localStorage.setItem(LAST_COLLECTION_KEY, id); } catch { /* sin almacenamiento: no pasa nada */ }
}

function activeCollectionId(){
  const pack = state.pack;
  if(!pack.collectionId || !findLeafMeta(pack.collectionId)){
    const last = readLastCollection();
    pack.collectionId = findLeafMeta(last) ? last : leafCollections()[0].id;
  }
  return pack.collectionId;
}

function collectionLabel(meta){
  const { title, abbr } = splitCollectionName(meta.name);
  return abbr ? `${title} ${abbr}` : title;
}

function shortLabel(meta){
  const { abbr } = splitCollectionName(meta.name);
  return abbr || meta.id.toUpperCase();
}

// Variantes que puede tener una carta al salir de un sobre. Igual que en la
// colección: Play Set → Normal/Reverse/Holo; por encima del Play Set → solo
// FullArt; colecciones sin distinción (promos) → las 4.
function allowedVariants(card, meta){
  if(meta.gameSetMax === null) return ["normal", "reverse", "holo", "fullart"];
  return parseInt(card.id, 10) <= meta.gameSetMax ? ["normal", "reverse", "holo"] : ["fullart"];
}

// "45", "045" o "45/165" -> 45. null si no hay número.
function parseNumber(text){
  const m = String(text || "").trim().split("/")[0].match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
}

function findCard(collectionId, number){
  if(number === null) return null;
  return (state.cache[collectionId] || []).find(c => parseInt(c.id, 10) === number) || null;
}

function maxNumber(collectionId){
  return (state.cache[collectionId] || []).reduce((m, c) => Math.max(m, parseInt(c.id, 10) || 0), 0);
}

// Si la carta solo admite una variante (p.ej. FullArt), se elige sola; si
// no, no hay variante por defecto: hay que elegirla siempre.
function resetVariantFor(card, meta){
  const allowed = card ? allowedVariants(card, meta) : [];
  state.pack.variant = allowed.length === 1 ? allowed[0] : null;
}

export function packOpeningView(sidebarHtml){
  const currentId = activeCollectionId();
  const pack = state.pack;

  // Sets agrupados por era, igual que en el menú.
  const optionsHtml = leafCollectionGroups().map(g => `
    <optgroup label="${escapeHtml(g.title)}">${g.collections.map(meta => `
      <option value="${escapeHtml(meta.id)}" ${meta.id === currentId ? "selected" : ""}>${escapeHtml(collectionLabel(meta))}</option>`).join("")}
    </optgroup>`).join("");

  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Entrada rápida</div>
          <h1>Abrir <span style="color:var(--estadio)">sobres</span></h1>
        </div>
      </div>

      <div class="pack-panel">
        <label class="pack-label" for="packCollection">Set</label>
        <select id="packCollection" class="pack-select">${optionsHtml}</select>

        <label class="pack-label" for="packNumber">Número de carta</label>
        <input id="packNumber" class="pack-number" type="text" inputmode="numeric" autocomplete="off" placeholder="045" value="${escapeHtml(pack.number)}">

        <div id="packCard" class="pack-card"></div>
        <div id="packVariants" class="pack-variants"></div>

        <div class="pack-qty-row">
          <span class="pack-label pack-label-inline">Cantidad</span>
          <button type="button" class="pack-step" id="packQtyDec" aria-label="Restar cantidad">−</button>
          <span id="packQty" class="pack-qty">${pack.qty}</span>
          <button type="button" class="pack-step" id="packQtyInc" aria-label="Sumar cantidad">+</button>
          <button type="button" class="sync-btn pack-add-btn" id="packAddBtn"><i class="ti ti-plus" aria-hidden="true"></i> Añadir</button>
        </div>
        <div id="packMsg" class="pack-msg" aria-live="polite"></div>
        <div class="pack-keys">Teclas: N / R / H / F variante · ↑ ↓ cantidad · Intro añadir · Esc limpiar</div>
      </div>

      <div class="pack-log-panel">
        <div id="packTotal" class="pack-total"></div>
        <div id="packLog"></div>
      </div>`);
}

// Engancha los controles de la pantalla. No necesita render(): todo se
// actualiza por trozos (ver comentario al principio del archivo).
export function attachPackEvents(){
  const input = document.getElementById("packNumber");
  if(!input) return;
  const pack = state.pack;
  const select = document.getElementById("packCollection");
  const cardEl = document.getElementById("packCard");
  const variantsEl = document.getElementById("packVariants");
  const qtyEl = document.getElementById("packQty");
  const msgEl = document.getElementById("packMsg");
  const logEl = document.getElementById("packLog");
  const totalEl = document.getElementById("packTotal");
  const addBtn = document.getElementById("packAddBtn");

  const meta = () => findLeafMeta(activeCollectionId());
  const currentCard = () => findCard(activeCollectionId(), parseNumber(pack.number));

  function setMessage(text, kind){
    msgEl.textContent = text || "";
    msgEl.className = `pack-msg ${kind ? `pack-msg-${kind}` : ""}`;
  }

  function renderCardArea(){
    const cid = activeCollectionId();
    const m = meta();
    variantsEl.textContent = "";

    if(state.cache[cid] === undefined){
      cardEl.innerHTML = state.loadErrors[cid]
        ? `<div class="pack-hint pack-hint-error">No se ha podido cargar este set: ${escapeHtml(state.loadErrors[cid])}. Vuelve a elegirlo para reintentar.</div>`
        : `<div class="pack-hint">Cargando set…</div>`;
      return;
    }

    const number = parseNumber(pack.number);
    if(number === null){
      cardEl.innerHTML = `<div class="pack-hint">Escribe el número de la carta (vale 45, 045 o 45/165).</div>`;
      return;
    }

    const card = currentCard();
    if(!card){
      cardEl.innerHTML = `<div class="pack-hint pack-hint-error">No hay carta ${String(number).padStart(3, "0")} en ${escapeHtml(shortLabel(m))}; el set llega hasta la ${String(maxNumber(cid)).padStart(3, "0")}.</div>`;
      return;
    }

    const allowed = allowedVariants(card, m);
    let ownedHtml;
    if(pack.variant){
      const have = card.variantes[pack.variant] || 0;
      ownedHtml = `${escapeHtml(variantName(pack.variant))}: tienes ${have} → <strong>quedarás con ${have + pack.qty}</strong>`;
    } else {
      ownedHtml = `Tienes: ${allowed.map(v => `${card.variantes[v] || 0} ${escapeHtml(variantName(v))}`).join(" · ")} — <strong>elige variante</strong>`;
    }

    cardEl.innerHTML = `
      <button type="button" class="pack-card-name" id="packCardName" title="Ver imagen">${escapeHtml(card.nombre)}</button>
      <span class="pack-card-meta">· ${escapeHtml(card.numero)} · ${escapeHtml(card.tipo)}</span>
      <div class="pack-card-owned">${ownedHtml}</div>
      ${isWished(cid, card.id) ? `<div class="pack-wished"><span aria-hidden="true">★</span> ¡Está en tu lista de deseos!</div>` : ""}`;
    document.getElementById("packCardName").addEventListener("click", () => {
      openCardImage(m.tcgdexSeries, m.tcgdexSet, card.id, !!m.localImages);
    });

    // Botones solo con el nombre corto en mayúsculas (NORMAL, REVERSE,
    // HOLO, FULLART) para que quepan bien también en el móvil. Las teclas
    // N/R/H/F siguen funcionando (ver la línea de ayuda de debajo).
    variantsEl.innerHTML = allowed.map(v => `
      <button type="button" class="pack-variant ${pack.variant === v ? "active" : ""}" data-pack-variant="${v}" title="Tecla ${KEY_OF_VARIANT[v]}">${escapeHtml(variantName(v).toUpperCase())}</button>`).join("");
  }

  function renderLog(){
    const total = pack.log.reduce((s, e) => s + e.added, 0);
    totalEl.textContent = `Esta sesión: ${total} ${total === 1 ? "carta" : "cartas"}`;
    if(!pack.log.length){
      logEl.innerHTML = `<div class="pack-hint">Aún no has añadido nada.</div>`;
      return;
    }
    logEl.innerHTML = pack.log.map((e, i) => {
      const m = findLeafMeta(e.collectionId);
      const card = findCard(e.collectionId, parseInt(e.cardId, 10));
      const now = card ? (card.variantes[e.variant] || 0) : "?";
      return `
      <div class="pack-log-row">
        <span>
          <span class="pack-log-set">${escapeHtml(shortLabel(m))} ${escapeHtml(e.cardId)}</span>
          ${escapeHtml(card ? card.nombre : e.cardId)} · ${escapeHtml(variantName(e.variant))}
          <strong>+${e.added}</strong>
          <span class="pack-log-now">(ahora tienes ${now})</span>
          ${e.isNew ? `<span class="pack-new">nueva</span>` : ""}
          ${e.wasWished ? `<span class="pack-wish-tag"><span aria-hidden="true">★</span> la buscabas</span>` : ""}
        </span>
        <span class="pack-log-actions">
          ${e.wasWished && isWished(e.collectionId, e.cardId) ? `<button type="button" class="pack-step pack-unwish" data-pack-unwish="${i}" title="Quitar de la lista de deseos">Quitar de deseos</button>` : ""}
          <button type="button" class="pack-step pack-undo" data-pack-undo="${i}" aria-label="Quitar una copia" title="Quitar una copia">−1</button>
        </span>
      </div>`;
    }).join("");
  }

  function refresh(){
    qtyEl.textContent = pack.qty;
    renderCardArea();
  }

  function setQty(q){
    pack.qty = Math.max(1, Math.min(MAX_QTY, q));
    refresh();
  }

  async function ensureLoaded(){
    const cid = activeCollectionId();
    if(state.cache[cid] !== undefined) return;
    delete state.loadErrors[cid];
    renderCardArea();
    await loadCollectionData(cid);
    // Si mientras cargaba se ha cambiado de set, no pisar la vista nueva.
    if(cid === activeCollectionId() && document.getElementById("packNumber") === input){
      const card = currentCard();
      if(card && !pack.variant) resetVariantFor(card, meta());
      refresh();
    }
  }

  // Suma (delta > 0) o resta (delta < 0) copias y guarda. Si Supabase falla,
  // deshace el cambio y avisa. Devuelve true si se ha guardado.
  async function changeStock(collectionId, card, variant, delta){
    const prev = card.variantes[variant] || 0;
    const next = Math.max(0, prev + delta);
    if(next === prev) return false;
    card.variantes[variant] = next;
    let saved = false;
    try {
      saved = await storage.saveCard(collectionId, card);
    } catch (error) {
      console.error(error);
    }
    if(!saved){
      card.variantes[variant] = prev;
      showToast(`No se ha podido guardar ${card.nombre}. No se ha sumado nada; vuelve a intentarlo.`, { type: "error", duration: 7000 });
    }
    return saved;
  }

  async function add(){
    if(pack.busy) return;
    const cid = activeCollectionId();
    const card = currentCard();
    if(!card){
      setMessage(parseNumber(pack.number) === null ? "Escribe el número de la carta." : "Ese número no existe en este set.", "error");
      return;
    }
    if(!pack.variant){
      const keys = allowedVariants(card, meta()).map(v => KEY_OF_VARIANT[v]).join(", ");
      setMessage(`Elige una variante (${keys}) antes de añadir.`, "error");
      return;
    }

    const variant = pack.variant;
    const qty = pack.qty;
    const wasNew = cardTotal(card) === 0;
    pack.busy = true;
    addBtn.disabled = true;
    const saved = await changeStock(cid, card, variant, qty);
    pack.busy = false;
    addBtn.disabled = false;
    if(!saved){ refresh(); return; }

    // Registro agrupado por carta+variante: si ya estaba, suma y sube arriba.
    const idx = pack.log.findIndex(e => e.collectionId === cid && e.cardId === card.id && e.variant === variant);
    const entry = idx >= 0 ? pack.log.splice(idx, 1)[0] : { collectionId: cid, cardId: card.id, variant, added: 0, isNew: wasNew, wasWished: isWished(cid, card.id) };
    entry.added += qty;
    pack.log.unshift(entry);

    // La carta se queda abierta: solo se reinician variante y cantidad.
    resetVariantFor(card, meta());
    pack.qty = 1;
    setMessage(`Añadida: ${qty} × ${card.nombre} (${variantName(variant)}). Elige otra variante o escribe otro número.`, "ok");
    refresh();
    renderLog();
    input.focus();
    input.select();
  }

  async function undo(index){
    const entry = pack.log[index];
    if(!entry || pack.busy) return;
    const card = findCard(entry.collectionId, parseInt(entry.cardId, 10));
    if(!card) return;
    pack.busy = true;
    const saved = await changeStock(entry.collectionId, card, entry.variant, -1);
    pack.busy = false;
    if(saved){
      entry.added -= 1;
      if(entry.added <= 0) pack.log.splice(pack.log.indexOf(entry), 1);
      setMessage(`Quitada 1 × ${card.nombre} (${variantName(entry.variant)}).`, "ok");
    }
    refresh();
    renderLog();
    input.focus();
  }

  input.addEventListener("input", () => {
    pack.number = input.value;
    pack.qty = 1;
    resetVariantFor(currentCard(), meta());
    setMessage("");
    refresh();
  });

  input.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if(e.key === "Enter"){
      e.preventDefault();
      add();
    } else if(e.key === "ArrowUp"){
      e.preventDefault();
      setQty(pack.qty + 1);
    } else if(e.key === "ArrowDown"){
      e.preventDefault();
      setQty(pack.qty - 1);
    } else if(e.key === "Escape"){
      input.value = "";
      pack.number = "";
      pack.variant = null;
      pack.qty = 1;
      setMessage("");
      refresh();
    } else if(VARIANT_KEYS[k] && !e.ctrlKey && !e.metaKey && !e.altKey){
      // Las letras de variante no se escriben en el campo: eligen variante.
      e.preventDefault();
      const card = currentCard();
      if(!card) return;
      const v = VARIANT_KEYS[k];
      if(allowedVariants(card, meta()).includes(v)){
        pack.variant = v;
        setMessage("");
        refresh();
      } else {
        setMessage(`Esta carta no puede ser ${variantName(v)}.`, "error");
      }
    }
  });

  variantsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pack-variant]");
    if(!btn) return;
    pack.variant = btn.dataset.packVariant;
    setMessage("");
    refresh();
    input.focus();
  });

  logEl.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-pack-undo]");
    if(btn){ undo(Number(btn.dataset.packUndo)); return; }
    // "Quitar de deseos": ya la tienes, así que deja de buscarse.
    const unwish = e.target.closest("[data-pack-unwish]");
    if(unwish){
      const entry = pack.log[Number(unwish.dataset.packUnwish)];
      if(!entry) return;
      unwish.disabled = true;
      const res = await setWished(entry.collectionId, entry.cardId, false);
      if(!res.ok) showToast(`No se ha podido quitar de la lista de deseos: ${res.message}`, { type: "error", duration: 7000 });
      refresh();
      renderLog();
      input.focus();
    }
  });

  document.getElementById("packQtyInc").addEventListener("click", () => { setQty(pack.qty + 1); input.focus(); });
  document.getElementById("packQtyDec").addEventListener("click", () => { setQty(pack.qty - 1); input.focus(); });
  addBtn.addEventListener("click", () => add());

  select.addEventListener("change", () => {
    pack.collectionId = select.value;
    saveLastCollection(select.value);
    pack.number = "";
    pack.variant = null;
    pack.qty = 1;
    input.value = "";
    setMessage("");
    ensureLoaded();
    refresh();
    input.focus();
  });

  // Estado inicial (al entrar o tras un repintado general, p.ej. cambio de tema).
  if(!pack.variant) resetVariantFor(currentCard(), meta());
  refresh();
  renderLog();
  ensureLoaded();
  // En escritorio, cursor directo al campo; en móvil no, para no abrir el
  // teclado nada más entrar.
  if(window.matchMedia("(min-width: 681px)").matches) input.focus();
}
