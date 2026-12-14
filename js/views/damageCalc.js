import { state, DAMAGECALC_MEGANIUM_ID, DAMAGECALC_CHANDELURE_ID } from "../state.js";
import { escapeHtml } from "../cardUtils.js";
import {
  ogerponDamage,
  meganiumDamage,
  ogerponEnergyNeeded,
  meganiumEnergyNeeded,
  chandelureDamage,
  megaChandelureDamage,
  megaChandelureRetreatCost
} from "../damageCalc.js";
import { buildPageHtml } from "../ui.js";

// Pantallas de las Calculadoras de Daño. Los cálculos en sí están en
// js/damageCalc.js (funciones puras); aquí solo se pinta y se enganchan los
// controles. Para añadir una pareja nueva: su id en state.js, su función
// xxxView aquí, y su entrada en el despachador de render() en app.js.

// Cabecera común de todas las calculadoras.
const HEADER_HTML = `
      <div class="header">
        <div class="title-block">
          <div class="eyebrow">Calcula antes de atacar</div>
          <h1>Calculadora de <span style="color:var(--estadio)">Daño</span></h1>
        </div>
      </div>`;

// Contador +/- reutilizado por todas las Calculadoras de Daño: mismo
// lenguaje visual que las variant-badge de las colecciones. `pairId` y
// `field` identifican qué hueco de `state.damageCalc` hay que mutar (ver
// attachDamageCalcEvents) y `max` el tope superior de esa variable en
// concreto (cada pareja/campo tiene el suyo).
function buildEnergyCounterHtml(label, value, pairId, field, max = 10){
  return `
    <div class="energy-counter">
      <span class="energy-counter-label">${escapeHtml(label)}</span>
      <div class="energy-counter-controls">
        <button type="button" class="energy-btn" data-energy-action="dec" data-energy-pair="${pairId}" data-energy-field="${field}" data-energy-max="${max}" ${value <= 0 ? "disabled" : ""}>−</button>
        <span class="energy-counter-value">${value}</span>
        <button type="button" class="energy-btn" data-energy-action="inc" data-energy-pair="${pairId}" data-energy-field="${field}" data-energy-max="${max}" ${value >= max ? "disabled" : ""}>+</button>
      </div>
    </div>`;
}

// Texto de "cuántas energías más faltan", según el atacante seleccionado.
// Cada resultado (extraMine/extraRival) puede ser: 0 (ya llega), un número
// (energías adicionales necesarias) o null (sin PS del rival introducidos,
// PS no válidos, o el objetivo no se alcanza en un rango razonable).
function buildDamageNeededHtml(isOgerpon, rivalHp, needed){
  if(!rivalHp){
    return `<p class="damage-hint">Introduce los PS del rival para ver cuántas energías más te hacen falta.</p>`;
  }
  if(!needed){
    return `<p class="damage-hint">Introduce unos PS válidos.</p>`;
  }

  const describe = (extra, subject) => {
    if(extra === 0) return `Ya tienes ${subject} suficientes.`;
    if(extra === null) return `No llegarías a ese daño subiendo solo ${subject}.`;
    return `Te faltan <strong>${extra}</strong> ${subject} más.`;
  };

  if(isOgerpon){
    return `
      <div class="damage-needed">
        <p>${describe(needed.extraMine, "energía(s) propia(s)")}</p>
        <p>${describe(needed.extraRival, "energía(s) del rival")}</p>
      </div>`;
  }
  return `<div class="damage-needed"><p>${describe(needed.extraMine, "energía(s) propia(s)")}</p></div>`;
}

