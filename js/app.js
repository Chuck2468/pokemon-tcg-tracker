import { auth } from "./auth.js";
import { isSupabaseReachable } from "./supabase.js";
import { storage } from "./cardRepository.js";
import { userRepository } from "./userRepository.js";
import { state, INVENTORY_ID, DECKCHECK_ID, DECKS_ID, PACK_ID, BACKUP_ID, WISHLIST_ID, SETGEN_ID, REPRINTS_ID, DAMAGECALC_MEGANIUM_ID, DAMAGECALC_CHANDELURE_ID, DAMAGECALC_IDS } from "./state.js";
import { getMeta, isComposite, leafCollections } from "./cardUtils.js";
import { openCardImage } from "./imageModal.js";
import {
  loadCollectionData,
  syncCollection,
  syncAllCollections,
  allCollectionsLoaded,
  loadAllCollections
} from "./collectionsService.js";
import { loadInDecks, loadDecks } from "./decksService.js";
import { loadWishlist, setWished } from "./wishlistService.js";
import { getPreferredTheme, applyTheme } from "./theme.js";
import { showToast, initScrollHelpers } from "./ui.js";
import { loadingScreenHtml, loginScreenHtml, unauthorizedScreenHtml, connectionErrorScreenHtml } from "./views/authScreens.js";
import { buildSidebarHtml, buildMobileNavHtml, attachNavigationEvents, openNavGroupFor } from "./views/navigation.js";
import { collectionView, compositeCollectionView } from "./views/collection.js";
import { inventoryView } from "./views/inventory.js";
import { deckCheckerView, attachDeckCheckerEvents } from "./views/deckChecker.js";
import { decksView, attachDeckEvents } from "./views/decks.js";
import { damageCalcMeganiumView, damageCalcChandelureView, attachDamageCalcEvents } from "./views/damageCalc.js";
import { packOpeningView, attachPackEvents } from "./views/packOpening.js";
import { backupView, attachBackupEvents } from "./views/backup.js";
import { wishlistView } from "./views/wishlist.js";
import { setGeneratorView, attachSetGeneratorEvents } from "./views/setGenerator.js";
import { reprintsView, attachReprintsEvents } from "./views/reprints.js";

// Punto de entrada de la app: sesión, navegación, render() y los listeners
// comunes a todas las pantallas. El HTML de cada pantalla vive en
// js/views/ (una por archivo) y las piezas compartidas en js/ui.js.
// Si añades un módulo nuevo, recuerda añadirlo también a los
// <link rel="modulepreload"> de index.html.

// Se aplica de inmediato, al cargar el módulo, antes de esperar a la sesión
// de Supabase: así la pantalla de login ya sale con el tema correcto en vez
// de arrancar siempre en oscuro y "saltar" al claro un instante después.
state.theme = getPreferredTheme();
applyTheme(state.theme);

const root = document.getElementById("root");

// Botón "volver arriba" y sombra de la barra de búsqueda fija (ver ui.js).
initScrollHelpers();

function toggleTheme(){
  state.theme = state.theme === "light" ? "dark" : "light";
  applyTheme(state.theme);
  render();
}

// ---- Sesión ----

// Guards against handling the same session twice (e.g. an explicit getSession()
// check racing with the SIGNED_IN/INITIAL_SESSION event for the same session).
let handledSessionId = null;

