// Video's van YouTube bij een oefening. De video laadt pas als iemand op de knop tikt: voordien gaat er niets naar YouTube.

const ID = /^[A-Za-z0-9_-]{11}$/;

// Gewone link, deellink (youtu.be), short, live of insluitlink → { id, start, staand }; anders null
export function youtubeVideo(tekst) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(String(tekst || '').trim()) ? String(tekst).trim() : `https://${String(tekst || '').trim()}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const delen = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = delen[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = delen[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(delen[0]) ? delen[1] : null;
  }
  if (!ID.test(id || '')) return null;
  const t = (u.searchParams.get('t') || u.searchParams.get('start') || '').match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  const start = t ? Number(t[1] || 0) * 3600 + Number(t[2] || 0) * 60 + Number(t[3] || 0) : 0;
  return { id, start, staand: delen[0] === 'shorts' };
}

export function videoHtml(link, naam, esc) {
  const v = youtubeVideo(link);
  if (!v) return '';
  return `
    <div class="video${v.staand ? ' video-staand' : ''}" data-video="${v.id}" data-start="${v.start}" data-naam="${esc(naam)}">
      <button type="button" class="knop knop-hoofd" data-video-start>▶ Bekijk de video</button>
      <p class="hulp">De video komt van YouTube. Je hebt er internet voor nodig.</p>
    </div>`;
}

// Eén luisteraar voor de hele app, zodat de schermen zelf niets moeten koppelen
export function initVideo(melding) {
  document.addEventListener('click', e => {
    const vak = e.target.closest?.('[data-video-start]')?.closest('.video');
    if (!vak) return;
    if (!navigator.onLine) { melding('Je hebt internet nodig om de video te bekijken.'); return; }
    const { video, start, naam } = vak.dataset;
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${video}?autoplay=1&playsinline=1&rel=0${Number(start) ? `&start=${start}` : ''}`;
    f.title = `Video: ${naam}`;
    f.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin'; // zonder herkomst weigert YouTube de video
    const uitweg = document.createElement('p');
    uitweg.className = 'hulp';
    const a = document.createElement('a');
    a.href = `https://www.youtube.com/watch?v=${video}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Open ze op YouTube';
    uitweg.append('Speelt de video niet? ', a, '.');
    vak.replaceChildren(f, uitweg);
    vak.classList.add('video-speelt');
  });
}

// Niet hertekenen terwijl iemand kijkt
export const videoSpeelt = () => !!document.querySelector('.video-speelt');
