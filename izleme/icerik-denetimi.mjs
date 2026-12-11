// Yanıt tipini ayırt eder; kısa JSON sağlık yanıtlarını boş HTML sanmaz.
export function icerikDenetimi(hedef, kod, govde, simdi = Date.now()) {
  if (kod !== 200) return [];
  const sorunlar = [];
  if (hedef.icerik && !govde.includes(hedef.icerik)) sorunlar.push(`sayfada "${hedef.icerik}" yok`);
  if (hedef.beklenen_json || hedef.kalp_dakika) {
    let yanit;
    try { yanit = JSON.parse(govde); } catch { return [...sorunlar, "geçersiz JSON sağlık yanıtı"]; }
    for (const [alan, beklenen] of Object.entries(hedef.beklenen_json ?? {})) {
      if (!yanit || typeof yanit !== "object" || yanit[alan] !== beklenen) sorunlar.push(`JSON ${alan} beklenen değerde değil`);
    }
    if (hedef.kalp_dakika) {
      const zaman = typeof yanit?.zaman === "string" ? Date.parse(yanit.zaman) : NaN;
      if (!Number.isFinite(zaman) || zaman > simdi || simdi - zaman > hedef.kalp_dakika * 60000) {
        sorunlar.push("NÖBET kalp atışı eski veya geçersiz");
      }
      if (typeof yanit?.surum !== "string" || !/^[0-9a-f]{7,12}$/.test(yanit.surum)) sorunlar.push("NÖBET sürümü geçersiz");
    }
  } else if (govde && govde.length < 200) sorunlar.push("sayfa neredeyse boş");
  return sorunlar;
}

// JSON sağlık içeriği de hatalıysa geçici hatalara karşı yeniden dene.
export async function deneyerekAl(hedef, istek, bekle = () => new Promise(z => setTimeout(z, 4000))) {
  let yanit;
  let tumuMesgul = hedef.mesgul_sinyali === true;
  for (let i = 0; i < 3; i++) {
    yanit = await istek(hedef.url);
    tumuMesgul &&= yanit.kod === 503 && yanit.gecitDurumu === "busy"
      && /^(?:[1-9]|[1-5][0-9]|60)$/.test(yanit.retryAfter ?? "");
    const kodDogru = yanit.kod && hedef.beklenen.includes(yanit.kod);
    if (kodDogru && (!(hedef.beklenen_json || hedef.kalp_dakika) || icerikDenetimi(hedef, yanit.kod, yanit.govde).length === 0)) break;
    await bekle();
  }
  return tumuMesgul ? { ...yanit, mesgul: true } : yanit;
}

export function etkinHedefler(hedefler, env) {
  return hedefler.filter(hedef => !hedef.etkinlestirme || env[hedef.etkinlestirme] === "true");
}