export function damageCalcMeganiumView(sidebarHtml){
  const dc = state.damageCalc[DAMAGECALC_MEGANIUM_ID];
  const isOgerpon = dc.attacker === "ogerpon";

  const damage = isOgerpon ? ogerponDamage(dc) : meganiumDamage(dc);
  const needed = isOgerpon ? ogerponEnergyNeeded(dc) : meganiumEnergyNeeded(dc);

  const attackerCardsHtml = `
    <div class="damage-attackers">
      <div class="damage-attacker-card ${isOgerpon ? "active" : ""}" data-attacker-pair="${DAMAGECALC_MEGANIUM_ID}" data-attacker="ogerpon">
        <img src="assets/damagecalc/ogerpon-turquesa-ex.webp" alt="Ogerpon Máscara Turquesa ex" loading="lazy">
      </div>
      <div class="damage-attacker-card ${!isOgerpon ? "active" : ""}" data-attacker-pair="${DAMAGECALC_MEGANIUM_ID}" data-attacker="megameganium">
        <img src="assets/damagecalc/mega-meganium.webp" alt="Mega Meganium" loading="lazy">
      </div>
    </div>`;

  const meganiumBenchToggleHtml = `
        <button type="button" class="damage-toggle ${dc.meganiumBench ? "active" : ""}" data-damage-toggle-pair="${DAMAGECALC_MEGANIUM_ID}" data-damage-toggle-field="meganiumBench">
          <i class="ti ti-shield-check" aria-hidden="true"></i> Meganium en banca (energías propias x2)
        </button>`;
  const typeAdvantageToggleHtml = `
        <button type="button" class="damage-toggle ${dc.typeAdvantage ? "active" : ""}" data-damage-toggle-pair="${DAMAGECALC_MEGANIUM_ID}" data-damage-toggle-field="typeAdvantage">
          <i class="ti ti-swords" aria-hidden="true"></i> Ventaja de tipo (x2)
        </button>`;

  const controlsHtml = isOgerpon ? `
    <div class="damage-controls">
      <div class="damage-energy-row">
        ${buildEnergyCounterHtml("Energías propias", dc.myEnergy, DAMAGECALC_MEGANIUM_ID, "myEnergy", 10)}
        ${buildEnergyCounterHtml("Energías del rival", dc.rivalEnergy, DAMAGECALC_MEGANIUM_ID, "rivalEnergy", 10)}
      </div>
      <div class="damage-toggles">
        ${meganiumBenchToggleHtml}
        ${typeAdvantageToggleHtml}
      </div>
    </div>` : `
    <div class="damage-controls">
      <div class="damage-energy-row">
        <div class="energy-counter-spacer" aria-hidden="true"></div>
        ${buildEnergyCounterHtml("Energías propias", dc.myEnergy, DAMAGECALC_MEGANIUM_ID, "myEnergy", 10)}
      </div>
      <div class="damage-toggles">
        ${meganiumBenchToggleHtml}
        ${typeAdvantageToggleHtml}
      </div>
    </div>`;

  const neededHtml = buildDamageNeededHtml(isOgerpon, dc.rivalHp, needed);

  return buildPageHtml(sidebarHtml, `
      ${HEADER_HTML}

      ${attackerCardsHtml}

      ${controlsHtml}

      <div class="damage-hp-row">
        <label class="damage-hp-label" for="rivalHpInput">PS del Pokémon rival</label>
        <input id="rivalHpInput" class="damage-hp-input" type="text" inputmode="numeric" pattern="[0-9]*" placeholder="Ej. 340" value="${escapeHtml(dc.rivalHp)}">
      </div>

      <div class="damage-result">
        <div class="damage-result-total">${damage}<span class="lbl">Daño total</span></div>
        ${neededHtml}
      </div>`);
}

