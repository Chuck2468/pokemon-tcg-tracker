import { COLLECTIONS } from "../data/collections.js";
import { escapeHtml, leafCollections } from "../cardUtils.js";
import { loadReprintGroups } from "../reprintIndex.js";
import { buildPageHtml, showToast } from "../ui.js";

// ---- Nuevo set (solo admin) ----
// Genera el archivo js/data/<set>.js de una colección a partir de TCGdex
// (en español), para no tener que escribirlo a mano. La app NO puede
// escribir en el proyecto: genera los archivos y tú los descargas y los
// copias a js/data/.
//
// Dos modos:
//   * Set nuevo: genera <id>.js y una versión de collections.js con el set
//     ya añadido (al principio de la lista).
//   * Las energías no se registran: nunca se añaden. Las que ya hubiera en
//     un set existente se conservan tal cual.
//   * Set que ya está en la app: genera el mismo <id>.js con las cartas que
//     falten AÑADIDAS. Las cartas que ya estaban no se tocan (ni su
//     reprintGroup, ni su energia, ni nada).
//
// Reimpresiones (reprintGroup):
//   * reprint-groups.json NO se toca nunca: es tuyo.
//   * Pokémon: siempre 0. Puede haber varias cartas con el mismo nombre en
//     una colección y solo algunas ser reimpresiones, así que se asignan a
//     mano.
//   * Resto (Objeto, Herramienta, Estadio, Partidario, Energía): el nombre
//     es único por reglas del juego, así que si ese nombre exacto ya tiene
//     grupo en tus sets (o en reprint-groups.json), se pone ese grupo.

const API = "https://api.tcgdex.net/v2/es";
const CONCURRENCY = 8;

// TCGdex (en español) usa nombres de tipo algo distintos a los de la app.
const TYPE_MAP = { "Rayo": "Eléctrico", "Metálica": "Acero", "Oscura": "Siniestro", "Incolora": "Normal" };
const APP_TYPES = ["Objeto", "Herramienta", "Estadio", "Partidario"];
// Nombre de las energías básicas tal como ya están en tus sets
// ("Energía Básica Rayo", "Energía Básica Psíquica"...). TCGdex a veces las
// trae a medio traducir ("Energía Fighting Básica").
const BASIC_ENERGY_NAME = { "Psíquico": "Psíquica" };
// En las energías especiales TCGdex deja el tipo en inglés dentro del
// nombre ("Energía Water Burbujeante"); en tus sets va sin él
// ("Energía Burbujeante").
const ENGLISH_ENERGY_WORDS = /\s+(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy|Dragon|Colorless)\b/g;

// Estado de la pantalla. Vive en el módulo (no en `state`) para sobrevivir
// a los repintados generales de la app.
const gen = {
  series: null,        // [{id, name}] o null si aún no se han pedido
  seriesRequested: false,
  seriesId: "",
  sets: null,          // sets de la serie elegida
  setId: "",
  loading: false,
  progress: "",
  error: "",
  result: null         // ver loadSet()
};

// Filas que entran en el archivo: todas menos las energías, que no se
// registran. Se conserva el índice original de cada fila para los campos
// editables de la tabla.
function visibleRows(){
  return gen.result.rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.card.tipo !== "Energía");
}

// ---------- utilidades ----------

function pad3(value){
  const s = String(value);
  return /^\d+$/.test(s) ? s.padStart(3, "0") : s;
}

