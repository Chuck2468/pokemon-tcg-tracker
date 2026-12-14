import { escapeHtml, leafCollections, findLeafMeta } from "../cardUtils.js";
import { leafCollectionGroups } from "../collectionGroups.js";
import { openCardImage } from "../imageModal.js";
import { buildPageHtml, showToast } from "../ui.js";

// ---- Reprints (solo admin) ----
// Ayuda a mantener los grupos de reimpresiones (reprintGroup) cuando entran
// cartas nuevas. La app NO puede escribir en el proyecto: prepara los
// archivos (reprint-groups.json y los sets que cambien) y tú los descargas.
//
//   * Pokémon sin grupo: puede haber varias cartas con el mismo nombre y
//     que solo algunas sean la misma carta, así que decides TÚ. Para cada
//     una se enseñan las cartas con el mismo nombre de todas tus
//     colecciones (pulsa un código para ver la imagen) y eliges: no es
//     reimpresión / igual que un grupo existente / grupo nuevo con otras.
//   * Entrenadores sin grupo (Objeto, Partidario, Estadio, Herramienta): el
//     nombre es único por reglas del juego, así que se propone el grupo
//     automáticamente (uno existente con ese nombre, o uno nuevo en su
//     rango). Solo hay que confirmarlo.
//   * Energías: no se registran, se ignoran.
//
// Los archivos se editan "a mano": solo cambian las líneas necesarias; el
// resto queda idéntico, byte a byte.

// Rango de ids de grupo por tipo de carta (el primer id de cada rango).
const RANGES = { "Pokémon": 10000, "Objeto": 20000, "Partidario": 30000, "Estadio": 40000, "Herramienta": 50000 };
const TRAINER_TYPES = ["Objeto", "Partidario", "Estadio", "Herramienta"];

const rp = {
  collectionId: null,
  groups: null,        // reprint-groups.json ya leído (array) o null
  rawJson: "",         // su texto original, para editarlo sin reformatearlo
  error: "",
  decisions: {},       // clave de carta -> { mode: "none"|"group"|"new", group, with: [claves] }
  trainerSkip: {},     // clave de carta -> true si NO se quiere aplicar
  plan: null           // resultado de computePlan()
};

// ---------- utilidades ----------

