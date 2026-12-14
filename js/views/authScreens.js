// Pantallas sin sidebar: carga inicial, login y acceso no autorizado.
// Solo HTML; los botones se enganchan en app.js.

export function loadingScreenHtml(){
  return `
    <div class="shell">
      <div class="main">
        <div class="wrap loading-wrap">
          <div class="loading-spinner" aria-hidden="true"></div>
          <p class="loading-text">Cargando…</p>
        </div>
      </div>
    </div>
  `;
}

export function loginScreenHtml(){
  return `
    <div class="shell">
      <div class="main">
        <div class="wrap" style="text-align:center; padding-top:100px;">
          <h1>Pokémon TCG Tracker</h1>
          <p>Inicia sesión para acceder a tu colección.</p>
          <button id="loginBtn" class="google-btn" type="button">
            <svg class="google-icon" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.9-2.26 5.36-4.78 7.02l7.73 6c4.51-4.18 7.09-10.36 7.09-17.49z"/>
              <path fill="#FBBC05" d="M10.53 28.59a14.5 14.5 0 0 1 0-9.18l-7.98-6.19a24.01 24.01 0 0 0 0 21.56l7.98-6.19z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
            </svg>
            <span>Continuar con Google</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

export function unauthorizedScreenHtml(){
  return `
    <div class="shell">
      <div class="main">
        <div class="wrap" style="text-align:center; padding-top:100px;">
          <h1>Acceso no autorizado</h1>
          <p>
            Tu cuenta de Google ha iniciado sesión correctamente,
            pero no tiene permisos para utilizar esta aplicación.
          </p>
          <button id="logoutBtn">Cerrar sesión</button>
        </div>
      </div>
    </div>
  `;
}

// Supabase no responde (caído o, lo más habitual, proyecto pausado por
// inactividad en el plan Free). `reachable` indica si el servidor sí
// contesta pero algo ha fallado igualmente (mensaje más genérico).
export function connectionErrorScreenHtml(reachable = false){
  const detail = reachable
    ? `El servidor responde, pero no se ha podido cargar tu perfil. Vuelve a intentarlo en unos segundos.`
    : `Puede que el proyecto de Supabase esté pausado por inactividad. Si eres el administrador, entra en el panel de Supabase, abre el proyecto y pulsa «Resume project». Tarda unos minutos en volver a estar disponible.`;
  return `
    <div class="shell">
      <div class="main">
        <div class="wrap" style="text-align:center; padding-top:100px;">
          <h1>No se puede conectar con el servidor</h1>
          <p>${detail}</p>
          <button id="retryBtn" class="sync-btn" type="button">
            <i class="ti ti-refresh" aria-hidden="true"></i> Reintentar
          </button>
        </div>
      </div>
    </div>
  `;
}
