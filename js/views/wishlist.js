import { TYPE_COLORS } from "../constants.js";
import { state } from "../state.js";
import { escapeHtml, leafCollections, splitCollectionName, cardTotal } from "../cardUtils.js";
import { allCollectionsLoaded, loadErrorFor } from "../collectionsService.js";
import { isWished } from "../wishlistService.js";
import {
  buildStatPillHtml,
  buildLoadingShellHtml,
  buildLoadErrorShellHtml,
  buildPageHtml
} from "../ui.js";

// ---- Lista de deseos ----
// Las cartas que busca el administrador (cualquier variante). La ven todos
// los usuarios: los viewers (amigos) la consultan para saber qué ofrecerle.
// Solo el admin puede quitar cartas desde aquí; se añaden con la estrella ☆
// de cada carta en las colecciones.

// Si la tabla todavía no existe en Supabase, el error de PostgREST lo dice;
// en ese caso se explica qué hacer en vez de enseñar solo el mensaje técnico.
function missingTableHint(message){
  return /wishlist/i.test(message) && /(does not exist|could not find|schema cache)/i.test(message);
}

export function wishlistView(sidebarHtml){
  const isAdmin = state.user?.role === "admin";
  const loadError = loadErrorFor() || state.loadErrors.wishlist;
  if(loadError){
    const message = missingTableHint(loadError)
      ? `Falta crear la tabla de la lista de deseos en Supabase (archivo supabase-wishlist.sql). Detalle: ${loadError}`
      : loadError;
    return buildLoadErrorShellHtml(sidebarHtml, message);
  }
  if(!allCollectionsLoaded() || state.wishlist === null){
    return buildLoadingShellHtml(sidebarHtml, "Cargando lista de deseos…");
  }

  const groups = leafCollections().map(meta => ({
    meta,
    cards: (state.cache[meta.id] || []).filter(card => isWished(meta.id, card.id))
  })).filter(g => g.cards.length > 0);

  const total = groups.reduce((s, g) => s + g.cards.length, 0);

  const groupsHtml = groups.length ? groups.map(g => {
    const { title, abbr } = splitCollectionName(g.meta.name);
    const rows = g.cards.map(c => {
      const color = TYPE_COLORS[c.tipo] || "var(--poke)";
      const owned = cardTotal(c);
      return `
      <div class="card-row wish-row" style="--type-color:${color}" data-series="${escapeHtml(g.meta.tcgdexSeries)}" data-set="${escapeHtml(g.meta.tcgdexSet)}" data-cardid="${escapeHtml(c.id)}" data-local="${g.meta.localImages ? "1" : ""}">
        <div class="card-main">
          <div class="num-badge">${escapeHtml(c.numero)}</div>
          <div class="card-info">
            <div class="card-name">${escapeHtml(c.nombre)}</div>
            <div class="card-type">${escapeHtml(c.tipo)}</div>
          </div>
        </div>
        <div class="wish-row-owned">${isAdmin
          ? (owned ? `Tienes ${owned} ${owned === 1 ? "copia" : "copias"}` : "No tienes ninguna")
          : (owned ? `Ya tiene ${owned} ${owned === 1 ? "copia" : "copias"}` : "No tiene ninguna")}</div>
        ${isAdmin ? `
        <button type="button" class="wish-btn active" data-wish-toggle="0" data-wish-collection="${escapeHtml(g.meta.id)}" data-wish-id="${escapeHtml(c.id)}" aria-label="Quitar de la lista de deseos" title="Quitar de la lista de deseos">
          <span aria-hidden="true">★</span>
        </button>` : `<span class="wish-mark" aria-hidden="true">★</span>`}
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
  }).join("") : `
    <div class="empty-state">
      <div class="glyph">⭐</div>
      <p>${isAdmin
        ? "Tu lista de deseos está vacía. Márcalas con la estrella ☆ de cada carta en cualquier colección."
        : "La lista de deseos está vacía ahora mismo."}</p>
    </div>`;

  const intro = isAdmin
    ? "Las cartas que buscas. Tus amigos pueden ver esta lista (sin poder cambiarla) para saber qué ofrecerte. Añade cartas con la estrella ☆ en cualquier colección."
    : "Cartas que se buscan. Si tienes alguna, ¡avisa!";

  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">${isAdmin ? "Lo que buscas" : "Lo que se busca"}</div>
          <h1>Lista de <span style="color:#eab308">deseos</span></h1>
        </div>
        <div class="stats">
          ${buildStatPillHtml(total, "Cartas")}
        </div>
      </div>

      <p class="deck-intro">${escapeHtml(intro)}</p>

      ${groupsHtml}`);
}
