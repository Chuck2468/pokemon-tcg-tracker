import { supabase } from "./supabase.js";

export const storage = {
    // Lanza un error si Supabase falla. Antes devolvía [] y la colección
    // aparecía entera a 0 sin avisar (y "Sync" llegaba a sobrescribir el
    // stock real con ceros, porque creía que no había ninguna fila).
    async getCollection(collection) {
    const { data, error } = await supabase
        .from("collection_cards")
        .select("*")
        .eq("collection", collection);

    if (error) {
        console.error(error);
        throw new Error(error.message || `No se pudo leer la colección ${collection}`);
    }

    return data;
    },
    async saveCard(collection, card) {
    const { error } = await supabase
        .from("collection_cards")
        .upsert({
            collection,
            card_id: card.id,
            normal: card.variantes.normal,
            reverse: card.variantes.reverse,
            holo: card.variantes.holo,
            fullart: card.variantes.fullart
        });
    if (error) {
        console.error(error);
        return false;
    }
    return true;
    },
    // Guarda muchas filas de golpe (restaurar una copia de seguridad).
    // rows: [{collection, card_id, normal, reverse, holo, fullart}]. Se envían
    // en tandas de 500 para no hacer peticiones enormes. Devuelve {ok, message}.
    async saveRows(rows) {
    for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase
            .from("collection_cards")
            .upsert(rows.slice(i, i + 500));
        if (error) {
            console.error(error);
            return { ok: false, message: error.message, saved: i };
        }
    }
    return { ok: true, saved: rows.length };
    }
};
