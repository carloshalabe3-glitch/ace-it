/* Privacy/support pages: show one language at a time (#en / #es, else the browser's language).
   Without JavaScript both languages simply show, one after the other. */
(function () {
  'use strict';
  function pick() {
    var h = location.hash.replace('#', '');
    if (h === 'en' || h === 'es') return h;
    return (navigator.language || '').toLowerCase().indexOf('es') === 0 ? 'es' : 'en';
  }
  function show() {
    var lang = pick();
    document.documentElement.lang = lang;
    document.body.classList.add('one');
    ['en', 'es'].forEach(function (l) {
      var s = document.getElementById('lang-' + l);
      if (s) s.hidden = l !== lang;
    });
    var links = document.querySelectorAll('.lang a');
    for (var i = 0; i < links.length; i++) links[i].classList.toggle('on', links[i].getAttribute('data-lang') === lang);
    var h1 = document.querySelector('#lang-' + lang + ' h1');
    if (h1) document.title = 'Ace Compass · ' + h1.textContent.replace('Ace Compass ', '');
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', show);
  show();
})();
