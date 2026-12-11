import {mkdtempSync, readFileSync, rmSync, statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

const saglikli = new Set(["TAMAM", "UYARI"]);

export function ardArdaIyilesenHedefler(onceki, guncel) {
  if (!Array.isArray(onceki) || !Array.isArray(guncel)) return [];
  const anahtar = hedef => JSON.stringify([hedef.ad, hedef.url]);
  const gecerli = hedef => typeof hedef?.ad === "string" && typeof hedef.url === "string" && saglikli.has(hedef.durum);
  const oncekiSaglikli = new Set(onceki.filter(gecerli).map(anahtar));
  return guncel.filter(hedef => gecerli(hedef) && oncekiSaglikli.has(anahtar(hedef)));
}

export function oncekiBasariliCalisma(list, currentId) {
  if (!Array.isArray(list) || !/^\d+$/.test(currentId)) return null;
  const current = list.find(run => String(run?.databaseId) === currentId);
  if (!Number.isSafeInteger(current?.number) || current.number < 2) return null;
  const previous = list.find(run => run?.number === current.number - 1);
  if (previous?.conclusion !== "success" || !Number.isSafeInteger(previous.databaseId) || previous.databaseId < 1) return null;
  return String(previous.databaseId);
}

export function oncekiGozcuSonuclari(gh, repo, branch, currentId) {
  if (!branch || !currentId) return [];
  let dir;
  try {
    const runs = JSON.parse(gh("run", "list", "-R", repo, "--workflow", "gozcu.yml", "--branch", branch,
      "--limit", "20", "--json", "databaseId,number,conclusion"));
    const previous = oncekiBasariliCalisma(runs, currentId);
    if (!previous) return [];
    dir = mkdtempSync(join(tmpdir(), "galva-gozcu-onceki-"));
    gh("run", "download", previous, "-R", repo, "--name", "gozcu-durum", "--dir", dir);
    const report = join(dir, "durum.json");
    if (statSync(report).size > 1024 * 1024) return [];
    const {sonuc} = JSON.parse(readFileSync(report, "utf8"));
    return Array.isArray(sonuc) ? sonuc : [];
  } catch {
    return [];
  } finally {
    if (dir) rmSync(dir, {recursive: true, force: true});
  }
}
