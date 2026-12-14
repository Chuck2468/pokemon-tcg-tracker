import { TYPE_COLORS, TYPES, ENERGY_TYPES, ENERGY_TYPE_COLORS } from "./constants.js";
import { state } from "./state.js";
import { escapeHtml, cardTotal, applicableVariants } from "./cardUtils.js";
import { isWished } from "./wishlistService.js";

// Piezas de HTML compartidas por varias pantallas (js/views/*). Todo lo de
// aquí solo LEE `state` y devuelve strings: no toca el DOM (salvo showToast,
// que vive fuera de #root a propósito) ni engancha listeners. Los listeners
// se enganchan en attachEvents (app.js) o en el attach*Events de cada vista.

// ---- Avatares e ilustraciones temáticas ----
// No generamos ni dibujamos nosotros a Pikachu/Squirtle/etc. (son personajes
// con copyright de Nintendo/Game Freak): enlazamos al sprite oficial alojado
// en el CDN público de PokeAPI, la misma fuente que usan incontables apps de
// aficionados — el mismo principio que ya seguimos con las imágenes reales
// de las cartas (tcgdex). Para cambiar el roster de avatares o la mascota de
// "Colecciones" basta con tocar esta lista.
const POKEAPI_ARTWORK_BASE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork";

export function pokeArtworkUrl(id){
  return `${POKEAPI_ARTWORK_BASE}/${id}.png`;
}

// Avatares propios (ilustraciones encargadas aparte, no sprites de PokeAPI):
// el admin asigna a cada usuario un avatar_id numérico directamente en la
// tabla authorized_users de Supabase, y aquí solo lo traducimos a la imagen
// que le corresponde. Para añadir un avatar nuevo: soltar el PNG en
// assets/avatars/ y añadir una entrada aquí con el siguiente id.
const AVATAR_ROSTER = [
  { id: 0, name: "Squirtle", file: "squirtle.png" },
  { id: 1, name: "Charmander", file: "charmander.png" },
  { id: 2, name: "Bulbasaur", file: "bulbasaur.png" },
  { id: 3, name: "Umbreon", file: "umbreon.png" },
  { id: 4, name: "Mawile", file: "mawile.png" }
];

const DEFAULT_AVATAR = AVATAR_ROSTER[0];

function avatarUrl(file){
  return `assets/avatars/${file}`;
}

// avatarId puede ser null/undefined (usuario aún sin asignar por el admin) o
// no corresponder a ningún id conocido: en ambos casos caemos al avatar por
// defecto en vez de dejar el <img> roto.
function avatarForId(avatarId){
  const pick = AVATAR_ROSTER.find(a => a.id === avatarId) || DEFAULT_AVATAR;
  return { ...pick, url: avatarUrl(pick.file) };
}

// Bola pequeña (rojo/crema/negro) para el stat "Play Set": mismo nivel de
// abstracción que ya usamos en el sidebar — un icono genérico de "bola",
// no una reproducción detallada del logo de Poké Ball.
export function miniBallIconSvg(){
  return `<svg width="18" height="18" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="14.5" fill="#ef4444" stroke="#12141c" stroke-width="1.5"/>
    <path d="M1.5 16 A14.5 14.5 0 0 0 30.5 16 Z" fill="#f8fafc"/>
    <rect x="1.5" y="14.5" width="29" height="3" fill="#12141c"/>
    <circle cx="16" cy="16" r="5" fill="#12141c"/>
    <circle cx="16" cy="16" r="3" fill="#f8fafc"/>
  </svg>`;
}

// Icono opcional que acompaña a cada stat-pill (Copias/Cartas/Play Set/
// Master Set); si una etiqueta no está en el mapa, la pill se pinta igual
// que antes mismo, sin icono.
const STAT_PILL_ICONS = {
  "Copias": `<i class="ti ti-cards" style="color:var(--poke);" aria-hidden="true"></i>`,
  "Cartas": `<i class="ti ti-stack-2" style="color:var(--poke);" aria-hidden="true"></i>`,
  "Play Set": miniBallIconSvg(),
  "Master Set": `<i class="ti ti-crown" style="color:#eab308;" aria-hidden="true"></i>`
};

export function buildStatPillHtml(value, label){
  const icon = STAT_PILL_ICONS[label];
  return `
    <div class="stat-pill">
      ${icon ? `<span class="stat-pill-icon">${icon}</span>` : ""}
      <span class="num">${value}</span>
      <span class="lbl">${label}</span>
    </div>`;
}

