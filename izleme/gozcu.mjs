#!/usr/bin/env node
// GALVA GÖZCÜ · tüm siteleri ve uygulamaları dışarıdan denetler.
// Yapay zekâya bağımlı değildir; yalnız Node 20 ile çalışır.
// Çıktılar: izleme/cikti/durum.json, izleme/cikti/rapor.md, izleme/cikti/sorunlar.json
// Kullanım: node izleme/gozcu.mjs

import { execFileSync } from "node:child_process";
import { oncekiGozcuSonuclari } from "./iyilesme-dogrulama.mjs";
import { kaliciMesguliyetiYukselt, suredenSonraMesguliyetiDogrula } from "./kalici-mesgul.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import tls from "node:tls";
import { icerikDenetimi, deneyerekAl, etkinHedefler } from "./icerik-denetimi.mjs";

const KOK = dirname(fileURLToPath(import.meta.url));
const ayar = JSON.parse(readFileSync(join(KOK, "hedefler.json"), "utf8"));
const CIKTI = join(KOK, "cikti");
mkdirSync(CIKTI, { recursive: true });

function sslGun(host) {
  return new Promise(res => {
    const s = tls.connect({ host, port: 443, servername: host, timeout: 10000 }, () => {
      const c = s.getPeerCertificate();
      s.end();
      res(c && c.valid_to ? Math.floor((new Date(c.valid_to) - Date.now()) / 86400000) : null);
    });
    s.on("error", () => res(null));
    s.on("timeout", () => { s.destroy(); res(null); });
  });
}

async function istek(url) {
  const t0 = Date.now();
  const ctl = new AbortController();
  const zt = setTimeout(() => ctl.abort(), ayar.zaman_asimi_ms);
  try {
    const r = await fetch(url, { redirect: "manual", signal: ctl.signal, headers: { "user-agent": "GalvaGozcu/1.0 (+izleme)" } });
    const govde = r.status === 200 ? (await r.text()).slice(0, 400000) : "";
    return { kod: r.status, ms: Date.now() - t0, konum: r.headers.get("location") || "", govde,
      gecitDurumu: r.headers.get("x-galva-gateway-state"), retryAfter: r.headers.get("retry-after") };
  } catch (e) {
    return { kod: 0, ms: Date.now() - t0, hata: e.name === "AbortError" ? "zaman aşımı" : (e.cause?.code || e.message) };
  } finally { clearTimeout(zt); }
}

async function denetle(h) {
  // geçici ağ hatalarına karşı en çok 3 deneme
  const r = await deneyerekAl(h, istek);
  const host = new URL(h.url).hostname;
  const ssl = await sslGun(host);
  const sorunlar = [];
  if (!r.kod) sorunlar.push(`ulaşılamıyor (${r.hata})`);
  else if (!r.mesgul && !h.beklenen.includes(r.kod)) sorunlar.push(`HTTP ${r.kod} (beklenen ${h.beklenen.join("/")})`);
  if (!r.mesgul && r.kod >= 500) sorunlar.push("sunucu hatası");
  sorunlar.push(...icerikDenetimi(h, r.kod, r.govde));
  const uyarilar = [];
  if (r.kod && r.ms > ayar.yavas_ms) uyarilar.push(`yavaş: ${r.ms} ms`);
  if (ssl !== null && ssl < ayar.ssl_uyari_gun) (ssl < 7 ? sorunlar : uyarilar).push(`SSL sertifikası ${ssl} gün içinde bitiyor`);
  if (ssl === null && r.kod) uyarilar.push("SSL sertifikası okunamadı");
  if (r.mesgul) uyarilar.push(`geçit geçici meşgul (Retry-After: ${r.retryAfter} sn)`);
  const durum = sorunlar.length ? (h.kritik ? "KESINTI" : "SORUN") : r.mesgul ? "MESGUL" : uyarilar.length ? "UYARI" : "TAMAM";
  return { ad: h.ad, grup: h.grup, url: h.url, kritik: h.kritik, durum, kod: r.kod, ms: r.ms, konum: r.konum, ssl_gun: ssl, sorunlar, uyarilar, ...(r.mesgul ? { retryAfter: Number(r.retryAfter) } : {}) };
}

const hedefler = etkinHedefler(ayar.hedefler, process.env);
let sonuc = await Promise.all(hedefler.map(denetle));
if (sonuc.some(x => x.durum === "MESGUL")) {
  const { GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_RUN_ID } = process.env;
  const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", timeout: 15000 });
  const onceki = oncekiGozcuSonuclari(gh, GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_RUN_ID);
  sonuc = await suredenSonraMesguliyetiDogrula(kaliciMesguliyetiYukselt(onceki, sonuc), i => denetle(hedefler[i]));
}
const zaman = new Date().toISOString();
const isaret = { TAMAM: "🟢", UYARI: "🟡", MESGUL: "🟡", SORUN: "🟠", KESINTI: "🔴" };
const sayi = d => sonuc.filter(x => x.durum === d).length;

writeFileSync(join(CIKTI, "durum.json"), JSON.stringify({ zaman, sonuc }, null, 2));
writeFileSync(join(CIKTI, "sorunlar.json"), JSON.stringify(sonuc.filter(x => ["KESINTI", "SORUN"].includes(x.durum)), null, 2));

const satirlar = sonuc.map(x =>
  `| ${isaret[x.durum]} ${x.durum} | ${x.grup} | ${x.ad} | ${x.kod || "—"} | ${x.ms} ms | ${x.ssl_gun ?? "—"} gün | ${[...x.sorunlar, ...x.uyarilar].join("; ") || "—"} |`);
const rapor = `## GALVA GÖZCÜ · ${zaman.replace("T", " ").slice(0, 16)} UTC

🟢 ${sayi("TAMAM")} tamam · 🟡 ${sayi("UYARI")} uyarı · 🟡 ${sayi("MESGUL")} meşgul · 🟠 ${sayi("SORUN")} sorun · 🔴 ${sayi("KESINTI")} kesinti

| Durum | Grup | Sistem | HTTP | Yanıt | SSL | Not |
|---|---|---|---|---|---|---|
${satirlar.join("\n")}
`;
writeFileSync(join(CIKTI, "rapor.md"), rapor);
console.log(rapor);