export function damageCalcChandelureView(sidebarHtml){
  const dc = state.damageCalc[DAMAGECALC_CHANDELURE_ID];
  const isChandelure = dc.attacker === "chandelure";

  const damage = isChandelure ? chandelureDamage(dc) : megaChandelureDamage(dc);
  const totalRetreat = isChandelure ? null : megaChandelureRetreatCost(dc);

  const attackerCardsHtml = `
    <div class="damage-attackers">
      <div class="damage-attacker-card ${isChandelure ? "active" : ""}" data-attacker-pair="${DAMAGECALC_CHANDELURE_ID}" data-attacker="chandelure">
        <img src="assets/damagecalc/chandelure.webp" alt="Chandelure" loading="lazy">
      </div>
      <div class="damage-attacker-card ${!isChandelure ? "active" : ""}" data-attacker-pair="${DAMAGECALC_CHANDELURE_ID}" data-attacker="megachandelure">
        <img src="assets/damagecalc/mega-chandelure.webp" alt="Mega Chandelure" loading="lazy">
      </div>
    </div>`;

  const typeAdvantageToggleHtml = `
        <button type="button" class="damage-toggle ${dc.typeAdvantage ? "active" : ""}" data-damage-toggle-pair="${DAMAGECALC_CHANDELURE_ID}" data-damage-toggle-field="typeAdvantage">
          <i class="ti ti-swords" aria-hidden="true"></i> Ventaja de tipo (x2)
        </button>`;

  const controlsHtml = isChandelure ? `
    <div class="damage-controls">
      <div class="damage-energy-row">
        ${buildEnergyCounterHtml("Cartas en mano del rival", dc.rivalHandCards, DAMAGECALC_CHANDELURE_ID, "rivalHandCards", 60)}
      </div>
      <div class="damage-toggles">
        ${typeAdvantageToggleHtml}
      </div>
    </div>` : `
    <div class="damage-controls">
      <div class="damage-energy-row">
        ${buildEnergyCounterHtml("Mega Chandelure en banca", dc.megaCount, DAMAGECALC_CHANDELURE_ID, "megaCount", 3)}
        ${buildEnergyCounterHtml("Coste de retirada del rival", dc.retreatCost, DAMAGECALC_CHANDELURE_ID, "retreatCost", 5)}
      </div>
      <div class="damage-toggles">
        <button type="button" class="damage-toggle ${dc.airBalloon ? "active" : ""}" data-damage-toggle-pair="${DAMAGECALC_CHANDELURE_ID}" data-damage-toggle-field="airBalloon">
          <i class="ti ti-wind" aria-hidden="true"></i> Globo Helio del rival (−2 al coste de retirada)
        </button>
        ${typeAdvantageToggleHtml}
      </div>
    </div>`;

  const resultExtraHtml = isChandelure ? "" : `
      <div class="damage-needed">
        <p>Coste de retirada total del rival: <strong>${totalRetreat}</strong></p>
      </div>`;

  return buildPageHtml(sidebarHtml, `
      ${HEADER_HTML}

      ${attackerCardsHtml}

      ${controlsHtml}

      <div class="damage-result">
        <div class="damage-result-total">${damage}<span class="lbl">Daño total</span></div>
        ${resultExtraHtml}
      </div>`);
}

// Listeners genéricos, parametrizados por pareja (data-*-pair), para que
// añadir una pareja nueva en el futuro no requiera tocar esto. `render` se
// recibe como parámetro para que las vistas no dependan de app.js.
export function attachDamageCalcEvents(render){
  document.querySelectorAll(".damage-attacker-card[data-attacker]").forEach(card => {
    card.addEventListener("click", () => {
      state.damageCalc[card.dataset.attackerPair].attacker = card.dataset.attacker;
      render();
    });
  });

  document.querySelectorAll("[data-energy-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const pairState = state.damageCalc[btn.dataset.energyPair];
      const field = btn.dataset.energyField;
      const max = Number(btn.dataset.energyMax);
      const delta = btn.dataset.energyAction === "inc" ? 1 : -1;
      pairState[field] = Math.min(max, Math.max(0, pairState[field] + delta));
      render();
    });
  });

  document.querySelectorAll("[data-damage-toggle-field]").forEach(btn => {
    btn.addEventListener("click", () => {
      const pairState = state.damageCalc[btn.dataset.damageTogglePair];
      const field = btn.dataset.damageToggleField;
      pairState[field] = !pairState[field];
      render();
    });
  });

  // Solo la pareja Ogerpon/Mega Meganium tiene campo de PS del rival.
  const rivalHpInput = document.getElementById("rivalHpInput");
  if(rivalHpInput){
    rivalHpInput.addEventListener("input", (e) => {
      state.damageCalc[DAMAGECALC_MEGANIUM_ID].rivalHp = e.target.value.replace(/[^0-9]/g, "");
      const pos = e.target.selectionStart;
      render();
      const el = document.getElementById("rivalHpInput");
      if(el){ el.focus(); el.setSelectionRange(pos, pos); }
    });
  }
}
