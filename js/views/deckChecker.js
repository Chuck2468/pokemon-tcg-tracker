import { state } from "../state.js";
import { escapeHtml } from "../cardUtils.js";
import { allCollectionsLoaded, loadAllCollections, loadErrorFor } from "../collectionsService.js";
import { checkDeckAgainstInventory } from "../deckChecker.js";
import { buildLoadingShellHtml, buildLoadErrorShellHtml, buildPageHtml, showToast } from "../ui.js";

// Comprobador de Mazos: pegas una lista exportada y dice si tienes stock,
// contando reimpresiones (la lógica está en deckChecker.js; aquí solo se
// pinta el resultado).

const STATUS_ICON = { exact: "✅", reprint: "🔄", partial: "⚠️", missing: "❌", unknown: "❓" };
const STATUS_LABEL = {
  exact: "Tienes la edición pedida",
  reprint: "Tienes suficientes, en otra edición",
  partial: "Incompleta",
  missing: "Sin stock",
  unknown: "No reconocida"
};

function buildSourcesListHtml(label, sources){
  // sources puede ser el desglose por colección ({name, owned}) o por
  // código de carta ({code, owned}) — buildCodeItemHtml decide cuál usar.
  const itemsHtml = sources.map(buildCodeItemHtml).join("");
  return `
    <div class="deck-row-sources">
      <span class="deck-row-sources-label">${label}</span>
      <ul>${itemsHtml}</ul>
    </div>`;
}

function buildCodeItemHtml(s){
  if(s.code) return `<li>${escapeHtml(s.code)} (${s.owned})</li>`;
  return `<li>${escapeHtml(s.name)} (${s.owned})</li>`;
}

function buildDeckCheckResultHtml(result){
  if(!result) return "";

  const counts = result.results.reduce((acc, r) => {
    acc[r.status] = (acc[r.status] || 0) + 1;
    return acc;
  }, {});

  const summaryHtml = `
    <div class="deck-summary">
      <span class="deck-summary-item exact">✅ ${counts.exact || 0}</span>
      <span class="deck-summary-item reprint">🔄 ${counts.reprint || 0}</span>
      <span class="deck-summary-item partial">⚠️ ${counts.partial || 0}</span>
      <span class="deck-summary-item missing">❌ ${counts.missing || 0}</span>
      <span class="deck-summary-item unknown">❓ ${counts.unknown || 0}</span>
    </div>`;

  // Lo que requiere tu atención primero (falta algo, o hay que ir a buscarla
  // a otra colección), luego lo incompleto/sin stock, y lo ya resuelto al
  // final para no tener que desplazarse entre ello.
  const order = { reprint: 0, partial: 1, missing: 2, unknown: 3, exact: 4 };
  const sorted = [...result.results].sort((a, b) => order[a.status] - order[b.status]);

  // El desglose "dónde las tienes" solo aporta algo cuando la respuesta no
  // es obvia: si es la edición exacta pedida (ya sabes dónde está: en la
  // colección que has consultado) o si no tienes ninguna copia, mostrarlo
  // es ruido. Solo se pinta para 🔄 y ⚠️.
  const rowsHtml = sorted.length ? sorted.map(r => {
    let noteHtml = "";
    let sourcesHtml = "";
    if(r.status === "unknown"){
      noteHtml = `<span class="deck-row-note">No está en tus colecciones ni en la base de reimpresiones.</span>`;
    } else if(r.status === "reprint"){
      // Reemplazable: lo que importa es a qué código ir a buscarlas, no en
      // qué colección interna viven ni cuántas hay en cada una.
      sourcesHtml = buildSourcesListHtml("Cógelas de:", r.codeSources);
    } else if(r.status === "partial"){
      noteHtml = `<span class="deck-row-note">Faltan ${r.missing}.</span>`;
      if(r.sources.length){
        sourcesHtml = buildSourcesListHtml("Tienes en:", r.sources);
      }
    }
    return `
    <div class="deck-row deck-row-${r.status}">
      <span class="deck-row-status" title="${STATUS_LABEL[r.status]}">${STATUS_ICON[r.status]}</span>
      <div class="deck-row-body">
        <div class="deck-row-header">
          <span class="deck-row-name">${escapeHtml(r.displayName)}<span class="deck-row-code">[${escapeHtml(r.requestedCode)}]</span></span>
          <span class="deck-row-count">${r.displayOwned} / ${r.needed}</span>
        </div>
        ${noteHtml}
        ${sourcesHtml}
      </div>
    </div>`;
  }).join("") : `
    <div class="empty-state">
      <div class="glyph">🃏</div>
      <p>No se ha reconocido ninguna carta en el texto pegado.</p>
    </div>`;

  const energyNoteHtml = result.skippedEnergy > 0
    ? `<p class="deck-note">${result.skippedEnergy === 1 ? "Se ha omitido 1 línea" : `Se han omitido ${result.skippedEnergy} líneas`} de energía básica (se asume que siempre tienes suficientes).</p>`
    : "";

  const warningsHtml = result.warnings.length ? `
    <div class="deck-warnings">
      <p>No he podido interpretar estas líneas, revísalas a mano:</p>
      <ul>${result.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join("")}</ul>
    </div>` : "";

  return `
    <div class="deck-results">
      ${summaryHtml}
      <div class="deck-rows">${rowsHtml}</div>
      ${energyNoteHtml}
      ${warningsHtml}
    </div>`;
}

