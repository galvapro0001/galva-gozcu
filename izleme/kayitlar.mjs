#!/usr/bin/env node
// GALVA GÖZCÜ · kesinti kayıtlarını (GitHub issue) açar ve düzelince kapatır.
// gozcu.mjs'den sonra GitHub Actions içinde çalışır. Gerekli ortam: GH_TOKEN, REPO, CALISMA.

import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ardArdaIyilesenHedefler, oncekiGozcuSonuclari } from "./iyilesme-dogrulama.mjs";

const KOK = dirname(fileURLToPath(import.meta.url));
const { REPO, CALISMA = "" } = process.env;
if (!REPO) { console.error("REPO tanımlı değil"); process.exit(1); }
const gh = (...a) => execFileSync("gh", a, { encoding: "utf8" });

try { gh("label", "create", "gozcu", "--color", "D93F0B", "--description", "GALVA GÖZCÜ otomatik kesinti kaydı", "-R", REPO); } catch { /* zaten var */ }

const sorunlar = JSON.parse(readFileSync(join(KOK, "cikti", "sorunlar.json"), "utf8"));
const { sonuc } = JSON.parse(readFileSync(join(KOK, "cikti", "durum.json"), "utf8"));
const acik = JSON.parse(gh("issue", "list", "-R", REPO, "--label", "gozcu", "--state", "open", "--json", "number,title", "--limit", "100"));
const baslik = x => `[GÖZCÜ] ${x.ad}`;

for (const x of sorunlar) {
  if (acik.some(i => i.title === baslik(x))) { console.log("zaten açık:", baslik(x)); continue; }
  const govde = `**${x.durum === "KESINTI" ? "🔴 KESİNTİ" : "🟠 SORUN"} · ${x.ad}** (${x.grup})

- Adres: ${x.url}
- HTTP: ${x.kod || "yanıt yok"} · Yanıt süresi: ${x.ms} ms · SSL: ${x.ssl_gun ?? "—"} gün
- Sorun: ${x.sorunlar.join("; ")}
- Ayrıntı: ${CALISMA}

Bu kayıt GALVA GÖZCÜ tarafından otomatik açıldı. Sistem düzelince otomatik kapanır.

---
**Onarım sırası (ALTYAPI-ANAYASASI.md §4):** 1) Claude sunucu durumunu ve kayıtları inceler, 2) gerekirse son sağlam sürüme geri alma önerir, 3) kalıcı düzeltme PR olarak açılır ve kullanıcı onaylar.

@codex Bu kesintinin olası kök nedenini bu depodaki kayıtlara göre incele ve varsa düzeltme önerisini PR olarak aç. Canlıya yükleme yapma; birleştirmeyi kullanıcı yapar.`;
  const dosya = join(KOK, "cikti", "govde.md");
  writeFileSync(dosya, govde);
  console.log(gh("issue", "create", "-R", REPO, "--title", baslik(x), "--label", "gozcu", "--body-file", dosya).trim());
}

const onceki = acik.length ? oncekiGozcuSonuclari(gh, REPO, process.env.GITHUB_REF_NAME, process.env.GITHUB_RUN_ID) : [];
const iyilesen = new Set(ardArdaIyilesenHedefler(onceki, sonuc).map(baslik));
const hala = new Set(sorunlar.map(baslik));
for (const i of acik) {
  if (hala.has(i.title) || !iyilesen.has(i.title)) continue;
  const zaman = new Date().toISOString().replace("T", " ").slice(0, 16);
  gh("issue", "close", String(i.number), "-R", REPO, "--comment", `🟢 Düzeldi — ${zaman} UTC denetiminde normal yanıt verdi. (${CALISMA})`);
  console.log("kapatıldı:", i.title);
}
console.log(`kayıt denetimi bitti · yeni/sürüyor: ${sorunlar.length} · açık kayıt: ${acik.length}`);
