const form = document.querySelector("#form-ingreso");
const error = document.querySelector("#ingreso-error");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  error.textContent = "";
  const usuario = document.querySelector("#usuario").value.trim();
  const clave = document.querySelector("#clave").value;
  const btn = document.querySelector("#btn-ingresar");
  btn.disabled = true;
  try {
    const r = await fetch("/api/admin/ingreso", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ usuario, clave }),
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok) {
      error.textContent = cuerpo?.error?.mensaje || "No se pudo entrar.";
      return;
    }
    location.assign("/admin");
  } catch {
    error.textContent = "No se pudo entrar.";
  } finally {
    btn.disabled = false;
  }
});
