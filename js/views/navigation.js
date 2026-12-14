import { state, INVENTORY_ID, DECKCHECK_ID, DECKS_ID, PACK_ID, BACKUP_ID, WISHLIST_ID, SETGEN_ID, REPRINTS_ID, DAMAGECALC_MEGANIUM_ID, DAMAGECALC_CHANDELURE_ID, DAMAGECALC_IDS } from "../state.js";
import { escapeHtml, splitCollectionName } from "../cardUtils.js";
import { collectionGroups, collectionSearchText, normalizeSearch } from "../collectionGroups.js";
import {
  pokeArtworkUrl,
  miniBallIconSvg,
  buildThemeToggleHtml,
  buildStatusChipsHtml,
  buildTypeChipsHtml,
  buildEnergyTypeChipsHtml
} from "../ui.js";

// Navegación: sidebar de escritorio + barra inferior móvil con sus paneles.
// Genera el HTML; los clics de navegación se enganchan en attachEvents
// (app.js). Lo propio del menú (plegar/desplegar grupos y buscar
// colecciones) se engancha en attachNavigationEvents, al final del archivo.
//
// Estructura:
//   Consulta     Inventario · Lista de deseos · Comprobador de Mazos
//   Gestión      Mis Mazos · Abrir sobres · Nuevo set · Reprints · Copia de seguridad (solo admin)
//   Calculadoras Ogerpon & Mega-Meganium · Chandelure & Mega-Chandelure
//   Colecciones  buscador + un desplegable por era                 (solo admin)

// Herramientas (todo lo que no es una colección). Las que no tienen
// buscador ni chips no enseñan el botón "Filtro" en móvil.
const TOOL_IDS = [DECKCHECK_ID, DECKS_ID, PACK_ID, BACKUP_ID, WISHLIST_ID, SETGEN_ID, REPRINTS_ID, ...DAMAGECALC_IDS];

const CONSULTA_TOOLS = [
  { id: INVENTORY_ID, icon: "ti-clipboard-list", title: "Inventario" },
  { id: WISHLIST_ID, icon: "ti-star", title: "Lista de deseos" },
  { id: DECKCHECK_ID, icon: "ti-clipboard-check", title: "Comprobador de Mazos" }
];
const GESTION_TOOLS = [
  { id: DECKS_ID, icon: "ti-layers-intersect", title: "Mis Mazos" },
  { id: PACK_ID, icon: "ti-package", title: "Abrir sobres" },
  { id: SETGEN_ID, icon: "ti-file-plus", title: "Nuevo set" },
  { id: REPRINTS_ID, icon: "ti-copy", title: "Reprints" },
  { id: BACKUP_ID, icon: "ti-database-export", title: "Copia de seguridad" }
];
// Calculadoras de daño: sección fija, igual que Consulta y Gestión.
const CALCULATORS = [
  { id: DAMAGECALC_MEGANIUM_ID, icon: "ti-bolt", title: "Ogerpon & Mega-Meganium" },
  { id: DAMAGECALC_CHANDELURE_ID, icon: "ti-bolt", title: "Chandelure & Mega-Chandelure" }
];

// ---- Grupos plegables (recordados entre visitas) ----
// Se guarda en el navegador qué grupos has abierto o cerrado. Si un grupo
// no tiene nada guardado: se abre si contiene la pantalla activa (o, para
// las eras, si es la primera, la más reciente).
const OPEN_GROUPS_KEY = "nav-open-groups";

function readOpenGroups(){
  try { return JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY)) || {}; } catch { return {}; }
}
function saveOpenGroup(id, open){
  try {
    const map = readOpenGroups();
    map[id] = open;
    localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(map));
  } catch { /* sin almacenamiento: no pasa nada */ }
}
function isGroupOpen(id, fallback){
  const map = readOpenGroups();
  return id in map ? !!map[id] : fallback;
}

function itemClass(base, id){
  return `${base} ${state.activeId === id ? "active" : ""}`;
}

