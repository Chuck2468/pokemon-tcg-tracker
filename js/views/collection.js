import { state } from "../state.js";
import { escapeHtml, cardTotal, buildProgressHtml } from "../cardUtils.js";
import { computeStats, filteredCards, loadErrorFor } from "../collectionsService.js";
import {
  buildStatPillHtml,
  buildSyncActionsHtml,
  buildStatusChipsHtml,
  buildTypeChipsHtml,
  buildEnergyTypeChipsHtml,
  buildSearchToolbarHtml,
  buildEmptySearchHtml,
  buildEditableCardRowHtml,
  buildLoadingShellHtml,
  buildLoadErrorShellHtml,
  buildPageHtml
} from "../ui.js";

// Editor de stock de una colección: la vista normal (un set, con % de Play
// Set y Master Set) y la de colección compuesta (Black Star Promos).

export function collectionView(sidebarHtml, meta){
  const loadError = loadErrorFor([meta.id]);
  if(loadError){
    return buildLoadErrorShellHtml(sidebarHtml, loadError);
  }
  if(state.cache[meta.id] === undefined){
    return buildLoadingShellHtml(sidebarHtml, "Cargando colección…");
  }

  const juego = computeStats(meta.gameSetMax);
  const maestro = computeStats();
  const list = filteredCards();
  const editable = state.user?.role === "admin";

  const rowsHtml = list.length
    ? list.map(c => buildEditableCardRowHtml(c, meta, editable)).join("")
    : buildEmptySearchHtml();

  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">${escapeHtml(meta.eyebrow)}</div>
          <h1><span style="color:${meta.accent}">${escapeHtml(meta.name)}</span></h1>
          ${buildSyncActionsHtml(meta.id)}
        </div>
        <div class="stats">
          ${buildStatPillHtml(maestro.copies, "Copias")}
          ${buildStatPillHtml(juego.pct + "%", "Play Set")}
          ${buildStatPillHtml(maestro.pct + "%", "Master Set")}
        </div>
      </div>

      <div class="progress-strip">
        <div class="row"><span>Play Set (001–${String(meta.gameSetMax).padStart(3,"0")})</span><span>${juego.owned} de ${juego.total} obtenidas · ${juego.pct}%</span></div>
        <div class="progress-track">${buildProgressHtml(juego.pct)}</div>
      </div>

      <div class="progress-strip">
        <div class="row"><span>Master Set (001–${String(maestro.total).padStart(3,"0")})</span><span>${maestro.owned} de ${maestro.total} obtenidas · ${maestro.pct}%</span></div>
        <div class="progress-track">${buildProgressHtml(maestro.pct)}</div>
      </div>

      <div class="sticky-filters">
        ${buildSearchToolbarHtml()}
        <div class="chips">${buildStatusChipsHtml()}</div>
        <div class="chips">${buildTypeChipsHtml()}</div>
        <div class="chips">${buildEnergyTypeChipsHtml()}</div>
      </div>

      <div class="list">${rowsHtml}</div>`);
}

// Editor de stock para una colección compuesta (p.ej. Black Star Promos):
// como es una agrupación de varias tandas de promos y no un set real, no
// tiene sentido un % de Play Set / Master Set, así que solo se muestran
// totales. Por lo demás es editable igual que una colección normal, pero
// separada visualmente por subcolección (una por temporada).
export function compositeCollectionView(sidebarHtml, meta){
  const subMetas = meta.subcollections;
  const loaded = subMetas.every(s => state.cache[s.id] !== undefined);

  const loadError = loadErrorFor(subMetas.map(s => s.id));
  if(loadError){
    return buildLoadErrorShellHtml(sidebarHtml, loadError);
  }
  if(!loaded){
    return buildLoadingShellHtml(sidebarHtml, "Cargando colección…");
  }

  const editable = state.user?.role === "admin";
  const q = state.search.trim().toLowerCase();

  const groups = subMetas.map(sub => {
    let cards = state.cache[sub.id] || [];
    if(state.activeStatus === "PENDING"){
      cards = cards.filter(c => cardTotal(c) === 0);
    }
    if(state.activeType !== "ALL"){
      cards = cards.filter(c => c.tipo === state.activeType);
    }
    if(state.activePokeType !== "ALL"){
      cards = cards.filter(c => c.tipo !== "Pokémon" || c.energia === state.activePokeType);
    }
    if(q){
      cards = cards.filter(c =>
        c.nombre.toLowerCase().includes(q) ||
        c.numero.toLowerCase().includes(q)
      );
    }
    return {sub, cards};
  });

  const totalCards = groups.reduce((s,g) => s + g.cards.length, 0);
  const totalCopies = groups.reduce((s,g) => s + g.cards.reduce((s2,c) => s2 + cardTotal(c), 0), 0);

  const groupsHtml = groups.map(g => {
    const rows = g.cards.length
      ? g.cards.map(c => buildEditableCardRowHtml(c, g.sub, editable)).join("")
      : buildEmptySearchHtml();

    return `
    <div class="inventory-group">
      <div class="inventory-group-title">
        <span class="sidebar-dot" style="--item-color:${meta.accent}"></span>
        ${escapeHtml(g.sub.name)}
      </div>
      <div class="list">${rows}</div>
    </div>`;
  }).join("");

  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">${escapeHtml(meta.eyebrow)}</div>
          <h1><span style="color:${meta.accent}">${escapeHtml(meta.name)}</span></h1>
          ${buildSyncActionsHtml(meta.id)}
        </div>
        <div class="stats">
          ${buildStatPillHtml(totalCopies, "Copias")}
          ${buildStatPillHtml(totalCards, "Cartas")}
        </div>
      </div>

      <div class="sticky-filters">
        ${buildSearchToolbarHtml()}
        <div class="chips">${buildStatusChipsHtml()}</div>
        <div class="chips">${buildTypeChipsHtml()}</div>
        <div class="chips">${buildEnergyTypeChipsHtml()}</div>
      </div>

      ${groupsHtml}`);
}
