import { escapeHtml, leafCollections, findLeafMeta } from "../cardUtils.js";
import { storage } from "../cardRepository.js";
import { deckRepository } from "../deckRepository.js";
import { wishlistRepository } from "../wishlistRepository.js";
import { buildPageHtml, showToast, askConfirm } from "../ui.js";

// ---- Copia de seguridad (solo admin) ----
// Descarga: lee el stock y los mazos DIRECTAMENTE de Supabase (no de lo que
// haya en pantalla) y genera un .json restaurable, o un .csv para abrir en
// Excel. Restaurar: lee un .json descargado aquí, enseña un resumen y, tras
// confirmar, vuelve a escribir el stock (y opcionalmente los mazos).

const BACKUP_APP = "pokemon-tcg-tracker";
const BACKUP_VERSION = 1;
const VARIANT_KEYS = ["normal", "reverse", "holo", "fullart"];

// Copia leída de un archivo y validada, pendiente de confirmar. Vive en el
// módulo (no en `state`) para sobrevivir a los repintados de la pantalla.
let pendingRestore = null;

function todayStamp(){
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(iso){
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "fecha desconocida" : d.toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });
}

function downloadFile(filename, content, mime){
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Lee todo de Supabase. Colección a colección (y no la tabla entera de una
// vez) porque Supabase devuelve como mucho 1000 filas por consulta.
async function fetchBackupData(){
  const rows = [];
  for(const meta of leafCollections()){
    const data = await storage.getCollection(meta.id);
    for(const r of data){
      rows.push({
        collection: meta.id,
        card_id: String(r.card_id),
        normal: r.normal || 0,
        reverse: r.reverse || 0,
        holo: r.holo || 0,
        fullart: r.fullart || 0
      });
    }
  }
  const decks = (await deckRepository.getDecks()).map(d => ({
    name: d.name,
    cards: d.cards.map(c => ({ collection: c.collection, card_id: String(c.card_id), variant: c.variant, qty: c.qty }))
  }));
  // La lista de deseos es opcional: si su tabla aún no existe en Supabase,
  // la copia se hace igual, sin ella.
  let wishlist = null;
  try {
    wishlist = (await wishlistRepository.getAll()).map(w => ({ collection: w.collection, card_id: String(w.card_id) }));
  } catch (error) {
    console.warn("Copia sin lista de deseos:", error);
  }
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), collection_cards: rows, decks, wishlist };
}