// Ítem de herramienta (icono + título). `base` es "sidebar-item" en
// escritorio o "mobile-sheet-item" en el panel móvil.
function buildToolItemHtml(tool, base){
  return `
    <div class="${itemClass(base, tool.id)}" data-collection="${tool.id}">
      <i class="ti ${tool.icon}" aria-hidden="true"></i>
      <span class="sidebar-name"><span class="sidebar-name-title">${escapeHtml(tool.title)}</span></span>
    </div>`;
}

function buildSectionHtml(title, itemsHtml){
  return `
    <div class="nav-section">
      <div class="sidebar-title">${escapeHtml(title)}</div>
      ${itemsHtml}
    </div>`;
}

// Colecciones: buscador + un desplegable por era. `base` como arriba;
// `inputId` distinto en escritorio y móvil (no puede haber dos iguales).
function buildCollectionsHtml(base, inputId){
  const q = normalizeSearch(state.navSearch);
  const groups = collectionGroups();
  let anyMatch = false;

  const groupsHtml = groups.map((g, index) => {
    const containsActive = g.collections.some(c => c.id === state.activeId);
    const visible = g.collections.filter(c => !q || collectionSearchText(c).includes(q));
    if(visible.length) anyMatch = true;
    // Buscando: se abren todos los grupos con coincidencias (sin guardarlo).
    const open = q ? visible.length > 0 : isGroupOpen(`era-${g.id}`, containsActive || index === 0);
    const items = g.collections.map(c => {
      const { title, abbr } = splitCollectionName(c.name);
      const hidden = q && !collectionSearchText(c).includes(q);
      return `
        <div class="${itemClass(base, c.id)} nav-subitem" data-collection="${c.id}" data-nav-search="${escapeHtml(collectionSearchText(c))}" ${hidden ? "hidden" : ""}>
          <span class="sidebar-name">
            <span class="sidebar-name-title">${escapeHtml(title)}</span>
            ${abbr ? `<span class="sidebar-name-abbr">${escapeHtml(abbr)}</span>` : ""}
          </span>
        </div>`;
    }).join("");
    return `
      <details class="nav-group" data-nav-group="era-${g.id}" ${open ? "open" : ""} ${q && !visible.length ? "hidden" : ""}>
        <summary class="nav-group-summary ${containsActive ? "has-active" : ""}">
          <i class="ti ti-cards" aria-hidden="true"></i>
          <span class="nav-group-title">${escapeHtml(g.title)}</span>
          <span class="nav-group-count">${g.collections.length}</span>
          <i class="ti ti-chevron-down nav-group-chevron" aria-hidden="true"></i>
        </summary>
        <div class="nav-group-items">${items}</div>
      </details>`;
  }).join("");

  return `
    <div class="nav-search ${state.navSearch ? "has-text" : ""}">
      <i class="ti ti-search" aria-hidden="true"></i>
      <input type="text" id="${inputId}" class="nav-search-input" data-nav-search-input placeholder="Buscar colección…" value="${escapeHtml(state.navSearch)}" autocomplete="off" aria-label="Buscar colección">
      <button type="button" class="nav-search-clear" data-nav-search-clear aria-label="Borrar búsqueda" title="Borrar búsqueda"><i class="ti ti-x" aria-hidden="true"></i></button>
    </div>
    ${groupsHtml}
    <div class="nav-empty" data-nav-empty ${anyMatch ? "hidden" : ""}>Ninguna colección coincide.</div>`;
}

// Sidebar de escritorio. Fijo a la altura de la ventana, con su propio
// scroll: así no hace falta bajar toda la página para llegar a una
// colección del final, ni subir para cambiar de herramienta.
export function buildSidebarHtml(){
  const isAdmin = state.user?.role === "admin";
  const base = "sidebar-item";

  return `
    <div class="sidebar">
      <div class="sidebar-brand">
        <span class="sidebar-brand-icon">${miniBallIconSvg()}</span>
        <span class="sidebar-brand-name">TCG Tracker</span>
      </div>
      <nav class="sidebar-scroll" aria-label="Menú principal">
        ${buildSectionHtml("Consulta", CONSULTA_TOOLS.map(t => buildToolItemHtml(t, base)).join(""))}
        ${isAdmin ? buildSectionHtml("Gestión", GESTION_TOOLS.map(t => buildToolItemHtml(t, base)).join("")) : ""}
        ${buildSectionHtml("Calculadoras", CALCULATORS.map(t => buildToolItemHtml(t, base)).join(""))}
        ${isAdmin ? `
        <div class="nav-section nav-section-collections">
          <div class="sidebar-title">Colecciones</div>
          ${buildCollectionsHtml(base, "navSearchInput")}
        </div>` : ""}
      </nav>
      <div class="sidebar-footer">
        ${isAdmin ? `<div class="sidebar-hint">Cuando tengas la lista de otra colección, pásamela y la añado aquí.</div>` : ""}
        ${buildThemeToggleHtml()}
      </div>
    </div>`;
}

