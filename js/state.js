import { COLLECTIONS } from "./data/collections.js";

export const INVENTORY_ID = "inventory";
export const DECKCHECK_ID = "deckcheck";
export const DECKS_ID = "decks"; // Mis Mazos (solo admin)
export const PACK_ID = "pack"; // Abrir sobres (solo admin)
export const BACKUP_ID = "backup"; // Copia de seguridad (solo admin)
export const REPRINTS_ID = "reprints"; // Grupos de reimpresiones (solo admin)
export const SETGEN_ID = "setgen"; // Nuevo set desde TCGdex (solo admin)
export const WISHLIST_ID = "wishlist"; // Lista de deseos (todos; solo el admin la edita)

// La Calculadora de Daño es una "familia" de herramientas: una por cada
// pareja de cartas (Mega + su pre-evolución). Cada pareja tiene su propio
// id de navegación y su propio hueco de estado en `state.damageCalc`, así
// que añadir una pareja nueva en el futuro es: un id más aquí, una entrada
// más en `damageCalc` de abajo, y su propia función renderDamageCalcXxx en
// app.js — sin tocar el resto de parejas ya existentes.
export const DAMAGECALC_MEGANIUM_ID = "damagecalc-meganium";
export const DAMAGECALC_CHANDELURE_ID = "damagecalc-chandelure";
export const DAMAGECALC_IDS = [DAMAGECALC_MEGANIUM_ID, DAMAGECALC_CHANDELURE_ID];

// Estado global compartido por toda la app. Se muta directamente desde los
// distintos módulos (no hay un sistema de acciones/reducers), así que cada
// módulo que lo importa está leyendo/escribiendo la misma instancia.
export const state = {
  activeId: COLLECTIONS[0].id,
  cache: {},           // collectionId -> array de cartas, o undefined si no está cargada aún
  search: "",
  activeType: "ALL",       // Categoría de carta: ALL o uno de TYPES (constants.js)
  activePokeType: "ALL",   // Tipo elemental Pokémon: ALL o uno de ENERGY_TYPES (constants.js).
                           // Solo afecta a cartas con tipo (categoría) "Pokémon"; en el resto
                           // de categorías se muestra pero no filtra nada (ver filteredCards).
  activeStatus: "ALL",
  onlyFullArt: false,  // filtro exclusivo del Inventario
  onlyAvailable: false, // filtro exclusivo del Inventario: solo cartas con copias libres (fuera de mazos)
  inDecks: {},         // "coleccion|card_id" -> {normal, reverse, holo, fullart}: copias asignadas a mazos
  saveError: false,

  // Errores de carga por colección (id de colección -> mensaje). Si la
  // lectura de Supabase falla, la colección NO se rellena con ceros (eso
  // invitaba a "corregir" un stock que en realidad estaba bien): se apunta
  // aquí y la vista enseña un aviso con botón de reintentar. "decks" se usa
  // para el error de carga de Mis Mazos.
  loadErrors: {},

  // Lista de deseos del admin: Set de "colección|card_id", o null si aún no
  // se ha cargado (ver wishlistService.js). El error de carga, si lo hay, va
  // en loadErrors.wishlist.
  wishlist: null,

  // Texto del buscador de colecciones del menú (escritorio y móvil). Vive
  // en el estado para que no se pierda al repintar.
  navSearch: "",

  // Abrir sobres (solo admin). El registro de la sesión vive solo en memoria:
  // si recargas la página empieza de cero (las copias ya están guardadas).
  pack: {
    collectionId: null,  // colección hoja elegida (null = la última usada / la primera)
    number: "",          // texto escrito en el campo de número
    variant: null,       // "normal" | "reverse" | "holo" | "fullart" | null
    qty: 1,
    busy: false,         // guardando en Supabase (evita dobles Intro)
    log: []              // [{collectionId, cardId, variant, added, isNew}] en orden de última modificación
  },

  // Mis Mazos (solo admin). decks === null significa "aún sin cargar".
  decks: null,          // [{id, name, cards: [{id, collection, card_id, variant, qty}]}]
  activeDeckId: null,
  deckSearch: "",       // texto del buscador para añadir cartas al mazo activo

  deckListText: "",     // texto pegado en el Comprobador de Mazos
  deckCheckResult: null, // resultado de la última comprobación (o null)

  // Calculadora de Daño: un hueco de estado por cada pareja de cartas (ver
  // DAMAGECALC_IDS arriba).
  damageCalc: {
    // Ogerpon Máscara Turquesa ex / Mega Meganium
    [DAMAGECALC_MEGANIUM_ID]: {
      attacker: "ogerpon",   // "ogerpon" | "megameganium"
      myEnergy: 0,           // energías unidas al propio atacante
      rivalEnergy: 0,        // energías unidas al Pokémon rival (solo aplica a Ogerpon)
      meganiumBench: false,  // Meganium (no-Mega) en banca: las energías propias cuentan x2
      typeAdvantage: false,  // ventaja de tipo: daño total x2
      rivalHp: ""            // PS del rival, para calcular energías que faltan
    },
    // Chandelure / Mega Chandelure
    [DAMAGECALC_CHANDELURE_ID]: {
      attacker: "chandelure",  // "chandelure" | "megachandelure"
      rivalHandCards: 0,       // cartas en la mano del rival (Chandelure): 0-60
      typeAdvantage: false,    // ventaja de tipo: daño total x2 (ambos atacantes)
      megaCount: 0,            // Mega Chandelure propios en banca (Mega Chandelure): 0-3, +1 al coste de retirada del rival cada uno
      retreatCost: 0,          // coste de retirada base del rival (Mega Chandelure): 0-5
      airBalloon: false        // Globo Helio del rival: -2 al coste de retirada total
    }
  },

  mobileMenuOpen: null,  // "colecciones" | "herramientas" | "filtro" | null — panel abierto en la barra móvil inferior

  theme: "dark",   // "dark" | "light" — el valor real se fija al arrancar (ver theme.js/app.js), esto es solo el default antes de aplicarlo

  user: null
};
