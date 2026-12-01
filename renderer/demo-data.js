// Sample library used when the page is opened in a normal browser (no desktop app).
(() => {
  const now = Math.floor(Date.now() / 1000);
  const H = 3600, D = 86400, GB = 1073741824;
  window.DEMO_GAMES = [
    [1091500, 'Cyberpunk 2077', 70, now - 2 * H],
    [1245620, 'ELDEN RING', 49, now - D - 5 * H],
    [1086940, "Baldur's Gate 3", 122, now - 3 * D],
    [1174180, 'Red Dead Redemption 2', 121, now - 6 * D],
    [1593500, 'God of War', 70, now - 9 * D],
    [292030, 'The Witcher 3: Wild Hunt', 50, now - 12 * D],
    [730, 'Counter-Strike 2', 33, now - 14 * D],
    [1145360, 'Hades', 15, now - 20 * D],
    [413150, 'Stardew Valley', 0.5, now - 28 * D],
    [367520, 'Hollow Knight', 9, now - 40 * D],
    [2050650, 'Resident Evil 4', 67, now - 55 * D],
    [814380, 'Sekiro: Shadows Die Twice', 25, now - 70 * D],
    [271590, 'Grand Theft Auto V', 95, now - 90 * D],
    [570, 'Dota 2', 60, now - 120 * D],
    [646570, 'Slay the Spire', 1, now - 150 * D],
    [105600, 'Terraria', 0.6, 0],
    [1817070, "Marvel's Spider-Man Remastered", 75, 0],
    [252490, 'Rust', 30, 0],
  ].map(([appid, name, gb, lastPlayed]) => ({ appid, name, installed: true, size: gb * GB, lastPlayed, art: null }));
})();