// Construye el contenido del panel "Filtro" de la barra móvil. Solo enseña
// los chips (Tipo/Estado/FullArt): el buscador se queda únicamente en el
// toolbar de arriba de cada vista, así no se duplica el mismo control en
// dos sitios distintos de la pantalla. Los filtros disponibles cambian
// según la vista activa: en el Inventario son Tipo + Solo FullArt (no hay
// estado "Pendientes" porque el Inventario ya solo enseña cartas que
// tienes); en una colección concreta (o Black Star Promos) son Estado +
// Tipo, igual que en el toolbar de escritorio. Los chips usan los mismos
// atributos data-status/data-type que los del toolbar normal, así que un
// único listener delegado (ver attachEvents) sirve para ambos sitios sin
// duplicar lógica.
function buildMobileFilterSheetHtml(){
  const isInventory = state.activeId === INVENTORY_ID;

  const categoryGroupHtml = `
    <div class="filter-group">
      <div class="filter-group-label">Categoría</div>
      <div class="chips">${buildTypeChipsHtml()}</div>
    </div>`;

  // Siempre visible, en las dos vistas: solo tiene efecto sobre cartas de
  // categoría "Pokémon" (ver buildEnergyTypeChipsHtml / filteredCards), pero
  // el chip está disponible aunque la categoría activa sea otra.
  const poketypeGroupHtml = `
    <div class="filter-group">
      <div class="filter-group-label">Tipo</div>
      <div class="chips">${buildEnergyTypeChipsHtml()}</div>
    </div>`;

  const variantGroupHtml = `
    <div class="filter-group">
      <div class="filter-group-label">Variante</div>
      <div class="chips">
        <div class="chip ${state.onlyFullArt ? "active" : ""}" id="fullArtToggleMobile"
          style="${state.onlyFullArt ? `background:var(--v-fullart);` : ""}">Solo FullArt</div>
        <div class="chip ${state.onlyAvailable ? "active" : ""}" id="availableToggleMobile"
          style="${state.onlyAvailable ? `background:var(--electric-blue);` : ""}">Solo disponibles</div>
      </div>
    </div>`;

  const statusGroupHtml = `
    <div class="filter-group">
      <div class="filter-group-label">Estado</div>
      <div class="chips">
        ${buildStatusChipsHtml()}
      </div>
    </div>`;

  // Inventario: Categoría → Tipo → Variante. Colección: Estado → Categoría
  // → Tipo (igual que en sus respectivos toolbars de escritorio).
  const groupsHtml = isInventory
    ? `${categoryGroupHtml}${poketypeGroupHtml}${variantGroupHtml}`
    : `${statusGroupHtml}${categoryGroupHtml}${poketypeGroupHtml}`;

  return `
    <div class="mobile-sheet mobile-sheet-nav mobile-sheet-has-hero mobile-sheet-filters">
      <div class="mobile-sheet-hero">
        <div class="mobile-sheet-hero-title">Filtros · ${isInventory ? "Inventario" : "Colección"}</div>
        <button type="button" class="mobile-sheet-close" data-mobile-close="1" aria-label="Cerrar">
          <i class="ti ti-x" aria-hidden="true"></i>
        </button>
      </div>
      <div class="mobile-sheet-scroll">
        ${groupsHtml}
      </div>
    </div>`;
}