async function handleSession(session) {
  if (!session) {
    handledSessionId = null;
    state.user = null;
    renderLogin();
    return;
  }
  // Limpiar los parámetros OAuth de la URL
  if (window.location.search || window.location.hash) {
    history.replaceState(
      {},
      document.title,
      window.location.pathname
    );
  }
  // Evitar procesar dos veces la misma sesión
  if (session.access_token === handledSessionId) return;
  handledSessionId = session.access_token;

  // Si Supabase no responde (p.ej. proyecto pausado), getUser() devuelve
  // null y getProfile() lanza: en vez de quedarse en "Cargando…" para
  // siempre, se enseña un aviso claro con botón de reintentar.
  let user, profile;
  try {
    user = await auth.getUser();
    if (user) profile = await userRepository.getProfile(user.id);
  } catch (error) {
    console.error(error);
    handledSessionId = null;
    await renderConnectionError();
    return;
  }
  if (!user) {
    handledSessionId = null;
    if (await isSupabaseReachable()) {
      // Servidor OK pero la sesión guardada ya no vale (caducada, usuario
      // borrado...): se limpia y se vuelve al login.
      await auth.logout();
      renderLogin();
    } else {
      renderConnectionError(false);
    }
    return;
  }
  if (!profile) {
    state.user = null;
    renderUnauthorized();
    return;
  }
  state.user = {
    id: user.id,
    role: profile.role,
    avatarId: profile.avatarId,
    name:
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email,
    email: user.email
  };
  // Los viewers no tienen acceso al listado de colecciones, así que
  // siempre aterrizan en el Inventario en vez de en la primera colección.
  if (profile.role !== "admin") {
    state.activeId = INVENTORY_ID;
  }
  await startApp();
}

// Drives the app off Supabase's own auth events instead of a one-shot
// getSession() check on script load. onAuthStateChange only fires SIGNED_IN
// once the client has fully finished processing the OAuth redirect (parsing
// the URL, exchanging the code, and persisting the session) - checking
// getSession() synchronously on load can race with that and briefly return
// null right after a valid login, bouncing the user back to the login screen.
auth.onAuthChange((_event, session) => {
  handleSession(session);
});

// Fallback for a normal page load where a session is already persisted
// (no OAuth redirect just happened). handleSession() is safe to call twice
// thanks to the handledSessionId guard above.
auth.getSession().then(handleSession);

// Primer pintado: hasta este punto la página estaba completamente en
// blanco. Sale al instante (no depende de red), y se sustituye en cuanto
// handleSession()/startApp() tengan algo real que mostrar.
renderLoading();

// ---- Pantallas sin sidebar ----

function renderLoading() {
  root.innerHTML = loadingScreenHtml();
}

function renderLogin() {
  root.innerHTML = loginScreenHtml();
  const loginBtn = document.getElementById("loginBtn");
  loginBtn.addEventListener("click", async () => {
    // El login redirige a Supabase: si está pausado, el navegador acabaría
    // en una página de error. Se comprueba antes y se avisa aquí.
    loginBtn.disabled = true;
    if (!(await isSupabaseReachable())) {
      renderConnectionError(false);
      return;
    }
    auth.login();
  });
}

// Pantalla de "No se puede conectar con el servidor". Sin `reachable`
// explícito, comprueba ella misma si Supabase responde para elegir el
// mensaje. "Reintentar" recarga la página: así se repite todo el arranque
// (sesión, perfil, datos) desde cero.
async function renderConnectionError(reachable){
  if (reachable === undefined) reachable = await isSupabaseReachable();
  root.innerHTML = connectionErrorScreenHtml(reachable);
  document
    .getElementById("retryBtn")
    .addEventListener("click", () => location.reload());
}

function renderUnauthorized() {
  root.innerHTML = unauthorizedScreenHtml();
  document
    .getElementById("logoutBtn")
    .addEventListener("click", async () => {
      await auth.logout();
      location.reload();
    });
}

// ---- Render principal ----

