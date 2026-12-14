import { VARIANTS } from "../constants.js";
import { state, DECKS_ID } from "../state.js";
import { escapeHtml, leafCollections, cardTotal } from "../cardUtils.js";
import { allCollectionsLoaded, loadErrorFor } from "../collectionsService.js";
import { deckRepository } from "../deckRepository.js";
import { loadDecks, findCardInCache, freeCopies } from "../decksService.js";
import { buildLoadingShellHtml, buildLoadErrorShellHtml, buildPageHtml, showToast, askText, askConfirm } from "../ui.js";

// ---- Mis Mazos (solo admin) ----

function buildDeckCardsHtml(deck){
  if(!deck.cards.length){
    return `<div class="mazo-empty">Este mazo está vacío. Busca una carta abajo para añadirla.</div>`;
  }
  const rows = deck.cards
    .map(dc => ({ dc, card: findCardInCache(dc.collection, dc.card_id) }))
    .sort((x, y) => (x.card?.nombre || "").localeCompare(y.card?.nombre || ""))
    .map(({ dc, card }) => {
      const variant = VARIANTS.find(v => v.key === dc.variant);
      const free = card ? freeCopies(dc.collection, card, dc.variant) : 0;
      const attrs = `data-collection="${escapeHtml(dc.collection)}" data-id="${escapeHtml(String(dc.card_id))}" data-variant="${dc.variant}"`;
      return `
      <div class="mazo-card-row">
        <div class="mazo-card-info">
          <div class="mazo-card-name">${escapeHtml(card ? card.nombre : dc.card_id)}</div>
          <div class="mazo-card-meta">${card ? `${escapeHtml(String(card.set))} ${escapeHtml(String(card.id))}` : escapeHtml(dc.collection)} · ${variant ? variant.name : dc.variant}</div>
        </div>
        <div class="mazo-qty">
          <button type="button" class="vbtn" data-deck-action="dec" ${attrs}>−</button>
          <span class="mazo-qty-n">${dc.qty}</span>
          <button type="button" class="vbtn" data-deck-action="inc" ${attrs} ${free <= 0 ? "disabled" : ""}>+</button>
        </div>
      </div>`;
    }).join("");
  return `<div class="mazo-card-list">${rows}</div>`;
}

function buildDeckSearchResultsHtml(){
  const q = state.deckSearch.trim().toLowerCase();
  if(q.length < 2){
    return `<div class="mazo-hint">Escribe al menos 2 letras del nombre o el número de la carta.</div>`;
  }
  const found = [];
  for(const meta of leafCollections()){
    for(const card of state.cache[meta.id] || []){
      if(cardTotal(card) <= 0) continue;
      if(card.nombre.toLowerCase().includes(q) || String(card.numero).toLowerCase().includes(q)){
        found.push({ collectionId: meta.id, card });
      }
    }
  }
  if(!found.length){
    return `<div class="mazo-hint">No hay cartas en tu inventario que coincidan.</div>`;
  }
  return found.slice(0, 15).map(({ collectionId, card }) => {
    const buttons = VARIANTS
      .map(v => ({ v, free: freeCopies(collectionId, card, v.key) }))
      .filter(x => x.free > 0)
      .map(({ v, free }) => `
        <button type="button" class="mazo-add-btn" data-deck-action="add"
          data-collection="${escapeHtml(collectionId)}" data-id="${escapeHtml(String(card.id))}" data-variant="${v.key}">
          + ${v.short} <span class="mazo-add-free">${free} libre${free === 1 ? "" : "s"}</span>
        </button>`).join("");
    return `
    <div class="mazo-card-row">
      <div class="mazo-card-info">
        <div class="mazo-card-name">${escapeHtml(card.nombre)}</div>
        <div class="mazo-card-meta">${escapeHtml(String(card.set))} ${escapeHtml(String(card.id))}</div>
      </div>
      <div class="mazo-add-group">${buttons || `<span class="mazo-card-meta">Sin copias libres</span>`}</div>
    </div>`;
  }).join("") + (found.length > 15 ? `<div class="mazo-hint">Hay más resultados: afina la búsqueda.</div>` : "");
}