// ---- Barra de navegación móvil (Inventario / Colecciones / Herramientas / Filtro) ----
// Sustituye, solo en pantallas estrechas, al sidebar de escritorio.
// "Inventario" navega directo; "Colecciones" (solo admin), "Herramientas" y
// "Filtro" despliegan un panel tipo hoja que se desliza justo encima de la
// barra.
// Último panel pintado: la animación de entrada solo se reproduce cuando
// el panel se abre, no en cada repintado con el panel ya abierto (p.ej. al
// tocar un chip del panel Filtro).
let lastRenderedSheet = null;

export function buildMobileNavHtml(){
  const isAdmin = state.user?.role === "admin";
  const open = state.mobileMenuOpen;
  const base = "mobile-sheet-item";
  const entering = !!open && open !== lastRenderedSheet;
  lastRenderedSheet = open;

  // El marco de "activo" no depende solo de si el panel está abierto:
  // también se marca la sección en la que estás navegando (una colección,
  // una herramienta) aunque el panel esté cerrado.
  const isToolsView = TOOL_IDS.includes(state.activeId);
  const isCollectionView = state.activeId !== INVENTORY_ID && !isToolsView;
  // Ninguna herramienta tiene búsqueda ni chips que filtrar: en esas vistas
  // el botón "Filtro" se oculta en vez de abrir un panel vacío.
  const hasFilters = !isToolsView;

  const closeBtn = `
          <button type="button" class="mobile-sheet-close" data-mobile-close="1" aria-label="Cerrar">
            <i class="ti ti-x" aria-hidden="true"></i>
          </button>`;

  let panelHtml = "";
  if(open === "colecciones" && isAdmin){
    panelHtml = `
      <div class="mobile-sheet mobile-sheet-nav mobile-sheet-has-hero mobile-sheet-collections">
        <div class="mobile-sheet-handle" aria-hidden="true"></div>
        <div class="mobile-sheet-hero">
          <div class="mobile-sheet-hero-title">Colecciones</div>
          ${closeBtn}
          <img class="mobile-sheet-mascot" src="${pokeArtworkUrl(25)}" alt="" aria-hidden="true">
        </div>
        <div class="mobile-sheet-scroll">
          ${buildCollectionsHtml(base, "navSearchInputMobile")}
        </div>
      </div>`;
  } else if(open === "herramientas"){
    const section = (title, html) => `<div class="mobile-sheet-title">${escapeHtml(title)}</div>${html}`;
    panelHtml = `
      <div class="mobile-sheet mobile-sheet-nav mobile-sheet-has-hero">
        <div class="mobile-sheet-handle" aria-hidden="true"></div>
        <div class="mobile-sheet-hero">
          <div class="mobile-sheet-hero-title">Herramientas</div>
          ${closeBtn}
        </div>
        <div class="mobile-sheet-scroll">
          ${section("Consulta", CONSULTA_TOOLS.filter(t => t.id !== INVENTORY_ID).map(t => buildToolItemHtml(t, base)).join(""))}
          ${isAdmin ? section("Gestión", GESTION_TOOLS.map(t => buildToolItemHtml(t, base)).join("")) : ""}
          ${section("Calculadoras", CALCULATORS.map(c => buildToolItemHtml(c, base)).join(""))}
          <div class="mobile-sheet-title">Ajustes</div>
          ${buildThemeToggleHtml()}
        </div>
      </div>`;
  } else if(open === "filtro" && hasFilters){
    panelHtml = buildMobileFilterSheetHtml();
  }

  const backdropHtml = open ? `<div class="mobile-sheet-backdrop ${entering ? "is-entering" : ""}" data-mobile-close="1"></div>` : "";

  return `
    ${backdropHtml}
    <div class="mobile-bottom-area ${entering ? "is-entering" : ""}">
      ${panelHtml}
      <nav class="mobile-nav" aria-label="Menú">
        <button type="button" class="mobile-nav-btn ${(state.activeId === INVENTORY_ID && !open) ? "active" : ""}" data-mobile-nav="${INVENTORY_ID}">
          <i class="ti ti-clipboard-list" aria-hidden="true"></i>
          <span>Inventario</span>
        </button>
        ${isAdmin ? `
        <button type="button" class="mobile-nav-btn ${(open === "colecciones" || (isCollectionView && !open)) ? "active" : ""}" data-mobile-toggle="colecciones">
          <i class="ti ti-stack-2" aria-hidden="true"></i>
          <span>Colecciones</span>
        </button>` : ""}
        <button type="button" class="mobile-nav-btn ${(open === "herramientas" || (isToolsView && !open)) ? "active" : ""}" data-mobile-toggle="herramientas">
          <i class="ti ti-tools" aria-hidden="true"></i>
          <span>Herramientas</span>
        </button>
        ${hasFilters ? `
        <button type="button" class="mobile-nav-btn ${open === "filtro" ? "active" : ""}" data-mobile-toggle="filtro">
          <i class="ti ti-filter" aria-hidden="true"></i>
          <span>Filtro</span>
        </button>` : ""}
      </nav>
    </div>`;
}

