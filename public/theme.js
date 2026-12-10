(() => {
  try {
    const value = localStorage.getItem("literature-desk-theme");
    if (["lavender", "paper", "sage", "ocean", "rose", "midnight", "forest", "graphite", "navy", "ember"].includes(value)) {
      document.documentElement.dataset.theme = value;
    }
  } catch { /* The stylesheet supplies the default theme. */ }
})();