// Devuelve el HTML de la pantalla activa (state.activeId).
function currentViewHtml(){
  const sidebarHtml = buildSidebarHtml() + buildMobileNavHtml();

  switch(state.activeId){
    case INVENTORY_ID: return inventoryView(sidebarHtml);
    case DECKCHECK_ID: return deckCheckerView(sidebarHtml);
    case DECKS_ID: return decksView(sidebarHtml);
    case PACK_ID: return packOpeningView(sidebarHtml);
    case BACKUP_ID: return backupView(sidebarHtml);
    case WISHLIST_ID: return wishlistView(sidebarHtml);
    case SETGEN_ID: return setGeneratorView(sidebarHtml);
    case REPRINTS_ID: return reprintsView(sidebarHtml);
    case DAMAGECALC_MEGANIUM_ID: return damageCalcMeganiumView(sidebarHtml);
    case DAMAGECALC_CHANDELURE_ID: return damageCalcChandelureView(sidebarHtml);
  }

  const meta = getMeta(state.activeId);
  return isComposite(meta)
    ? compositeCollectionView(sidebarHtml, meta)
    : collectionView(sidebarHtml, meta);
}

// Repinta la pantalla activa. Conserva el scroll del menú lateral y del
// panel móvil abierto: si no, cada +/- devolvería el menú arriba del todo.
function render(){
  const keepScroll = [".sidebar-scroll", ".mobile-sheet-scroll"].map(sel => [sel, root.querySelector(sel)?.scrollTop || 0]);
  root.innerHTML = currentViewHtml();
  for(const [sel, top] of keepScroll){
    const el = root.querySelector(sel);
    if(el && top) el.scrollTop = top;
  }
  attachEvents();
}

// ---- Navegación ----

async function loadCollection(id) {
  await loadCollectionData(id);
  render();
}

function selectCollection(id){
  if(id === state.activeId) return;
  // Los viewers no pueden navegar a colecciones individuales, solo a las
  // herramientas de solo lectura: Inventario, Comprobador de Mazos y las
  // Calculadoras de Daño.
  if(id !== INVENTORY_ID && id !== DECKCHECK_ID && id !== WISHLIST_ID && !DAMAGECALC_IDS.includes(id) && state.user?.role !== "admin") return;

  state.activeId = id;
  state.navSearch = "";
  openNavGroupFor(id);
  state.search = "";
  state.activeType = "ALL";
  state.activeStatus = "ALL";
  state.onlyFullArt = false;
  state.onlyAvailable = false;

  loadForView(id);
}

// Pinta la vista `id` y pide a Supabase lo que le falte. La usan tanto la
// navegación normal como el botón "Reintentar" de los avisos de error.
function loadForView(id){
  // El Comprobador de Mazos necesita el stock de todas las colecciones para
  // poder sumar reimpresiones, igual que el Inventario.
  if(id === INVENTORY_ID || id === DECKCHECK_ID){
    // El Inventario enseña cuántas copias están libres: refresca las
    // asignaciones a mazos cada vez que se entra.
    if(id === INVENTORY_ID) safeLoadInDecks().then(render);
    if(!allCollectionsLoaded()){
      render();
      loadAllCollections().then(render);
    } else {
      render();
    }
    return;
  }

  // Mis Mazos necesita el stock de todas las colecciones (para buscar cartas
  // y saber cuántas copias hay libres) y la lista de mazos.
  if(id === DECKS_ID){
    state.deckSearch = "";
    render();
    Promise.all([
      allCollectionsLoaded() ? null : loadAllCollections(),
      loadDecks().then(
        () => { delete state.loadErrors.decks; },
        (error) => { state.loadErrors.decks = error.message || "No se pudieron leer los mazos"; }
      )
    ]).then(render);
    return;
  }

  // Lista de deseos: necesita todas las colecciones (nombres y copias) y la
  // propia lista, que se vuelve a leer al entrar por si ha cambiado.
  if(id === WISHLIST_ID){
    render();
    Promise.all([
      allCollectionsLoaded() ? null : loadAllCollections(),
      safeLoadWishlist()
    ]).then(render);
    return;
  }

  // Las Calculadoras de Daño no dependen del stock de ninguna colección, y
  // Abrir sobres / Copia de seguridad cargan ellas mismas lo que necesitan:
  // solo repintar.
  if(DAMAGECALC_IDS.includes(id) || id === PACK_ID || id === BACKUP_ID || id === SETGEN_ID || id === REPRINTS_ID){
    render();
    return;
  }

  const meta = getMeta(id);
  if(isComposite(meta)){
    const missing = meta.subcollections.filter(s => state.cache[s.id] === undefined);
    if(missing.length){
      render();
      Promise.all(missing.map(s => loadCollectionData(s.id))).then(render);
    } else {
      render();
    }
    return;
  }

  if(state.cache[id] === undefined){
    render();
    loadCollection(id);
  } else {
    render();
  }
}