// Fila de "Tema claro/oscuro", reutilizada tal cual tanto en el sidebar de
// escritorio (dentro de .sidebar-footer) como en el panel "Herramientas" de
// la barra móvil: mismas clases, mismo markup, así que un único listener
// delegado por [data-theme-toggle] (ver attachEvents) sirve para ambas.
export function buildThemeToggleHtml(){
  const isLight = state.theme === "light";
  return `
    <button type="button" class="theme-toggle" data-theme-toggle>
      <i class="ti ${isLight ? "ti-sun" : "ti-moon"}" aria-hidden="true"></i>
      <span class="theme-toggle-label">Tema ${isLight ? "claro" : "oscuro"}</span>
      <span class="theme-toggle-switch ${isLight ? "is-light" : ""}"><span class="theme-toggle-knob"></span></span>
    </button>`;
}

// Panel de usuario: SOLO identidad + logout. Idéntico en todas las vistas,
// así nunca cambia de forma según dónde estés. Las acciones de Sync viven
// aparte (ver buildSyncActionsHtml), pegadas al título de la colección a la
// que afectan, en vez de aquí.
export function buildUserPanelHtml(){
  if(!state.user) return "";
  const roleName = state.user.role === "admin" ? "Administrador" : "Consulta";
  const avatar = avatarForId(state.user.avatarId);

  return `
   <div class="user-panel">
     <div class="user-identity">
       <img class="user-avatar" src="${avatar.url}" alt="" title="${escapeHtml(avatar.name)}">
       <div class="user-text">
         <div class="user-name" title="${escapeHtml(state.user.name)}">${escapeHtml(state.user.name)}</div>
         <div class="user-role">${roleName}</div>
       </div>
     </div>
     <button id="logoutBtn" class="logout-btn" type="button">
       <i class="ti ti-logout-2" aria-hidden="true"></i>
       <span>Cerrar sesión</span>
     </button>
   </div>
  `;
}

// Sync / Sync All: solo admin, solo cuando hay una colección real detrás
// (no en Inventario ni en el Comprobador de Mazos, que no tienen una
// colección concreta que sincronizar). Se pinta junto al título de la
// colección afectada, no en el panel de usuario: así su presencia se
// explica sola con el contexto de alrededor y su ausencia en otras vistas
// no deja un hueco raro donde antes había botones.
export function buildSyncActionsHtml(collectionId){
  const isAdmin = state.user?.role === "admin";
  if(!isAdmin || !collectionId) return "";
  return `
    <div class="sync-actions">
      <button id="syncBtn" class="sync-btn" data-collection="${collectionId}" type="button">
        <i class="ti ti-refresh" aria-hidden="true"></i> Sync
      </button>
      <button id="syncAllBtn" class="sync-btn" type="button">
        <i class="ti ti-refresh" aria-hidden="true"></i> Sync All
      </button>
    </div>`;
}

// ---- Chips de filtro ----
// Los mismos chips aparecen en varias vistas de escritorio (colección,
// Inventario, BSP) y en el panel de Filtro móvil. Usan siempre los mismos
// atributos data-status / data-type / data-poketype, así que un único
// listener delegado (ver attachEvents) sirve para todos los sitios.

// Estado: Todas / Pendientes.
export function buildStatusChipsHtml(){
  return ["ALL", "PENDING"].map(s => {
    const label = s === "ALL" ? "Todas" : "Pendientes";
    const active = state.activeStatus === s;
    const color = s === "ALL" ? "var(--ink)" : "var(--pending)";
    return `<div class="chip ${active ? "active" : ""} ${s === "ALL" ? "chip-neutral" : ""}" data-status="${s}"
      style="${active ? `background:${color};` : ""}">${escapeHtml(label)}</div>`;
  }).join("");
}

// Categoría de carta (Pokémon/Objeto/...).
export function buildTypeChipsHtml(){
  return ["ALL", ...TYPES].map(t => {
    const label = t === "ALL" ? "Todos" : t;
    const active = state.activeType === t;
    const color = t === "ALL" ? "var(--ink)" : TYPE_COLORS[t];
    return `<div class="chip ${active ? "active" : ""} ${t === "ALL" ? "chip-neutral" : ""}" data-type="${t}"
      style="${active ? `background:${color};` : ""}">${escapeHtml(label)}</div>`;
  }).join("");
}

