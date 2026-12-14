import { supabase } from "./supabase.js";

// Lista de deseos del administrador: cartas que busca (cualquier variante).
// Tabla `wishlist` (collection, card_id). La pueden LEER todos los usuarios
// autorizados (los viewers la consultan para saber qué ofrecerte) y solo el
// admin puede añadir o quitar: eso lo garantizan las políticas RLS de
// Supabase (ver supabase-wishlist.sql), no solo la interfaz.
export const wishlistRepository = {
  // Lanza si falla (mismo criterio que el resto de lecturas: una lista
  // vacía por error se confundiría con "no buscas nada").
  async getAll() {
    const { data, error } = await supabase
      .from("wishlist")
      .select("collection, card_id");
    if (error) {
      console.error(error);
      throw new Error(error.message || "No se pudo leer la lista de deseos");
    }
    return data;
  },

  async add(collection, cardId) {
    const { error } = await supabase
      .from("wishlist")
      .upsert({ collection, card_id: String(cardId) });
    if (error) {
      console.error(error);
      return { ok: false, message: error.message };
    }
    return { ok: true };
  },

  async remove(collection, cardId) {
    const { error } = await supabase
      .from("wishlist")
      .delete()
      .eq("collection", collection)
      .eq("card_id", String(cardId));
    if (error) {
      console.error(error);
      return { ok: false, message: error.message };
    }
    return { ok: true };
  }
};