export function deckCheckerView(sidebarHtml){
  const loadError = loadErrorFor();
  if(loadError){
    return buildLoadErrorShellHtml(sidebarHtml, loadError);
  }
  if(!allCollectionsLoaded()){
    return buildLoadingShellHtml(sidebarHtml, "Cargando inventario…");
  }

  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Antes de imprimir la lista</div>
          <h1>Comprobador de <span style="color:var(--estadio)">Mazos</span></h1>
        </div>
      </div>

      <p class="deck-intro">Pega aquí la lista exportada desde Pokémon TCG Live o Limitless (formato «cantidad nombre SET número») y te digo si tienes stock suficiente, contando también reimpresiones equivalentes de otras colecciones.</p>

      <div class="deck-textarea-wrap">
        <textarea id="deckListInput" class="deck-textarea" rows="12" placeholder="4 Ultra Ball SVI 196&#10;2 Charizard ex OBF 125&#10;8 Basic {R} Energy SVE 2&#10;...">${escapeHtml(state.deckListText)}</textarea>
        <button type="button" id="deckListClearBtn" class="search-clear textarea-clear" aria-label="Borrar lista" title="Borrar lista" ${state.deckListText ? "" : "hidden"}><i class="ti ti-x" aria-hidden="true"></i></button>
      </div>

      <div class="toolbar">
        <button id="checkDeckBtn" class="sync-btn deck-check-btn">Comprobar mazo</button>
      </div>

      ${buildDeckCheckResultHtml(state.deckCheckResult)}`);
}

// Botón "Comprobar mazo". `render` se recibe como parámetro (en vez de
// importarlo de app.js) para que las vistas no dependan de app.js.
export function attachDeckCheckerEvents(render){
  const checkDeckBtn = document.getElementById("checkDeckBtn");
  if(!checkDeckBtn) return;

  // × de la lista: solo se ve si hay texto. Al pulsarla se borra la lista
  // y el resultado de la última comprobación, para empezar de cero.
  const textarea = document.getElementById("deckListInput");
  const clearBtn = document.getElementById("deckListClearBtn");
  if(textarea && clearBtn){
    textarea.addEventListener("input", () => {
      clearBtn.hidden = textarea.value.length === 0;
    });
    clearBtn.addEventListener("click", () => {
      state.deckListText = "";
      state.deckCheckResult = null;
      render();
      const el = document.getElementById("deckListInput");
      if(el) el.focus();
    });
  }

  checkDeckBtn.addEventListener("click", async () => {
    const textarea = document.getElementById("deckListInput");
    state.deckListText = textarea ? textarea.value : state.deckListText;

    checkDeckBtn.disabled = true;
    checkDeckBtn.textContent = "Comprobando…";
    try {
      if(!allCollectionsLoaded()){
        await loadAllCollections();
      }
      state.deckCheckResult = await checkDeckAgainstInventory(state.deckListText, state.cache);
    } catch (error) {
      console.error(error);
      showToast(`No se ha podido comprobar el mazo: ${error.message || "error desconocido"}.`, { type: "error", duration: 8000 });
    } finally {
      checkDeckBtn.disabled = false;
      checkDeckBtn.textContent = "Comprobar mazo";
    }
    render();
  });
}
