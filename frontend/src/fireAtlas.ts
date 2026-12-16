import atlas from "./assets/campfire.webp";

// 96 consecutive frames of JangaFX's CC0 EmberGen Small Campfire, at 30 fps.
let sheet: HTMLImageElement | undefined;
export function warmCampfire() {
  if (!sheet || (sheet.complete && !sheet.naturalWidth)) {
    sheet = new Image();
    sheet.src = atlas;
  }
  return sheet;
}
