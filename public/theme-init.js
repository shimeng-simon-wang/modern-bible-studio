try {
  var m = document.querySelector('meta[name="color-scheme"]');
  if (m) m.content = localStorage.getItem('color-scheme') || 'light dark';
} catch (e) {}
