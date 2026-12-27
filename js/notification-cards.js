/*!
 * NotificationCards — an animated stack of notification cards.
 *
 * The middle card is expanded; its neighbours sit above and below as compact
 * pills. The stack auto-advances, and each card replays its own chart
 * animation when it becomes active.
 *
 * Usage (script tag):
 *   <div id="cards"></div>
 *   <script src="js/notification-cards.js"></script>
 *   <script>
 *     const widget = new NotificationCards('#cards');          // built-in forecast cards
 *     widget.on('change', ({ index, id }) => console.log(index, id));
 *   </script>
 *
 * Usage (bundler / CommonJS):
 *   const NotificationCards = require('./js/notification-cards.js');
 *
 * Options (all optional):
 *   cards        Array of card definitions (default: NotificationCards.forecastCards())
 *   start        Index of the first expanded card                (0)
 *   autoplay     Advance automatically                          (true)
 *   interval     Milliseconds each card stays expanded          (3400)
 *   direction    -1 = the card above comes next, 1 = the card below (-1)
 *
 *   Size (pass any of these from the call site; the rest are derived):
 *   width        Expanded card width in px          (560, or height × aspectRatio)
 *   height       Expanded card height in px         (width ÷ aspectRatio, or width ÷ 2)
 *   aspectRatio  Card shape when only one side is given: '7:4', '16/9' or 1.75
 *   pillWidth    Collapsed card width in px         (91% of width)
 *   pillHeight   Collapsed card height in px        (60)
 *   gap          Space between cards in px          (12)
 *   stageHeight  Height of the area the stack moves in (height + 4 × pillHeight + 2 × gap + 96)
 *   Minimum card size is 360 × 220. The widget also scales down to fit a narrower container.
 *
 *   keyboard     Arrow keys / space when focused                (true)
 *   wheel        Mouse-wheel navigation                         (true)
 *   swipe        Touch-swipe navigation                         (true)
 *   tooltips     Hover tooltips for elements with data-tip      (true)
 *   label        Accessible label for the carousel              ('Notifications')
 *
 * Card definition:
 *   {
 *     id: 'revenue',
 *     compact: (ctx) => '<span class="ic">…</span><span class="t">Title</span><span class="m">meta</span>',
 *     full:    (ctx) => '<div class="hd">…</div> …',     // expanded view (HTML string)
 *     mount(fullEl, ctx) {}       // optional: draw size-dependent content; runs on create and resize
 *     onActivate(fullEl, ctx) {}  // optional: runs each time the card expands
 *   }
 *   `ctx` is { uid, helpers, width, height }: use ctx.uid to keep SVG ids unique per instance.
 *   The expanded view is a flex column; give a chart area class="slot" to make it fill the space left.
 *   Elements with data-count="48.6" (+ data-dec, data-pre, data-suf) count up on activation.
 *   Elements with data-tip="<b>html</b>" show a tooltip on hover.
 *
 * Methods:  next() prev() step(delta) goTo(index) play() pause() toggle(force?)
 *           setSize({ width, height, aspectRatio, ... }) refresh() destroy()
 *           on(event, fn) → unsubscribe, off(event, fn)
 * Getters:  index, length, playing, element, size
 * Events:   'change'    { index, id }
 *           'playstate' { playing }
 *           'resize'    { width, height, pillWidth, pillHeight, gap, stageHeight }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else if (typeof define === 'function' && define.amd) define([], factory);
  else root.NotificationCards = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ===================================================================
     Styles (injected once per document, scoped under .ncw)
     =================================================================== */
  const STYLE_ID = 'ncw-styles';
  const CSS = `
.ncw {
  --ink: #1d1f22; --ink-2: #4a4f56; --muted: #8a8f96; --faint: #b4b8be;
  --card: #ffffff; --soft: #f3f4f5; --grid: #eceef0;
  --pos: #257de0; --pos-soft: rgba(37,125,224,.14); --neg: #ec4647; --alt: #00b894;
  --actual: #3a3f46; --neutral: #9aa0a6;
  --mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace;
  --sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --ease: cubic-bezier(.22,.9,.24,1); --dur: 720ms;
  position: relative; width: 100%;
  font-family: var(--sans); color: var(--ink); -webkit-font-smoothing: antialiased;
}
.ncw *, .ncw *::before, .ncw *::after { box-sizing: border-box; }
.ncw .mono { font-family: var(--mono); }

.ncw-stage { position: absolute; left: 50%; top: 0; outline: none; user-select: none; -webkit-user-select: none; transform-origin: 50% 0; }
.ncw-card {
  position: absolute; left: 50%; top: 0; width: var(--ncw-w); height: var(--ncw-ph);
  border-radius: 20px; background: var(--card); overflow: hidden; cursor: pointer;
  box-shadow: 0 1px 2px rgba(20,30,50,.04), 0 10px 28px -8px rgba(20,30,50,.12);
  transform: translate3d(-50%,0,0); will-change: transform, height, width, opacity;
  transition: transform var(--dur) var(--ease), width var(--dur) var(--ease), height var(--dur) var(--ease),
    border-radius var(--dur) var(--ease), opacity calc(var(--dur)*.8) var(--ease),
    filter var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
}
.ncw-card.is-active { cursor: default; border-radius: 28px; box-shadow: 0 1px 2px rgba(20,30,50,.04), 0 24px 48px -16px rgba(20,30,50,.16); }
.ncw-card.no-anim, .ncw-card.no-anim * { transition: none !important; }
.ncw-full {
  position: absolute; top: 0; left: 50%; width: var(--ncw-w); height: var(--ncw-h); overflow: hidden; padding: 20px;
  display: flex; flex-direction: column; container-type: size;
  transform: translateX(-50%); opacity: 0; filter: blur(10px); pointer-events: none;
  transition: opacity calc(var(--dur)*.7) var(--ease), filter var(--dur) var(--ease);
}
.ncw-compact {
  position: absolute; inset: 0 0 auto 0; height: var(--ncw-ph);
  display: flex; align-items: center; gap: 12px; padding: 0 16px;
  transition: opacity calc(var(--dur)*.6) var(--ease), filter var(--dur) var(--ease);
}
.ncw-card.is-active .ncw-full { opacity: 1; filter: blur(0); pointer-events: auto; transition-delay: 120ms; }
.ncw-card.is-active .ncw-compact { opacity: 0; filter: blur(6px); pointer-events: none; }
.ncw-compact .t { font-size: 15px; font-weight: 600; letter-spacing: -.01em; white-space: nowrap; flex: none; }
.ncw-compact .m { margin-left: auto; min-width: 0; font-size: 13px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.ncw .ic { flex: none; width: 34px; height: 34px; border-radius: 50%; background: var(--soft); display: grid; place-items: center; color: #3a3e44; }
.ncw .ic svg { width: 17px; height: 17px; }
.ncw .ncw-full .ic { width: 36px; height: 36px; }
.ncw .hd { flex: none; display: flex; align-items: center; gap: 12px; min-height: 40px; }
.ncw .hd h3 { flex: 1 1 auto; min-width: 0; }
.ncw .hd h3 small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ncw .hd .r { flex: 0 1 auto; min-width: 0; max-width: 58%; }
.ncw .hd .r span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ncw .slot { flex: 1 1 0; min-height: 0; position: relative; }
.ncw .hd h3 { margin: 0; font-size: 18px; font-weight: 600; letter-spacing: -.015em; line-height: 1.2; }
.ncw .hd h3 small { display: block; font-size: 11.5px; font-weight: 400; color: var(--muted); letter-spacing: 0; margin-top: 2px; }
.ncw .hd .r { margin-left: auto; text-align: right; }
.ncw .hd .r b { display: block; font: 700 17px var(--mono); letter-spacing: -.02em; }
.ncw .hd .r span { font-size: 11.5px; color: var(--muted); }

.ncw svg.chart { display: block; width: 100%; overflow: visible; }
.ncw svg.chart text { font-family: var(--sans); }
.ncw .tick { font-size: 10px; fill: var(--muted); font-family: var(--mono) !important; }
.ncw .cat { font-size: 10.5px; fill: var(--ink-2); }
.ncw .val { font-size: 11px; font-weight: 600; fill: var(--ink); font-family: var(--mono) !important; }
.ncw .gridline { stroke: var(--grid); stroke-width: 1; }
.ncw .hit { fill: transparent; cursor: crosshair; }
.ncw .hit:hover + .hl, .ncw .hl.on { opacity: 1; }

.ncw .grow-y { transform-box: fill-box; transform-origin: 50% 100%; }
.ncw .grow-y.down { transform-origin: 50% 0%; }
.ncw-card.play .grow-y { animation: ncw-growY .8s var(--ease) both; animation-delay: calc(var(--i,0)*110ms + 250ms); }
.ncw .draw { stroke-dasharray: 1; stroke-dashoffset: 0; }
.ncw-card.play .draw { animation: ncw-draw 1.3s var(--ease) both; animation-delay: var(--d,250ms); }
.ncw-card.play .fadein { animation: ncw-fade .7s ease both; animation-delay: var(--d,600ms); }
.ncw-card.play .rise { animation: ncw-fadeUp .6s var(--ease) both; animation-delay: calc(var(--i,0)*110ms + 250ms); }
@keyframes ncw-growY { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@keyframes ncw-growX { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes ncw-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes ncw-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes ncw-fadeUp { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes ncw-pop { 0% { transform: scale(0); } 70% { transform: scale(1.25); } 100% { transform: scale(1); } }

.ncw .legend { flex: none; display: flex; flex-wrap: wrap; row-gap: 4px; gap: 14px; font-size: 11px; color: var(--ink-2); margin-top: 6px; }
.ncw .legend span { display: inline-flex; align-items: center; gap: 6px; }
.ncw .legend i { display: inline-block; width: 14px; height: 0; border-top: 2px solid; }
.ncw .legend i.dash { border-top-style: dashed; }
.ncw .legend i.box { height: 10px; border: 0; border-radius: 3px; }

.ncw .forest { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; margin-top: 12px; }
.ncw .frow { display: grid; grid-template-columns: 170px 1fr 66px; align-items: center; flex: 1 1 0; min-height: 20px; max-height: 42px; }
.ncw .frow .lb { font-size: 12.5px; color: var(--ink-2); white-space: nowrap; }
.ncw .frow .lb b { color: var(--ink); font-weight: 600; }
.ncw .frow .pv { font: 600 12px var(--mono); text-align: right; white-space: nowrap; }
.ncw .fplot { position: relative; height: 100%; }
.ncw .fplot::before { content: ""; position: absolute; left: 50%; top: -2px; bottom: -2px; border-left: 1px dashed #cfd3d7; }
.ncw .frow:not(.axis) .fplot::after { content: ""; position: absolute; left: 0; right: 0; top: 50%; border-top: 1px solid var(--grid); }
.ncw .ci { position: absolute; top: 50%; height: 2px; margin-top: -1px; border-radius: 2px; z-index: 1; transform-origin: var(--o) 50%; }
.ncw .ci::before, .ncw .ci::after { content: ""; position: absolute; top: -4px; height: 10px; border-left: 2px solid currentColor; }
.ncw .ci::before { left: 0; } .ncw .ci::after { right: 0; }
.ncw .pt { position: absolute; top: 50%; width: 11px; height: 11px; margin: -5.5px 0 0 -5.5px; border-radius: 50%; border: 2px solid #fff; z-index: 2; box-shadow: 0 0 0 1px rgba(0,0,0,.04); }
.ncw-card.play .ci { animation: ncw-growX .8s var(--ease) both; animation-delay: calc(var(--i)*120ms + 350ms); }
.ncw-card.play .pt { animation: ncw-pop .5s var(--ease) both; animation-delay: calc(var(--i)*120ms + 250ms); }
.ncw .frow.axis { flex: none; height: 16px; }
.ncw .frow.axis .fplot::before { display: none; }
.ncw .frow.axis span { position: absolute; transform: translateX(-50%); font: 10px var(--mono); color: var(--muted); }
.ncw .frow.axis .lb { font-size: 10.5px; color: var(--muted); }
.ncw .insight { flex: none; margin-top: 10px; background: var(--soft); border-radius: 12px; padding: 9px 12px; font-size: 12px; line-height: 1.5; color: var(--ink-2); }
.ncw .insight b { color: var(--ink); font-weight: 600; }
.ncw-card.play .insight { animation: ncw-fadeUp .6s .8s var(--ease) both; }

.ncw .chain { flex: none; display: grid; grid-template-columns: 1fr 46px 1fr 46px 1fr 46px 1fr; align-items: center; margin-top: 10px; }
.ncw .node { background: var(--soft); border-radius: 11px; padding: 6px 10px; min-width: 0; }
.ncw .node small { display: block; font-size: 10.5px; color: var(--muted); white-space: nowrap; }
.ncw .node b { font: 600 13.5px var(--mono); white-space: nowrap; }
.ncw .node b em { font-style: normal; font-size: 9px; margin-right: 4px; }
.ncw .node.out { background: #fff; box-shadow: inset 0 0 0 1.5px #e2e5e8; }
.ncw .link { position: relative; height: 100%; display: grid; place-items: center; }
.ncw .link svg { width: 30px; height: 10px; color: var(--faint); margin-top: 12px; }
.ncw .link span { position: absolute; top: 4px; font: 9.5px var(--mono); color: var(--muted); white-space: nowrap; }
.ncw-card.play .node, .ncw-card.play .link { animation: ncw-fadeUp .5s var(--ease) both; animation-delay: calc(var(--i)*140ms + 200ms); }

.ncw-tip {
  position: fixed; z-index: 2147483000; pointer-events: none;
  background: #1f2328; color: #fff; font: 11.5px/1.45 "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  padding: 7px 9px; border-radius: 8px; white-space: nowrap;
  opacity: 0; transform: translate(-50%, calc(-100% - 10px)); transition: opacity .12s;
}
.ncw-tip.on { opacity: 1; }
.ncw-tip b { font-weight: 600; }
.ncw-tip .mono { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 11px; }

/* tighter interior for narrow cards */
@container (max-width: 480px) {
  .ncw .chain { grid-template-columns: 1fr 30px 1fr 30px 1fr 30px 1fr; }
  .ncw .link svg { width: 20px; }
  .ncw .link span { display: none; }   /* elasticities move to the arrow's tooltip */
  .ncw .node { padding: 5px 7px; }
  .ncw .node small { font-size: 9.5px; }
  .ncw .node b { font-size: 11.5px; }
  .ncw .frow { grid-template-columns: 128px 1fr 54px; }
  .ncw .frow .lb { font-size: 11.5px; }
  .ncw .hd h3 { font-size: 16px; }
  .ncw .hd .r b { font-size: 15px; }
  .ncw .hd .r span, .ncw .hd h3 small { font-size: 10.5px; }
  .ncw .legend { gap: 10px; font-size: 10.5px; }
}
@container (max-width: 400px) {
  .ncw .chain { grid-template-columns: 1fr 16px 1fr 16px 1fr 16px 1fr; }
  .ncw .link svg { width: 13px; }
  .ncw .node { padding: 4px 5px; border-radius: 9px; }
  .ncw .node small { font-size: 9px; }
  .ncw .node b { font-size: 10.5px; }
  .ncw .node b em { margin-right: 2px; }
  .ncw .frow { grid-template-columns: 112px 1fr 54px; }
  .ncw .frow .lb { font-size: 10.5px; }
  .ncw .frow .pv { font-size: 11px; }
}
/* very short cards: drop the churn callout so the effect rows keep their room */
@container (max-height: 200px) {
  .ncw .insight { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .ncw { --dur: 1ms; }
  .ncw-card.play * { animation-duration: 1ms !important; animation-delay: 0ms !important; }
}`;

  function injectStyles(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    doc.head.appendChild(style);
  }

  /* ===================================================================
     Helpers (also exposed as NotificationCards.helpers for custom cards)
     =================================================================== */
  const scale = (d0, d1, r0, r1) => v => r0 + (v - d0) / (d1 - d0) * (r1 - r0);
  const pathOf = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const f1 = v => v.toFixed(1);
  const esc = s => String(s).replace(/&(?![#\w]+;)/g, '&amp;').replace(/'/g, '&#39;');
  const signed = (v, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d);

  function countUp(el, ms = 900) {
    if (!el) return;
    const to = +el.dataset.count, dec = +(el.dataset.dec || 0), pre = el.dataset.pre || '', suf = el.dataset.suf || '';
    const t0 = performance.now();
    cancelAnimationFrame(el._ncwRaf);
    const step = now => {
      const p = Math.min(1, (now - t0) / ms);
      el.textContent = pre + (to * (1 - Math.pow(1 - p, 3))).toFixed(dec) + suf;
      if (p < 1) el._ncwRaf = requestAnimationFrame(step);
    };
    el._ncwRaf = requestAnimationFrame(step);
  }

  const helpers = { scale, pathOf, f1, esc, signed, countUp };

  /* ===================================================================
     Built-in forecast cards
     =================================================================== */
  const ICON = {
    revenue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
    demand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
    churn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 11h6"/></svg>',
    margin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/></svg>',
  };

  /** Default scenario data. Pass a modified copy to forecastCards() to use your own numbers. */
  function forecastData() {
    return {
      // Revenue bridge: Q4 actual → Q1 forecast by causal driver ($M)
      revenue: {
        start: 45.3,
        drivers: [
          ['Price', 2.1, 'List-price change, Jan 1 (elasticity −0.4)'],
          ['New logos', 2.4, 'Pipeline × win rate, marketing spend +15%'],
          ['Expansion', 1.3, 'Seat growth in top 200 accounts'],
          ['Churn', -1.6, 'Forecast logo + contraction churn'],
          ['FX', -0.9, 'EUR/USD −3.8% vs. Q4 average'],
        ],
        ci: [46.9, 50.1],
      },
      // Weekly demand (k units); "without promo" is the causal counterfactual
      demand: {
        noise: [0.12, -0.2, 0.15, 0, -0.12, 0.2, -0.15, 0.05, 0.1, -0.1, 0.06, 0],
        lift: { 9: 1.4, 10: 2.0, 11: 2.2, 12: 2.3, 13: 2.2, 14: 1.9, 15: -0.3, 16: -0.1 },
        base: w => 10.2 + 0.11 * w + 0.35 * Math.sin(w / 2.2),
        weeks: 20, promoFrom: 9, promoTo: 14, today: 12,
      },
      // Churn: causal effects on next-quarter churn (pp, 90% CI)
      churn: {
        rate: 4.2, accounts: 51000,
        effects: [
          ['First response', '> 24 h', 1.9, 1.3, 2.5],
          ['Price increase', 'Tier 2', 0.8, 0.2, 1.4],
          ['Onboarding', 'completed', -1.4, -1.9, -0.9],
          ['Seat adoption', '> 60%', -2.2, -2.9, -1.5],
        ],
        insight: '<b>Biggest lever:</b> getting first response under 4 h is forecast to cut churn to <b>3.1%</b>, saving ~560 accounts.',
      },
      // Gross margin: causal chain + quarterly series (%)
      margin: {
        chain: [['Diesel price', 12, '%'], ['Freight cost', 8.3, '%'], ['COGS', 2.1, '%'], ['Gross margin', -1.4, ' pts']],
        elast: ['ε 0.69', 'ε 0.25', 'ε −0.67'],
        quarters: ["Q1'25", "Q2'25", "Q3'25", "Q4'25", "Q1'26", "Q2'26", "Q3'26", "Q4'26", "Q1'27"],
        actual: [39.2, 39.6, 40.1, 40.4, 40.0, 40.3, 40.6, 40.0],
        forecast: 38.6, ci: [37.9, 39.3], hedged: 39.5,
      },
    };
  }

  /** Builds the four forecast card definitions from scenario data. */
  function forecastCards(data = forecastData()) {
    const REV = { ...data.revenue };
    REV.end = +(REV.start + REV.drivers.reduce((s, d) => s + d[1], 0)).toFixed(1);
    REV.qoq = (REV.end / REV.start - 1) * 100;

    const DEM = (() => {
      const d = data.demand;
      const rows = Array.from({ length: d.weeks }, (_, i) => {
        const w = i + 1, cf = d.base(w), l = d.lift[w] || 0;
        return {
          w, cf, lift: l,
          actual: w <= d.today ? cf + (d.noise[w - 1] || 0) + l : null,
          fc: w >= d.today ? cf + l : null,
          band: w >= d.today ? 0.25 + 0.13 * (w - d.today) : 0,
        };
      });
      rows[d.today - 1].fc = rows[d.today - 1].actual;   // forecast starts where actuals end
      const promo = rows.filter(r => r.w >= d.promoFrom && r.w <= d.promoTo);
      const liftPct = promo.reduce((s, r) => s + ((r.actual ?? r.fc) - r.cf), 0) / promo.reduce((s, r) => s + r.cf, 0) * 100;
      return { rows, liftPct, promoFrom: d.promoFrom, promoTo: d.promoTo, today: d.today };
    })();

    const CHURN = { ...data.churn };
    CHURN.atRisk = Math.round(CHURN.rate / 100 * CHURN.accounts);
    const MARGIN = data.margin;

    function waterfallSVG(W, H) {
      const L = 34, top = 20, base = H - 42;
      const y = scale(42, 52, base, top);
      const items = [['Q4 actual', REV.start, 'total'], ...REV.drivers.map(d => [d[0], d[1], d[1] >= 0 ? 'up' : 'down', d[2]]), ['Q1 forecast', REV.end, 'fc']];
      const col = (W - L) / items.length, bw = Math.min(42, col * .62);
      let run = 0, out = '';
      [42, 45, 48, 51].forEach(t => { out += `<line class="gridline" x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${L - 6}" y="${y(t) + 3}" text-anchor="end">${t}</text>`; });
      out += `<text class="tick" x="0" y="${top - 10}">$M</text>`;
      items.forEach((it, i) => {
        const [name, v, kind, why] = it;
        const cx = L + col * i + col / 2, x = cx - bw / 2;
        let y0, y1, label;
        if (kind === 'total' || kind === 'fc') { y0 = y(42); y1 = y(v); run = v; label = '$' + f1(v) + 'M'; }
        else { const a = run, b = run + v; y0 = y(Math.min(a, b)); y1 = y(Math.max(a, b)); run = b; label = signed(v); }
        const fill = kind === 'up' ? 'var(--pos)' : kind === 'down' ? 'var(--neg)' : kind === 'fc' ? 'var(--actual)' : 'var(--neutral)';
        const top_ = Math.min(y0, y1), h = Math.abs(y0 - y1);
        const tip = kind === 'total' ? `<b>Q4 actual</b><br><span class="mono">$${f1(v)}M</span>`
          : kind === 'fc' ? `<b>Q1 forecast</b><br><span class="mono">$${f1(v)}M</span> · 80% CI <span class="mono">$${REV.ci[0]}–${REV.ci[1]}M</span>`
          : `<b>${name}</b> <span class="mono">${signed(v)}M</span><br>${why}`;
        out += `<g data-tip='${esc(tip)}'>
          <rect class="grow-y ${kind === 'down' ? 'down' : ''}" style="--i:${i}" x="${x}" y="${top_}" width="${bw}" height="${Math.max(h, 1)}" rx="${Math.min(4, h / 2)}" fill="${fill}"/>
          <rect class="hit" x="${cx - col / 2}" y="${top}" width="${col}" height="${base - top + 34}"/>
        </g>`;
        if (kind === 'fc') {
          const wx = cx + bw / 2;
          out += `<g class="fadein" style="--d:1100ms" stroke="var(--ink-2)" stroke-width="1.5">
            <line x1="${wx + 7}" x2="${wx + 7}" y1="${y(REV.ci[0])}" y2="${y(REV.ci[1])}"/>
            <line x1="${wx + 4}" x2="${wx + 10}" y1="${y(REV.ci[0])}" y2="${y(REV.ci[0])}"/>
            <line x1="${wx + 4}" x2="${wx + 10}" y1="${y(REV.ci[1])}" y2="${y(REV.ci[1])}"/></g>`;
        }
        if (i < items.length - 1) out += `<line class="fadein" style="--d:${i * 110 + 600}ms" x1="${cx + bw / 2}" x2="${cx + col - bw / 2}" y1="${y(run)}" y2="${y(run)}" stroke="#c4c8cd" stroke-dasharray="2 3"/>`;
        out += `<text class="val fadein" style="--d:${i * 110 + 600}ms" x="${cx}" y="${top_ - 6}" text-anchor="middle">${label}</text>`;
        const words = col < 64 && name.includes(' ') ? name.split(' ') : [name];  // wrap labels when columns are narrow
        out += `<text class="cat" x="${cx}" y="${base + 16}" text-anchor="middle">${words.map((w, k) => `<tspan x="${cx}" dy="${k ? 12 : 0}">${w}</tspan>`).join('')}</text>`;
      });
      out += `<path d="M${L - 4} ${base + 2} l4 -4 l4 4" fill="none" stroke="var(--faint)" stroke-width="1.2"/>`; // axis break: bars start at $42M
      return `<svg class="chart" viewBox="0 0 ${W} ${H}" style="height:${H}px">${out}</svg>`;
    }

    function demandSVG(uid, W, H) {
      const L = 28, R = W - 12, top = 14, bot = H - 26;
      const rows = DEM.rows, x = scale(1, rows.length, L, R), y = scale(9, 16.5, bot, top);
      const hatch = `${uid}-lift`;
      let out = '';
      [10, 12, 14, 16].forEach(t => { out += `<line class="gridline" x1="${L}" x2="${R}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${L - 6}" y="${y(t) + 3}" text-anchor="end">${t}k</text>`; });
      const px0 = x(DEM.promoFrom - .5), px1 = x(DEM.promoTo + .5);
      out += `<rect x="${px0}" y="${top - 6}" width="${px1 - px0}" height="${bot - top + 6}" fill="#f6f7f8" rx="6"/>`;
      out += `<text class="tick" x="${(px0 + px1) / 2}" y="${top + 4}" text-anchor="middle" style="fill:var(--ink-2)">Promo window</text>`;
      const fc = rows.filter(r => r.fc != null);
      const band = pathOf(fc.map(r => [x(r.w), y(r.fc + r.band)])) + ' ' + pathOf(fc.slice().reverse().map(r => [x(r.w), y(r.fc - r.band)])).replace('M', 'L') + 'Z';
      out += `<path class="fadein" style="--d:900ms" d="${band}" fill="var(--pos-soft)"/>`;
      const obs = r => r.actual ?? r.fc;
      const pr = rows.filter(r => r.w >= DEM.promoFrom - 1 && r.w <= DEM.promoTo + 1);
      const lift = pathOf(pr.map(r => [x(r.w), y(obs(r))])) + ' ' + pathOf(pr.slice().reverse().map(r => [x(r.w), y(r.cf)])).replace('M', 'L') + 'Z';
      out += `<path class="fadein" style="--d:1200ms" d="${lift}" fill="url(#${hatch})"/>`;
      const cf = rows.filter(r => r.w >= DEM.promoFrom - 1);
      out += `<path class="draw" style="--d:700ms" pathLength="1" d="${pathOf(cf.map(r => [x(r.w), y(r.cf)]))}" fill="none" stroke="var(--neutral)" stroke-width="1.6" stroke-dasharray="4 4"/>`;
      const act = rows.filter(r => r.actual != null);
      out += `<path class="draw" style="--d:200ms" pathLength="1" d="${pathOf(act.map(r => [x(r.w), y(r.actual)]))}" fill="none" stroke="var(--actual)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      out += `<path class="draw" style="--d:900ms" pathLength="1" d="${pathOf(fc.map(r => [x(r.w), y(r.fc)]))}" fill="none" stroke="var(--pos)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      const tx = x(DEM.today);
      out += `<line x1="${tx}" x2="${tx}" y1="${top - 6}" y2="${bot}" stroke="var(--ink-2)" stroke-width="1" stroke-dasharray="1 3"/>`;
      out += `<circle cx="${tx}" cy="${y(rows[DEM.today - 1].actual)}" r="4" fill="var(--actual)" stroke="#fff" stroke-width="2"/>`;
      (W < 420 ? [1, 8, 12, 20] : [1, 4, 8, 12, 16, 20]).filter(w => w <= rows.length).forEach(w => { out += `<text class="tick" x="${x(w)}" y="${bot + 14}" text-anchor="middle">${w === DEM.today ? 'Today' : 'W' + w}</text>`; });
      const step = x(2) - x(1);
      rows.forEach(r => {
        const v = obs(r), kind = r.actual != null ? 'Actual' : 'Forecast';
        const liftTxt = r.lift ? `<br>Promo effect <span class="mono">${signed(v - r.cf)}k</span>` : '';
        const ci = r.actual == null ? ` <span class="mono">±${f1(r.band)}k</span>` : '';
        const tip = `<b>Week ${r.w}</b><br>${kind} <span class="mono">${f1(v)}k</span>${ci}` + (r.w >= DEM.promoFrom - 1 ? `<br>Without promo <span class="mono">${f1(r.cf)}k</span>` : '') + liftTxt;
        out += `<g data-tip='${esc(tip)}'><rect class="hit" x="${x(r.w) - step / 2}" y="${top - 6}" width="${step}" height="${bot - top + 6}"/>
          <line class="hl" x1="${x(r.w)}" x2="${x(r.w)}" y1="${top - 6}" y2="${bot}" stroke="var(--ink-2)" stroke-width="1" opacity="0" pointer-events="none"/></g>`;
      });
      const defs = `<defs><pattern id="${hatch}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="5" height="5" fill="rgba(37,125,224,.10)"/><line x1="0" y1="0" x2="0" y2="5" stroke="rgba(37,125,224,.45)" stroke-width="1.4"/></pattern></defs>`;
      return `<svg class="chart" viewBox="0 0 ${W} ${H}" style="height:${H}px">${defs}${out}</svg>`;
    }

    function forestHTML() {
      const min = -3, max = 3, pct = v => (v - min) / (max - min) * 100;
      const rows = CHURN.effects.map((e, i) => {
        const [name, cond, v, lo, hi] = e;
        const color = v > 0 ? 'var(--neg)' : 'var(--pos)';
        const tip = `<b>${name} ${cond}</b><br>Effect on churn <span class="mono">${signed(v)} pp</span><br>90% CI <span class="mono">${signed(lo)} to ${signed(hi)}</span>`;
        return `<div class="frow" data-tip='${esc(tip)}'>
          <div class="lb"><b>${name}</b> ${cond}</div>
          <div class="fplot">
            <div class="ci" style="--i:${i};--o:${v > 0 ? '0%' : '100%'};left:${pct(lo)}%;width:${pct(hi) - pct(lo)}%;background:${color};color:${color}"></div>
            <div class="pt" style="--i:${i};left:${pct(v)}%;background:${color}"></div>
          </div>
          <div class="pv">${signed(v)} pp</div>
        </div>`;
      }).join('');
      const ticks = [-3, -2, -1, 0, 1, 2, 3].map(t => `<span style="left:${pct(t)}%">${t > 0 ? '+' + t : t === 0 ? '0' : '−' + -t}</span>`).join('');
      return `<div class="forest">${rows}
        <div class="frow axis"><div class="lb">← lowers churn</div><div class="fplot">${ticks}</div><div class="lb" style="text-align:right">raises →</div></div>
      </div>`;
    }

    function marginSVG(W, H) {
      const L = 30, R = W - 100, top = 12, bot = H - 24;
      const q = MARGIN.quarters, x = scale(0, q.length - 1, L, R), y = scale(37.5, 41, bot, top);
      let out = '';
      [38, 39, 40, 41].forEach(t => { out += `<line class="gridline" x1="${L}" x2="${R + 6}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${L - 6}" y="${y(t) + 3}" text-anchor="end">${t}%</text>`; });
      const every = W < 420 ? 4 : 2;
      q.forEach((lab, i) => { if (i % every === 0) out += `<text class="tick" x="${x(i)}" y="${bot + 15}" text-anchor="middle">${lab}</text>`; });
      const last = MARGIN.actual.length - 1, fi = q.length - 1;
      out += `<g class="fadein" style="--d:1300ms" stroke="var(--pos)" stroke-width="1.5" opacity=".55">
        <line x1="${x(fi)}" x2="${x(fi)}" y1="${y(MARGIN.ci[0])}" y2="${y(MARGIN.ci[1])}"/>
        <line x1="${x(fi) - 4}" x2="${x(fi) + 4}" y1="${y(MARGIN.ci[0])}" y2="${y(MARGIN.ci[0])}"/>
        <line x1="${x(fi) - 4}" x2="${x(fi) + 4}" y1="${y(MARGIN.ci[1])}" y2="${y(MARGIN.ci[1])}"/></g>`;
      out += `<path class="draw" style="--d:300ms" pathLength="1" d="${pathOf(MARGIN.actual.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="var(--actual)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      out += `<path class="draw" style="--d:1100ms" pathLength="1" d="M${x(last)} ${y(MARGIN.actual[last])} L${x(fi)} ${y(MARGIN.hedged)}" stroke="var(--alt)" stroke-width="2" stroke-dasharray="4 3" fill="none"/>`;
      out += `<path class="draw" style="--d:1100ms" pathLength="1" d="M${x(last)} ${y(MARGIN.actual[last])} L${x(fi)} ${y(MARGIN.forecast)}" stroke="var(--pos)" stroke-width="2" fill="none"/>`;
      out += `<g class="fadein" style="--d:1500ms">
        <circle cx="${x(fi)}" cy="${y(MARGIN.hedged)}" r="4.5" fill="var(--alt)" stroke="#fff" stroke-width="2"/>
        <circle cx="${x(fi)}" cy="${y(MARGIN.forecast)}" r="4.5" fill="var(--pos)" stroke="#fff" stroke-width="2"/>
        <text class="val" x="${x(fi) + 12}" y="${y(MARGIN.hedged) + 4}">${MARGIN.hedged}%</text>
        <text class="cat" x="${x(fi) + 52}" y="${y(MARGIN.hedged) + 4}">with hedge</text>
        <text class="val" x="${x(fi) + 12}" y="${y(MARGIN.forecast) + 4}">${MARGIN.forecast}%</text>
        <text class="cat" x="${x(fi) + 52}" y="${y(MARGIN.forecast) + 4}">base</text></g>`;
      out += `<circle cx="${x(last)}" cy="${y(MARGIN.actual[last])}" r="3.5" fill="var(--actual)" stroke="#fff" stroke-width="1.5"/>`;
      const step = x(1) - x(0);
      q.forEach((lab, i) => {
        const tip = i <= last ? `<b>${lab}</b><br>Actual <span class="mono">${MARGIN.actual[i]}%</span>`
          : `<b>${lab} forecast</b><br>Base <span class="mono">${MARGIN.forecast}%</span> (80% CI <span class="mono">${MARGIN.ci[0]}–${MARGIN.ci[1]}</span>)<br>With fuel hedge <span class="mono">${MARGIN.hedged}%</span>`;
        out += `<g data-tip='${esc(tip)}'><rect class="hit" x="${x(i) - step / 2}" y="${top}" width="${step}" height="${bot - top}"/>
          <line class="hl" x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${bot}" stroke="var(--ink-2)" stroke-width="1" opacity="0" pointer-events="none"/></g>`;
      });
      return `<svg class="chart" viewBox="0 0 ${W} ${H}" style="height:${H}px">${out}</svg>`;
    }

    function chainHTML() {
      const arrow = '<svg viewBox="0 0 30 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1 5h27M24 1l4 4-4 4"/></svg>';
      const n = MARGIN.chain.length;
      let html = '', k = 0;
      MARGIN.chain.forEach(([label, v, unit], i) => {
        const up = v > 0, isOut = i === n - 1;
        const color = isOut ? (up ? 'var(--pos)' : 'var(--neg)') : (up ? 'var(--neg)' : 'var(--pos)'); // a rising cost is bad
        const tip = `<b>${label}</b><br>Forecast change <span class="mono">${signed(v)}${unit}</span>`;
        html += `<div class="node ${isOut ? 'out' : ''}" style="--i:${k++}" data-tip='${esc(tip)}'>
          <small>${label}</small><b><em style="color:${color}">${up ? '▲' : '▼'}</em>${signed(v)}${unit}</b></div>`;
        if (!isOut) {
          const linkTip = `<b>${label} → ${MARGIN.chain[i + 1][0]}</b><br>Elasticity <span class="mono">${MARGIN.elast[i]}</span>`;
          html += `<div class="link" style="--i:${k++}" data-tip='${esc(linkTip)}'>${arrow}<span>${MARGIN.elast[i]}</span></div>`;
        }
      });
      return `<div class="chain">${html}</div>`;
    }

    // Fill a card's .slot with a chart drawn at the slot's measured size.
    function drawSlot(full, draw) {
      const slot = full.querySelector('.slot');
      const w = Math.floor(slot.clientWidth), h = Math.floor(slot.clientHeight);
      slot.innerHTML = w > 0 && h > 0 ? draw(w, h) : '';
    }

    const lastActual = MARGIN.actual[MARGIN.actual.length - 1];
    return [
      {
        id: 'revenue',
        compact: () => `<span class="ic">${ICON.revenue}</span><span class="t">Revenue forecast</span><span class="m"><span class="mono">$${f1(REV.end)}M</span> · ${signed(REV.qoq)}% QoQ</span>`,
        full: () => `
          <div class="hd">
            <span class="ic">${ICON.revenue}</span><h3>Revenue forecast<small>Q4 → Q1 bridge by causal driver</small></h3>
            <div class="r"><b data-count="${REV.end}" data-dec="1" data-pre="$" data-suf="M">$${f1(REV.end)}M</b><span>Q1 FY27 · 80% CI $${REV.ci[0]}–${REV.ci[1]}M</span></div>
          </div>
          <div class="slot" style="margin-top:6px"></div>`,
        mount: (full, ctx) => drawSlot(full, (w, h) => waterfallSVG(w, h)),
      },
      {
        id: 'demand',
        compact: () => `<span class="ic">${ICON.demand}</span><span class="t">Demand forecast</span><span class="m"><span class="mono">${signed(DEM.liftPct)}%</span> causal promo lift</span>`,
        full: ctx => `
          <div class="hd">
            <span class="ic">${ICON.demand}</span><h3>Demand forecast<small>SKU family A · weekly units</small></h3>
            <div class="r"><b data-count="${DEM.liftPct.toFixed(1)}" data-dec="1" data-pre="+" data-suf="%">${signed(DEM.liftPct)}%</b><span>lift caused by spring promo</span></div>
          </div>
          <div class="slot" style="margin-top:8px"></div>
          <div class="legend">
            <span><i style="border-color:var(--actual)"></i>Actual</span>
            <span><i style="border-color:var(--pos)"></i>Forecast ± 80%</span>
            <span><i class="dash" style="border-color:var(--neutral)"></i>Without promo</span>
            <span><i class="box" style="background:repeating-linear-gradient(45deg, rgba(37,125,224,.45) 0 1.4px, rgba(37,125,224,.10) 1.4px 4px)"></i>Promo effect</span>
          </div>`,
        mount: (full, ctx) => drawSlot(full, (w, h) => demandSVG(ctx.uid, w, h)),
      },
      {
        id: 'churn',
        compact: () => `<span class="ic">${ICON.churn}</span><span class="t">Churn forecast</span><span class="m"><span class="mono">${CHURN.rate}%</span> · ${CHURN.atRisk.toLocaleString('en-US')} accounts at risk</span>`,
        full: () => `
          <div class="hd">
            <span class="ic">${ICON.churn}</span><h3>Churn forecast<small>Causal effects on next-quarter churn · 90% CI</small></h3>
            <div class="r"><b data-count="${CHURN.rate}" data-dec="1" data-suf="%">${CHURN.rate}%</b><span>${CHURN.atRisk.toLocaleString('en-US')} of ${CHURN.accounts.toLocaleString('en-US')} accounts</span></div>
          </div>
          ${forestHTML()}
          <div class="insight">${CHURN.insight}</div>`,
      },
      {
        id: 'margin',
        compact: () => `<span class="ic">${ICON.margin}</span><span class="t">Gross margin</span><span class="m"><span class="mono">${MARGIN.forecast}%</span> · ${signed(MARGIN.forecast - lastActual)} pts next quarter</span>`,
        full: () => `
          <div class="hd">
            <span class="ic">${ICON.margin}</span><h3>Gross margin<small>Fuel shock passes through freight to COGS</small></h3>
            <div class="r"><b data-count="${MARGIN.forecast}" data-dec="1" data-suf="%">${MARGIN.forecast}%</b><span>${MARGIN.quarters[MARGIN.quarters.length - 1]} · fuel hedge recovers ${signed(MARGIN.hedged - MARGIN.forecast)} pts</span></div>
          </div>
          ${chainHTML()}
          <div class="slot" style="margin-top:6px"></div>`,
        mount: (full, ctx) => drawSlot(full, (w, h) => marginSVG(w, h)),
      },
    ];
  }

  /* ===================================================================
     The widget
     =================================================================== */
  const DEFAULTS = {
    cards: null, start: 0, autoplay: true, interval: 3400, direction: -1,
    // size — any of these can be passed from the call site; null means "derive it"
    width: null, height: null, aspectRatio: null,
    pillWidth: null, pillHeight: 60, gap: 12, stageHeight: null,
    keyboard: true, wheel: true, swipe: true, tooltips: true, label: 'Notifications',
  };
  const SIZE_KEYS = ['width', 'height', 'aspectRatio', 'pillWidth', 'pillHeight', 'gap', 'stageHeight'];
  const BASE_W = 560, MIN_W = 360, MIN_H = 220;

  /** '7:4', '16/9', 1.75 → number (width ÷ height), or null. */
  function parseRatio(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v > 0 ? v : null;
    const m = String(v).trim().match(/^(\d*\.?\d+)\s*[:/x]\s*(\d*\.?\d+)$/);
    const n = m ? +m[1] / +m[2] : parseFloat(v);
    return n > 0 && isFinite(n) ? n : null;
  }

  /** Works out every size from whatever the call site passed. */
  function resolveSize(o) {
    const ratio = parseRatio(o.aspectRatio);
    if (o.aspectRatio != null && !ratio) console.warn('NotificationCards: ignoring invalid aspectRatio', o.aspectRatio);
    let width = o.width != null ? +o.width : (o.height != null && ratio ? +o.height * ratio : BASE_W);
    let height = o.height != null ? +o.height : width / (ratio || 2);
    if (width < MIN_W || height < MIN_H) {
      console.warn(`NotificationCards: card size ${Math.round(width)}×${Math.round(height)} is below the ${MIN_W}×${MIN_H} minimum; using the minimum.`);
      width = Math.max(MIN_W, width); height = Math.max(MIN_H, height);
    }
    width = Math.round(width); height = Math.round(height);
    const pillHeight = Math.round(+o.pillHeight || 60);
    const gap = Math.round(o.gap != null ? +o.gap : 12);
    const pillWidth = Math.round(Math.min(width, o.pillWidth != null ? +o.pillWidth : width * 510 / 560));
    const stageHeight = Math.round(o.stageHeight != null ? +o.stageHeight : height + 4 * pillHeight + 2 * gap + 96);
    return { width, height, pillWidth, pillHeight, gap, stageHeight };
  }

  class NotificationCards {
    static #seq = 0;
    #o; #host; #root; #stage; #tip = null; #ro = null;
    #cards = []; #active = 0; #playing = false; #timer = 0;
    #events = new Map(); #cleanup = []; #ctx; #size;

    /**
     * @param {string|Element} target  Container element or selector.
     * @param {object} [options]       See the options list at the top of this file.
     */
    constructor(target, options = {}) {
      const host = typeof target === 'string' ? document.querySelector(target) : target;
      if (!host) throw new Error('NotificationCards: container not found: ' + target);
      this.#host = host;
      this.#o = { ...DEFAULTS, ...options };
      this.#size = resolveSize(this.#o);
      const defs = this.#o.cards || forecastCards();
      if (!defs.length) throw new Error('NotificationCards: no cards to show');

      injectStyles(host.ownerDocument);
      this.#ctx = { uid: 'ncw' + (++NotificationCards.#seq), helpers, width: this.#size.width, height: this.#size.height };
      this.#buildDom(defs);
      this.#mountAll();
      this.#bindInput();
      if (this.#o.tooltips) this.#bindTooltips();

      const n = this.#cards.length;
      this.#active = ((this.#o.start % n) + n) % n;
      this.#layout(true);
      this.#activate(this.#cards[this.#active]);
      if (this.#o.autoplay) this.play();
    }

    /* ----- public API ----- */
    get index() { return this.#active; }
    get length() { return this.#cards.length; }
    get playing() { return this.#playing; }
    get element() { return this.#root; }
    /** The resolved size: { width, height, pillWidth, pillHeight, gap, stageHeight }. */
    get size() { return { ...this.#size }; }

    /**
     * Change the size after creation. Takes the same size options as the constructor:
     * width, height, aspectRatio, pillWidth, pillHeight, gap, stageHeight.
     * Options you leave out keep their current call-site values.
     */
    setSize(opts = {}) {
      for (const k of SIZE_KEYS) if (k in opts) this.#o[k] = opts[k];
      // a new width or height overrides the other derived from an old ratio, unless both are given
      if (('width' in opts) !== ('height' in opts) && !('aspectRatio' in opts) && this.#o.aspectRatio != null) {
        if ('width' in opts) this.#o.height = null; else this.#o.width = null;
      }
      this.#size = resolveSize(this.#o);
      this.#ctx.width = this.#size.width; this.#ctx.height = this.#size.height;
      this.#applySize();
      this.refresh();
      this.#emit('resize', this.size);
    }

    /** Advance in the autoplay direction. */
    next() { this.step(this.#o.direction); }
    /** Go back against the autoplay direction. */
    prev() { this.step(-this.#o.direction); }
    /** Move by delta cards: +1 brings the card below to the middle, -1 the card above. */
    step(delta) { this.goTo(this.#active + delta); }

    goTo(index) {
      const n = this.#cards.length;
      const i = ((index % n) + n) % n;
      if (i === this.#active) return;
      this.#active = i;
      this.#tip?.classList.remove('on');
      this.#layout();
      this.#activate(this.#cards[i]);
      this.#schedule();
      this.#emit('change', { index: i, id: this.#cards[i].def.id });
    }

    play() { this.toggle(true); }
    pause() { this.toggle(false); }
    toggle(force) {
      const next = force ?? !this.#playing;
      const changed = next !== this.#playing;
      this.#playing = next;
      this.#schedule();
      if (changed) this.#emit('playstate', { playing: next });
    }

    /** Re-measure and re-position (e.g. after the container became visible). */
    refresh() {
      this.#fit();
      this.#mountAll();
      this.#layout(true);
      this.#activate(this.#cards[this.#active]);
    }

    on(type, fn) {
      if (!this.#events.has(type)) this.#events.set(type, new Set());
      this.#events.get(type).add(fn);
      return () => this.off(type, fn);
    }
    off(type, fn) { this.#events.get(type)?.delete(fn); }

    /** Stop timers, remove listeners and DOM. The instance cannot be reused. */
    destroy() {
      clearTimeout(this.#timer);
      this.#cleanup.forEach(fn => fn());
      this.#cleanup = [];
      this.#ro?.disconnect();
      this.#tip?.remove();
      this.#root?.remove();
      this.#events.clear();
      this.#cards = [];
    }

    /* ----- internals ----- */
    #emit(type, detail) {
      this.#events.get(type)?.forEach(fn => { try { fn(detail, this); } catch (e) { console.error(e); } });
      this.#root.dispatchEvent(new CustomEvent('ncw:' + type, { detail }));
    }

    #listen(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      this.#cleanup.push(() => target.removeEventListener(type, fn, opts));
    }

    #buildDom(defs) {
      const o = this.#o, doc = this.#host.ownerDocument;
      const root = doc.createElement('div');
      root.className = 'ncw';

      const stage = doc.createElement('div');
      stage.className = 'ncw-stage';
      stage.tabIndex = 0;
      stage.setAttribute('role', 'region');
      stage.setAttribute('aria-roledescription', 'carousel');
      stage.setAttribute('aria-label', o.label);
      root.appendChild(stage);

      this.#cards = defs.map((def, i) => {
        const el = doc.createElement('article');
        el.className = 'ncw-card';
        const call = v => typeof v === 'function' ? v(this.#ctx) : (v ?? '');
        el.innerHTML = `<div class="ncw-full">${call(def.full)}</div><div class="ncw-compact">${call(def.compact)}</div>`;
        this.#listen(el, 'click', () => { if (i !== this.#active) this.goTo(i); });
        stage.appendChild(el);
        return { def, el, full: el.querySelector('.ncw-full'), index: i, off: null, side: 1 };
      });

      this.#root = root;
      this.#stage = stage;
      this.#applySize();
      this.#host.appendChild(root);
      this.#fit();
      if (typeof ResizeObserver !== 'undefined') {
        this.#ro = new ResizeObserver(() => this.#fit());
        this.#ro.observe(root);
      }
    }

    /** Push the resolved size into CSS variables and the stage box. */
    #applySize() {
      const z = this.#size;
      this.#root.style.setProperty('--ncw-w', z.width + 'px');
      this.#root.style.setProperty('--ncw-h', z.height + 'px');
      this.#root.style.setProperty('--ncw-ph', z.pillHeight + 'px');
      this.#stage.style.width = (z.width + 40) + 'px';
      this.#stage.style.height = z.stageHeight + 'px';
    }

    /** Let each card draw size-dependent content (charts) into its expanded view. */
    #mountAll() {
      this.#cards.forEach(c => {
        if (!c.def.mount) return;
        try { c.def.mount(c.full, this.#ctx); } catch (e) { console.error(e); }
      });
    }

    /** Scale the stage down when the container is narrower than the cards. */
    #fit() {
      const stageW = this.#size.width + 40;
      const avail = this.#root.clientWidth || stageW;
      const s = Math.min(1, avail / stageW);
      this.#stage.style.transform = `translateX(-50%) scale(${s})`;
      this.#root.style.height = Math.round(this.#size.stageHeight * s) + 'px';
    }

    #bindInput() {
      const o = this.#o, stage = this.#stage;
      if (o.keyboard) this.#listen(stage, 'keydown', e => {
        if (e.key === 'ArrowUp') { e.preventDefault(); this.step(-1); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); this.step(1); }
        else if (e.key === ' ') { e.preventDefault(); this.toggle(); }
      });
      if (o.wheel) {
        let lock = 0;
        this.#listen(stage, 'wheel', e => {
          e.preventDefault();
          const now = Date.now();
          if (now < lock || Math.abs(e.deltaY) < 8) return;
          lock = now + 650;
          this.step(e.deltaY > 0 ? 1 : -1);
        }, { passive: false });
      }
      if (o.swipe) {
        let y0 = null;
        this.#listen(stage, 'touchstart', e => { y0 = e.touches[0].clientY; }, { passive: true });
        this.#listen(stage, 'touchend', e => {
          if (y0 == null) return;
          const dy = e.changedTouches[0].clientY - y0; y0 = null;
          if (Math.abs(dy) > 30) this.step(dy < 0 ? 1 : -1);
        });
      }
    }

    #bindTooltips() {
      const doc = this.#host.ownerDocument;
      const tip = this.#tip = doc.createElement('div');
      tip.className = 'ncw-tip';
      tip.setAttribute('role', 'tooltip');
      doc.body.appendChild(tip);
      let cur = null;
      const clear = () => { cur?.querySelector('.hl')?.classList.remove('on'); cur = null; tip.classList.remove('on'); };
      this.#listen(this.#root, 'mouseover', e => {
        const t = e.target.closest('[data-tip]');
        const ok = t && t.closest('.ncw-card.is-active') && this.#root.contains(t);
        if (cur && cur !== t) cur.querySelector('.hl')?.classList.remove('on');
        if (!ok) { clear(); return; }
        cur = t;
        tip.innerHTML = t.dataset.tip;
        t.querySelector('.hl')?.classList.add('on');
        tip.classList.add('on');
      });
      this.#listen(this.#root, 'mousemove', e => {
        if (!cur) return;
        tip.style.left = e.clientX + 'px';
        tip.style.top = e.clientY + 'px';
      });
      this.#listen(this.#root, 'mouseleave', clear);
    }

    #schedule() {
      clearTimeout(this.#timer);
      if (!this.#playing) return;
      this.#timer = setTimeout(() => this.next(), this.#o.interval);
    }

    #activate(card) {
      this.#cards.forEach(c => { if (c !== card) c.el.classList.remove('play'); });
      card.el.classList.remove('play');
      void card.el.offsetWidth;                 // restart CSS animations
      card.el.classList.add('play');
      card.full.querySelectorAll('[data-count]').forEach(el => countUp(el));
      card.def.onActivate?.(card.full, this.#ctx);
    }

    #layout(instant = false) {
      const { pillHeight: pillH, gap, width: fullW, pillWidth: pillW } = this.#size;
      const n = this.#cards.length;
      const stageH = this.#stage.clientHeight;
      const H = this.#cards[this.#active].full.offsetHeight;
      const top0 = Math.round((stageH - H) / 2);
      const slotTop = {
        '-2': top0 - gap - pillH - pillH * .7,
        '-1': top0 - gap - pillH,
        '0': top0,
        '1': top0 + H + gap,
        '2': top0 + H + gap + pillH * .7,
      };
      const place = (el, key) => {
        const far = Math.abs(+key) >= 2;
        el.style.transform = `translate3d(-50%, ${slotTop[key]}px, 0) scale(${far ? .92 : 1})`;
        el.style.opacity = far ? 0 : 1;
        el.style.filter = far ? 'blur(6px)' : 'none';
      };

      this.#cards.forEach(c => {
        let off = ((c.index - this.#active) % n + n) % n;
        if (off > n / 2) off -= n;
        const prev = c.off, el = c.el;
        const far = Math.abs(off) >= 2, wasFar = prev != null && Math.abs(prev) >= 2;
        // a hidden card waits at the end it left from
        let side;
        if (!far) side = Math.sign(off);
        else if (prev == null || prev === 0) side = Math.sign(off) || 1;
        else if (!wasFar) side = Math.sign(prev);
        else side = c.side;

        const jump = instant || prev == null || (wasFar && far);
        if (!jump && wasFar && !far && off !== 0 && c.side !== side) {
          // re-entering from the other end: park it there first, then animate in
          el.classList.add('no-anim');
          place(el, String(2 * side));
          void el.offsetWidth;
          el.classList.remove('no-anim');
        }
        el.classList.toggle('no-anim', jump);
        c.off = off; c.side = side;

        el.classList.toggle('is-active', off === 0);
        el.style.width = (off === 0 ? fullW : pillW) + 'px';
        el.style.height = (off === 0 ? H : pillH) + 'px';
        place(el, far ? String(2 * side) : String(off));
        el.style.zIndex = off === 0 ? 3 : far ? 1 : 2;
        el.style.pointerEvents = far ? 'none' : 'auto';
        el.setAttribute('aria-hidden', far ? 'true' : 'false');
        if (jump) { void el.offsetWidth; requestAnimationFrame(() => el.classList.remove('no-anim')); }
      });
    }
  }

  NotificationCards.defaults = DEFAULTS;
  NotificationCards.helpers = helpers;
  NotificationCards.icons = ICON;
  NotificationCards.forecastData = forecastData;
  NotificationCards.forecastCards = forecastCards;

  return NotificationCards;
});
