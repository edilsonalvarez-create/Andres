import Anthropic from "@anthropic-ai/sdk";

export const MODELO = "claude-opus-5-5";
const MAX_REANUDAR = 3;
const TIPOS = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const SISTEMA = `Eres el comprador de una tienda colombiana que importa productos de EE. UU.
Recibes la foto o captura de pantalla de un producto que un cliente quiere comprar.
1. Identifica el producto con la mayor precisión posible: marca, modelo, variante (color, capacidad, talla si se ve).
2. Busca en la web el precio actual del producto NUEVO en una tienda de EE. UU. Prefiere, en este orden: Amazon, Walmart, Target, Best Buy, la tienda oficial de la marca, y otras tiendas grandes de EE. UU. No uses marketplaces de segunda mano, reacondicionados ni precios de otros países.
3. Usa la URL directa de la página del producto en la tienda, no de un buscador ni de un agregador.
4. Si no puedes identificar el producto con seguridad, o no encuentras un precio confiable, dilo con identificado=false o precioUsd=null. Nunca inventes un precio ni una URL.
Cuando termines, llama a la herramienta entregar_cotizacion exactamente una vez. El nombre va en español, corto y claro para el cliente.`;

function herramientaEntrega(categorias) {
  return {
    name: "entregar_cotizacion",
    description: "Entrega el resultado final: el producto identificado en la foto y su precio actual en una tienda de EE. UU.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["identificado", "nombre", "marca", "modelo", "categoriaId", "precioUsd", "urlTienda", "tienda", "confianza", "nota"],
      properties: {
        identificado: { type: "boolean", description: "true si el producto de la foto se identificó con seguridad" },
        nombre: { type: "string", description: "Nombre corto en español, con marca y modelo" },
        marca: { type: ["string", "null"] },
        modelo: { type: ["string", "null"] },
        categoriaId: { type: "string", enum: categorias, description: "Categoría que mejor describe el producto" },
        precioUsd: { type: ["number", "null"], description: "Precio actual del producto nuevo en la tienda, en USD, sin impuestos ni envío" },
        urlTienda: { type: ["string", "null"], description: "URL directa de la página del producto en la tienda" },
        tienda: { type: ["string", "null"] },
        confianza: { type: "string", enum: ["alta", "media", "baja"], description: "Qué tan seguro estás de que el producto y el precio corresponden a la foto" },
        nota: { type: "string", description: "Una frase en español para el cliente: qué se identificó o qué falta" },
      },
    },
  };
}

function normalizar(entrada, categorias) {
  if (!entrada || typeof entrada !== "object") return null;
  const precio = Number(entrada.precioUsd);
  let url = null;
  try {
    const u = new URL(String(entrada.urlTienda ?? ""));
    if (u.protocol === "https:" || u.protocol === "http:") url = u.toString();
  } catch {
    url = null;
  }
  const texto = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  return {
    identificado: entrada.identificado === true,
    nombre: texto(entrada.nombre, 160) ?? "",
    marca: texto(entrada.marca, 80),
    modelo: texto(entrada.modelo, 120),
    categoriaId: categorias.includes(entrada.categoriaId) ? entrada.categoriaId : "otros",
    precioUsd: Number.isFinite(precio) && precio > 0 && precio < 100000 ? Math.round(precio * 100) / 100 : null,
    urlTienda: url,
    tienda: texto(entrada.tienda, 60),
    confianza: ["alta", "media", "baja"].includes(entrada.confianza) ? entrada.confianza : "baja",
    nota: texto(entrada.nota, 300) ?? "",
  };
}

export function validarImagen(imagen, tipo, maxBytes) {
  if (typeof imagen !== "string" || !TIPOS.has(tipo)) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(imagen)) return false;
  return Math.floor(imagen.length * 3 / 4) <= maxBytes;
}

export async function identificarFoto({ imagen, tipo, pista = "", categorias, apiKey, fetch, effort = "low", maxBusquedas = 4 }) {
  const cliente = new Anthropic({ apiKey, fetch, maxRetries: 1, timeout: 55_000 });
  const lista = categorias.length ? categorias : ["otros"];
  const contenido = [
    { type: "image", source: { type: "base64", media_type: tipo, data: imagen } },
    { type: "text", text: pista ? `El cliente describe el producto así: ${pista.slice(0, 200)}` : "Identifica este producto y busca su precio." },
  ];
  const mensajes = [{ role: "user", content: contenido }];
  const peticion = {
    model: MODELO,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SISTEMA,
    output_config: { effort },
    tools: [
      { type: "web_search_20260318", name: "web_search", max_uses: maxBusquedas, user_location: { type: "approximate", country: "US" } },
      herramientaEntrega(lista),
    ],
    messages: mensajes,
  };

  let respuesta = null;
  let contenedor = null;
  for (let i = 0; i <= MAX_REANUDAR; i++) {
    respuesta = await cliente.beta.messages.create(contenedor ? { ...peticion, container: contenedor } : peticion);
    if (respuesta.container?.id) contenedor = respuesta.container.id;
    if (respuesta.stop_reason !== "pause_turn") break;
    mensajes.push({ role: "assistant", content: respuesta.content });
  }

  if (respuesta.stop_reason === "refusal") return { estado: "rechazado", resultado: null, uso: respuesta.usage };
  const llamada = respuesta.content.find((b) => b.type === "tool_use" && b.name === "entregar_cotizacion");
  if (!llamada) return { estado: "sin_resultado", resultado: null, uso: respuesta.usage };
  return { estado: "ok", resultado: normalizar(llamada.input, lista), uso: respuesta.usage };
}
