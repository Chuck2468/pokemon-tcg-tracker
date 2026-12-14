import { TYPE_COLORS } from "../constants.js";
import { state } from "../state.js";
import { escapeHtml, leafCollections, splitCollectionName, cardTotal, applicableVariants } from "../cardUtils.js";
import { allCollectionsLoaded, loadErrorFor } from "../collectionsService.js";
import { inDecksOf, totalInDecks } from "../decksService.js";
import {
  buildStatPillHtml,
  buildTypeChipsHtml,
  buildEnergyTypeChipsHtml,
  buildSearchToolbarHtml,
  buildEmptySearchHtml,
  buildLoadingShellHtml,
  buildLoadErrorShellHtml,
  buildPageHtml,
  buildWishStarHtml
} from "../ui.js";

// "3/7" (disponibles/total) cuando hay copias en mazos; solo el total si no.
function buildAvailabilityLabel(total, usedN){
  if(!usedN) return String(total);
  const avail = total - usedN;
  if(avail < 0){
    return `<span style="color:var(--danger, #e5484d)" title="Mazo incompleto">${avail}/${total}</span>`;
  }
  return `${avail}/${total}`;
}

// Inventario: todas las cartas que tienes, de todas las colecciones,
// agrupadas por colección. Solo lectura, sin botones +/- en ningún caso
// (independientemente del rol).
export function inventoryView(sidebarHtml){
  const loadError = loadErrorFor();
  if(loadError){
    return buildLoadErrorShellHtml(sidebarHtml, loadError);
  }
  if(!allCollectionsLoaded()){
    return buildLoadingShellHtml(sidebarHtml, "Cargando inventario…");
  }

  const fullArtChipHtml = `<div class="chip ${state.onlyFullArt ? "active" : ""}" id="fullArtToggle"
    style="${state.onlyFullArt ? `background:var(--v-fullart);` : ""}">Solo FullArt</div>`;

  const availableChipHtml = `<div class="chip ${state.onlyAvailable ? "active" : ""}" id="availableToggle"
    style="${state.onlyAvailable ? `background:var(--electric-blue);` : ""}">Solo disponibles</div>`;

  const q = state.search.trim().toLowerCase();

  const groups = leafCollections().map(meta => {
    let cards = (state.cache[meta.id] || []).filter(card => cardTotal(card) > 0);
    if(state.activeType !== "ALL"){
      cards = cards.filter(card => card.tipo === state.activeType);
    }
    if(state.activePokeType !== "ALL"){
      cards = cards.filter(card => card.tipo !== "Pokémon" || card.energia === state.activePokeType);
    }
    if(state.onlyFullArt){
      cards = cards.filter(card => (card.variantes.fullart || 0) > 0);
    }
    if(state.onlyAvailable){
      cards = cards.filter(card => cardTotal(card) - totalInDecks(inDecksOf(meta.id, card)) > 0);
    }
    if(q){
      cards = cards.filter(card =>
        card.nombre.toLowerCase().includes(q) ||
        card.numero.toLowerCase().includes(q)
      );
    }
    return {meta, cards};
  }).filter(g => g.cards.length > 0);

  const totalCards = groups.reduce((s,g) => s + g.cards.length, 0);
  const totalCopies = groups.reduce((s,g) => s + g.cards.reduce((s2,c) => s2 + cardTotal(c), 0), 0);

  const groupsHtml = groups.length ? groups.map(g => {
    const {title, abbr} = splitCollectionName(g.meta.name);
    const rows = g.cards.map(c => {
      const color = TYPE_COLORS[c.tipo] || "var(--poke)";
      const total = cardTotal(c);
      const used = inDecksOf(g.meta.id, c);
      const usedTotal = totalInDecks(used);
      const variantsHtml = applicableVariants(c, g.meta.gameSetMax).map(v => `
        <div class="variant-badge readonly" style="--variant-color:${v.color}">
          <div class="vrow">
            <span class="vcount">${buildAvailabilityLabel(c.variantes[v.key] || 0, used ? used[v.key] : 0)}</span>
          </div>
          <span class="lbl"><span class="lbl-full">${escapeHtml(v.name)}</span><span class="lbl-short">${escapeHtml(v.short || v.name)}</span></span>
        </div>`).join("");
      return `
      <div class="card-row" style="--type-color:${color}" data-series="${escapeHtml(g.meta.tcgdexSeries)}" data-set="${escapeHtml(g.meta.tcgdexSet)}" data-cardid="${escapeHtml(c.id)}" data-local="${g.meta.localImages ? "1" : ""}">
        <div class="card-main">
          <div class="num-badge">${escapeHtml(c.numero)}</div>
          <div class="card-info">
            <div class="card-name">${escapeHtml(c.nombre)}</div>
            <div class="card-type">${escapeHtml(c.tipo)}</div>
          </div>
          ${buildWishStarHtml(g.meta.id, c.id, false)}
        </div>
        <div class="variants-row">${variantsHtml}</div>
        <div class="total-badge">${buildAvailabilityLabel(total, usedTotal)}<span class="lbl">${usedTotal ? "Disp." : "Total"}</span></div>
      </div>`;
    }).join("");
    return `
    <div class="inventory-group">
      <div class="inventory-group-title">
        <span class="sidebar-dot" style="--item-color:${g.meta.accent}"></span>
        ${escapeHtml(title)}${abbr ? ` <span class="inventory-group-abbr">${escapeHtml(abbr)}</span>` : ""}
      </div>
      <div class="list">${rows}</div>
    </div>`;
  }).join("") : buildEmptySearchHtml();

  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Todas las colecciones</div>
          <h1>Mi <span style="color:var(--electric-blue)">Inventario</span></h1>
        </div>
        <div class="stats">
          ${buildStatPillHtml(totalCards, "Cartas")}
          ${buildStatPillHtml(totalCopies, "Copias")}
        </div>
      </div>

      <div class="sticky-filters">
        ${buildSearchToolbarHtml()}
        <div class="chips">${buildTypeChipsHtml()}</div>
        <div class="chips">${buildEnergyTypeChipsHtml()}</div>
        <div class="chips">${fullArtChipHtml}${availableChipHtml}</div>
      </div>

      ${groupsHtml}`);
}