// Botón "Reintentar" del aviso de error de carga: olvida los errores y
// vuelve a pedir los datos de la vista activa.
function retryLoad(){
  if(state.loadErrors.decks) state.decks = null;
  state.loadErrors = {};
  loadForView(state.activeId);
}

// Lista de deseos. Si falla (p.ej. aún no existe la tabla en Supabase), la
// app sigue funcionando sin estrellas; el error solo se enseña en la propia
// pantalla de la lista.
async function safeLoadWishlist(){
  try {
    await loadWishlist();
    delete state.loadErrors.wishlist;
  } catch (error) {
    state.loadErrors.wishlist = error.message || "No se pudo leer la lista de deseos";
  }
}

// Copias en mazos (para "disponibles" del Inventario). Si falla la lectura,
// no se bloquea la pantalla: se avisa de que esos números pueden no cuadrar.
async function safeLoadInDecks(){
  try {
    await loadInDecks();
  } catch (error) {
    console.error(error);
    showToast("No se han podido leer las copias que tienes en mazos: las cifras de «disponibles» pueden no ser exactas.", { type: "error", duration: 8000 });
  }
}

// Tras restaurar una copia de seguridad: se descarta todo lo cargado y se
// vuelve a leer de Supabase, para que la app enseñe lo que hay de verdad.
async function reloadAllAfterRestore(){
  for(const meta of leafCollections()) state.cache[meta.id] = undefined;
  state.loadErrors = {};
  state.decks = null;
  state.inDecks = {};
  state.wishlist = null;
  render();
  await Promise.all([loadAllCollections(), safeLoadInDecks(), safeLoadWishlist()]);
  render();
}

// Navegación desde la barra móvil inferior: a diferencia de selectCollection
// (que no hace nada si ya estás en esa colección), aquí SIEMPRE hay que
// cerrar el panel desplegado y volver a pintar, aunque el destino sea la
// vista en la que ya estás (p.ej. tocar "Inventario" solo para cerrar el
// panel de Colecciones que tenías abierto).
function mobileNavigate(id){
  state.mobileMenuOpen = null;
  if(id === state.activeId){
    render();
  } else {
    selectCollection(id);
  }
}

// ---- Acciones ----

// Suma/resta una copia de una variante y la guarda en Supabase. Si el
// guardado falla, se deshace el cambio en pantalla (para que nunca veas un
// número que no está guardado de verdad) y se avisa con un mensaje.
async function changeVariant(collectionId, id, variantKey, delta){
  const cards = state.cache[collectionId];
  if(!cards) return;
  const card = cards.find(c => c.id === id);
  if(!card) return;

  const previous = card.variantes[variantKey] || 0;
  const next = Math.max(0, previous + delta);
  if(next === previous) return;

  card.variantes[variantKey] = next;
  let saved = false;
  try {
    saved = await storage.saveCard(collectionId, card);
  } catch (error) {
    console.error(error);
  }

  if(!saved){
    card.variantes[variantKey] = previous;
    showToast(`No se ha podido guardar ${card.nombre}. Se ha restaurado el valor anterior (${previous}); vuelve a intentarlo.`, { type: "error", duration: 7000 });
  }
  render();
}

