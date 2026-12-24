// Wears the Christmas edition from 1 December to 6 January. A page puts it inline in its head, after its tab icon, so it
// runs before first paint: the reader's date decides, not the day the page was built or the server's.
{
  const today = new Date();
  const isChristmas = today.getMonth() === 11 || (today.getMonth() === 0 && today.getDate() <= 6);

  if (isChristmas) {
    const icon = document.querySelector("link[data-christmas]");

    document.documentElement.classList.add("christmas");
    icon.href = icon.dataset.christmas;
  }
}
