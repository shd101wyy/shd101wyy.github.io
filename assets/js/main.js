/* Yiyi Wang · shd101wyy.github.io
   No dependencies. Everything here is progressive enhancement:
   the page reads fine with JavaScript switched off. */
(function () {
  'use strict';

  var html = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var LANG_KEY = 'lang';
  var TOC_KEY = 'toc';

  function currentLang() {
    return html.classList.contains('zh') ? 'zh' : 'en';
  }

  /* ---------- language ----------
     Both languages are in the markup; `html.zh` chooses one (see style.css). */
  // A page written in one language (a blog post) keeps its own lang and title.
  var fixedLang = html.hasAttribute('data-fixed-lang');

  function applyLang(lang, persist) {
    var zh = lang === 'zh';
    html.classList.toggle('zh', zh);
    if (!fixedLang) {
      html.lang = zh ? 'zh-CN' : 'en';
      var title = zh ? html.dataset.titleZh : html.dataset.titleEn;
      if (title) document.title = title;
    }

    document.querySelectorAll('[data-lang]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.lang === lang));
    });

    // Attributes with their own translation: data-i18n-attr="alt" data-en="…" data-zh="…"
    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      var value = el.dataset[zh ? 'zh' : 'en'];
      if (value != null) el.setAttribute(el.dataset.i18nAttr, value);
    });

    if (persist) {
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* private mode */ }
    }
  }

  document.querySelectorAll('[data-lang]').forEach(function (button) {
    button.addEventListener('click', function () {
      applyLang(button.dataset.lang, true);
    });
  });
  // On a blog post the switch is a pair of links to the other language's page.
  // Following one also makes that language the one for the rest of the site.
  document.querySelectorAll('[data-lang-link]').forEach(function (link) {
    link.addEventListener('click', function () {
      try { localStorage.setItem(LANG_KEY, link.dataset.langLink); } catch (e) { /* private mode */ }
    });
  });
  // the inline <head> script already picked the language; bring title and ARIA in line
  applyLang(currentLang(), false);

  /* ---------- mobile navigation ---------- */
  var navToggle = document.querySelector('.nav-toggle');

  function closeNav() {
    html.classList.remove('nav-open');
    navToggle.setAttribute('aria-expanded', 'false');
  }

  navToggle.addEventListener('click', function () {
    var open = html.classList.toggle('nav-open');
    navToggle.setAttribute('aria-expanded', String(open));
  });
  document.querySelectorAll('.site-nav a').forEach(function (link) {
    link.addEventListener('click', closeNav);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeNav();
  });
  document.addEventListener('click', function (event) {
    if (html.classList.contains('nav-open') && !event.target.closest('.site-header')) closeNav();
  });
  var desktop = window.matchMedia('(min-width: 760px)');
  if (desktop.addEventListener) desktop.addEventListener('change', closeNav);
  else if (desktop.addListener) desktop.addListener(closeNav); // Safari < 14

  /* ---------- collapse the table of contents ----------
     The title is a button once script runs; without it the list stays open.
     The choice is kept from one post to the next, and the inline <head>
     script has already applied it. */
  var tocToggle = document.querySelector('.toc-toggle');
  if (tocToggle) {
    tocToggle.setAttribute('aria-expanded', String(!html.classList.contains('toc-collapsed')));
    tocToggle.addEventListener('click', function () {
      var collapsed = html.classList.toggle('toc-collapsed');
      tocToggle.setAttribute('aria-expanded', String(!collapsed));
      try { localStorage.setItem(TOC_KEY, collapsed ? 'collapsed' : 'open'); } catch (e) { /* private mode */ }
    });
  }

  /* ---------- mark the section being read in the table of contents ----------
     The entry for the last heading to pass just under the header is the
     current one. The browser leaves a heading right there after a click on
     its entry, so that entry is marked at once. */
  var contents = document.querySelector('.toc');
  var tocItems = Array.prototype.slice.call(document.querySelectorAll('.toc a[href^="#"]'))
    .map(function (link) { return { link: link, heading: document.getElementById(link.getAttribute('href').slice(1)) }; })
    .filter(function (item) { return item.heading; });
  var sectionLine = 92;

  function measureSectionLine() {
    // the root's scroll padding is where the browser leaves a heading after a click
    var padding = parseFloat(getComputedStyle(html).scrollPaddingTop);
    sectionLine = (isNaN(padding) ? 84 : padding) + 8;
  }

  function markSection() {
    var current = null;
    tocItems.forEach(function (item) {
      if (item.heading.getBoundingClientRect().top <= sectionLine) current = item.link;
    });
    tocItems.forEach(function (item) {
      if (item.link === current) item.link.setAttribute('aria-current', 'location');
      else item.link.removeAttribute('aria-current');
    });
    // a long contents scrolls inside its box once it is taller than the window,
    // leaving the box's own padding above and below the marked entry
    if (current && contents) {
      var box = contents.getBoundingClientRect();
      var rect = current.getBoundingClientRect();
      if (rect.top < box.top + 16) contents.scrollTop -= box.top + 16 - rect.top;
      else if (rect.bottom > box.bottom - 16) contents.scrollTop += rect.bottom - box.bottom + 16;
    }
  }

  if (tocItems.length) {
    var sectionFrame = 0;
    var markSoon = function () {
      if (!sectionFrame) sectionFrame = requestAnimationFrame(function () { sectionFrame = 0; markSection(); });
    };
    measureSectionLine();
    window.addEventListener('scroll', markSoon, { passive: true });
    window.addEventListener('resize', function () { measureSectionLine(); markSoon(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(markSoon); // a late font moves the headings
    markSection();
  }

  /* ---------- header background once the page scrolls ---------- */
  function onScroll() {
    html.classList.toggle('scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- reveal sections as they enter the viewport ---------- */
  var revealEls = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window) || reduceMotion) {
    revealEls.forEach(function (el) { el.classList.add('in'); });
  } else {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('in');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revealEls.forEach(function (el) { observer.observe(el); });
  }

  /* ---------- pointer spotlight on the project cards ---------- */
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && !reduceMotion) {
    document.querySelectorAll('.project').forEach(function (card) {
      card.addEventListener('pointermove', function (event) {
        var rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', (event.clientX - rect.left) + 'px');
        card.style.setProperty('--my', (event.clientY - rect.top) + 'px');
      });
    });
  }

  /* ---------- copy the install command, an email address, a block of code ----------
     A button carries either the text itself (data-copy) or the id of the
     element to copy (data-copy-target). */
  function fallbackCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (e) { /* nothing more to try */ }
    document.body.removeChild(area);
  }

  document.querySelectorAll('[data-copy], [data-copy-target]').forEach(function (button) {
    var resetTimer;
    button.addEventListener('click', function () {
      var target = button.dataset.copyTarget ? document.querySelector(button.dataset.copyTarget) : null;
      var text = button.dataset.copy != null ? button.dataset.copy : (target ? target.textContent : '');
      var settled = false;
      var done = function () {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        button.classList.add('is-done');
        clearTimeout(resetTimer);
        resetTimer = setTimeout(function () { button.classList.remove('is-done'); }, 1800);
      };
      // Some embedded browsers neither resolve nor reject writeText (a permission
      // prompt that nobody answers). Don't leave the click without a result.
      var watchdog = setTimeout(function () { fallbackCopy(text); done(); }, 1000);
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
      } else {
        fallbackCopy(text);
        done();
      }
    });
  });

  /* ---------- hint that a code window or command scrolls sideways ----------
     Adds a right-edge fade (CSS) while there is more content to the right. */
  document.querySelectorAll('.window-body, .install-cmd, .code-block pre').forEach(function (body) {
    var update = function () {
      body.classList.toggle('can-scroll', body.scrollWidth - body.scrollLeft - body.clientWidth > 2);
    };
    body.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(update);
    update();
  });

  /* ---------- the mascot ----------
     Looks at the pointer where there is one, glances around otherwise, and
     hops when poked. Purely decorative: .hero-art is aria-hidden. */
  var art = document.querySelector('.hero-art');
  if (art && !reduceMotion) {
    var happyTimer;
    art.addEventListener('click', function () {
      art.classList.remove('is-happy');
      void art.offsetWidth; // restart the hop on a rapid second poke
      art.classList.add('is-happy');
      clearTimeout(happyTimer);
      happyTimer = setTimeout(function () { art.classList.remove('is-happy'); }, 1000);
    });

    var setLook = function (x, y) {
      art.style.setProperty('--lx', x.toFixed(2) + 'px');
      art.style.setProperty('--ly', y.toFixed(2) + 'px');
    };

    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      var frame = 0;
      var lastEvent = null;
      var follow = function () {
        frame = 0;
        var rect = art.getBoundingClientRect();
        var dx = lastEvent.clientX - (rect.left + rect.width / 2);
        var dy = lastEvent.clientY - (rect.top + rect.height / 2);
        // full deflection once the pointer is about a quarter-screen away
        var reach = Math.max(1, Math.hypot(window.innerWidth, window.innerHeight) / 4);
        var strength = Math.min(1, Math.hypot(dx, dy) / reach);
        var angle = Math.atan2(dy, dx);
        setLook(Math.cos(angle) * 3 * strength, Math.sin(angle) * 3 * strength);
      };
      document.addEventListener('pointermove', function (event) {
        lastEvent = event;
        if (!frame) frame = requestAnimationFrame(follow);
      }, { passive: true });
    } else {
      // no pointer to follow: glance somewhere new every few seconds
      var glance = function () {
        var angle = Math.random() * Math.PI * 2;
        var distance = 1.6 + Math.random() * 1.6;
        setLook(Math.cos(angle) * distance, Math.sin(angle) * distance);
        setTimeout(function () { setLook(0, 0); }, 700 + Math.random() * 600);
        setTimeout(glance, 2600 + Math.random() * 3200);
      };
      setTimeout(glance, 1800);
    }
  }

  /* ---------- filter the blog list by tag ----------
     The chosen tag is kept in the address, so a filtered list can be
     bookmarked and shared. The links on the cards do the same in place. */
  var tagFilter = document.querySelector('.tag-filter');
  if (tagFilter) {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.post-card'));
    var noPosts = document.querySelector('.post-empty');

    var applyFilter = function (tag, updateAddress) {
      var shown = 0;
      cards.forEach(function (card) {
        var match = !tag || (card.dataset.tags || '').split(' ').indexOf(tag) !== -1;
        card.hidden = !match;
        if (match) shown++;
      });
      tagFilter.querySelectorAll('[data-tag]').forEach(function (button) {
        var active = button.dataset.tag === tag;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      if (noPosts) noPosts.hidden = shown > 0;
      if (updateAddress && window.history && history.replaceState) {
        history.replaceState(null, '', tag ? '?tag=' + encodeURIComponent(tag) : location.pathname);
      }
    };

    tagFilter.addEventListener('click', function (event) {
      var button = event.target.closest('[data-tag]');
      if (button) applyFilter(button.dataset.tag, true);
    });
    document.querySelectorAll('.post-card-tags .tag').forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        applyFilter(new URL(link.href).searchParams.get('tag') || '', true);
      });
    });
    applyFilter(new URLSearchParams(location.search).get('tag') || '', false);
  }

  /* ---------- comments under a blog post ----------
     They are a GitHub Discussion, shown by giscus. The widget is added only
     once the comments come near the viewport, so a reader who never gets
     there never loads anything from a third party. Without JavaScript the
     note and the link to GitHub stay. */
  document.querySelectorAll('[data-comments]').forEach(function (section) {
    if (!('IntersectionObserver' in window)) return;

    var show = function () {
      var script = document.createElement('script');
      script.src = 'https://giscus.app/client.js';
      script.async = true;
      script.crossOrigin = 'anonymous';
      // "specific" is the name the widget's own configuration page uses
      script.setAttribute('data-mapping', 'specific');
      script.setAttribute('data-term', section.dataset.term);
      script.setAttribute('data-strict', '0');
      script.setAttribute('data-reactions-enabled', '1');
      script.setAttribute('data-emit-metadata', '0');
      script.setAttribute('data-input-position', 'top');
      script.setAttribute('data-theme', 'transparent_dark');
      script.setAttribute('data-lang', currentLang() === 'zh' ? 'zh-CN' : 'en');
      script.setAttribute('data-loading', 'lazy');
      ['repo', 'repoId', 'category', 'categoryId'].forEach(function (name) {
        var attribute = 'data-' + name.replace(/[A-Z]/g, function (letter) { return '-' + letter.toLowerCase(); });
        script.setAttribute(attribute, section.dataset[name]);
      });
      section.appendChild(script);
    };

    var near = new IntersectionObserver(function (entries) {
      if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
      near.disconnect();
      show();
    }, { rootMargin: '600px 0px' });
    near.observe(section);
  });

  /* ---------- live GitHub star counts ----------
     The markup carries today's numbers as a fallback, so nothing breaks
     when the API is unreachable or rate-limited. */
  function formatCount(n) {
    if (n >= 1e6) return (Math.round(n / 1e5) / 10) + 'M';
    if (n >= 1000) return (Math.round(n / 100) / 10) + 'k';
    return String(n);
  }

  function loadStars() {
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-stars]'));
    if (!els.length || !window.fetch) return;

    var cache = {};
    try { cache = JSON.parse(sessionStorage.getItem('gh-stars') || '{}') || {}; } catch (e) { cache = {}; }

    var repos = els.map(function (el) { return el.dataset.stars; }).filter(function (repo, i, all) {
      return all.indexOf(repo) === i && !(repo in cache);
    });

    var render = function () {
      els.forEach(function (el) {
        var count = cache[el.dataset.stars];
        if (typeof count !== 'number') return;
        if (el.hidden) el.hidden = count === 0; // started hidden: only show once it has stars
        // a chip is an icon followed by the number, so the number is its last child
        (el.lastElementChild || el).textContent = formatCount(count);
      });
    };

    var controller = new AbortController();
    setTimeout(function () { controller.abort(); }, 6000);

    Promise.all(repos.map(function (repo) {
      return fetch('https://api.github.com/repos/' + repo, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal
      }).then(function (response) {
        if (!response.ok) throw new Error(response.status);
        return response.json();
      }).then(function (data) {
        cache[repo] = data.stargazers_count;
      }).catch(function () { /* keep the fallback number */ });
    })).then(function () {
      try { sessionStorage.setItem('gh-stars', JSON.stringify(cache)); } catch (e) { /* ignore */ }
      render();
    });

    render();
  }

  if (document.readyState === 'complete') {
    loadStars();
  } else {
    window.addEventListener('load', loadStars, { once: true });
  }
})();
