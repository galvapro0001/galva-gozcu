import { setTimeout as bekle } from "node:timers/promises";

const anahtar = x => JSON.stringify([x.ad, x.url]);

export function kaliciMesguliyetiYukselt(onceki, guncel) {
  const gecmis = new Map(onceki.filter(x => typeof x?.ad === "string" && typeof x.url === "string")
    .map(x => [anahtar(x), x]));
  return guncel.map(x => {
    if (x.durum !== "MESGUL") return x;
    const eski = gecmis.get(anahtar(x));
    if (!eski) {
      return {...x, mesgul_gecmis_eksik: true, uyarilar: [...(x.uyarilar ?? []), "Ardışık BUSY doğrulanamadı: önceki hedef raporu yok"]};
    }
    if ((eski.ham_durum ?? eski.durum) !== "MESGUL") return x;
    return {
      ...x,
      durum: x.kritik ? "KESINTI" : "SORUN",
      sorunlar: [...x.sorunlar, "İki ardışık çalışmada geçit meşgul"],
      ham_durum: "MESGUL",
    };
  });
}

const ONBELLEK_SN = 30;
const EN_AZ_BEKLEME_SN = 60;
const PAY_SN = 5;

export async function suredenSonraMesguliyetiDogrula(sonuclar, yenidenOlc, uyu = bekle) {
  const yeniden = x => x.durum === "MESGUL" && x.mesgul_gecmis_eksik;
  const bekleyen = sonuclar.filter(yeniden);
  if (!bekleyen.length) return sonuclar;
  const retryAfter = Math.max(...bekleyen.map(x => x.retryAfter));
  const saniye = Math.max(EN_AZ_BEKLEME_SN, ONBELLEK_SN + retryAfter) + PAY_SN;
  await uyu(saniye * 1000);
  return Promise.all(sonuclar.map(async (x, i) => {
    if (!yeniden(x)) return x;
    const yeni = await yenidenOlc(i);
    if (yeni.durum !== "MESGUL") return yeni;
    return {
      ...yeni,
      durum: yeni.kritik ? "KESINTI" : "SORUN",
      ham_durum: "MESGUL",
      sorunlar: [...yeni.sorunlar, `${saniye} saniye sonra geçit hâlâ meşgul`],
    };
  }));
}