// Tipo elemental Pokémon (card.energia). Siempre se muestran, aunque solo
// tengan efecto sobre cartas de categoría "Pokémon" (ver filteredCards en
// collectionsService.js y el filtrado de Inventario/BSP en js/views/).
export function buildEnergyTypeChipsHtml(){
  return ["ALL", ...ENERGY_TYPES].map(t => {
    const label = t === "ALL" ? "Todos" : t;
    const active = state.activePokeType === t;
    const color = t === "ALL" ? "var(--ink)" : ENERGY_TYPE_COLORS[t];
    return `<div class="chip ${active ? "active" : ""} ${t === "ALL" ? "chip-neutral" : ""}" data-poketype="${t}"
      style="${active ? `background:${color};` : ""}">${escapeHtml(label)}</div>`;
  }).join("");
}

// Buscador del toolbar (colección, Inventario, BSP). La × solo aparece
// cuando hay texto, y vacía la búsqueda (ver #searchClearBtn en attachEvents).
export function buildSearchToolbarHtml(){
  const hasText = state.search.length > 0;
  return `
      <div class="toolbar">
        <div class="search-box${hasText ? " has-clear" : ""}">
          <input type="text" id="searchInput" placeholder="Buscar por nombre o número…" value="${escapeHtml(state.search)}">
          ${hasText ? `<button type="button" id="searchClearBtn" class="search-clear" aria-label="Borrar búsqueda" title="Borrar búsqueda"><i class="ti ti-x" aria-hidden="true"></i></button>` : ""}
        </div>
      </div>`;
}

export function buildEmptySearchHtml(){
  return `
    <div class="empty-state">
      <div class="glyph">🔍</div>
      <p>No hay cartas que coincidan con la búsqueda.</p>
    </div>`;
}

// Estrella de la lista de deseos. Para el admin es un botón (añade/quita,
// ver [data-wish-toggle] en attachEvents); para el resto, solo una marca si
// la carta está en la lista. `data-wish-toggle` lleva el estado que se
// quiere poner al pulsar ("1" añadir, "0" quitar).
export function buildWishStarHtml(collectionId, cardId, editable){
  const wished = isWished(collectionId, cardId);
  if(!editable){
    return wished ? `<span class="wish-mark" title="En la lista de deseos" aria-label="En la lista de deseos"><span aria-hidden="true">★</span></span>` : "";
  }
  const label = wished ? "Quitar de la lista de deseos" : "Añadir a la lista de deseos";
  return `<button type="button" class="wish-btn ${wished ? "active" : ""}" data-wish-toggle="${wished ? "0" : "1"}" data-wish-collection="${escapeHtml(collectionId)}" data-wish-id="${escapeHtml(cardId)}" aria-pressed="${wished}" aria-label="${label}" title="${label}">
        <span aria-hidden="true">${wished ? "★" : "☆"}</span>
      </button>`;
}

// Fila de carta con botones +/- por variante. La usan la vista de colección
// y la de Black Star Promos. `meta` es la colección (o subcolección) a la
// que pertenece la carta: de ella salen el id para guardar, el gameSetMax
// para decidir qué variantes se enseñan, y los datos de tcgdex para abrir
// la imagen al pulsar la fila.
export function buildEditableCardRowHtml(card, meta, editable){
  const color = TYPE_COLORS[card.tipo] || "var(--poke)";
  const total = cardTotal(card);
  const variantsHtml = applicableVariants(card, meta.gameSetMax).map(v => `
    <div class="variant-badge" style="--variant-color:${v.color}">
      <div class="vrow">
        <button class="vbtn" data-action="dec" data-collection="${meta.id}" data-id="${card.id}" data-variant="${v.key}" ${editable ? "" : "disabled"}>−</button>
        <span class="vcount">${card.variantes[v.key] || 0}</span>
        <button class="vbtn" data-action="inc" data-collection="${meta.id}" data-id="${card.id}" data-variant="${v.key}" ${editable ? "" : "disabled"}>+</button>
      </div>
      <span class="lbl"><span class="lbl-full">${escapeHtml(v.name)}</span><span class="lbl-short">${escapeHtml(v.short || v.name)}</span></span>
    </div>`).join("");
  return `
  <div class="card-row ${total === 0 ? "zero" : ""}" style="--type-color:${color}" data-series="${escapeHtml(meta.tcgdexSeries)}" data-set="${escapeHtml(meta.tcgdexSet)}" data-cardid="${escapeHtml(card.id)}" data-local="${meta.localImages ? "1" : ""}">
    <div class="card-main">
      <div class="num-badge">${escapeHtml(card.numero)}</div>
      <div class="card-info">
        <div class="card-name">${escapeHtml(card.nombre)}</div>
        <div class="card-type">${escapeHtml(card.tipo)}</div>
      </div>
      ${buildWishStarHtml(meta.id, card.id, editable)}
    </div>
    <div class="variants-row">${variantsHtml}</div>
    <div class="total-badge">${total}<span class="lbl">Total</span></div>
  </div>`;
}

