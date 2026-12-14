import { wishlistRepository } from "./wishlistRepository.js";
import { state } from "./state.js";

// Lista de deseos en memoria: un Set de claves "colección|card_id".
// state.wishlist es null mientras no se ha cargado.

function key(collectionId, cardId){
  return `${collectionId}|${String(cardId)}`;
}

export async function loadWishlist(){
  const rows = await wishlistRepository.getAll();
  state.wishlist = new Set(rows.map(r => key(r.collection, r.card_id)));
}

export function isWished(collectionId, cardId){
  return !!state.wishlist && state.wishlist.has(key(collectionId, cardId));
}

export function wishlistCount(){
  return state.wishlist ? state.wishlist.size : 0;
}

// Añade o quita una carta. Cambia la memoria al momento y, si Supabase lo
// rechaza, lo deshace. Devuelve {ok, message, wished}.
export async function setWished(collectionId, cardId, wished){
  if(!state.wishlist) state.wishlist = new Set();
  const k = key(collectionId, cardId);
  const before = state.wishlist.has(k);
  if(before === wished) return { ok: true, wished };
  if(wished) state.wishlist.add(k); else state.wishlist.delete(k);
  const res = wished
    ? await wishlistRepository.add(collectionId, cardId)
    : await wishlistRepository.remove(collectionId, cardId);
  if(!res.ok){
    if(before) state.wishlist.add(k); else state.wishlist.delete(k);
    return { ok: false, message: res.message, wished: before };
  }
  return { ok: true, wished };
}
