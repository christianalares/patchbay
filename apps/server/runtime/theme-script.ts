export const themeStorageKey = 'patchbay-theme'

// Shared by the dashboard and the standalone consent document. Runs before first paint.
export const themeScript = `(() => {
  let theme = "system";
  try {
    const saved = localStorage.getItem("${themeStorageKey}");
    if (saved === "light" || saved === "dark") {
      theme = saved;
    }
  } catch {}
  document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
})();`
