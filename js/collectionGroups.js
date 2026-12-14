import { COLLECTIONS } from "./data/collections.js";

// Agrupa las colecciones por era (serie de TCGdex) para el menú y el
// desplegable de Abrir sobres. No hace falta tocar js/data/collections.js:
// la era sale de `tcgdexSeries`, y las colecciones compuestas (Black Star
// Promos) van siempre a "Promos". Para una serie nueva basta con añadirla
// aquí; si no está, sus colecciones salen en "Otras".
const ERAS = [
  { id: "me", title: "Megaevolución" },
  { id: "sv", title: "Escarlata y Púrpura" },
  { id: "swsh", title: "Espada y Escudo" },
  { id: "xy", title: "XY" },
  { id: "promos", title: "Promos" }
];

function eraOf(meta){
  if(Array.isArray(meta.subcollections)) return "promos";
  return ERAS.some(e => e.id === meta.tcgdexSeries) ? meta.tcgdexSeries : "otras";
}

function groupBy(list){
  const groups = ERAS.map(e => ({ ...e, collections: [] }));
  const others = { id: "otras", title: "Otras", collections: [] };
  for(const meta of list){
    const era = eraOf(meta);
    (groups.find(g => g.id === era) || others).collections.push(meta);
  }
  return [...groups, others].filter(g => g.collections.length > 0);
}

// Colecciones tal cual salen en el menú (Black Star Promos como una sola).
export function collectionGroups(){
  return groupBy(COLLECTIONS);
}

// Colecciones "hoja" (las que tienen cartas): Black Star Promos se separa
// en sus tandas MEP / SVP, todas dentro de "Promos".
export function leafCollectionGroups(){
  return collectionGroups().map(g => ({
    ...g,
    collections: g.collections.flatMap(meta => Array.isArray(meta.subcollections) ? meta.subcollections : [meta])
  }));
}

// Texto normalizado para buscar sin importar mayúsculas ni tildes.
export function normalizeSearch(text){
  return String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// Lo que se compara al buscar una colección: nombre, código y, si es
// compuesta, los nombres de sus tandas.
export function collectionSearchText(meta){
  const parts = [meta.name, meta.id];
  if(Array.isArray(meta.subcollections)) parts.push(...meta.subcollections.map(s => `${s.name} ${s.id}`));
  return normalizeSearch(parts.join(" "));
}