function normName(text){
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

async function getJson(url){
  const res = await fetch(url);
  if(!res.ok) throw new Error(`TCGdex respondió ${res.status} (${url})`);
  return res.json();
}

// Pide muchas URLs con un máximo de peticiones a la vez, avisando del avance.
async function fetchAll(urls, onProgress){
  const out = new Array(urls.length);
  let next = 0, done = 0;
  async function worker(){
    while(next < urls.length){
      const i = next++;
      try { out[i] = await getJson(urls[i]); } catch (error) { out[i] = { __error: error.message }; }
      done++;
      onProgress(done, urls.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
  return out;
}

function existingLeafFor(tcgdexSet){
  return leafCollections().find(m => m.tcgdexSet === tcgdexSet) || null;
}

// Índice nombre -> reprintGroup para cartas que NO son Pokémon: primero lo
// que ya tienes en tus sets, y si no, los grupos sin códigos de
// reprint-groups.json (los de entrenadores/energías, por nombre).
async function buildTrainerGroupIndex(){
  const index = new Map();
  for(const meta of leafCollections()){
    for(const c of meta.seed){
      if(c.tipo !== "Pokémon" && c.reprintGroup){
        const k = `${c.tipo}|${normName(c.nombre)}`;
        if(!index.has(k)) index.set(k, c.reprintGroup);
      }
    }
  }
  try {
    for(const g of await loadReprintGroups()){
      if(!g.reprints && g.nombre && g.tipo){
        const k = `${g.tipo}|${normName(g.nombre)}`;
        if(!index.has(k)) index.set(k, g.reprintGroup);
      }
    }
  } catch (error) {
    console.warn("Sin reprint-groups.json para sugerir grupos:", error);
  }
  return index;
}

// Convierte una carta de TCGdex al formato de tus archivos de set.
function toAppCard(detail, brief, setCode, official, isPromo, groupIndex){
  const warnings = [];
  let tipo = "";
  let energia = "NA";
  let nombre = (detail && detail.name) || brief.name || "";

  const category = detail && detail.category;
  if(category === "Pokémon"){
    tipo = "Pokémon";
    const t = detail.types && detail.types[0];
    if(t) energia = TYPE_MAP[t] || t;
    else warnings.push("TCGdex no indica su tipo elemental");
  } else if(category === "Entrenador"){
    if(APP_TYPES.includes(detail.trainerType)) tipo = detail.trainerType;
    else warnings.push(`Tipo de entrenador desconocido (${detail.trainerType || "vacío"})`);
  } else if(category === "Energía"){
    tipo = "Energía";
    const t = detail.types && detail.types[0];
    if(detail.energyType === "Básico" && t){
      nombre = `Energía Básica ${BASIC_ENERGY_NAME[t] || t}`;
    } else {
      nombre = nombre.replace(ENGLISH_ENERGY_WORDS, "").replace(/\s{2,}/g, " ").trim();
    }
  } else {
    warnings.push(detail && detail.__error ? "No se pudo leer de TCGdex" : "TCGdex no indica su categoría");
  }

  let reprintGroup = 0;
  let autoGroup = false;
  if(tipo && tipo !== "Pokémon"){
    const g = groupIndex.get(`${tipo}|${normName(nombre)}`);
    if(g){ reprintGroup = g; autoGroup = true; }
  }

  const id = pad3(brief.localId);
  return {
    // Número con total ("045/103") y sin él ("045", promos): se elige al
    // descargar, según el set tenga Play Set o no.
    numeroFull: official ? `${id}/${pad3(official)}` : id,
    numeroShort: id,
    card: {
      id,
      nombre,
      tipo,
      numero: isPromo || !official ? id : `${id}/${pad3(official)}`,
      set: setCode,
      reprintGroup,
      energia,
      variantes: { normal: 0, reverse: 0, holo: 0, fullart: 0 }
    },
    autoGroup,
    warnings
  };
}

function compareIds(a, b){
  const na = parseInt(a.id, 10), nb = parseInt(b.id, 10);
  if(!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  return String(a.id).localeCompare(String(b.id));
}

// Una carta por línea, con el mismo formato que tus archivos actuales.
function serializeValue(value){
  if(value && typeof value === "object"){
    return `{ ${Object.entries(value).map(([k, v]) => `${k}: ${serializeValue(v)}`).join(", ")} }`;
  }
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

function buildSetFile(cards){
  return `export default [\n${cards.map(c => `  ${serializeValue(c)}`).join(",\n")}\n];`;
}

function buildCollectionEntry(info){
  return `  {
    id: "${info.id}",
    name: ${JSON.stringify(info.name)},
    eyebrow: ${JSON.stringify(info.eyebrow)},
    storageKey: "${info.id}-collection",
    gameSetMax: ${info.gameSetMax === null ? "null" : info.gameSetMax},
    tcgdexSeries: "${info.tcgdexSeries}",
    tcgdexSet: "${info.tcgdexSet}",
    localImages: false,
    accent: "var(--poke)",
    seed: ${info.id},
  },
`;
}

// collections.js con el set nuevo: import tras el último import, y la
// entrada al principio de COLLECTIONS (sale la primera de su era).
async function buildCollectionsFile(info){
  const url = new URL("../data/collections.js", import.meta.url);
  const res = await fetch(url, { cache: "no-store" });
  if(!res.ok) throw new Error(`No se pudo leer collections.js (${res.status})`);
  const text = await res.text();
  const lines = text.split("\n");
  let lastImport = -1;
  lines.forEach((l, i) => { if(/^import\s.+from\s+["']\.\/.+\.js["'];?\s*$/.test(l)) lastImport = i; });
  if(lastImport < 0) throw new Error("No encuentro los import en collections.js");
  lines.splice(lastImport + 1, 0, `import ${info.id} from "./${info.id}.js";`);
  const patched = lines.join("\n");
  const marker = "export const COLLECTIONS = [\n";
  const at = patched.indexOf(marker);
  if(at < 0) throw new Error("No encuentro «export const COLLECTIONS = [» en collections.js");
  return patched.slice(0, at + marker.length) + buildCollectionEntry(info) + patched.slice(at + marker.length);
}

function downloadText(filename, content){
  const blob = new Blob([content], { type: "text/javascript;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- carga desde TCGdex ----------

async function loadSeries(render){
  gen.error = "";
  try {
    const list = await getJson(`${API}/series`);
    gen.series = list.slice().reverse(); // las más recientes primero
    if(!gen.seriesId && gen.series.length) gen.seriesId = gen.series[0].id;
    await loadSets(render);
  } catch (error) {
    gen.series = [];
    gen.error = `No se ha podido conectar con TCGdex: ${error.message}`;
    render();
  }
}

async function loadSets(render){
  gen.sets = null;
  gen.setId = "";
  render();
  try {
    const serie = await getJson(`${API}/series/${gen.seriesId}`);
    gen.sets = (serie.sets || []).slice().reverse();
    if(gen.sets.length) gen.setId = gen.sets[0].id;
  } catch (error) {
    gen.sets = [];
    gen.error = `No se han podido leer los sets: ${error.message}`;
  }
  render();
}

async function loadSet(render, onProgress){
  gen.loading = true;
  gen.error = "";
  gen.result = null;
  gen.progress = "Leyendo el set…";
  render();
  try {
    const set = await getJson(`${API}/sets/${gen.setId}`);
    if(!set.cards || !set.cards.length) throw new Error("TCGdex no tiene cartas de este set en español todavía.");
    const existing = existingLeafFor(set.id);
    const existingIds = new Set(existing ? existing.seed.map(c => pad3(c.id)) : []);
    const pending = set.cards.filter(b => !existingIds.has(pad3(b.localId)));

    const setCode = (existing && existing.seed[0] && existing.seed[0].set) || (set.abbreviation && set.abbreviation.official) || set.id.toUpperCase();
    // Número tras la barra ("045/103"). En un set que ya tienes se usa el
    // que ya llevan tus cartas (p.ej. DLR usa /076 aunque TCGdex diga 103).
    const ownDenominator = existing && existing.seed.map(c => String(c.numero).split("/")[1]).find(Boolean);
    const official = ownDenominator || (set.cardCount && set.cardCount.official);
    const isPromo = existing ? existing.gameSetMax === null : /promo/i.test(set.name || "");

    const groupIndex = await buildTrainerGroupIndex();
    const details = await fetchAll(pending.map(b => `${API}/cards/${encodeURIComponent(b.id)}`), onProgress);
    const rows = pending.map((b, i) => toAppCard(details[i], b, setCode, official, isPromo, groupIndex)).sort((x, y) => compareIds(x.card, y.card));

    const id = existing ? existing.id : setCode.toLowerCase().replace(/[^a-z0-9]/g, "");
    gen.result = {
      tcgdexSet: set.id,
      tcgdexSeries: (set.serie && set.serie.id) || gen.seriesId,
      setName: set.name,
      setCode,
      totalInTcgdex: set.cards.length,
      existing,
      rows,
      info: existing ? null : {
        id: /^[a-z]/.test(id) ? id : `s${id}`,
        name: `${set.name} [${setCode}]`,
        eyebrow: `Set ${setCode} · Trainer Box`,
        gameSetMax: isPromo ? null : ((set.cardCount && set.cardCount.official) || null),
        denominator: official ? pad3(official) : "",
        tcgdexSeries: (set.serie && set.serie.id) || gen.seriesId,
        tcgdexSet: set.id
      }
    };
  } catch (error) {
    gen.error = error.message;
  } finally {
    gen.loading = false;
    gen.progress = "";
    render();
  }
}

// ---------- vista ----------

function buildPickerHtml(){
  if(gen.series === null){
    return `<div class="pack-hint">Conectando con TCGdex…</div>`;
  }
  const seriesOptions = gen.series.map(s => `<option value="${escapeHtml(s.id)}" ${s.id === gen.seriesId ? "selected" : ""}>${escapeHtml(s.name)}</option>`).join("");
  const setOptions = (gen.sets || []).map(s => {
    const have = existingLeafFor(s.id);
    return `<option value="${escapeHtml(s.id)}" ${s.id === gen.setId ? "selected" : ""}>${escapeHtml(s.name)}${have ? " · ya en la app" : ""}</option>`;
  }).join("");
  return `
    <div class="setgen-pickers">
      <div>
        <label class="pack-label" for="setgenSerie">Serie</label>
        <select id="setgenSerie" class="pack-select" ${gen.loading ? "disabled" : ""}>${seriesOptions}</select>
      </div>
      <div>
        <label class="pack-label" for="setgenSet">Set</label>
        <select id="setgenSet" class="pack-select" ${gen.loading || !gen.sets ? "disabled" : ""}>${gen.sets ? setOptions : `<option>Cargando…</option>`}</select>
      </div>
    </div>
    <button type="button" class="sync-btn" id="setgenLoadBtn" ${gen.loading || !gen.setId ? "disabled" : ""}>
      <i class="ti ti-download" aria-hidden="true"></i> ${gen.loading ? "Leyendo cartas…" : "Leer cartas de TCGdex"}
    </button>
    <div id="setgenProgress" class="pack-msg">${escapeHtml(gen.progress)}</div>`;
}

function buildResultHtml(){
  const r = gen.result;
  if(!r) return "";
  const visible = visibleRows();
  const rows = visible.map(v => v.row);
  const autoCount = rows.filter(x => x.autoGroup).length;
  const warnCount = rows.filter(x => x.warnings.length || !x.card.tipo).length;

  if(r.existing && !rows.length){
    return `
      <div class="pack-panel">
        <div class="backup-section-title"><i class="ti ti-circle-check" aria-hidden="true"></i> ${escapeHtml(r.existing.name)} está completo</div>
        <p class="deck-intro">Tienes todas las cartas que TCGdex conoce de este set (sin contar energías). No hay nada que añadir.</p>
      </div>`;
  }

  const head = r.existing
    ? `<p class="deck-intro"><strong>${escapeHtml(r.existing.name)}</strong> ya está en la app. Se añadirán las <strong>${rows.length}</strong> cartas que faltan; las ${r.existing.seed.length} que ya tienes no se tocan.</p>`
    : `
      <p class="deck-intro">Set nuevo: <strong>${rows.length}</strong> cartas. Revisa estos datos antes de descargar.</p>
      <div class="setgen-fields">
        <div>
          <label class="pack-label" for="setgenId">Código interno</label>
          <input id="setgenId" class="setgen-input" value="${escapeHtml(r.info.id)}" maxlength="12" autocomplete="off">
          <div class="setgen-help">Nombre del archivo (${escapeHtml(r.info.id)}.js). Minúsculas y números, empezando por letra.</div>
        </div>
        <div>
          <label class="pack-label" for="setgenName">Nombre en el menú</label>
          <input id="setgenName" class="setgen-input" value="${escapeHtml(r.info.name)}" maxlength="60" autocomplete="off">
        </div>
        <div>
          <label class="pack-label" for="setgenMax">Play Set hasta la carta</label>
          <input id="setgenMax" class="setgen-input" inputmode="numeric" value="${r.info.gameSetMax === null ? "" : r.info.gameSetMax}" autocomplete="off">
          <div class="setgen-help">Las de número mayor serán solo FullArt. Vacío = promos (las 4 variantes).</div>
        </div>
        <div>
          <label class="pack-label" for="setgenDen">Número tras la barra</label>
          <input id="setgenDen" class="setgen-input" inputmode="numeric" value="${escapeHtml(r.info.denominator)}" autocomplete="off">
          <div class="setgen-help">El que viene impreso en las cartas: 045/<strong>${escapeHtml(r.info.denominator || "103")}</strong>.</div>
        </div>
      </div>`;

  const rowsHtml = visible.map(({ row: x, index: i }) => {
    const c = x.card;
    const tipoHtml = c.tipo
      ? escapeHtml(c.tipo)
      : `<select class="setgen-tipo" data-setgen-tipo="${i}"><option value="">¿Tipo?</option>${["Pokémon", ...APP_TYPES].map(t => `<option>${t}</option>`).join("")}</select>`;
    const groupHtml = c.tipo === "Pokémon"
      ? `<span class="setgen-muted">0 · a mano</span>`
      : (x.autoGroup ? `<span class="setgen-auto" title="Mismo nombre que una carta ya agrupada">${c.reprintGroup}</span>` : `<span class="setgen-muted">0</span>`);
    return `
      <tr class="${x.warnings.length || !c.tipo ? "has-warning" : ""}">
        <td class="setgen-num">${escapeHtml(c.numero)}</td>
        <td><input class="setgen-name" data-setgen-name="${i}" value="${escapeHtml(c.nombre)}" aria-label="Nombre de la carta ${escapeHtml(c.id)}"></td>
        <td>${tipoHtml}</td>
        <td>${c.tipo === "Pokémon" ? escapeHtml(c.energia) : `<span class="setgen-muted">—</span>`}</td>
        <td>${groupHtml}</td>
        <td class="setgen-warn">${x.warnings.map(escapeHtml).join("<br>")}</td>
      </tr>`;
  }).join("");

  const fileName = `${r.existing ? r.existing.id : r.info.id}.js`;
  return `
    <div class="pack-panel">
      <div class="backup-section-title"><i class="ti ti-list-check" aria-hidden="true"></i> ${escapeHtml(r.setName)} [${escapeHtml(r.setCode)}]</div>
      ${head}
      <div class="setgen-summary">
        <span>${rows.length} ${r.existing ? "nuevas" : "cartas"}</span>
        <span class="setgen-auto">${autoCount} reprint automático${autoCount === 1 ? "" : "s"}</span>
        ${warnCount ? `<span class="setgen-badwarn">${warnCount} para revisar</span>` : ""}
      </div>
      <p class="setgen-help">Las energías no se incluyen. Puedes corregir los nombres aquí antes de descargar. Los Pokémon salen con reprintGroup 0: si alguno es reimpresión, ponlo a mano en el archivo.</p>
      <div class="setgen-table-wrap">
        <table class="setgen-table">
          <thead><tr><th>Nº</th><th>Nombre</th><th>Tipo</th><th>Elemento</th><th>Reprint</th><th>Aviso</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>

    <div class="pack-panel">
      <div class="backup-section-title"><i class="ti ti-file-download" aria-hidden="true"></i> Descargar</div>
      <div class="backup-actions">
        <button type="button" class="sync-btn" id="setgenDownloadSet"><i class="ti ti-file-code" aria-hidden="true"></i> Descargar ${escapeHtml(fileName)}</button>
        ${r.existing ? "" : `<button type="button" class="sync-btn" id="setgenDownloadCollections"><i class="ti ti-file-code" aria-hidden="true"></i> Descargar collections.js</button>`}
      </div>
      <ol class="setgen-steps">
        ${r.existing
          ? `<li>Sustituye <code>js/data/${escapeHtml(fileName)}</code> en el proyecto por el descargado.</li>`
          : `<li>Copia <code>${escapeHtml(fileName)}</code> a <code>js/data/</code>.</li>
             <li>Sustituye <code>js/data/collections.js</code> por el descargado (es el tuyo con el set nuevo añadido al principio).</li>`}
        <li>Si alguna carta es una reimpresión de Pokémon, pon su <code>reprintGroup</code> a mano.</li>
        <li>Sube los cambios y recarga la app.</li>
      </ol>
    </div>`;
}

export function setGeneratorView(sidebarHtml){
  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Solo administrador</div>
          <h1>Nuevo <span style="color:var(--estadio)">set</span></h1>
        </div>
      </div>

      <div id="setgenView"></div>
      <p class="deck-intro">Crea el archivo de un set a partir de TCGdex, o añade las cartas que le falten a uno que ya tienes. La app no puede cambiar el proyecto por sí sola: te da los archivos para que los copies tú. <code>reprint-groups.json</code> no se toca nunca.</p>

      <div class="pack-panel">
        ${buildPickerHtml()}
        ${gen.error ? `<div class="pack-hint pack-hint-error">${escapeHtml(gen.error)}</div>` : ""}
      </div>

      ${buildResultHtml()}`);
}

// ---------- eventos ----------

function readInfoFields(){
  const r = gen.result;
  if(!r || r.existing) return null;
  const id = (document.getElementById("setgenId")?.value || "").trim();
  const name = (document.getElementById("setgenName")?.value || "").trim();
  const maxText = (document.getElementById("setgenMax")?.value || "").trim();
  if(!/^[a-z][a-z0-9]*$/.test(id)) throw new Error("El código interno solo puede tener minúsculas y números, y debe empezar por letra.");
  if(COLLECTIONS.some(c => c.id === id) || leafCollections().some(c => c.id === id)) throw new Error(`Ya hay una colección con el código «${id}».`);
  if(!name) throw new Error("Escribe el nombre que saldrá en el menú.");
  if(maxText && !/^\d+$/.test(maxText)) throw new Error("«Play Set hasta» debe ser un número o quedar vacío.");
  const denText = (document.getElementById("setgenDen")?.value || "").trim();
  if(maxText && !/^\d+$/.test(denText)) throw new Error("«Número tras la barra» debe ser un número.");
  r.info.denominator = denText;
  r.info.id = id;
  r.info.name = name;
  r.info.gameSetMax = maxText ? parseInt(maxText, 10) : null;
  return r.info;
}

function finalCards(){
  const r = gen.result;
  const chosen = visibleRows().map(v => v.row);
  const missingTipo = chosen.filter(x => !x.card.tipo);
  if(missingTipo.length) throw new Error(`Falta el tipo de ${missingTipo.length} carta(s): elígelo en la tabla (en rojo).`);
  const promo = r.existing ? r.existing.gameSetMax === null : r.info.gameSetMax === null;
  const den = r.existing ? null : r.info.denominator;
  const newCards = chosen.map(x => ({
    ...x.card,
    numero: promo ? x.numeroShort : (den ? `${x.numeroShort}/${pad3(den)}` : x.numeroFull)
  }));
  if(!r.existing) return newCards;
  return [...r.existing.seed.map(c => ({ ...c })), ...newCards].sort(compareIds);
}

export function attachSetGeneratorEvents(render){
  if(!document.getElementById("setgenView")) return;
  const serie = document.getElementById("setgenSerie");
  const loadBtn = document.getElementById("setgenLoadBtn");

  // Primera visita: pedir la lista de series a TCGdex.
  if(!gen.seriesRequested){
    gen.seriesRequested = true;
    loadSeries(render);
    return;
  }

  if(serie){
    serie.addEventListener("change", () => {
      gen.seriesId = serie.value;
      gen.result = null;
      loadSets(render);
    });
  }
  const setSel = document.getElementById("setgenSet");
  if(setSel){
    setSel.addEventListener("change", () => { gen.setId = setSel.value; gen.result = null; render(); });
  }
  if(loadBtn){
    loadBtn.addEventListener("click", () => {
      loadSet(render, (done, total) => {
        gen.progress = `Leyendo cartas… ${done} de ${total}`;
        const el = document.getElementById("setgenProgress");
        if(el) el.textContent = gen.progress;
      });
    });
  }

  document.querySelectorAll("[data-setgen-name]").forEach(input => {
    input.addEventListener("input", () => {
      gen.result.rows[Number(input.dataset.setgenName)].card.nombre = input.value;
    });
  });
  document.querySelectorAll("[data-setgen-tipo]").forEach(sel => {
    sel.addEventListener("change", () => {
      const row = gen.result.rows[Number(sel.dataset.setgenTipo)];
      row.card.tipo = sel.value;
      if(sel.value && sel.value !== "Pokémon") row.card.energia = "NA";
    });
  });
  // Los campos del set nuevo se guardan al escribir, para que un repintado
  // no los devuelva a su valor inicial.
  [["setgenId", "id"], ["setgenName", "name"]].forEach(([elId, key]) => {
    const el = document.getElementById(elId);
    if(el) el.addEventListener("input", () => { gen.result.info[key] = el.value.trim(); });
  });
  const denEl = document.getElementById("setgenDen");
  if(denEl) denEl.addEventListener("input", () => { gen.result.info.denominator = denEl.value.trim(); });
  const maxEl = document.getElementById("setgenMax");
  if(maxEl) maxEl.addEventListener("input", () => {
    const v = maxEl.value.trim();
    gen.result.info.gameSetMax = /^\d+$/.test(v) ? parseInt(v, 10) : null;
  });

  const dlSet = document.getElementById("setgenDownloadSet");
  if(dlSet){
    dlSet.addEventListener("click", () => {
      try {
        const info = readInfoFields();
        const r = gen.result;
        const file = `${r.existing ? r.existing.id : info.id}.js`;
        downloadText(file, buildSetFile(finalCards()));
        showToast(`${file} descargado.`, { type: "info" });
      } catch (error) {
        showToast(error.message, { type: "error", duration: 8000 });
      }
    });
  }
  const dlCollections = document.getElementById("setgenDownloadCollections");
  if(dlCollections){
    dlCollections.addEventListener("click", async () => {
      try {
        const info = readInfoFields();
        finalCards(); // valida tipos antes de dar el archivo
        downloadText("collections.js", await buildCollectionsFile(info));
        showToast("collections.js descargado.", { type: "info" });
      } catch (error) {
        showToast(error.message, { type: "error", duration: 8000 });
      }
    });
  }
}