function csvCell(value){
  const s = String(value ?? "");
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// CSV legible (solo cartas con alguna copia), separado por ";" que es lo que
// espera Excel en español. Lleva BOM para que respete las tildes.
function buildCsv(backup){
  const header = ["Colección", "Set", "Número", "Nombre", "Tipo", "Normal", "Reverse", "Holo", "FullArt", "Total"];
  const lines = [header.join(";")];
  for(const r of backup.collection_cards){
    const total = VARIANT_KEYS.reduce((s, k) => s + r[k], 0);
    if(total <= 0) continue;
    const meta = findLeafMeta(r.collection);
    const seed = meta?.seed.find(c => String(c.id) === r.card_id);
    lines.push([
      meta?.name || r.collection, seed?.set || "", seed?.numero || r.card_id, seed?.nombre || "", seed?.tipo || "",
      r.normal, r.reverse, r.holo, r.fullart, total
    ].map(csvCell).join(";"));
  }
  return "﻿" + lines.join("\r\n");
}

// Comprueba que el archivo es una copia de esta app y que cada fila tiene
// sentido. Devuelve la copia normalizada o lanza un Error con el motivo.
function validateBackup(json){
  if(!json || json.app !== BACKUP_APP || !Array.isArray(json.collection_cards)){
    throw new Error("El archivo no es una copia de seguridad de esta app.");
  }
  if(json.version > BACKUP_VERSION){
    throw new Error("La copia es de una versión más nueva de la app.");
  }
  const isCount = n => Number.isInteger(n) && n >= 0;
  const rows = json.collection_cards.map((r, i) => {
    if(!findLeafMeta(r.collection)) throw new Error(`Fila ${i + 1}: colección desconocida «${r.collection}».`);
    if(!VARIANT_KEYS.every(k => isCount(r[k]))) throw new Error(`Fila ${i + 1}: cantidades no válidas.`);
    return { collection: r.collection, card_id: String(r.card_id), normal: r.normal, reverse: r.reverse, holo: r.holo, fullart: r.fullart };
  });
  const decks = (Array.isArray(json.decks) ? json.decks : []).map((d, i) => {
    if(typeof d.name !== "string" || !Array.isArray(d.cards)) throw new Error(`Mazo ${i + 1}: formato no válido.`);
    d.cards.forEach(c => {
      if(!findLeafMeta(c.collection) || !VARIANT_KEYS.includes(c.variant) || !Number.isInteger(c.qty) || c.qty < 1){
        throw new Error(`Mazo «${d.name}»: carta no válida.`);
      }
    });
    return { name: d.name, cards: d.cards.map(c => ({ collection: c.collection, card_id: String(c.card_id), variant: c.variant, qty: c.qty })) };
  });
  const wishlist = (Array.isArray(json.wishlist) ? json.wishlist : []).map((w, i) => {
    if(!findLeafMeta(w.collection)) throw new Error(`Lista de deseos, fila ${i + 1}: colección desconocida.`);
    return { collection: w.collection, card_id: String(w.card_id) };
  });
  return { exportedAt: json.exportedAt, rows, decks, wishlist };
}

function buildPendingHtml(){
  if(!pendingRestore) return "";
  const copies = pendingRestore.rows.reduce((s, r) => s + VARIANT_KEYS.reduce((t, k) => t + r[k], 0), 0);
  const withStock = pendingRestore.rows.filter(r => VARIANT_KEYS.some(k => r[k] > 0)).length;
  const deckCount = pendingRestore.decks.length;
  return `
    <div class="backup-preview">
      <div class="backup-preview-title"><i class="ti ti-file-check" aria-hidden="true"></i> ${escapeHtml(pendingRestore.fileName)}</div>
      <ul>
        <li>Copia del ${escapeHtml(formatDate(pendingRestore.exportedAt))}</li>
        <li>${withStock} cartas con stock · ${copies} copias en total</li>
        <li>${deckCount} ${deckCount === 1 ? "mazo" : "mazos"}</li>
        ${pendingRestore.wishlist.length ? `<li>${pendingRestore.wishlist.length} ${pendingRestore.wishlist.length === 1 ? "carta" : "cartas"} en la lista de deseos (se añaden a la actual)</li>` : ""}
      </ul>
      ${deckCount ? `
      <label class="backup-check">
        <input type="checkbox" id="restoreDecksCheck">
        Restaurar también los mazos (se borran los mazos actuales y se crean los de la copia)
      </label>` : ""}
      <div class="backup-actions">
        <button type="button" class="sync-btn backup-danger-btn" id="restoreConfirmBtn"><i class="ti ti-restore" aria-hidden="true"></i> Restaurar esta copia</button>
        <button type="button" class="sync-btn" id="restoreCancelBtn">Cancelar</button>
      </div>
    </div>`;
}

export function backupView(sidebarHtml){
  return buildPageHtml(sidebarHtml, `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Solo administrador</div>
          <h1>Copia de <span style="color:var(--estadio)">seguridad</span></h1>
        </div>
      </div>

      <div class="backup-section">
        <div class="backup-section-title"><i class="ti ti-download" aria-hidden="true"></i> Descargar copia</div>
        <p class="deck-intro">Guarda en un archivo todo tu stock, tus mazos y tu lista de deseos, tal como están ahora en Supabase. Hazlo de vez en cuando: el plan gratuito de Supabase no guarda copias automáticas.</p>
        <div class="backup-actions">
          <button type="button" class="sync-btn" id="backupJsonBtn"><i class="ti ti-file-code" aria-hidden="true"></i> Descargar copia (.json)</button>
          <button type="button" class="sync-btn" id="backupCsvBtn"><i class="ti ti-table" aria-hidden="true"></i> Descargar para Excel (.csv)</button>
        </div>
        <p class="backup-note">El .json es el que sirve para restaurar. El .csv es solo para consultarlo en Excel (cartas que tienes, con sus copias por variante).</p>
      </div>

      <div class="backup-section">
        <div class="backup-section-title"><i class="ti ti-upload" aria-hidden="true"></i> Restaurar copia</div>
        <p class="deck-intro">Vuelve a dejar el stock como estaba en una copia .json descargada aquí. Las cartas de la copia sobrescriben las actuales. Antes de restaurar, descarga una copia del estado actual por si acaso.</p>
        <label class="sync-btn backup-file-label">
          <i class="ti ti-folder-open" aria-hidden="true"></i> Elegir archivo .json
          <input type="file" id="restoreFileInput" accept=".json,application/json" hidden>
        </label>
        <div id="restorePreview">${buildPendingHtml()}</div>
      </div>`);
}

// `onRestored` lo pasa app.js: recarga los datos de la app tras restaurar.
export function attachBackupEvents(render, onRestored){
  const jsonBtn = document.getElementById("backupJsonBtn");
  if(!jsonBtn) return;
  const csvBtn = document.getElementById("backupCsvBtn");

  async function exportAs(kind, btn){
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Preparando…";
    try {
      const backup = await fetchBackupData();
      if(kind === "json"){
        downloadFile(`tcg-tracker-copia-${todayStamp()}.json`, JSON.stringify(backup, null, 2), "application/json");
      } else {
        downloadFile(`tcg-tracker-stock-${todayStamp()}.csv`, buildCsv(backup), "text/csv;charset=utf-8");
      }
      showToast("Copia descargada.", { type: "info" });
    } catch (error) {
      console.error(error);
      showToast(`No se ha podido generar la copia: ${error.message}`, { type: "error", duration: 8000 });
    } finally {
      btn.disabled = false;
      btn.innerHTML = original;
    }
  }

  jsonBtn.addEventListener("click", () => exportAs("json", jsonBtn));
  csvBtn.addEventListener("click", () => exportAs("csv", csvBtn));

  const fileInput = document.getElementById("restoreFileInput");
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if(!file) return;
    try {
      const json = JSON.parse(await file.text());
      pendingRestore = { ...validateBackup(json), fileName: file.name };
    } catch (error) {
      pendingRestore = null;
      showToast(error instanceof SyntaxError ? "El archivo no es un JSON válido." : error.message, { type: "error", duration: 8000 });
    }
    render();
  });

  const cancelBtn = document.getElementById("restoreCancelBtn");
  if(cancelBtn){
    cancelBtn.addEventListener("click", () => { pendingRestore = null; render(); });
  }

  const confirmBtn = document.getElementById("restoreConfirmBtn");
  if(confirmBtn){
    confirmBtn.addEventListener("click", async () => {
      if(!pendingRestore) return;
      const withDecks = !!document.getElementById("restoreDecksCheck")?.checked;
      const sure = await askConfirm({
        title: "¿Restaurar esta copia?",
        message: withDecks
          ? "Se sobrescribirá el stock con el de la copia y se BORRARÁN tus mazos actuales para crear los de la copia."
          : "Se sobrescribirá el stock con el de la copia. Tus mazos no se tocan.",
        confirmText: "Restaurar",
        danger: true
      });
      if(!sure) return;

      confirmBtn.disabled = true;
      confirmBtn.textContent = "Restaurando…";
      const problems = [];

      // 1) Stock primero: así, al crear los mazos, las copias ya existen.
      const res = await storage.saveRows(pendingRestore.rows);
      if(!res.ok){
        showToast(`No se ha podido restaurar el stock: ${res.message}. Revisa el resultado y vuelve a intentarlo.`, { type: "error", duration: 10000 });
        pendingRestore = null;
        await onRestored();
        return;
      }

      // 2) Mazos (opcional): borrar los actuales y crear los de la copia.
      if(withDecks){
        try {
          for(const deck of await deckRepository.getDecks()){
            const del = await deckRepository.deleteDeck(deck.id);
            if(!del.ok) problems.push(`No se pudo borrar «${deck.name}»: ${del.message}`);
          }
          for(const deck of pendingRestore.decks){
            const created = await deckRepository.createDeck(deck.name);
            if(!created.ok){ problems.push(`No se pudo crear «${deck.name}»: ${created.message}`); continue; }
            for(const c of deck.cards){
              const added = await deckRepository.addCard(created.id, c.collection, c.card_id, c.variant, c.qty);
              if(!added.ok) problems.push(`«${deck.name}», ${c.collection} ${c.card_id}: ${added.message}`);
            }
          }
        } catch (error) {
          problems.push(error.message);
        }
      }

      // 3) Lista de deseos: se añaden las cartas de la copia (no se quita
      // ninguna de las que ya hay).
      for(const w of pendingRestore.wishlist){
        const added = await wishlistRepository.add(w.collection, w.card_id);
        if(!added.ok){ problems.push(`Lista de deseos (${w.collection} ${w.card_id}): ${added.message}`); break; }
      }

      pendingRestore = null;
      await onRestored();
      if(problems.length){
        console.warn("Problemas al restaurar:", problems);
        showToast(`Stock restaurado, pero hubo ${problems.length} problema(s) con los mazos o la lista de deseos. Detalle en la consola.`, { type: "error", duration: 10000 });
      } else {
        showToast(`Copia restaurada: ${res.saved} filas de stock${withDecks ? " y los mazos" : ""}.`, { type: "info", duration: 7000 });
      }
    });
  }
}
