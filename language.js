// The home page opens in the visitor's language. A language chosen in the menu always wins.
addEventListener("click", ({ target }) => {
  const link = target.closest(".languages a");
  if (link) try { localStorage.setItem("language", link.lang.slice(0, 2)); } catch {}
});
if (location.pathname === "/") {
  try {
    const language = localStorage.getItem("language")
      ?? navigator.languages.map((tag) => tag.slice(0, 2)).find((tag) => ["en", "es", "pt"].includes(tag));
    if (language === "es" || language === "pt") location.replace(`/${language}/${location.hash}`);
  } catch {} // Storage is blocked, so a choice could not be kept. Stay on this page.
}