// Pantalla "Cargando…" dentro del layout normal (con sidebar), mientras
// llegan los datos de Supabase que necesita una vista.
export function buildLoadingShellHtml(sidebarHtml, text){
  return `
    <div class="shell">
      ${sidebarHtml}
      <div class="main"><div class="loading">${escapeHtml(text)}</div></div>
    </div>`;
}

// Aviso de "no se han podido cargar los datos" dentro del layout normal.
// El botón #retryLoadBtn vuelve a pedir a Supabase lo que necesita la vista
// activa (ver retryLoad en app.js).
export function buildLoadErrorShellHtml(sidebarHtml, message){
  return `
    <div class="shell">
      ${sidebarHtml}
      <div class="main"><div class="wrap">
        ${buildUserPanelHtml()}
        <div class="load-error">
          <i class="ti ti-cloud-off" aria-hidden="true"></i>
          <div>
            <div class="load-error-title">No se han podido cargar los datos</div>
            <p>No se muestra nada para que no confundas un error de conexión con stock a cero. Tus datos siguen guardados en Supabase.</p>
            <p class="load-error-detail">${escapeHtml(message)}</p>
            <button type="button" id="retryLoadBtn" class="sync-btn"><i class="ti ti-refresh" aria-hidden="true"></i> Reintentar</button>
          </div>
        </div>
      </div></div>
    </div>`;
}

// Esqueleto común de todas las vistas: sidebar + columna principal con el
// panel de usuario arriba. `bodyHtml` es todo lo que va debajo.
export function buildPageHtml(sidebarHtml, bodyHtml){
  return `
  <div class="shell">
    ${sidebarHtml}
    <div class="main">
    <div class="wrap">

      ${buildUserPanelHtml()}

      ${bodyHtml}

    </div>
    </div>
  </div>`;
}

// ---- Avisos flotantes (toasts) ----
// Viven en un contenedor propio colgado de <body>, FUERA de #root: así un
// render() (que reescribe #root entero) no los borra mientras se leen.
let toastHost = null;