// Handler compartido por los botones "Sync" / "Sync All" del panel de
// usuario. syncFn es syncCollection(id) o syncAllCollections según el botón.
async function handleSyncClick(btn, syncFn){
  if(!btn) return;
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Sincronizando…";

  try {
    const totalCreated = await syncFn();
    showToast(
      totalCreated > 0
        ? `Listo: ${totalCreated} carta(s) nueva(s) sincronizada(s) en Supabase.`
        : "Todo estaba ya sincronizado en Supabase.",
      { type: "info" }
    );
  } catch (error) {
    console.error(error);
    showToast(`No se ha podido sincronizar: ${error.message || "error desconocido"}. No se ha cambiado nada; vuelve a intentarlo.`, { type: "error", duration: 8000 });
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }

  render();
}

// ---- Listeners ----
// Los comunes a todas las pantallas viven aquí; los específicos de una
// pantalla, en su archivo de js/views/ (attach*Events).
function attachEvents(){
  attachNavigationEvents();
  attachDeckEvents(render);
  attachDeckCheckerEvents(render);
  attachDamageCalcEvents(render);
  attachPackEvents();
  attachBackupEvents(render, reloadAllAfterRestore);
  attachSetGeneratorEvents(render);
  attachReprintsEvents(render);

  const retryLoadBtn = document.getElementById("retryLoadBtn");
  if(retryLoadBtn){
    retryLoadBtn.addEventListener("click", retryLoad);
  }

  document.querySelectorAll(".sidebar-item").forEach(item => {
    item.addEventListener("click", () => {
      selectCollection(item.dataset.collection);
    });
  });

  // Barra móvil inferior: "Inventario" navega directo; "Colecciones" y
  // "Herramientas" abren/cierran su panel (si tocas el que ya está abierto,
  // se cierra); los items dentro del panel navegan y lo cierran.
  document.querySelectorAll("[data-mobile-nav]").forEach(btn => {
    btn.addEventListener("click", () => {
      mobileNavigate(btn.dataset.mobileNav);
    });
  });
  document.querySelectorAll("[data-mobile-toggle]").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.mobileToggle;
      state.mobileMenuOpen = state.mobileMenuOpen === key ? null : key;
      render();
    });
  });
  document.querySelectorAll(".mobile-sheet-item[data-collection]").forEach(item => {
    item.addEventListener("click", () => {
      mobileNavigate(item.dataset.collection);
    });
  });
  document.querySelectorAll("[data-mobile-close]").forEach(el => {
    el.addEventListener("click", () => {
      state.mobileMenuOpen = null;
      render();
    });
  });

  // Interruptor de tema: aparece tanto en el sidebar de escritorio como en
  // el panel "Herramientas" móvil, con el mismo markup en los dos sitios,
  // así que un único querySelectorAll cubre ambos.
  document.querySelectorAll("[data-theme-toggle]").forEach(btn => {
    btn.addEventListener("click", toggleTheme);
  });

  const syncBtn = document.getElementById("syncBtn");
  if(syncBtn){
    syncBtn.addEventListener("click", () => {
      handleSyncClick(syncBtn, () => syncCollection(syncBtn.dataset.collection));
    });
  }

  const syncAllBtn = document.getElementById("syncAllBtn");
  if(syncAllBtn){
    syncAllBtn.addEventListener("click", () => {
      handleSyncClick(syncAllBtn, () => syncAllCollections());
    });
  }

  const logoutBtn = document.getElementById("logoutBtn");
  if(logoutBtn){
    logoutBtn.addEventListener("click", async () => {
      await auth.logout();
      location.reload();
    });
  }

  // Filtro "Solo FullArt" (Inventario): toolbar de escritorio y panel móvil
  // (ids distintos porque no puede haber dos elementos con el mismo id).
  for(const toggleId of ["fullArtToggle", "fullArtToggleMobile"]){
    const toggle = document.getElementById(toggleId);
    if(toggle){
      toggle.addEventListener("click", () => {
        state.onlyFullArt = !state.onlyFullArt;
        render();
      });
    }
  }

  // Filtro "Solo disponibles" (Inventario): toolbar de escritorio y panel móvil.
  for(const toggleId of ["availableToggle", "availableToggleMobile"]){
    const toggle = document.getElementById(toggleId);
    if(toggle){
      toggle.addEventListener("click", () => {
        state.onlyAvailable = !state.onlyAvailable;
        render();
      });
    }
  }

  const searchInput = document.getElementById("searchInput");
  if(searchInput){
    searchInput.addEventListener("input", (e) => {
      state.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const el = document.getElementById("searchInput");
      if(el){ el.focus(); el.setSelectionRange(pos, pos); }
    });
  }

  // × del buscador: vacía la búsqueda y deja el cursor en el campo.
  const searchClearBtn = document.getElementById("searchClearBtn");
  if(searchClearBtn){
    searchClearBtn.addEventListener("click", () => {
      state.search = "";
      render();
      const el = document.getElementById("searchInput");
      if(el) el.focus();
    });
  }

  document.querySelectorAll(".chip[data-status]").forEach(chip => {
    chip.addEventListener("click", () => {
      state.activeStatus = chip.dataset.status;
      render();
    });
  });

  document.querySelectorAll(".chip[data-type]").forEach(chip => {
    chip.addEventListener("click", () => {
      state.activeType = chip.dataset.type;
      render();
    });
  });

  document.querySelectorAll(".chip[data-poketype]").forEach(chip => {
    chip.addEventListener("click", () => {
      state.activePokeType = chip.dataset.poketype;
      // Al marcar un tipo elemental concreto, forzamos la categoría a
      // "Pokémon": si no, Objeto/Partidario/etc. seguían apareciendo en la
      // lista (el filtro de tipo no les afecta a propósito), dando la
      // sensación de que el filtro "no funcionaba" del todo.
      if(state.activePokeType !== "ALL"){
        state.activeType = "Pokémon";
      }
      render();
    });
  });

  document.querySelectorAll(".card-row[data-cardid]").forEach(row => {
    row.addEventListener("click", (e) => {
      // No abrir la imagen si el click viene de un botón +/- de variante.
      if(e.target.closest(".vbtn, .wish-btn")) return;
      const { series, set, cardid, local } = row.dataset;
      if(series && set && cardid) openCardImage(series, set, cardid, local === "1");
    });
  });

  // Estrella de la lista de deseos (solo admin). data-wish-toggle dice qué
  // hay que hacer: "1" añadir, "0" quitar.
  document.querySelectorAll("[data-wish-toggle]").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      const res = await setWished(btn.dataset.wishCollection, btn.dataset.wishId, btn.dataset.wishToggle === "1");
      if(!res.ok){
        showToast(`No se ha podido actualizar la lista de deseos: ${res.message}`, { type: "error", duration: 7000 });
      }
      render();
    });
  });

  document.querySelectorAll("[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const collectionId = btn.dataset.collection;
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      const variant = btn.dataset.variant;
      if(action === "inc") changeVariant(collectionId, id, variant, 1);
      if(action === "dec") changeVariant(collectionId, id, variant, -1);
    });
  });
}

// ---- Arranque tras el login ----

async function startApp() {
  // La lista de deseos se carga en segundo plano: no retrasa el arranque y,
  // cuando llega, se repinta para que aparezcan las estrellas.
  safeLoadWishlist().then(render);
  if(state.activeId === INVENTORY_ID){
    if(!allCollectionsLoaded()){
      render();
      await Promise.all([loadAllCollections(), safeLoadInDecks()]);
      render();
    } else {
      render();
      safeLoadInDecks().then(render);
    }
    return;
  }
  // Antes de esto, si la colección aún no estaba en caché, la pantalla se
  // quedaba en blanco (renderLoading de arriba) hasta que Supabase
  // respondía. Ahora se ve "Cargando…" en vez de nada.
  if(state.cache[state.activeId] === undefined){
    renderLoading();
  }
  await loadCollection(state.activeId);
}

window.auth = auth;
