// The header menu below 720px: one button opens and closes the navigation.
// Without this script the footer still carries every link.
(function () {
  var head = document.querySelector(".site-head");
  var button = head && head.querySelector(".nav-toggle");
  var nav = head && head.querySelector(".site-nav");
  if (!button || !nav) return;

  function set(open, focusButton) {
    head.classList.toggle("open", open);
    button.setAttribute("aria-expanded", open ? "true" : "false");
    button.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    if (!open && focusButton) button.focus();
  }

  button.addEventListener("click", function () {
    var open = !head.classList.contains("open");
    set(open, false);
    if (open) {
      var first = nav.querySelector("a");
      if (first) first.focus();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && head.classList.contains("open")) set(false, true);
  });
  // pointerdown rather than click: iOS Safari does not send click for a tap
  // on a non-interactive element, so a tap on the page would not close it.
  document.addEventListener("pointerdown", function (e) {
    if (head.classList.contains("open") && !head.contains(e.target)) set(false, false);
  });
  // Tabbing past the last link closes the menu, so focus never sits on a link
  // hidden underneath it.
  head.addEventListener("focusout", function (e) {
    if (!head.classList.contains("open")) return;
    if (e.relatedTarget && !head.contains(e.relatedTarget)) set(false, false);
  });
  nav.addEventListener("click", function (e) {
    if (e.target.closest("a")) set(false, false);
  });
  window.matchMedia("(min-width: 720px)").addEventListener("change", function (m) {
    if (m.matches) set(false, false);
  });
})();