function pad3(value){
  const s = String(value);
  return /^\d+$/.test(s) ? s.padStart(3, "0") : s;
}
function normName(text){
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
function keyOf(collectionId, card){ return `${collectionId}|${card.id}`; }
function codeOf(card){ return `${card.set} ${pad3(card.id)}`; }

function allCards(){
  const out = [];
  for(const meta of leafCollections()){
    for(const card of meta.seed) out.push({ key: keyOf(meta.id, card), meta, card });
  }
  return out;
}

function groupById(id){
  return rp.groups.find(g => g.reprintGroup === id) || null;
}

// Siguiente id libre de un rango (el último + 1), contando también los que
// este mismo plan ya ha reservado.
function nextIds(){
  const next = {};
  for(const [tipo, start] of Object.entries(RANGES)){
    const used = rp.groups.map(g => g.reprintGroup).filter(id => id >= start && id < start + 10000);
    next[tipo] = (used.length ? Math.max(...used) : start - 1) + 1;
  }
  return next;
}

async function loadGroups(render){
  try {
    const url = new URL("../data/reprint-groups.json", import.meta.url);
    const res = await fetch(url, { cache: "no-store" });
    if(!res.ok) throw new Error(`No se pudo leer reprint-groups.json (${res.status})`);
    rp.rawJson = await res.text();
    rp.groups = JSON.parse(rp.rawJson);
  } catch (error) {
    rp.groups = [];
    rp.error = error.message;
  }
  render();
}

// ---------- análisis ----------

// Pokémon del set elegido sin grupo, cada uno con sus candidatos (mismo
// nombre en cualquier colección) separados en grupos existentes y cartas
// sueltas (también sin grupo).
function pendingPokemon(){
  const meta = findLeafMeta(rp.collectionId);
  if(!meta) return { rows: [], noMatch: 0 };
  const cards = allCards().filter(x => x.card.tipo === "Pokémon");
  const byName = new Map();
  for(const x of cards){
    const n = normName(x.card.nombre);
    if(!byName.has(n)) byName.set(n, []);
    byName.get(n).push(x);
  }
  const rows = [];
  let noMatch = 0;
  for(const card of meta.seed){
    if(card.tipo !== "Pokémon" || card.reprintGroup) continue;
    const key = keyOf(meta.id, card);
    const others = (byName.get(normName(card.nombre)) || []).filter(x => x.key !== key);
    if(!others.length){ noMatch++; continue; }
    const groupIds = [...new Set(others.filter(x => x.card.reprintGroup).map(x => x.card.reprintGroup))];
    rows.push({
      key, meta, card,
      groups: groupIds.map(id => ({ id, codes: (groupById(id)?.reprints) || others.filter(x => x.card.reprintGroup === id).map(x => codeOf(x.card)) })),
      loose: others.filter(x => !x.card.reprintGroup)
    });
  }
  return { rows, noMatch };
}

// Entrenadores del set elegido sin grupo, con su propuesta automática.
function pendingTrainers(next){
  const meta = findLeafMeta(rp.collectionId);
  if(!meta) return [];
  const all = allCards();
  const proposals = [];
  const newByName = new Map(); // "tipo|nombre" -> id reservado para un grupo nuevo
  for(const card of meta.seed){
    if(!TRAINER_TYPES.includes(card.tipo) || card.reprintGroup) continue;
    const k = `${card.tipo}|${normName(card.nombre)}`;
    const existingCard = all.find(x => x.card.reprintGroup && x.card.tipo === card.tipo && normName(x.card.nombre) === normName(card.nombre));
    const existingJson = rp.groups.find(g => !g.reprints && g.tipo === card.tipo && normName(g.nombre) === normName(card.nombre));
    let group, isNew = false;
    if(existingCard) group = existingCard.card.reprintGroup;
    else if(existingJson) group = existingJson.reprintGroup;
    else if(newByName.has(k)) { group = newByName.get(k); isNew = true; }
    else { group = next[card.tipo]++; newByName.set(k, group); isNew = true; }
    // Mismo nombre y sin grupo en otras colecciones: van al mismo grupo.
    const alsoKeys = all.filter(x => x.meta.id !== meta.id && !x.card.reprintGroup && x.card.tipo === card.tipo && normName(x.card.nombre) === normName(card.nombre));
    proposals.push({ key: keyOf(meta.id, card), meta, card, group, isNew, also: alsoKeys });
  }
  return proposals;
}

// Junta todas las decisiones en un plan: qué carta recibe qué grupo, qué
// grupos nuevos se crean y a qué grupos existentes se añaden códigos.
// Las decisiones se combinan como "uniones": si A va con B y B con C, los
// tres acaban en el mismo grupo.
function computePlan(pending, trainers){
  const next = nextIds();
  const cardsByKey = new Map(allCards().map(x => [x.key, x]));
  const parent = new Map();
  const find = k => { while(parent.get(k) !== k){ parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const add = k => { if(!parent.has(k)) parent.set(k, k); };
  const union = (a, b) => { add(a); add(b); parent.set(find(a), find(b)); };
  const fixedGroup = new Map(); // clave -> grupo existente

  for(const row of pending.rows){
    const d = rp.decisions[row.key];
    if(!d || d.mode === "none") continue;
    add(row.key);
    if(d.mode === "group"){ fixedGroup.set(row.key, d.group); }
    if(d.mode === "new"){ (d.with || []).forEach(k => union(row.key, k)); }
  }

  // Componentes: o se unen a un grupo existente, o crean uno nuevo.
  const comps = new Map();
  for(const k of parent.keys()){
    const r = find(k);
    if(!comps.has(r)) comps.set(r, []);
    comps.get(r).push(k);
  }
  const assign = new Map();         // clave -> grupo
  const newGroups = [];             // {id, kind:"pokemon"|"trainer", name, tipo, codes}
  const appendTo = new Map();       // grupo existente -> [códigos a añadir]
  const conflicts = [];
  for(const keys of comps.values()){
    const fixed = [...new Set(keys.map(k => fixedGroup.get(k)).filter(Boolean))];
    if(fixed.length > 1){
      conflicts.push(`${keys.map(k => codeOf(cardsByKey.get(k).card)).join(", ")} apuntan a grupos distintos (${fixed.join(" y ")}).`);
      continue;
    }
    if(keys.length === 1 && !fixed.length) continue; // "grupo nuevo" sin marcar ninguna otra carta
    let id = fixed[0];
    const codes = keys.map(k => codeOf(cardsByKey.get(k).card));
    if(id){
      const g = groupById(id);
      const missing = codes.filter(c => !(g && g.reprints || []).includes(c));
      if(missing.length) appendTo.set(id, [...(appendTo.get(id) || []), ...missing]);
    } else {
      id = next["Pokémon"]++;
      newGroups.push({ id, kind: "pokemon", name: cardsByKey.get(keys[0]).card.nombre, codes: codes.slice().sort() });
    }
    keys.forEach(k => assign.set(k, id));
  }

  // Entrenadores (ids nuevos a partir de lo que queda libre en cada rango).
  for(const t of trainers){
    if(rp.trainerSkip[t.key]) continue;
    let id = t.group;
    if(t.isNew){
      let g = newGroups.find(x => x.kind === "trainer" && x.tipo === t.card.tipo && normName(x.name) === normName(t.card.nombre));
      if(!g){
        g = { id: next[t.card.tipo]++, kind: "trainer", tipo: t.card.tipo, name: t.card.nombre };
        newGroups.push(g);
      }
      id = g.id;
    }
    assign.set(t.key, id);
    t.also.forEach(x => assign.set(x.key, id));
  }

  // Archivos de set que cambian.
  const files = new Map(); // id de colección -> [{card, group}]
  for(const [k, group] of assign){
    const x = cardsByKey.get(k);
    if(!x || x.card.reprintGroup === group) continue;
    if(!files.has(x.meta.id)) files.set(x.meta.id, []);
    files.get(x.meta.id).push({ card: x.card, group });
  }
  return { assign, newGroups, appendTo, files, conflicts };
}

// ---------- edición de archivos (sin reformatear) ----------

function patchJson(plan){
  let text = rp.rawJson;
  // 1) Añadir códigos a grupos existentes (solo se reescribe su lista).
  for(const [id, add] of plan.appendTo){
    const re = new RegExp(`("reprintGroup":\\s*${id},[\\s\\S]*?"reprints":\\s*\\[)([\\s\\S]*?)(\\n[ \\t]*\\])`);
    const m = text.match(re);
    if(!m) throw new Error(`No encuentro el grupo ${id} en reprint-groups.json`);
    const current = JSON.parse(`[${m[2]}]`);
    const indent = (m[2].match(/\n([ \t]*)"/) || [null, "      "])[1];
    const body = "\n" + [...current, ...add].map(c => `${indent}${JSON.stringify(c)}`).join(",\n");
    text = text.slice(0, m.index + m[1].length) + body + text.slice(m.index + m[1].length + m[2].length);
  }
  // 2) Grupos nuevos: detrás del último grupo de su rango.
  for(const g of plan.newGroups.slice().sort((a, b) => a.id - b.id)){
    const start = Math.floor(g.id / 10000) * 10000;
    const ids = JSON.parse(text).map(x => x.reprintGroup).filter(id => id >= start && id < g.id);
    const objText = g.kind === "pokemon"
      ? `  {\n    "reprintGroup": ${g.id},\n    "id": ${JSON.stringify(g.name)},\n    "reprints": [\n${g.codes.map(c => `      ${JSON.stringify(c)}`).join(",\n")}\n    ]\n  }`
      : `  {\n    "reprintGroup": ${g.id},\n    "tipo": ${JSON.stringify(g.tipo)},\n    "nombre": ${JSON.stringify(g.name)}\n  }`;
    let at;
    if(ids.length){
      const after = Math.max(...ids);
      const pos = text.search(new RegExp(`"reprintGroup":\\s*${after},`));
      at = text.indexOf("}", pos) + 1; // fin de ese objeto (no tiene objetos dentro)
    } else {
      at = text.lastIndexOf("}") + 1;
    }
    text = text.slice(0, at) + ",\n" + objText + text.slice(at);
  }
  JSON.parse(text); // por si acaso: que siga siendo JSON válido
  return text;
}

async function patchSetFile(collectionId, changes){
  const url = new URL(`../data/${collectionId}.js`, import.meta.url);
  const res = await fetch(url, { cache: "no-store" });
  if(!res.ok) throw new Error(`No se pudo leer ${collectionId}.js (${res.status})`);
  let text = await res.text();
  for(const { card, group } of changes){
    const re = new RegExp(`^(\\s*\\{ id: "${card.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}",[^\\n]*?reprintGroup: )\\d+`, "m");
    if(!re.test(text)) throw new Error(`No encuentro la carta ${card.id} en ${collectionId}.js`);
    text = text.replace(re, `$1${group}`);
  }
  return text;
}

function download(filename, content, type){
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- vista ----------

function codeChip(x){
  return `<button type="button" class="rp-code" data-rp-image="${escapeHtml(x.meta.id)}|${escapeHtml(x.card.id)}" title="Ver imagen de ${escapeHtml(x.card.nombre)} (${escapeHtml(x.meta.name)})">${escapeHtml(codeOf(x.card))}</button>`;
}

function buildPokemonRowHtml(row){
  const d = rp.decisions[row.key] || { mode: "none" };
  const radio = (value, label, extra = "") => `
      <label class="rp-option">
        <input type="radio" name="rp-${escapeHtml(row.key)}" data-rp-key="${escapeHtml(row.key)}" data-rp-mode="${value}" ${extra}>
        <span>${label}</span>
      </label>`;
  const groupsHtml = row.groups.map(g => radio("group", `Igual que el <strong>grupo ${g.id}</strong>: ${g.codes.map(escapeHtml).join(", ")}`,
    `data-rp-group="${g.id}" ${d.mode === "group" && d.group === g.id ? "checked" : ""}`)).join("");
  const looseHtml = row.loose.length ? `
      ${radio("new", "<strong>Grupo nuevo</strong> junto con:", d.mode === "new" ? "checked" : "")}
      <div class="rp-loose ${d.mode === "new" ? "" : "is-disabled"}">
        ${row.loose.map(x => `
          <label class="rp-check">
            <input type="checkbox" data-rp-with="${escapeHtml(row.key)}" value="${escapeHtml(x.key)}" ${(d.with || []).includes(x.key) ? "checked" : ""} ${d.mode === "new" ? "" : "disabled"}>
            ${codeChip(x)} <span class="rp-muted">${escapeHtml(x.meta.name)}</span>
          </label>`).join("")}
      </div>` : "";
  return `
    <div class="rp-row">
      <div class="rp-row-head">
        ${codeChip({ meta: findLeafMeta(rp.collectionId), card: row.card })}
        <strong>${escapeHtml(row.card.nombre)}</strong>
      </div>
      <div class="rp-options">
        ${radio("none", "No es reimpresión", d.mode === "none" ? "checked" : "")}
        ${groupsHtml}
        ${looseHtml}
      </div>
    </div>`;
}

function buildPlanHtml(plan){
  const items = [];
  for(const g of plan.newGroups){
    items.push(g.kind === "pokemon"
      ? `<li><strong>Grupo nuevo ${g.id}</strong> · ${escapeHtml(g.name)}: ${g.codes.map(escapeHtml).join(", ")}</li>`
      : `<li><strong>Grupo nuevo ${g.id}</strong> · ${escapeHtml(g.tipo)} «${escapeHtml(g.name)}»</li>`);
  }
  for(const [id, codes] of plan.appendTo){
    items.push(`<li><strong>Grupo ${id}</strong>: se añade ${codes.map(escapeHtml).join(", ")}</li>`);
  }
  const files = [...plan.files.entries()].map(([cid, ch]) => `<li><code>${escapeHtml(cid)}.js</code>: ${ch.length} carta${ch.length === 1 ? "" : "s"}</li>`).join("");
  if(!items.length && !plan.files.size){
    return `<p class="rp-muted">Aún no has elegido ningún cambio.</p>`;
  }
  return `
    ${plan.conflicts.length ? `<div class="pack-hint pack-hint-error">${plan.conflicts.map(escapeHtml).join("<br>")}</div>` : ""}
    <ul class="rp-plan">${items.join("")}</ul>
    <div class="pack-label">Archivos que cambian</div>
    <ul class="rp-plan">${plan.files.size ? `<li><code>reprint-groups.json</code></li>` : ""}${files}</ul>
    <div class="backup-actions">
      <button type="button" class="sync-btn" id="rpDownload" ${plan.conflicts.length ? "disabled" : ""}><i class="ti ti-file-download" aria-hidden="true"></i> Descargar ${plan.files.size + 1} archivo${plan.files.size ? "s" : ""}</button>
    </div>
    <p class="setgen-help">Copia los archivos descargados a <code>js/data/</code> (sustituyendo los que ya hay), súbelos y recarga la app. Si el navegador pregunta si permites descargar varios archivos, di que sí.</p>`;
}

export function reprintsView(sidebarHtml){
  if(!rp.collectionId || !findLeafMeta(rp.collectionId)) rp.collectionId = leafCollections()[0].id;

  const optionsHtml = leafCollectionGroups().map(g => `
    <optgroup label="${escapeHtml(g.title)}">${g.collections.map(m => `
      <option value="${escapeHtml(m.id)}" ${m.id === rp.collectionId ? "selected" : ""}>${escapeHtml(m.name)}</option>`).join("")}
    </optgroup>`).join("");

  let bodyHtml;
  if(rp.groups === null){
    bodyHtml = `<div class="pack-hint">Leyendo reprint-groups.json…</div>`;
  } else if(rp.error){
    bodyHtml = `<div class="pack-hint pack-hint-error">${escapeHtml(rp.error)}</div>`;
  } else {
    const pending = pendingPokemon();
    const trainers = pendingTrainers(nextIds());
    rp.plan = computePlan(pending, trainers);
    const next = nextIds();

    const pokemonHtml = pending.rows.length
      ? pending.rows.map(buildPokemonRowHtml).join("")
      : `<p class="rp-muted">No hay Pokémon sin grupo que tengan otra carta con el mismo nombre en tus colecciones.</p>`;
    const trainersHtml = trainers.length ? `
      <div class="rp-trainers">
        ${trainers.map(t => `
          <label class="rp-check">
            <input type="checkbox" data-rp-trainer="${escapeHtml(t.key)}" ${rp.trainerSkip[t.key] ? "" : "checked"}>
            ${codeChip({ meta: t.meta, card: t.card })}
            <span><strong>${escapeHtml(t.card.nombre)}</strong> <span class="rp-muted">${escapeHtml(t.card.tipo)}</span></span>
            <span class="rp-target">${t.isNew ? `grupo nuevo` : `grupo ${t.group}`}${t.also.length ? ` <span class="rp-muted">(+ ${t.also.map(x => escapeHtml(codeOf(x.card))).join(", ")})</span>` : ""}</span>
          </label>`).join("")}
      </div>` : `<p class="rp-muted">No hay entrenadores sin grupo en este set.</p>`;

    bodyHtml = `
      <div class="pack-panel">
        <div class="backup-section-title"><i class="ti ti-pokeball" aria-hidden="true"></i> Pokémon sin grupo</div>
        <p class="setgen-help">Solo salen los que tienen otra carta con el mismo nombre en tus colecciones${pending.noMatch ? ` (${pending.noMatch} sin coincidencias no se muestran)` : ""}. Pulsa un código para ver la carta. Grupos nuevos a partir del ${next["Pokémon"]}.</p>
        ${pokemonHtml}
      </div>
      <div class="pack-panel">
        <div class="backup-section-title"><i class="ti ti-cards" aria-hidden="true"></i> Entrenadores sin grupo</div>
        <p class="setgen-help">El nombre es único, así que se agrupan solos: con el grupo que ya tenga ese nombre o con uno nuevo en su rango. Desmarca los que no quieras.</p>
        ${trainersHtml}
      </div>
      <div class="pack-panel">
        <div class="backup-section-title"><i class="ti ti-list-check" aria-hidden="true"></i> Cambios</div>
        ${buildPlanHtml(rp.plan)}
      </div>`;
  }

  return buildPageHtml(sidebarHtml, `
      <div id="rpView"></div>
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Solo administrador</div>
          <h1>Re<span style="color:var(--estadio)">prints</span></h1>
        </div>
      </div>
      <p class="deck-intro">Asigna grupos de reimpresión a las cartas que no tienen. La app prepara <code>reprint-groups.json</code> y los sets que cambien; solo se tocan las líneas necesarias. Las energías no se tienen en cuenta.</p>
      <div class="pack-panel">
        <label class="pack-label" for="rpCollection">Set</label>
        <select id="rpCollection" class="pack-select">${optionsHtml}</select>
      </div>
      ${bodyHtml}`);
}

export function attachReprintsEvents(render){
  if(!document.getElementById("rpView")) return;
  if(rp.groups === null){ loadGroups(render); return; }

  document.getElementById("rpCollection").addEventListener("change", (e) => {
    rp.collectionId = e.target.value;
    render();
  });

  document.querySelectorAll("[data-rp-mode]").forEach(input => {
    input.addEventListener("change", () => {
      const key = input.dataset.rpKey;
      const prev = rp.decisions[key] || {};
      rp.decisions[key] = input.dataset.rpMode === "group"
        ? { mode: "group", group: Number(input.dataset.rpGroup) }
        : { mode: input.dataset.rpMode, with: prev.with || [] };
      render();
    });
  });
  document.querySelectorAll("[data-rp-with]").forEach(box => {
    box.addEventListener("change", () => {
      const d = rp.decisions[box.dataset.rpWith] || { mode: "new", with: [] };
      const set = new Set(d.with || []);
      if(box.checked) set.add(box.value); else set.delete(box.value);
      rp.decisions[box.dataset.rpWith] = { mode: "new", with: [...set] };
      render();
    });
  });
  document.querySelectorAll("[data-rp-trainer]").forEach(box => {
    box.addEventListener("change", () => {
      rp.trainerSkip[box.dataset.rpTrainer] = !box.checked;
      render();
    });
  });
  document.querySelectorAll("[data-rp-image]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const [cid, cardId] = btn.dataset.rpImage.split("|");
      const meta = findLeafMeta(cid);
      if(meta) openCardImage(meta.tcgdexSeries, meta.tcgdexSet, cardId, !!meta.localImages);
    });
  });

  const dl = document.getElementById("rpDownload");
  if(dl){
    dl.addEventListener("click", async () => {
      const plan = rp.plan;
      if(!plan || plan.conflicts.length) return;
      dl.disabled = true;
      try {
        const outputs = [["reprint-groups.json", patchJson(plan), "application/json"]];
        for(const [cid, changes] of plan.files){
          outputs.push([`${cid}.js`, await patchSetFile(cid, changes), "text/javascript;charset=utf-8"]);
        }
        for(const [name, content, type] of outputs){
          download(name, content, type);
          await new Promise(r => setTimeout(r, 400));
        }
        showToast(`Descargados ${outputs.length} archivo(s). Cópialos a js/data/.`, { type: "info", duration: 7000 });
      } catch (error) {
        showToast(error.message, { type: "error", duration: 9000 });
      } finally {
        dl.disabled = false;
      }
    });
  }
}
