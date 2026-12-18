// Runs before first paint (classic script) so there is no flash of the wrong theme.
(function () {
  var t = null;
  try { t = localStorage.getItem('ams-theme'); } catch (e) { /* storage blocked: use the default */ }
  document.documentElement.dataset.theme = t === 'light' || t === 'dark' ? t : 'dark';
})();
