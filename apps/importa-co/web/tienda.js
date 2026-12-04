import { h } from './dom.js';
import { formatearCop } from '/compartido/formato/formato.js';
import { extraerUrl } from '/compartido/cotizacion/cotizacion.js';
import { filtrarCatalogo, leerFiltros, filtrosAParams, categoriasDe, relacionados, agotado, slug, leerRuta, descuentoPct } from '/compartido/catalogo/filtros.js';
import { resolverLineas, totalCarrito } from './carrito.js';

const $ = (s) => document.querySelector(s);
const poner = (el, ...nodos) => el.replaceChildren(...nodos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
const VISTAS = { inicio: 'vista-inicio', buscar: 'vista-buscar', producto: 'vista-producto', cotizar: 'panel-cotizar', carrito: 'vista-carrito' };
const CARACT_VISIBLES = 4;
const MAX_INICIO = 8;
const MAX_UNIDADES = 6;
const ESCRITORIO = '(min-width: 861px)';

export function textoDisponibilidad(p) {
  if (p.disponibilidad === 'pedido_rapido') return p.diasEntrega ? `Pedido rápido: llega en ${p.diasEntrega} días` : 'Pedido rápido';
  if (p.unidades === 0) return 'Agotado';
  return p.unidades ? `Entrega inmediata: ${p.unidades} disponible${p.unidades > 1 ? 's' : ''}` : 'Entrega inmediata';
}

function claseDisponibilidad(p) {
  return `disponibilidad disponibilidad-${agotado(p) ? 'agotado' : p.disponibilidad}`;
}

function enlaceProducto(p) {
  return `#/producto/${encodeURIComponent(p.id)}`;
}

function enlaceBuscar(f) {
  const qs = filtrosAParams(f);
  return qs ? `#/buscar?${qs}` : '#/buscar';
}

function textoCaracteristica(c) {
  return c.nombre ? `${c.nombre}: ${c.valor}` : c.valor;
}

function bloquePrecio(p, clase) {
  const pct = descuentoPct(p);
  return h('div', { class: `${clase} bloque-precio` },
    pct ? h('s', { class: 'precio-anterior' }, h('span', { class: 'solo-lector' }, 'Antes: '), formatearCop(p.precioAnteriorCop)) : null,
    h('span', { class: 'precio-actual' }, pct ? h('span', { class: 'solo-lector' }, 'Ahora: ') : null, formatearCop(p.precioCop)),
    pct ? h('span', { class: 'etiqueta-descuento' }, `${pct}% OFF`) : null);
}

export function crearTienda(ctx) {
  const { est, imagenProducto, enviarAlChat, mostrarCotizar, irACotizar, carrito, avisarCarrito } = ctx;
  let primeraVez = true;
  let vistaAnterior = null;

  const catalogo = () => est.catalogo;
  const categoria = (id) => categoriasDe(catalogo()).find((c) => c.id === id);

  function tarjeta(p, variante = 'grilla') {
    return h('article', { class: `card-producto card-${variante}`, 'data-producto-id': p.id },
      h('a', { href: enlaceProducto(p), class: 'card-enlace' },
        h('div', { class: 'card-foto' }, imagenProducto(p.imagen, p.nombre, 'card-img'),
          descuentoPct(p) ? h('span', { class: 'card-oferta', 'aria-hidden': 'true' }, `-${descuentoPct(p)}%`) : null),
        h('div', { class: 'card-info' },
          p.marca ? h('p', { class: 'card-marca' }, p.marca) : null,
          h('h3', { class: 'card-nombre' }, p.nombre),
          bloquePrecio(p, 'card-precio'),
          h('p', { class: claseDisponibilidad(p) }, textoDisponibilidad(p)),
          variante === 'fila' && p.caracteristicas?.length
            ? h('p', { class: 'card-resumen' }, p.caracteristicas.slice(0, 3).map(textoCaracteristica).join(' · '))
            : null,
          p.ejemplo ? h('span', { class: 'insignia insignia-ejemplo' }, 'Producto de ejemplo') : null)));
  }

  function pintarNavegacion() {
    const nav = $('#nav-categorias');
    nav.querySelectorAll('[data-categoria]').forEach((li) => li.remove());
    const cotizar = nav.querySelector('[data-nav="cotizar"]').parentElement;
    for (const c of categoriasDe(catalogo())) {
      nav.insertBefore(h('li', { 'data-categoria': c.id }, h('a', { href: enlaceBuscar({ categoria: c.id }), 'data-nav': `cat-${c.id}` }, c.nombre)), cotizar);
    }
    const lista = $('#lista-categorias');
    const cats = categoriasDe(catalogo());
    poner(lista, ...cats.map((c) => h('li', null,
      h('a', { href: enlaceBuscar({ categoria: c.id }), class: 'categoria-tarjeta' },
        h('span', { class: 'categoria-inicial', 'aria-hidden': 'true' }, c.nombre.charAt(0).toUpperCase()),
        h('span', { class: 'categoria-nombre' }, c.nombre),
        h('span', { class: 'categoria-cantidad' }, `${c.cantidad} producto${c.cantidad > 1 ? 's' : ''}`)))),
    h('li', null, h('a', { href: '#/cotizar', class: 'categoria-tarjeta categoria-cotizar' },
      h('span', { class: 'categoria-inicial', 'aria-hidden': 'true' }, '+'),
      h('span', { class: 'categoria-nombre' }, 'Cualquier producto de EE. UU.'),
      h('span', { class: 'categoria-cantidad' }, 'Cotízalo con un link o una foto'))));
  }

  function pintarInicio() {
    const ofertas = filtrarCatalogo(catalogo(), { ofertas: true }).productos.filter((p) => !agotado(p)).slice(0, MAX_INICIO);
    $('#bloque-ofertas').hidden = ofertas.length === 0;
    poner($('#ofertas-inicio'), ...ofertas.map((p) => tarjeta(p)));
    const cont = $('#catalogo');
    const items = filtrarCatalogo(catalogo(), {}).productos.filter((p) => !agotado(p)).slice(0, MAX_INICIO);
    poner(cont, ...(items.length
      ? items.map((p) => tarjeta(p))
      : [h('p', { class: 'nota' }, 'Pronto tendremos productos disponibles. Mientras tanto, cotiza el que quieras desde EE. UU.')]));
  }

  function grupoFiltro(titulo, opciones) {
    return h('div', { class: 'grupo-filtro' },
      h('h2', { class: 'grupo-filtro-titulo' }, titulo),
      h('ul', null, opciones.map((o) => h('li', null,
        h('a', { href: o.href, 'aria-current': o.activo ? 'true' : null, class: o.activo ? 'filtro-activo' : null },
          o.texto, o.cantidad !== undefined ? h('span', { class: 'filtro-cantidad' }, ` (${o.cantidad})`) : null)))));
  }

  function formularioPrecio(f) {
    const form = h('form', { class: 'grupo-filtro filtro-precio', 'aria-labelledby': 'h-filtro-precio' },
      h('h2', { class: 'grupo-filtro-titulo', id: 'h-filtro-precio' }, 'Precio (COP)'),
      h('div', { class: 'filtro-precio-campos' },
        h('label', { class: 'solo-lector', for: 'precio-min' }, 'Precio mínimo'),
        h('input', { id: 'precio-min', type: 'number', inputmode: 'numeric', min: '0', step: '1000', placeholder: 'Mínimo', value: f.min ?? null }),
        h('span', { 'aria-hidden': 'true' }, '–'),
        h('label', { class: 'solo-lector', for: 'precio-max' }, 'Precio máximo'),
        h('input', { id: 'precio-max', type: 'number', inputmode: 'numeric', min: '0', step: '1000', placeholder: 'Máximo', value: f.max ?? null }),
        h('button', { type: 'submit', class: 'btn btn-pequeno' }, 'Aplicar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = (id) => { const v = form.querySelector(id).value; return v === '' ? null : Number(v); };
      location.hash = enlaceBuscar({ ...f, min: n('#precio-min'), max: n('#precio-max') });
    });
    return form;
  }

  function pintarBuscar(params) {
    const f = leerFiltros(params);
    const r = filtrarCatalogo(catalogo(), f);
    const cat = f.categoria ? categoria(f.categoria) : null;
    const titulo = f.q ? `Resultados para "${f.q}"` : cat ? cat.nombre : f.ofertas ? 'Ofertas' : 'Disponibles ya';
    $('#h-buscar').textContent = titulo;
    $('#vista-buscar .migas span:last-child').textContent = titulo;
    $('#resultados-conteo').textContent = `${r.productos.length} producto${r.productos.length === 1 ? '' : 's'}`;
    $('#orden').value = f.orden;
    $('#q').value = f.q;

    const cats = categoriasDe(catalogo());
    const hayFiltros = f.categoria || f.disponibilidad || f.ofertas || f.min !== null || f.max !== null;
    poner($('#filtros-cuerpo'), 
      hayFiltros ? h('a', { href: enlaceBuscar({ q: f.q, orden: f.orden }), class: 'quitar-filtros' }, 'Quitar filtros') : null,
      grupoFiltro('Categoría', [
        { texto: 'Todas', href: enlaceBuscar({ ...f, categoria: null }), activo: !f.categoria },
        ...cats.map((c) => ({ texto: c.nombre, href: enlaceBuscar({ ...f, categoria: c.id }), activo: f.categoria === c.id, cantidad: r.facetas.categorias[c.id] ?? 0 })),
      ]),
      grupoFiltro('Precio especial', [
        { texto: 'Todos los productos', href: enlaceBuscar({ ...f, ofertas: false }), activo: !f.ofertas },
        { texto: 'Solo ofertas', href: enlaceBuscar({ ...f, ofertas: true }), activo: f.ofertas },
      ]),
      grupoFiltro('Entrega', [
        { texto: 'Todas', href: enlaceBuscar({ ...f, disponibilidad: null }), activo: !f.disponibilidad },
        { texto: 'Entrega inmediata', href: enlaceBuscar({ ...f, disponibilidad: 'stock' }), activo: f.disponibilidad === 'stock', cantidad: r.facetas.disponibilidad.stock ?? 0 },
        { texto: 'Pedido rápido', href: enlaceBuscar({ ...f, disponibilidad: 'pedido_rapido' }), activo: f.disponibilidad === 'pedido_rapido', cantidad: r.facetas.disponibilidad.pedido_rapido ?? 0 },
      ]),
      formularioPrecio(f));
    if (vistaAnterior !== 'buscar') $('#filtros').open = matchMedia(ESCRITORIO).matches;

    poner($('#resultados'), ...(r.productos.length
      ? r.productos.map((p) => tarjeta(p, 'fila'))
      : [h('div', { class: 'sin-resultados' },
        h('p', null, h('strong', null, f.q ? `No tenemos "${f.q}" disponible ya.` : 'No hay productos con estos filtros.')),
        h('p', { class: 'nota' }, f.q ? 'Revisa la ortografía o búscalo en tiendas de Estados Unidos.' : 'Prueba quitando algún filtro.'))]));
    const aviso = $('#no-lo-encuentras');
    aviso.classList.toggle('destacado', r.productos.length === 0);
    $('#btn-buscar-eeuu').textContent = f.q ? `Buscar "${f.q}" en EE. UU.` : 'Cotizar un producto de EE. UU.';
    $('#btn-buscar-eeuu').onclick = () => irACotizar(f.q ? { nombre: f.q, buscar: true } : {});
    return titulo;
  }

  function galeria(p) {
    const fotos = p.imagenes?.length ? p.imagenes : p.imagen ? [p.imagen] : [];
    const principal = h('div', { class: 'detalle-foto' }, imagenProducto(fotos[0], p.nombre, 'detalle-img'));
    if (fotos.length < 2) return h('div', { class: 'detalle-galeria' }, principal);
    const miniaturas = h('div', { class: 'detalle-miniaturas', role: 'group', 'aria-label': 'Fotos del producto' },
      fotos.map((src, i) => {
        const btn = h('button', { type: 'button', class: 'miniatura', 'aria-label': `Ver foto ${i + 1} de ${fotos.length}`, 'aria-pressed': String(i === 0) },
          imagenProducto(src, '', 'miniatura-img'));
        btn.addEventListener('click', () => {
          poner(principal, imagenProducto(src, p.nombre, 'detalle-img'));
          for (const m of miniaturas.children) m.setAttribute('aria-pressed', String(m === btn));
        });
        return btn;
      }));
    return h('div', { class: 'detalle-galeria' }, miniaturas, principal);
  }

  function mensajeProducto(p, cantidad) {
    return [
      'Hola, quiero este producto disponible:',
      p.nombre,
      p.marca ? `Marca: ${p.marca}` : null,
      ...(p.caracteristicas ?? []).map(textoCaracteristica),
      `Cantidad: ${cantidad}`,
      `Precio: ${formatearCop(p.precioCop)}${cantidad > 1 ? ` c/u, total ${formatearCop(p.precioCop * cantidad)}` : ''}`,
      textoDisponibilidad(p),
      `Referencia: ${p.id}`,
    ].filter(Boolean).join('\n');
  }

  function cajaCompra(p) {
    const sinStock = agotado(p);
    const maximo = p.disponibilidad === 'stock' && p.unidades ? Math.min(p.unidades, MAX_UNIDADES) : MAX_UNIDADES;
    const selector = h('select', { id: 'cantidad-producto', disabled: sinStock || null },
      Array.from({ length: maximo }, (_, i) => h('option', { value: String(i + 1) }, `${i + 1} unidad${i ? 'es' : ''}`)));
    const total = h('p', { class: 'nota caja-total', 'aria-live': 'polite' });
    const ahorro = descuentoPct(p) ? h('p', { class: 'caja-ahorro' }, `Ahorras ${formatearCop(p.precioAnteriorCop - p.precioCop)} por unidad`) : null;
    const aviso = h('p', { class: 'caja-aviso', role: 'status' });
    const actualizar = () => {
      const n = Number(selector.value);
      total.textContent = n > 1 ? `Total: ${formatearCop(p.precioCop * n)}` : '';
    };
    selector.addEventListener('change', actualizar);
    return h('aside', { class: 'caja-compra', 'aria-label': 'Comprar' },
      h('p', { class: claseDisponibilidad(p) }, textoDisponibilidad(p)),
      h('p', { class: 'nota' }, p.disponibilidad === 'pedido_rapido'
        ? 'Lo pedimos apenas confirmes. El tiempo cuenta desde la confirmación.'
        : 'Lo tenemos en Colombia, listo para enviar.'),
      ahorro,
      h('div', { class: 'campo' }, h('label', { for: 'cantidad-producto' }, 'Cantidad'), selector),
      total,
      h('button', {
        type: 'button', class: 'btn btn-grande', 'data-accion': 'agregar-carrito', disabled: sinStock || null,
        onclick: () => {
          const ok = carrito.agregar({ tipo: 'catalogo', id: p.id, cantidad: Number(selector.value) }, { maximo });
          aviso.textContent = ok ? 'Agregado a tu carrito.' : 'No pudimos agregarlo al carrito.';
          if (ok) avisarCarrito(p.nombre);
        },
      }, sinStock ? 'Agotado' : 'Agregar al carrito'),
      h('button', {
        type: 'button', class: 'btn btn-grande btn-secundario', 'data-accion': 'lo-quiero', disabled: sinStock || null,
        onclick: async () => {
          await enviarAlChat(mensajeProducto(p, Number(selector.value)));
          aviso.textContent = est.tienda.whatsapp
            ? 'Abrimos WhatsApp con tu pedido. Si no se abrió, revisa que tu navegador permita abrir ventanas.'
            : 'Copiamos tu pedido. Pégalo en el chat con el vendedor.';
        },
      }, sinStock ? 'Agotado' : est.tienda.whatsapp ? 'Comprar ya por WhatsApp' : 'Copiar pedido'),
      aviso,
      sinStock ? h('button', { type: 'button', class: 'btn btn-secundario', onclick: () => irACotizar({ nombre: p.nombre, buscar: true }) }, 'Traerlo desde EE. UU.') : null,
      h('ul', { class: 'garantias' },
        h('li', null, 'Confirmas por WhatsApp antes de pagar.'),
        h('li', null, 'Te confirmamos el envío a tu ciudad por chat.'),
        h('li', null, 'Producto nuevo.')));
  }

  function pintarProducto(id) {
    const cont = $('#producto-detalle');
    const p = catalogo().find((x) => x.id === id);
    if (!p) {
      poner(cont, 
        h('h1', { id: 'h-producto', class: 'titulo-vista', tabindex: '-1' }, 'Este producto ya no está disponible'),
        h('p', null, h('a', { href: '#/buscar' }, 'Ver productos disponibles'), ' o ', h('a', { href: '#/cotizar' }, 'cotizar uno de EE. UU.')));
      return 'Producto no disponible';
    }
    const caract = p.caracteristicas ?? [];
    const cat = p.categoria ? { id: slug(p.categoria), nombre: p.categoria } : null;
    const otros = relacionados(catalogo(), p);
    poner(cont, 
      h('nav', { class: 'migas', 'aria-label': 'Ruta' },
        h('a', { href: '#/' }, 'Inicio'), ' › ',
        cat ? [h('a', { href: enlaceBuscar({ categoria: cat.id }) }, cat.nombre), ' › '] : null,
        h('span', null, p.nombre)),
      h('div', { class: 'detalle', 'data-producto-id': p.id },
        galeria(p),
        h('div', { class: 'detalle-info' },
          h('p', { class: 'meta' }, ['Nuevo', p.marca].filter(Boolean).join(' · ')),
          h('h1', { id: 'h-producto', class: 'detalle-nombre', tabindex: '-1' }, p.nombre),
          p.ejemplo ? h('span', { class: 'insignia insignia-ejemplo' }, 'Producto de ejemplo') : null,
          bloquePrecio(p, 'detalle-precio'),
          caract.length ? h('div', { class: 'lo-que-sabes' },
            h('h2', null, 'Lo que tienes que saber'),
            h('ul', { class: 'caracteristicas' }, caract.slice(0, CARACT_VISIBLES).map((c) => h('li', null, textoCaracteristica(c))))) : null),
        cajaCompra(p)),
      caract.length ? h('section', { class: 'bloque detalle-seccion', 'aria-labelledby': 'h-caract' },
        h('h2', { id: 'h-caract' }, 'Características'),
        h('table', { class: 'tabla-caract' }, h('tbody', null, caract.map((c) => h('tr', null,
          h('th', { scope: 'row' }, c.nombre ?? 'Detalle'), h('td', null, c.valor)))))) : null,
      p.descripcion ? h('section', { class: 'bloque detalle-seccion', 'aria-labelledby': 'h-desc' },
        h('h2', { id: 'h-desc' }, 'Descripción'), h('p', { class: 'detalle-desc' }, p.descripcion)) : null,
      otros.length ? h('section', { class: 'bloque', 'aria-labelledby': 'h-rel' },
        h('h2', { id: 'h-rel' }, 'También te puede interesar'),
        h('div', { class: 'grilla-productos' }, otros.map((o) => tarjeta(o)))) : null);
    return p.nombre;
  }

  function mensajeCarrito(lineas, total) {
    return [
      'Hola, quiero hacer este pedido:',
      ...lineas.filter((l) => l.disponible).map((l, i) => [
        `${i + 1}. ${l.nombre}`,
        l.tipo === 'catalogo' ? `   Referencia: ${l.id}` : `   Cotización: ${l.codigo}${l.tienda ? ` (${l.tienda})` : ''}`,
        l.tipo === 'cotizacion' && l.url ? `   Link: ${l.url}` : null,
        `   Cantidad: ${l.cantidad} x ${formatearCop(l.precioUnitarioCop)} = ${formatearCop(l.subtotalCop)}`,
      ].filter(Boolean).join('\n')),
      `Total: ${formatearCop(total)}`,
      '¿Me confirmas disponibilidad y envío a mi ciudad?',
    ].join('\n');
  }

  function lineaCarrito(l) {
    const selector = h('select', { id: `cant-${l.clave}`, 'aria-label': `Cantidad de ${l.nombre}`, disabled: !l.disponible || null },
      Array.from({ length: l.tipo === 'catalogo' ? l.maximo : 6 }, (_, i) => h('option', { value: String(i + 1), selected: i + 1 === l.cantidad || null }, String(i + 1))));
    selector.addEventListener('change', () => carrito.cambiarCantidad(l.clave, Number(selector.value)));
    const enlace = l.tipo === 'catalogo' && l.producto ? enlaceProducto(l.producto) : null;
    return h('li', { class: `linea-carrito${l.disponible ? '' : ' linea-no-disponible'}`, 'data-linea': l.clave },
      h('div', { class: 'linea-foto' }, imagenProducto(l.imagen, l.nombre, 'linea-img')),
      h('div', { class: 'linea-info' },
        h('p', { class: 'linea-nombre' }, enlace ? h('a', { href: enlace }, l.nombre) : l.nombre),
        h('p', { class: 'meta' }, l.tipo === 'catalogo'
          ? (l.disponible ? textoDisponibilidad(l.producto) : 'Ya no está disponible')
          : `Importado de EE. UU.${l.tienda ? ` · ${l.tienda}` : ''} · Cotización ${l.codigo}`),
        l.disponible ? h('p', { class: 'linea-unitario' }, `${formatearCop(l.precioUnitarioCop)} c/u`) : null),
      h('div', { class: 'linea-acciones' },
        h('label', { class: 'solo-lector', for: `cant-${l.clave}` }, 'Cantidad'),
        selector,
        h('button', { type: 'button', class: 'btn-enlace', 'data-accion': 'quitar', onclick: () => carrito.quitar(l.clave) }, 'Quitar')),
      h('p', { class: 'linea-subtotal' }, l.disponible ? formatearCop(l.subtotalCop) : '—'));
  }

  function pintarCarrito() {
    const cont = $('#carrito-cuerpo');
    const lineas = resolverLineas(carrito.lineas(), catalogo());
    if (!lineas.length) {
      poner(cont, h('div', { class: 'carrito-vacio' },
        h('p', null, h('strong', null, 'Tu carrito está vacío.')),
        h('p', { class: 'nota' }, 'Mira las ofertas o cotiza cualquier producto de Estados Unidos.'),
        h('div', { class: 'banner-ctas' },
          h('a', { class: 'btn', href: '#/buscar?of=1' }, 'Ver ofertas'),
          h('a', { class: 'btn btn-secundario', href: '#/cotizar' }, 'Cotizar de EE. UU.'))));
      return;
    }
    const total = totalCarrito(lineas);
    const disponibles = lineas.filter((l) => l.disponible);
    const aviso = h('p', { class: 'caja-aviso', role: 'status' });
    poner(cont, h('div', { class: 'carrito' },
      h('ul', { class: 'lineas-carrito', 'aria-label': 'Productos en tu carrito' }, lineas.map(lineaCarrito)),
      h('aside', { class: 'caja-compra resumen-carrito', 'aria-label': 'Resumen del pedido' },
        h('h2', null, 'Resumen'),
        h('p', { class: 'resumen-fila' }, h('span', null, `Productos (${disponibles.reduce((n, l) => n + l.cantidad, 0)})`), h('span', null, formatearCop(total))),
        h('p', { class: 'resumen-fila resumen-total' }, h('span', null, 'Total'), h('strong', { 'data-campo': 'total-carrito' }, formatearCop(total))),
        h('p', { class: 'nota' }, 'Los productos importados incluyen envío a Colombia e impuestos. El envío a tu ciudad lo confirmamos por chat.'),
        h('button', {
          type: 'button', class: 'btn btn-grande', 'data-accion': 'finalizar-pedido', disabled: disponibles.length ? null : true,
          onclick: async () => {
            await enviarAlChat(mensajeCarrito(lineas, total));
            aviso.textContent = est.tienda.whatsapp
              ? 'Abrimos WhatsApp con tu pedido. Confirmas allí antes de pagar.'
              : 'Copiamos tu pedido. Pégalo en el chat con el vendedor.';
          },
        }, est.tienda.whatsapp ? 'Finalizar pedido por WhatsApp' : 'Copiar pedido'),
        aviso,
        h('ul', { class: 'garantias' },
          h('li', null, 'Confirmas por WhatsApp antes de pagar.'),
          h('li', null, 'Precio final en pesos, sin costos ocultos.'),
          h('li', null, 'Productos nuevos.')),
        h('a', { href: '#/buscar', class: 'seguir-comprando' }, 'Seguir comprando'))));
  }

  function mostrar(ruta) {
    const id = VISTAS[ruta.vista];
    for (const v of Object.values(VISTAS)) $(`#${v}`).hidden = v !== id;
    let titulo = 'Inicio';
    let focoPuesto = false;
    if (ruta.vista === 'inicio') pintarInicio();
    else if (ruta.vista === 'buscar') titulo = pintarBuscar(ruta.params);
    else if (ruta.vista === 'producto') titulo = pintarProducto(ruta.id);
    else if (ruta.vista === 'cotizar') { titulo = 'Cotizar de EE. UU.'; focoPuesto = mostrarCotizar() === true; }
    else if (ruta.vista === 'carrito') { titulo = 'Carrito'; pintarCarrito(); }
    if (ruta.vista !== 'buscar') $('#q').value = '';
    const navActivo = ruta.vista !== 'buscar' ? ruta.vista
      : ruta.params.get('cat') ? `cat-${ruta.params.get('cat')}`
      : ruta.params.get('of') === '1' ? 'ofertas' : 'buscar';
    for (const a of document.querySelectorAll('#nav-categorias a, #btn-carrito')) {
      if (a.dataset.nav === navActivo) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    document.title = `${titulo} · ${est.tienda.nombre}`;
    vistaAnterior = ruta.vista;
    if (!primeraVez && !focoPuesto) {
      window.scrollTo(0, 0);
      const destino = document.querySelector(`#${id} h1`);
      if (destino) {
        if (!destino.hasAttribute('tabindex')) destino.setAttribute('tabindex', '-1');
        destino.focus({ preventScroll: true });
      }
    }
    primeraVez = false;
  }

  function enrutar() {
    const ruta = leerRuta(location.hash);
    if (ruta.vista) mostrar(ruta);
  }

  function buscarDesdeCabecera(e) {
    e.preventDefault();
    const v = $('#q').value.trim();
    if (!v) { location.hash = '#/buscar'; return; }
    if (extraerUrl(v) && (/https?:\/\/|www\./i.test(v) || !/\s/.test(v))) {
      irACotizar({ link: v });
      return;
    }
    const f = leerFiltros(new URLSearchParams(leerRuta(location.hash).params ?? ''));
    location.hash = enlaceBuscar({ q: v, orden: f.orden });
  }

  function iniciar() {
    pintarNavegacion();
    const movil = matchMedia('(max-width: 640px)');
    const ajustarPlaceholder = () => { $('#q').placeholder = movil.matches ? 'Producto o link de EE. UU.' : 'Busca un producto o pega el link de una tienda de EE. UU.'; };
    ajustarPlaceholder();
    movil.addEventListener?.('change', ajustarPlaceholder);
    document.querySelector('.salto').addEventListener('click', (e) => {
      e.preventDefault();
      const destino = document.querySelector('.vista:not([hidden]) h1') ?? $('#contenido');
      if (!destino.hasAttribute('tabindex')) destino.setAttribute('tabindex', '-1');
      destino.focus();
    });
    $('#form-buscar').addEventListener('submit', buscarDesdeCabecera);
    $('#form-link-inicio').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#link-inicio').value.trim();
      irACotizar(v ? { link: v } : {});
    });
    $('#orden').addEventListener('change', () => {
      const f = leerFiltros(leerRuta(location.hash).params ?? new URLSearchParams());
      location.hash = enlaceBuscar({ ...f, orden: $('#orden').value });
    });
    window.addEventListener('hashchange', enrutar);
    enrutar();
  }

  function carritoCambiado() {
    if (leerRuta(location.hash).vista !== 'carrito') return;
    const enfocado = document.activeElement?.id;
    pintarCarrito();
    const destino = (enfocado && document.getElementById(enfocado)) || $('#h-carrito');
    if (destino && !destino.hasAttribute('tabindex') && destino.tagName === 'H1') destino.setAttribute('tabindex', '-1');
    destino?.focus({ preventScroll: true });
  }

  return { iniciar, enrutar, carritoCambiado };
}