export function decksView(sidebarHtml){
  const loadError = loadErrorFor() || state.loadErrors.decks;
  if(loadError){
    return buildLoadErrorShellHtml(sidebarHtml, loadError);
  }
  if(!allCollectionsLoaded() || state.decks === null){
    return buildLoadingShellHtml(sidebarHtml, "Cargando mazos…");
  }

  const deck = state.decks.find(d => d.id === state.activeDeckId) || null;
  const tabsHtml = state.decks.map(d => `
    <div class="chip ${d.id === state.activeDeckId ? "active" : ""}" data-deck-select="${d.id}">${escapeHtml(d.name)}</div>`).join("");

  const deckBodyHtml = deck ? `
    <div class="mazo-section-head">
      <div class="mazo-section-title">${escapeHtml(deck.name)} · ${deck.cards.reduce((s, dc) => s + dc.qty, 0)} cartas</div>
      <button type="button" class="sync-btn mazo-delete-btn" id="deleteDeckBtn">Borrar mazo</button>
    </div>
    ${buildDeckCardsHtml(deck)}

    <div class="mazo-section-head">
      <div class="mazo-section-title">Añadir carta</div>
    </div>
    <div class="search-box has-clear">
      <input id="deckSearchInput" type="text" placeholder="Buscar en tu inventario…" value="${escapeHtml(state.deckSearch)}" autocomplete="off">
      <button type="button" id="deckSearchClearBtn" class="search-clear" aria-label="Borrar búsqueda" title="Borrar búsqueda" ${state.deckSearch ? "" : "hidden"}><i class="ti ti-x" aria-hidden="true"></i></button>
    </div>
    <div id="deckSearchResults" class="mazo-card-list">${buildDeckSearchResultsHtml()}</div>
  ` : `<div class="mazo-empty">Aún no tienes mazos. Crea el primero con «Nuevo mazo».</div>`;

  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Solo administrador</div>
          <h1>Mis <span style="color:var(--estadio)">Mazos</span></h1>
        </div>
      </div>

      <p class="deck-intro">Las cartas que metas en un mazo dejan de contar como disponibles en el Inventario. Solo puedes añadir copias que tengas libres.</p>

      <div class="mazo-tabs">
        ${tabsHtml}
        <button type="button" class="sync-btn mazo-new-btn" id="newDeckBtn">+ Nuevo mazo</button>
      </div>

      <div id="decksMain">${deckBodyHtml}</div>`);
}

// Recarga los mazos tras un cambio. Si la lectura falla, se apunta el error
// para que la vista enseñe el aviso de "no se han podido cargar".
async function reloadDecks(){
  try {
    await loadDecks();
    delete state.loadErrors.decks;
  } catch (error) {
    state.loadErrors.decks = error.message || "No se pudieron leer los mazos";
  }
}

// Ejecuta una acción sobre una carta del mazo activo y recarga los mazos. Si
// Supabase la rechaza (p.ej. más copias de las que tienes), enseña su mensaje.
async function handleDeckAction(btn, render){
  const deck = (state.decks || []).find(d => d.id === state.activeDeckId);
  if(!deck) return;
  const { deckAction, collection, id, variant } = btn.dataset;
  const existing = deck.cards.find(dc =>
    dc.collection === collection && String(dc.card_id) === String(id) && dc.variant === variant);

  btn.disabled = true;
  let res;
  if(deckAction === "add"){
    res = existing
      ? await deckRepository.setQty(existing.id, existing.qty + 1)
      : await deckRepository.addCard(deck.id, collection, id, variant, 1);
  } else if(deckAction === "inc" && existing){
    res = await deckRepository.setQty(existing.id, existing.qty + 1);
  } else if(deckAction === "dec" && existing){
    res = existing.qty <= 1
      ? await deckRepository.removeCard(existing.id)
      : await deckRepository.setQty(existing.id, existing.qty - 1);
  } else {
    return;
  }

  if(!res.ok) showToast(res.message, { type: "error", duration: 8000 });
  await reloadDecks();
  render();
}

// `render` se recibe como parámetro (en vez de importarlo de app.js) para
// que las vistas no dependan de app.js.
export function attachDeckEvents(render){
  if(state.activeId !== DECKS_ID) return;

  document.querySelectorAll("[data-deck-select]").forEach(el => {
    el.addEventListener("click", () => {
      state.activeDeckId = Number(el.dataset.deckSelect);
      state.deckSearch = "";
      render();
    });
  });

  const newDeckBtn = document.getElementById("newDeckBtn");
  if(newDeckBtn){
    newDeckBtn.addEventListener("click", async () => {
      const name = await askText({
        title: "Nuevo mazo",
        placeholder: "Charizard ex",
        confirmText: "Crear mazo",
        maxLength: 60,
        requiredMessage: "Escribe un nombre para el mazo."
      });
      if(!name) return;
      const res = await deckRepository.createDeck(name);
      if(!res.ok){ showToast(res.message, { type: "error", duration: 8000 }); return; }
      state.activeDeckId = res.id;
      state.deckSearch = "";
      await reloadDecks();
      render();
    });
  }

  const deleteDeckBtn = document.getElementById("deleteDeckBtn");
  if(deleteDeckBtn){
    deleteDeckBtn.addEventListener("click", async () => {
      const deck = state.decks.find(d => d.id === state.activeDeckId);
      if(!deck) return;
      const sure = await askConfirm({
        title: `¿Borrar el mazo «${deck.name}»?`,
        message: "Sus cartas volverán a estar disponibles en el Inventario. Esto no se puede deshacer.",
        confirmText: "Borrar mazo",
        danger: true
      });
      if(!sure) return;
      const res = await deckRepository.deleteDeck(deck.id);
      if(!res.ok){ showToast(res.message, { type: "error", duration: 8000 }); return; }
      await reloadDecks();
      render();
    });
  }

  // El buscador solo repinta la lista de resultados (no toda la pantalla) para
  // no perder el foco mientras se escribe.
  const searchInput = document.getElementById("deckSearchInput");
  const results = document.getElementById("deckSearchResults");
  const clearBtn = document.getElementById("deckSearchClearBtn");
  if(searchInput && results){
    searchInput.addEventListener("input", () => {
      state.deckSearch = searchInput.value;
      results.innerHTML = buildDeckSearchResultsHtml();
      if(clearBtn) clearBtn.hidden = state.deckSearch.length === 0;
    });
  }
  // × del buscador: vacía la búsqueda sin repintar toda la pantalla.
  if(searchInput && results && clearBtn){
    clearBtn.addEventListener("click", () => {
      state.deckSearch = "";
      searchInput.value = "";
      results.innerHTML = buildDeckSearchResultsHtml();
      clearBtn.hidden = true;
      searchInput.focus();
    });
  }

  const main = document.getElementById("decksMain");
  if(main){
    main.addEventListener("click", e => {
      const btn = e.target.closest("[data-deck-action]");
      if(btn && !btn.disabled) handleDeckAction(btn, render);
    });
  }
}