export function showToast(message, { type = "info", duration = 5000 } = {}){
  if(!toastHost){
    toastHost = document.createElement("div");
    toastHost.className = "toast-host";
    toastHost.setAttribute("role", "status");
    toastHost.setAttribute("aria-live", "polite");
    document.body.appendChild(toastHost);
  }
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <i class="ti ${type === "error" ? "ti-alert-triangle" : "ti-info-circle"}" aria-hidden="true"></i>
    <span class="toast-text">${escapeHtml(message)}</span>
    <button type="button" class="toast-close" aria-label="Cerrar"><i class="ti ti-x" aria-hidden="true"></i></button>`;
  const close = () => toast.remove();
  toast.querySelector(".toast-close").addEventListener("click", close);
  toastHost.appendChild(toast);
  if(duration > 0) setTimeout(close, duration);
}

// ---- Diálogos (sustituyen a prompt/confirm del navegador) ----
// Un único diálogo a la vez, colgado de <body> (fuera de #root, como los
// avisos, para que un render() no lo borre). Devuelve una promesa:
//   askConfirm(...) -> true / false
//   askText(...)    -> texto escrito, o null si se cancela
// Escape o tocar fuera cancelan; Intro confirma.
let openDialog = null;

function showDialog({ title, message = "", confirmText = "Aceptar", cancelText = "Cancelar", danger = false, input = null }){
  if(openDialog) openDialog.close(null);

  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    const overlay = document.createElement("div");
    overlay.className = "app-dialog-overlay";
    overlay.innerHTML = `
      <div class="app-dialog" role="dialog" aria-modal="true" aria-labelledby="appDialogTitle">
        <div class="app-dialog-title" id="appDialogTitle">${escapeHtml(title)}</div>
        ${message ? `<p class="app-dialog-message">${escapeHtml(message)}</p>` : ""}
        ${input ? `
          <input type="text" class="app-dialog-input" maxlength="${input.maxLength || 60}"
            placeholder="${escapeHtml(input.placeholder || "")}" value="${escapeHtml(input.value || "")}" autocomplete="off">
          <div class="app-dialog-error" aria-live="polite"></div>` : ""}
        <div class="app-dialog-actions">
          <button type="button" class="sync-btn app-dialog-cancel">${escapeHtml(cancelText)}</button>
          <button type="button" class="sync-btn app-dialog-confirm ${danger ? "is-danger" : "is-primary"}">${escapeHtml(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const dialog = overlay.querySelector(".app-dialog");
    const field = overlay.querySelector(".app-dialog-input");
    const errorEl = overlay.querySelector(".app-dialog-error");
    const confirmBtn = overlay.querySelector(".app-dialog-confirm");
    const cancelBtn = overlay.querySelector(".app-dialog-cancel");

    function close(result){
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      openDialog = null;
      if(previousFocus && document.contains(previousFocus)) previousFocus.focus();
      resolve(result);
    }

    function confirm(){
      if(field){
        const value = field.value.trim();
        if(!value){
          errorEl.textContent = input.requiredMessage || "Escribe algo antes de continuar.";
          field.focus();
          return;
        }
        close(value);
      } else {
        close(true);
      }
    }

    function onKey(e){
      if(e.key === "Escape"){
        e.preventDefault();
        e.stopPropagation();
        close(field ? null : false);
      } else if(e.key === "Enter" && (e.target === field || !field) && e.target !== cancelBtn){
        e.preventDefault();
        confirm();
      } else if(e.key === "Tab"){
        // Mantener el foco dentro del diálogo.
        const items = [field, cancelBtn, confirmBtn].filter(Boolean);
        const i = items.indexOf(document.activeElement);
        e.preventDefault();
        items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus();
      }
    }

    confirmBtn.addEventListener("click", confirm);
    cancelBtn.addEventListener("click", () => close(field ? null : false));
    overlay.addEventListener("mousedown", (e) => {
      if(!dialog.contains(e.target)) close(field ? null : false);
    });
    if(field) field.addEventListener("input", () => { errorEl.textContent = ""; });
    document.addEventListener("keydown", onKey, true);

    openDialog = { close };
    // En confirmaciones peligrosas el foco va a "Cancelar", para que un
    // Intro despistado no borre nada.
    (field || (danger ? cancelBtn : confirmBtn)).focus();
    if(field) field.select();
  });
}

export function askConfirm({ title, message, confirmText = "Aceptar", cancelText = "Cancelar", danger = false }){
  return showDialog({ title, message, confirmText, cancelText, danger });
}

export function askText({ title, message, placeholder, value, confirmText = "Aceptar", cancelText = "Cancelar", maxLength, requiredMessage }){
  return showDialog({ title, message, confirmText, cancelText, input: { placeholder, value, maxLength, requiredMessage } });
}

// ---- Ayudas de scroll ----
// 1) Botón flotante "volver arriba": aparece al bajar en listas largas.
// 2) Barra de búsqueda/filtros fija (.sticky-filters): cuando se queda
//    pegada arriba, gana una sombra para separarse de las cartas que pasan
//    por debajo.
// Se instala una sola vez (app.js); el botón vive en <body>, fuera de
// #root, así que no se pierde al repintar.
let scrollHelpersReady = false;

export function initScrollHelpers(){
  if(scrollHelpersReady) return;
  scrollHelpersReady = true;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "back-to-top";
  btn.setAttribute("aria-label", "Volver arriba");
  btn.title = "Volver arriba";
  btn.innerHTML = `<i class="ti ti-arrow-up" aria-hidden="true"></i>`;
  btn.addEventListener("click", () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  });
  document.body.appendChild(btn);

  let ticking = false;
  const update = () => {
    ticking = false;
    btn.classList.toggle("is-visible", window.scrollY > 600);
    const bar = document.querySelector(".sticky-filters");
    if(bar) bar.classList.toggle("is-stuck", bar.getBoundingClientRect().top <= 1 && window.scrollY > 0);
  };
  window.addEventListener("scroll", () => {
    if(!ticking){ ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  // Tras cada repintado la barra es nueva: se recalcula su estado.
  new MutationObserver(() => requestAnimationFrame(update)).observe(document.getElementById("root"), { childList: true });
}
