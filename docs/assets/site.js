/* 站点共用脚本：语言切换 + 入场动画 */
(function () {
  var root = document.documentElement;
  var btn = document.getElementById('langbtn');

  function setLang(lang) {
    root.setAttribute('data-lang', lang);
    root.setAttribute('lang', lang === 'zh' ? 'zh-CN' : 'en');
    if (btn) btn.textContent = lang === 'zh' ? 'EN' : '中文';
    try { localStorage.setItem('kb.site.lang', lang); } catch (e) {}
  }

  if (btn) {
    var saved = null;
    try { saved = localStorage.getItem('kb.site.lang'); } catch (e) {}
    if (saved === 'en' || saved === 'zh') setLang(saved);
    else setLang(navigator.language && navigator.language.indexOf('zh') === 0 ? 'zh' : 'en');
    btn.addEventListener('click', function () {
      setLang(root.getAttribute('data-lang') === 'zh' ? 'en' : 'zh');
    });
  } else {
    root.setAttribute('data-lang', 'zh');
  }

  var items = document.querySelectorAll('.rise');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: .08 });
    items.forEach(function (el) { io.observe(el); });
  } else {
    items.forEach(function (el) { el.classList.add('in'); });
  }
})();