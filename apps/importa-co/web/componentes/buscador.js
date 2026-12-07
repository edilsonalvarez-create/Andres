import { h, vaciar, urlSegura, formatearFecha } from '../dom.js';
import { formatearCop, formatearUsd, formatearPct } from '/compartido/formato/formato.js';

const MOTIVOS = {
  limite_diario: 'Se alcanzó el tope diario de búsquedas con IA. Intente mañana o suba busquedaPrecio.maxDia.',
  servicio_no_responde: 'La IA no respondió a tiempo. Intente de nuevo en un momento.',
  sin_resultados: 'No se encontraron publicaciones de producto nuevo en las tiendas de EE. UU. revisadas.',
  rechazado: 'La IA no pudo procesar esta búsqueda. Pruebe con otra descripción.',
  sin_resultado: 'La IA no devolvió resultados. Pruebe con marca y modelo.',
};

// Buscador del ranking: el vendedor escribe un producto y ve dónde está más barato en EE. UU.
// Los resultados entran al ranking como ofertas de la fuente "busqueda".
export function crearBuscador(raiz, { onBuscar, onLimpiar, onVer }) {
  const input = h('input', {
    id: 'buscar-producto', type: 'search', placeholder: 'Ej.: Jordan 1 Retro High OG talla 10', autocomplete: 'off',
    maxlength: '120', 'aria-describedby': 'buscar-producto-ayuda', required: true, minlength: '3',
  });
  const boton = h('button', { type: 'submit', class: 'btn', 'data-accion': 'buscar-menor-precio' }, 'Buscar menor precio');
  const form = h('form', { class: 'buscador-form', role: 'search', 'aria-label': 'Buscar el menor precio de un producto en EE. UU.' },
    h('div', { class: 'campo' },
      h('label', { for: 'buscar-producto' }, 'Producto que busca'),
      h('div', { class: 'buscador-fila' }, input, boton),
      h('small', { id: 'buscar-producto-ayuda' }, 'La IA revisa tiendas de descuento (6PM, Zappos, Nordstrom Rack, DSW, Saks Off 5th…) y grandes tiendas de EE. UU. Tarda entre 20 y 50 segundos.')));
  const resultados = h('div', { class: 'buscador-resultados', 'aria-live': 'polite' });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q.length >= 3) onBuscar(q);
  });
  vaciar(raiz).append(form, resultados);

  return {
    fijarConsulta(q) { if (!input.value) input.value = q ?? ''; },
    pintar(b, analisis) {
      boton.disabled = Boolean(b?.buscando);
      boton.textContent = b?.buscando ? 'Buscando…' : 'Buscar menor precio';
      vaciar(resultados);
      if (!b) return;
      if (b.buscando) {
        resultados.append(h('p', { class: 'ref-info ref-buscando', role: 'status', 'data-estado-busqueda': 'buscando' }, `Buscando "${b.consulta}" en tiendas de EE. UU.…`));
        return;
      }
      if (b.error) {
        resultados.append(h('p', { class: 'aviso-error', role: 'alert', 'data-estado-busqueda': 'error' }, b.error));
        return;
      }
      const lista = Array.isArray(b.ofertas) ? b.ofertas : [];
      if (!lista.length) {
        resultados.append(h('p', { class: 'ref-info ref-aviso', 'data-estado-busqueda': 'vacio' }, MOTIVOS[b.motivo] ?? MOTIVOS.sin_resultados));
        return;
      }
      const menor = lista[0];
      resultados.append(
        h('div', { class: 'buscador-cab' },
          h('p', { class: 'buscador-menor', 'data-campo': 'menor-precio' },
            'Menor precio para ', h('strong', null, `"${b.consulta}"`), ': ',
            h('strong', { class: 'margen-positivo' }, formatearUsd(menor.precioUsd)), ` en ${menor.tienda ?? 'tienda'}`,
            menor.precioVerificado ? ' (verificado en la tienda)' : ''),
          h('button', { type: 'button', class: 'btn btn-pequeno btn-secundario', 'data-accion': 'limpiar-busqueda', onclick: onLimpiar }, 'Quitar del ranking')),
        b.nota ? h('p', { class: 'nota' }, b.nota) : null,
        h('ol', { class: 'buscador-lista' }, lista.map((o, i) => {
          const a = analisis(o.id);
          const url = urlSegura(o.url);
          return h('li', { class: `buscador-item${i === 0 ? ' buscador-item-menor' : ''}`, 'data-oferta-busqueda': o.id },
            h('span', { class: 'buscador-precio' }, formatearUsd(o.precioUsd),
              o.precioOriginalUsd ? [' ', h('s', { class: 'precio-original' }, formatearUsd(o.precioOriginalUsd))] : null),
            h('span', { class: 'buscador-tienda' }, o.tienda ?? '—',
              o.coincidencia === 'similar' ? h('span', { class: 'insignia insignia-similar' }, 'Similar') : null,
              o.precioVerificado ? h('span', { class: 'insignia insignia-real' }, 'Precio verificado') : null),
            h('span', { class: 'buscador-titulo' }, o.titulo, o.detalle ? h('small', null, ` · ${o.detalle}`) : null),
            h('span', { class: 'buscador-costo' },
              a?.costoCop ? ['Puesto en Colombia: ', h('strong', null, formatearCop(a.costoCop))] : null,
              a && Number.isFinite(a.margenPct) ? [' · margen ', h('strong', { class: a.margenPct >= 0 ? 'margen-positivo' : 'margen-negativo' }, formatearPct(a.margenPct))] : null),
            h('span', { class: 'buscador-acciones' },
              url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Abrir ${o.titulo} en ${o.tienda} (pestaña nueva)` }, 'Ver en tienda') : null,
              h('button', { type: 'button', class: 'btn-enlace', 'data-accion': 'ver-en-ranking', onclick: () => onVer(o.id) }, 'Ver en ranking')));
        })),
        h('p', { class: 'nota' }, `Consultado: ${formatearFecha(b.consultadoEn)}${b.desdeCache ? ' (resultado guardado de las últimas 6 horas)' : ''} · Los precios cambian rápido: confírmelos en la tienda antes de comprar.`));
    },
  };
}
