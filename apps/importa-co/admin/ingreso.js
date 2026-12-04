const $ = (s) => document.querySelector(s);

const MENSAJES = {
  credenciales_invalidas: 'Usuario o contraseña incorrectos.',
  demasiados_intentos: 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.',
  panel_no_configurado: 'El panel aún no tiene usuarios configurados.',
};

$('#form-ingreso').addEventListener('submit', async (e) => {
  e.preventDefault();
  const estado = $('#ingreso-estado');
  const btn = $('#btn-ingresar');
  const usuario = $('#usuario').value.trim();
  const clave = $('#clave').value;
  if (!usuario || !clave) {
    estado.textContent = 'Escribe tu usuario y tu contraseña.';
    (usuario ? $('#clave') : $('#usuario')).focus();
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Ingresando…';
  estado.textContent = '';
  try {
    const r = await fetch('/api/admin/ingresar', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario, clave }),
    });
    if (r.ok) {
      location.replace('/admin');
      return;
    }
    let codigo = null;
    try { codigo = (await r.json())?.error?.codigo; } catch { codigo = null; }
    estado.textContent = MENSAJES[codigo] ?? 'No pudimos iniciar sesión. Inténtalo de nuevo.';
    $('#clave').value = '';
    $('#clave').focus();
  } catch {
    estado.textContent = 'Sin conexión con el servidor. Inténtalo de nuevo.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ingresar';
  }
});
