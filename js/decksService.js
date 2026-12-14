import { deckRepository } from "./deckRepository.js";
import { state } from "./state.js";
import { VARIANTS } from "./constants.js";

// Mazos y disponibilidad de copias. Igual que collectionsService.js: lee y
// escribe `state`, habla con Supabase, pero no pinta nada (quien llama
// decide cuándo hacer render()).

// ---- Disponibilidad (cartas fuera de mazos) ----
// state.inDecks guarda, por carta, cuántas copias de cada variante están
// asignadas a algún mazo. Disponibles = stock de la carta - copias en mazos.
// Si el stock baja por debajo de lo asignado, el disponible sale negativo y se
// marca como "mazo incompleto" (no se bloquea el guardado).
export async function loadInDecks(){
  const rows = await deckRepository.getInDecks();
  const map = {};
  for(const r of rows){
    map[`${r.collection}|${r.card_id}`] = {
      normal: r.normal_in_decks || 0,
      reverse: r.reverse_in_decks || 0,
      holo: r.holo_in_decks || 0,
      fullart: r.fullart_in_decks || 0
    };
  }
  state.inDecks = map;
}

export function inDecksOf(collectionId, card){
  return state.inDecks[`${collectionId}|${card.id}`] || null;
}

export function totalInDecks(used){
  return used ? VARIANTS.reduce((s, v) => s + (used[v.key] || 0), 0) : 0;
}

// ---- Mis Mazos (solo admin) ----
// Un mazo es una lista de (colección, carta, variante, cantidad). Solo se
// pueden añadir copias que estén libres: el stock de la carta menos lo que ya
// usan los mazos (state.inDecks, que aquí se recalcula desde state.decks).
export async function loadDecks(){
  state.decks = await deckRepository.getDecks();
  if(!state.decks.some(d => d.id === state.activeDeckId)){
    state.activeDeckId = state.decks.length ? state.decks[0].id : null;
  }
  recomputeInDecks();
}

function recomputeInDecks(){
  const map = {};
  for(const d of state.decks || []){
    for(const dc of d.cards){
      const key = `${dc.collection}|${dc.card_id}`;
      if(!map[key]) map[key] = { normal: 0, reverse: 0, holo: 0, fullart: 0 };
      map[key][dc.variant] += dc.qty;
    }
  }
  state.inDecks = map;
}

export function findCardInCache(collectionId, cardId){
  return (state.cache[collectionId] || []).find(c => String(c.id) === String(cardId)) || null;
}

// Copias libres de una variante: stock - copias en todos los mazos.
export function freeCopies(collectionId, card, variantKey){
  const used = inDecksOf(collectionId, card);
  return (card.variantes[variantKey] || 0) - (used ? used[variantKey] || 0 : 0);
}
