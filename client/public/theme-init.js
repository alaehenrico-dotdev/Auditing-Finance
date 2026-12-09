// Sets the theme before the first paint (no light/dark flash). A separate file so the page needs no inline script (Content-Security-Policy).
try {
  var t = localStorage.getItem("finance.theme");
  if (t !== "dark" && t !== "light") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
} catch (e) {}
