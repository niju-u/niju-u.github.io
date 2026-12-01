/* Builds the paginated PDF layout from index.html.
   All text, images and links are read from the site; colours and fonts come from
   its stylesheet and font link. Nothing about the portfolio is written here. */

const SITE = new URL('../../', import.meta.url);
const CONTENT_WIDTH_PX = (174 / 25.4) * 96;
const IMAGE_SCALE = 2.6; // ~250 ppi at the size each image is placed

/* ---------- Helpers ---------- */
const get = async (path) => {
  const res = await fetch(new URL(path, SITE), { cache: 'no-store' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
};

let site; // index.html, parsed; set by build()
const $ = (sel, root = site) => {
  const el = root.querySelector(sel);
  if (!el) throw new Error(`Portfolio PDF: "${sel}" not found in index.html`);
  return el;
};
const $$ = (sel, root = site) => [...root.querySelectorAll(sel)];
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
const html = (sel, root) => $(sel, root).innerHTML;
const make = (markup) => {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild;
};

/* Site-relative links become absolute so they work from a saved PDF. */
let live, name, role;
const absolute = (a) => new URL(a.getAttribute('href'), live).href;
const readable = (url) => url.replace(/^(https?:\/\/(www\.)?|mailto:)/, '').replace(/\/$/, '');
const anchor = (href, inner) => `<a href="${href}">${inner}</a>`;
const isLive = (a) => !a.matches('[aria-disabled="true"], [href^="#"]');
const icon = (id) => `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;

/* Screenshots are resampled to JPEG for the size they are printed at: Chrome would
   otherwise re-encode .webp files losslessly and make the PDF many times larger. */
async function image(img, widthRatio = 1) {
  const src = new Image();
  src.src = new URL(img.getAttribute('src'), SITE);
  await src.decode();
  const w = Math.round(Math.min(src.naturalWidth, CONTENT_WIDTH_PX * widthRatio * IMAGE_SCALE));
  const h = Math.round((w * src.naturalHeight) / src.naturalWidth);
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  const out = document.createElement('img');
  out.src = canvas.toDataURL('image/jpeg', 0.88);
  out.alt = img.alt;
  out.width = w;
  out.height = h;
  return out.outerHTML;
}

/* ---------- Design system: reuse the site's tokens, fonts and icons ---------- */
async function loadDesign() {
  const css = await get('assets/css/styles.css');
  const tokens = css.match(/:root\s*\{[^}]*\}/);
  if (!tokens) throw new Error('Portfolio PDF: no :root tokens in styles.css');
  document.head.prepend(make(`<style>${tokens[0]}</style>`));

  const sheets = $$('link[href*="fonts.googleapis.com/css"]').map((l) => l.href);
  const cjk = [...new Set(site.body.textContent.match(/[　-ヿ㐀-鿿＀-￯]/g) || [])].join('');
  if (cjk) sheets.push(`https://fonts.googleapis.com/css2?family=Noto+Sans+JP&text=${encodeURIComponent(cjk)}`);
  await Promise.all(sheets.map((href) => new Promise((ok, fail) => {
    const link = document.createElement('link');
    Object.assign(link, { rel: 'stylesheet', href, onload: ok, onerror: () => fail(new Error(`Could not load fonts: ${href}`)) });
    document.head.append(link);
  })));

  // Load every face up front: layout is measured later and must not shift.
  const faces = await Promise.all([...document.fonts].map((f) => f.load()));
  const loaded = new Set(faces.map((f) => f.family.replace(/["']/g, '')));
  for (const token of ['--font-sans', '--font-serif', '--font-mono']) {
    const family = getComputedStyle(document.documentElement).getPropertyValue(token).split(',')[0].replace(/["']/g, '').trim();
    if (!loaded.has(family)) throw new Error(`Font "${family}" did not load`);
  }
  document.body.append(make(`<svg width="0" height="0" style="position:absolute" aria-hidden="true">${$$('symbol').map((s) => s.outerHTML).join('')}</svg>`));
}

/* ---------- Pagination ----------
   A section is a list of blocks that are never split. Blocks fill the page in
   order; one that does not fit moves whole to a continuation page. */
let page;
const sections = [];
const bodyOf = (p) => p.firstElementChild;
const spills = (p) => {
  const b = bodyOf(p);
  return b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1;
};

function newPage(cls = '') {
  page = make(`
    <section class="page ${cls}">
      <div class="page__body"></div>
      <footer class="page__foot">
        <span class="mark">${html('.nav__mark')}<i></i></span>
        <span>${name} — ${role}</span>
        <span class="page__num"></span>
      </footer>
    </section>`);
  document.body.append(page);
  return page;
}

const head = (s) => make(`
  <header class="head"><span class="head__num">${s.num}</span><span>${s.label}</span><span class="head__rule"></span></header>`);

/* A "fresh" block always opens a new page; "flow" lets a section start on the
   previous section's page. The section head stays with its first block. */
function addSection({ id, label, blocks, flow = false, cls = '' }) {
  const s = { num: String(sections.length + 1).padStart(2, '0'), id: `pdf-${id}`, label };
  sections.push(s);
  const opener = make(`<div class="opener" id="${s.id}"></div>`);
  opener.append(head(s), blocks[0]);

  [opener, ...blocks.slice(1)].forEach((block, i) => {
    if (i ? !block.classList.contains('fresh') : flow) {
      bodyOf(page).append(block);
      if (!spills(page)) return;
      block.remove();
    }
    newPage(cls);
    if (i) bodyOf(page).append(head(s));
    bodyOf(page).append(block);
    if (spills(page)) throw new Error(`Portfolio PDF: a block in "${label}" does not fit on one page`);
  });
  s.page = opener.closest('.page');
}

/* ---------- Pages ---------- */
function cover() {
  newPage('page--cover');
  bodyOf(page).append(make(`
    <div class="cover">
      <div class="cover__top"><span class="mark mark--big">${html('.nav__mark')}<i></i></span>${anchor(live, readable(live))}</div>
      <div class="cover__main">
        <h1 class="cover__name">${name.replace(/(\S+)$/, '<em>$1</em>')}</h1>
        <p class="cover__role">${role}</p>
        <p class="cover__line">${$$('.hero__title .line__inner').map((l) => l.innerHTML).join(' ')}</p>
        <p class="cover__desc">${html('.hero__desc')}</p>
      </div>
      <nav class="toc"></nav>
      <div class="cover__meta">${$$('.hero__meta span:not(.hero__meta-line)').map((s) => `<span>${s.innerHTML}</span>`).join('<i></i>')}</div>
    </div>`));
  return page;
}

const labelOf = (sel) => html(`${sel} .section__label`);

function about() {
  addSection({
    id: 'about', label: labelOf('#about'), blocks: [
      make(`<h2 class="statement">${html('.about__statement')}</h2>`),
      make(`
        <div class="about">
          <div>${$$('.about__body > p').map((p) => `<p>${p.innerHTML}</p>`).join('')}</div>
          <div class="stats">${$$('.stat').map((s) => `<div><b>${html('dd', s)}</b><span>${html('dt', s)}</span></div>`).join('')}</div>
        </div>`),
      make(`<div class="principles">${$$('.principle').map((p) => `<div><em>${html('.principle__num', p)}</em><h3>${html('h3', p)}</h3><p>${html('p', p)}</p></div>`).join('')}</div>`),
    ],
  });
}

function skills() {
  const groups = $$('.chip[data-filter]').filter((c) => c.dataset.filter !== 'all');
  addSection({
    id: 'skills', label: labelOf('#skills'), blocks: [
      make(`<div class="intro"><h2 class="display">${html('#skills-title')}</h2><p>${html('.skills__intro p')}</p></div>`),
      ...groups.map((g) => make(`
        <div class="skillset" style="--c: var(--cat-${g.dataset.filter})">
          <h3><i></i>${g.textContent}</h3>
          <ul>${$$(`.el[data-cat="${g.dataset.filter}"]`).map((e) => `
            <li><span class="n">${html('.el__n', e)}</span><span class="sym">${html('.el__sym', e)}</span><b>${html('.el__name', e)}</b><small>${html('.el__note', e)}</small></li>`).join('')}</ul>
        </div>`)),
    ],
  });
}

const tags = (root) => `<ul class="tags">${$$('.tags li', root).map((t) => `<li>${t.innerHTML}</li>`).join('')}</ul>`;

/* Real links print their URL; disabled ones stay as a muted note; in-page jumps are dropped. */
const links = (root) => $$('.case__links .link-arrow', root).map((a) => {
  if (isLive(a)) return `<p class="link">${anchor(absolute(a), `${text(a)} <span>${readable(absolute(a))}</span> ${icon('i-arrow')}`)}</p>`;
  return a.matches('[aria-disabled="true"]') ? `<p class="link link--off">${text(a)}</p>` : '';
}).join('');

async function caseBlocks(el, intro) {
  const body = $('.case__body', el);
  const inset = el.querySelector('.case__inset');
  const url = $$('.case__links .link-arrow', body).find(isLive);
  const shot = await image($('.case__frame img', el));
  const lead = make(`
    <div class="case fresh">
      ${intro}
      <div class="shot">${url ? anchor(absolute(url), shot) : shot}</div>
      <div class="case__head">
        <span class="case__index">${html('.case__index', el)}</span>
        <div class="case__id"><p class="tag">${html('.case__tag', body)}</p><h3 class="case__title">${html('.case__title', body)}</h3><p class="case__client">${html('.case__client', body)}</p></div>
        ${inset ? `<figure>${await image($('img', inset), 0.34)}<figcaption>${html('figcaption', inset)}</figcaption></figure>` : ''}
      </div>
    </div>`);
  const rows = $$('.case__study > div', body).map((d) => make(`<dl class="study"><dt>${html('dt', d)}</dt><dd>${html('dd', d)}</dd></dl>`));
  const foot = make(`<div class="case__foot">${tags(body)}${links(body)}</div>`);
  fitScreenshot([lead, ...rows, foot]);

  const related = el.querySelector('.case__sites');
  return [lead, ...rows, foot, ...(related ? await relatedBlocks(related) : [])];
}

/* A case study should read on one page. When its text runs long, crop the bottom of
   the screenshot to make room; past the minimum, the text continues on a new page. */
const MIN_SHOT_PX = 250;
function fitScreenshot(blocks) {
  const test = newPage();
  bodyOf(test).append(head({ num: '00', label: '-' }), ...blocks);
  const body = bodyOf(test);
  const img = body.querySelector('.shot img');
  const excess = Math.ceil(blocks.at(-1).getBoundingClientRect().bottom - body.getBoundingClientRect().bottom);
  if (excess > 0) img.style.height = `${Math.max(MIN_SHOT_PX, img.offsetHeight - excess - 4)}px`;
  test.remove();
}

async function relatedBlocks(el) {
  const cards = [];
  const solo = $$('.mini', el).length === 1; // a lone project gets a full-width screenshot
  for (const card of $$('.site', el)) {
    const href = absolute(card);
    cards.push(make(`
      <article class="card">
        <div class="shot">${anchor(href, await image($('img', card), 0.5))}</div>
        <div><p class="tag">${html('.site__loc', card)}</p><h4>${html('.site__name', card)}</h4>
          <p class="link">${anchor(href, `${readable(href)} ${icon('i-arrow')}`)}</p></div>
      </article>`));
  }
  for (const mini of $$('.mini', el)) {
    const body = $('.mini__body', mini);
    cards.push(make(`
      <article class="card ${solo ? 'card--solo' : 'card--tall'}">
        <div class="shot">${anchor(absolute($('.mini__img', mini)), await image($('img', mini), solo ? 1 : 0.5))}</div>
        <div><p class="tag">${html('.case__tag', body)}</p><h4>${html('.mini__title', body)}</h4>
          <p class="card__desc">${html('.mini__desc', body)}</p>${tags(body)}${links(body)}</div>
      </article>`));
  }
  // The heading travels with the first card so it is never left alone at a page end.
  const first = make(`<div class="related fresh"><div class="intro"><h3 class="related__title">${html('.case__sites-title', el)}</h3><p>${html('.case__sites-head p', el)}</p></div></div>`);
  first.append(...cards.slice(0, 1));
  return [first, ...cards.slice(1)];
}

async function work() {
  const intro = `<div class="intro intro--work"><h2 class="display">${html('#work-title')}</h2><p>${html('.work__intro p')}</p></div>`;
  const blocks = [];
  for (const [i, el] of $$('#work .case').entries()) blocks.push(...await caseBlocks(el, i ? '' : intro));
  const personal = site.querySelector('#personal-projects');
  if (personal) blocks.push(...await relatedBlocks(personal));
  addSection({ id: 'work', label: labelOf('#work'), blocks });
}

function services() {
  const rows = $$('.service').map((s) => make(`
    <div class="service"><span>${html('.service__num', s)}</span><h3>${html('.service__title', s)}</h3><p>${html('.service__desc', s)}</p></div>`));
  const first = make(`<div><h2 class="display">${html('#services-title')}</h2></div>`);
  first.append(rows[0]);
  addSection({ id: 'services', label: labelOf('#services'), blocks: [first, ...rows.slice(1)] });
}

function experience() {
  const rows = $$('.journey__item').map((j) => make(`
    <div class="job"><span>${html('.journey__date', j)}</span><div><h3>${html('h4', j)}</h3><p class="job__org">${html('.journey__org', j)}</p></div><p>${html('.journey__desc', j)}</p></div>`));
  addSection({ id: 'experience', label: html('.journey__title'), blocks: rows, flow: true });
}

function contact() {
  const mail = $('.contact__email-link');
  const socials = $$('.socials a').filter((a) => !a.matches('[href^="mailto:"]'));
  // The site shows a live clock here, which means nothing in a document.
  const meta = $$('.contact__meta p').filter((p) => !p.querySelector('[data-clock]'));
  addSection({
    id: 'contact', label: labelOf('#contact'), cls: 'page--contact', blocks: [
      make(`
      <div class="contact">
        <p class="contact__kicker">${html('.contact__kicker')}</p>
        <h2 class="contact__title">${$$('.contact__title .line__inner').map((l) => l.innerHTML).join('<br>')}</h2>
        <p class="label">${html('.contact__email .contact__label')}</p>
        <p class="contact__mail">${anchor(absolute(mail), text(mail))}</p>
        <p class="label">${html('.contact__side .contact__label')}</p>
        <ul class="socials">
          ${socials.map((a) => `<li>${anchor(absolute(a), `${$('svg', a).outerHTML}<b>${text(a)}</b><span>${readable(absolute(a))}</span>${icon('i-arrow')}`)}</li>`).join('')}
        </ul>
        <div class="contact__meta">${meta.map((p) => `<p>${p.innerHTML}</p>`).join('')}</div>
      </div>`),
    ],
  });
}

/* Page numbers and the cover's contents list, once the page count is known. */
function finish(coverPage) {
  const pages = [...document.querySelectorAll('.page')];
  const n = (i) => String(i).padStart(2, '0');
  pages.forEach((p, i) => { $('.page__num', p).textContent = `${n(i + 1)} / ${n(pages.length)}`; });
  $('.toc', coverPage).innerHTML = sections.map((s) =>
    `<a href="#${s.id}"><span>${s.num}</span><b>${s.label}</b><small>${n(pages.indexOf(s.page) + 1)}</small></a>`).join('');
  document.title = `${name} — Portfolio`;
  pages.forEach((p, i) => { if (spills(p)) throw new Error(`Portfolio PDF: page ${i + 1} overflows`); });
  return pages.length;
}

async function build() {
  site = new DOMParser().parseFromString(await get('index.html'), 'text/html');
  $$('[data-pdf="skip"]').forEach((el) => el.remove());
  live = $('link[rel="canonical"]').href;
  name = text($('.loader__name'));
  role = text($('title')).split('—').pop().trim();

  await loadDesign();
  const coverPage = cover();
  about();
  skills();
  await work();
  services();
  experience();
  contact();
  const count = finish(coverPage);
  await Promise.all([...document.images].map((i) => i.decode()));
  return count;
}

/* build.mjs waits for this promise and reports its error, if any. */
window.portfolioReady = build();
