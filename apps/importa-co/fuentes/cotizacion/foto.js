const URL_API = "https://api.anthropic.com/v1/messages";
const MODELO_DEFECTO = "claude-opus-5-5";
const TIMEOUT_MS = 45000;
export const TIPOS_IMAGEN = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
export const MAX_IMAGEN_BYTES = 3.5 * 1024 * 1024;

const nulable = (tipo) => ({ anyOf: [{ type: tipo }, { type: "null" }] });

function esquema(categorias) {
  return {
    type: "object",
    properties: {
      es_producto: { type: "boolean" },
      nombre: nulable("string"),
      marca: nulable("string"),
      precio: nulable("number"),
      moneda: { anyOf: [{ type: "string", enum: ["USD", "COP", "OTRA"] }, { type: "null" }] },
      tienda: nulable("string"),
      categoria: categorias.length ? { anyOf: [{ type: "string", enum: categorias }, { type: "null" }] } : nulable("string"),
      detalles: nulable("string"),
    },
    required: ["es_producto", "nombre", "marca", "precio", "moneda", "tienda", "categoria", "detalles"],
    additionalProperties: false,
  };
}

function instrucciones(categorias) {
  return [
    "Analiza la foto o captura de pantalla de un producto que un cliente en Colombia quiere comprar en una tienda de Estados Unidos.",
    "Devuelve el nombre comercial del producto en el idioma en que aparece, incluyendo modelo, tamaño o presentación si se ven.",
    "precio: el precio de venta actual que se vea claramente en la imagen (no el tachado, ni cuotas, ni con cupón, ni precio por unidad de medida), como número sin separadores. Si no hay precio visible, null. No lo estimes.",
    "moneda: USD si el precio está en dólares estadounidenses (tiendas de EE. UU., formato como $19.99 o $1,299.00). COP si está en pesos colombianos (tiendas o sitios de Colombia como Mercado Libre Colombia, Falabella o Éxito; formato con puntos de miles como $ 2.172.513). OTRA para cualquier otra moneda. null si no hay precio. Ojo: un precio de $ 2.172.513 son 2172513 pesos, no dólares.",
    "tienda: el nombre de la tienda si se reconoce (Amazon, Walmart, Nike, etc.), si no null.",
    categorias.length ? `categoria: elige una de: ${categorias.join(", ")}. Usa "otros" si ninguna aplica.` : "categoria: una palabra que describa el tipo de producto.",
    "detalles: talla, color o variante seleccionada si se ven, si no null.",
    "es_producto: false si la imagen no muestra un producto comprable; en ese caso deja los demás campos en null.",
    "No inventes datos que no se vean en la imagen.",
  ].join("\n");
}

function texto(v, max) {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

export function normalizarRespuesta(datos, categorias = []) {
  const valor = typeof datos?.precio === "number" && Number.isFinite(datos.precio) && datos.precio > 0 ? datos.precio : null;
  const precio = valor !== null && datos.moneda === "USD" && valor < 100000 ? Math.round(valor * 100) / 100 : null;
  const precioCop = valor !== null && datos.moneda === "COP" && valor >= 1000 && valor < 1e10 ? Math.round(valor) : null;
  const categoria = typeof datos?.categoria === "string" && (!categorias.length || categorias.includes(datos.categoria)) ? datos.categoria : null;
  const esProducto = datos?.es_producto !== false;
  return {
    esProducto,
    nombre: esProducto ? texto(datos?.nombre, 300) : null,
    marca: esProducto ? texto(datos?.marca, 80) : null,
    precioUsd: esProducto ? precio : null,
    precioCop: esProducto ? precioCop : null,
    otraMoneda: esProducto && valor !== null && datos.moneda === "OTRA",
    tienda: esProducto ? texto(datos?.tienda, 60) : null,
    categoria: esProducto ? categoria : null,
    detalles: esProducto ? texto(datos?.detalles, 200) : null,
  };
}

export class ErrorFoto extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

export async function productoDeFoto({ base64, tipo, apiKey, modelo, categorias = [], fetch, signal }) {
  if (!apiKey) throw new ErrorFoto("sin_clave", "Lectura de fotos no configurada");
  if (!TIPOS_IMAGEN.has(tipo)) throw new ErrorFoto("imagen_invalida", "Formato de imagen no soportado");
  const cuerpo = {
    model: modelo || MODELO_DEFECTO,
    max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema: esquema(categorias) } },
    fallbacks: "default",
    system: instrucciones(categorias),
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: tipo, data: base64 } },
        { type: "text", text: "Extrae los datos del producto de esta imagen." },
      ],
    }],
  };
  const control = AbortSignal.timeout(TIMEOUT_MS);
  let r;
  try {
    r = await fetch(URL_API, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2026-10-21",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify(cuerpo),
      signal: signal ? AbortSignal.any([signal, control]) : control,
    });
  } catch {
    throw new ErrorFoto("ia_no_responde", "El servicio de lectura de fotos no respondió");
  }
  if (r.status === 401 || r.status === 403) throw new ErrorFoto("ia_clave_invalida", "Clave de lectura de fotos inválida");
  if (r.status === 429 || r.status === 529) throw new ErrorFoto("ia_ocupada", "Servicio de lectura de fotos ocupado");
  if (!r.ok) throw new ErrorFoto("ia_no_responde", `Servicio de lectura de fotos respondió ${r.status}`);
  const msg = await r.json();
  if (msg.stop_reason === "refusal") throw new ErrorFoto("ia_sin_datos", "No se pudo analizar la imagen");
  const bloque = (msg.content ?? []).find((b) => b.type === "text");
  let datos;
  try {
    datos = JSON.parse(bloque?.text ?? "");
  } catch {
    throw new ErrorFoto("ia_sin_datos", "Respuesta sin datos del producto");
  }
  return normalizarRespuesta(datos, categorias);
}
