/* tymczasowe: plansze ruchów */
window.post = async (n, b) => (await fetch('http://localhost:5199/' + n + '.png', { method: 'POST', body: await b })).text();
window.reel = async (n, who, clips, frames, cam, w = 230, h = 300) => {
  const a = kernelViewer.actors.get(who); const m = a.member.model;
  const board = document.createElement('canvas'); board.width = frames * w; board.height = clips.length * h;
  const g = board.getContext('2d'); let y = 0;
  for (const c of clips) {
    const d = a.clips[m + '_' + c].duration;
    await kernelViewer.photo(w, h, { who, withPix: false, ...cam, clip: c }, 0.001);
    a.play(m + '_' + c, { fade: 0 });
    for (let i = 0; i < frames; i++) {
      const im = await createImageBitmap(await kernelViewer.photo(w, h, {}, i === 0 ? 0.02 : (d * 0.96) / (frames - 1)));
      g.drawImage(im, i * w, y);
    }
    g.font = '15px Segoe UI'; g.fillStyle = '#fff'; g.fillText(c + ' ' + d + ' s', 8, y + 18); y += h;
  }
  return post(n, new Promise((r) => board.toBlob(r)));
};