// Al navegar a una colección, su grupo queda abierto en el menú (para que
// se vea cuál está activa). Lo llama selectCollection.
export function openNavGroupFor(id){
  const group = collectionGroups().find(g => g.collections.some(c => c.id === id));
  if(group) saveOpenGroup(`era-${group.id}`, true);
}

// ---- Eventos propios del menú ----
// Plegar/desplegar grupos (se recuerda) y buscar colecciones. La búsqueda
// filtra el menú directamente en la página, sin repintar toda la app, para
// no perder el foco mientras escribes; el texto se guarda en
// state.navSearch para que sobreviva a los repintados.
export function attachNavigationEvents(){
  document.querySelectorAll("details.nav-group").forEach(group => {
    // La animación de despliegue solo se reproduce cuando TÚ abres un grupo
    // (clic en su título). Si fuera una regla CSS fija sobre [open], se
    // repetiría en cada repintado de la app (al escribir en el buscador, al
    // pulsar +/−...) y los grupos abiertos parecerían "parpadear".
    group.querySelector(":scope > summary").addEventListener("click", () => {
      if(!group.open) group.classList.add("is-opening");
    });
    group.addEventListener("toggle", () => {
      if(!group.open) group.classList.remove("is-opening");
      // Mientras se busca, los grupos se abren solos: eso no se recuerda.
      if(normalizeSearch(state.navSearch)) return;
      saveOpenGroup(group.dataset.navGroup, group.open);
    });
  });

  document.querySelectorAll("[data-nav-search-input]").forEach(input => {
    const container = input.closest(".nav-section, .mobile-sheet-scroll");
    const box = input.closest(".nav-search");
    const apply = () => {
      state.navSearch = input.value;
      box.classList.toggle("has-text", input.value.length > 0);
      filterCollections(container);
    };
    input.addEventListener("input", apply);
    input.addEventListener("keydown", (e) => {
      if(e.key === "Escape" && input.value){
        e.stopPropagation();
        input.value = "";
        apply();
      } else if(e.key === "Enter"){
        // Intro abre la primera colección que coincide.
        const first = container.querySelector(".nav-group:not([hidden]) [data-nav-search]:not([hidden])");
        if(first){ e.preventDefault(); first.click(); }
      }
    });
    box.querySelector("[data-nav-search-clear]").addEventListener("click", () => {
      input.value = "";
      apply();
      input.focus();
    });
  });
}

function filterCollections(container){
  const q = normalizeSearch(state.navSearch);
  let anyMatch = false;
  container.querySelectorAll("details.nav-group[data-nav-group^='era-']").forEach(group => {
    let groupMatches = 0;
    group.querySelectorAll("[data-nav-search]").forEach(item => {
      const match = !q || item.dataset.navSearch.includes(q);
      item.hidden = !match;
      if(match) groupMatches++;
    });
    group.hidden = groupMatches === 0;
    if(groupMatches) anyMatch = true;
    if(q){
      if(groupMatches) group.open = true;
    } else {
      // Al vaciar la búsqueda, cada grupo vuelve a como lo tenías.
      const containsActive = !!group.querySelector(".active");
      const isFirst = group === container.querySelector("details.nav-group[data-nav-group^='era-']");
      group.open = isGroupOpen(group.dataset.navGroup, containsActive || isFirst);
    }
  });
  const empty = container.querySelector("[data-nav-empty]");
  if(empty) empty.hidden = anyMatch;
}
